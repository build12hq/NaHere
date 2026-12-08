import { Body, Controller, Get, HttpCode, Injectable, Logger, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { Coordinate, TracePoint, TravelMode } from '@repo/contracts';
import * as s from '../generated/contracts/schemas.js';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.js';
import { AddressAccessService, coordinate } from './addresses.js';
import { ProductConfig } from './config.js';
import { limitRate, notFound, operation, read, resource, type Input } from './http.js';
import { distanceMeters } from './spatial.js';
import { providerRequest } from './provider-http.js';
import { PostcodeService } from './postcodes.js';

const suggestions = z.strictObject({ q: z.string().trim().min(3).max(120) });
const postcodeQuery = z.strictObject({ code: s.postcode });
const googleRoute = z.object({
  distanceMeters: z.number().nonnegative().default(0),
  duration: z.string().regex(/^\d+(\.\d+)?s$/),
  polyline: z.object({ encodedPolyline: z.string() }),
  warnings: z.array(z.string()).default([]),
  legs: z.array(z.object({
    steps: z.array(z.object({
      distanceMeters: z.number().nonnegative().default(0),
      navigationInstruction: z.object({ instructions: z.string() }).optional(),
    })).default([]),
  })).default([]),
});
const geocoding = z.object({
  status: z.string(),
  results: z.array(z.object({
    formatted_address: z.string(), place_id: z.string(),
    address_components: z.array(z.object({ long_name: z.string(), types: z.array(z.string()) })).default([]),
  })).default([]),
});
const places = z.object({
  suggestions: z.array(z.object({
    placePrediction: z.object({ placeId: z.string(), text: z.object({ text: z.string() }) }),
  })).default([]),
});
const unavailable = { status: 'UNAVAILABLE', suggestion: null } as const;


@Injectable()
export class ProvidersService {
  private readonly logger = new Logger(ProvidersService.name);
  constructor(private readonly config: ProductConfig) {}

  async reverse(point: Coordinate) {
    const key = this.config.get('GOOGLE_MAPS_SERVER_KEY');
    if (!key) return unavailable;
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.search = new URLSearchParams({ latlng: `${point.latitude},${point.longitude}`, key }).toString();
    const response = await providerRequest(url);
    const decoded = geocoding.safeParse(response.body);
    if (!decoded.success) return unavailable;
    if (decoded.data.status === 'ZERO_RESULTS') return { status: 'NO_MATCH', suggestion: null };
    const result = decoded.data.results[0];
    if (!result || decoded.data.status !== 'OK') return unavailable;
    const component = (name: string) => result.address_components.find(x => x.types.includes(name))?.long_name ?? null;
    return {
      status: 'AVAILABLE', provider: 'Google Maps',
      suggestion: { formattedAddress: result.formatted_address, placeId: result.place_id, street: component('route'), locality: component('locality') },
    };
  }

  async places(input: string) {
    const key = this.config.get('GOOGLE_MAPS_SERVER_KEY');
    if (!key || this.config.get('GOOGLE_PLACES_ENABLED') !== 'true') return { status: 'UNAVAILABLE', suggestions: [] };
    const response = await providerRequest('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text',
      },
      body: JSON.stringify({ input, includedRegionCodes: ['ng'] }),
    });
    const decoded = places.safeParse(response.body);
    if (!decoded.success) return { status: 'UNAVAILABLE', suggestions: [] };
    return { status: 'AVAILABLE', provider: 'Google Maps', suggestions: decoded.data.suggestions.map(({ placePrediction: p }) => ({ placeId: p.placeId, text: p.text.text })) };
  }


  async route(origin: Coordinate, destination: Coordinate, travelMode: TravelMode) {
    if (travelMode === 'TWO_WHEELER' && !this.config.twoWheeler) return { status: 'UNSUPPORTED_MODE', segment: null };
    const key = this.config.get('GOOGLE_MAPS_SERVER_KEY');
    if (!key) {
      this.logger.warn('Google Routes server credential is missing.');
      return { status: 'PROVIDER_UNAVAILABLE', segment: null };
    }
    const waypoint = (latLng: Coordinate) => ({ location: { latLng } });
    const response = await providerRequest('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.warnings,routes.legs.steps.distanceMeters,routes.legs.steps.navigationInstruction.instructions',
      },
      body: JSON.stringify({ origin: waypoint(origin), destination: waypoint(destination), travelMode, languageCode: 'en' }),
    });
    if (travelMode === 'TWO_WHEELER' && [400, 422].includes(response.status)) return { status: 'UNSUPPORTED_MODE', segment: null };
    if (response.status < 200 || response.status >= 300) {
      this.logger.warn('Google Routes returned HTTP ' + response.status + '.');
      return { status: 'PROVIDER_UNAVAILABLE', segment: null };
    }
    const decoded = z.object({routes: z.array(googleRoute).default([])}).safeParse(response.body);
    if (!decoded.success) {
      this.logger.warn('Google Routes returned a response outside the expected format.');
      return { status: 'PROVIDER_UNAVAILABLE', segment: null };
    }
    const route = decoded.data.routes[0];
    if (!route) return { status: 'NO_ROUTE', segment: null };
    return {
      status: 'ROUTED',
      segment: {
        provider: 'Google Maps', distanceMeters: route.distanceMeters,
        durationSeconds: Number(route.duration.slice(0, -1)), encodedPolyline: route.polyline.encodedPolyline,
        warnings: route.warnings,
        steps: route.legs.flatMap(leg => leg.steps.map(step => ({ distanceMeters: step.distanceMeters, instruction: step.navigationInstruction?.instructions ?? null }))),
      },
    };
  }
}

type AccessibleAddress = Awaited<ReturnType<AddressAccessService['byToken']>>;

@Injectable()
export class NavigationService {
  constructor(private readonly db: PrismaService, private readonly providers: ProvidersService) {}

  async route(address: AccessibleAddress, input: Input<typeof s.navigation>) {
    const gate = address.entrances.find(entrance => input.entranceId ? entrance.id === input.entranceId : entrance.isPrimary);
    if (!gate) return notFound();
    const trace = await this.db.routeTrace.findFirst({
      where: { addressId: address.id, entranceId: gate.id, mode: input.mode, publishedAt: { not: null } },
      orderBy: { publishedAt: 'desc' },
    });
    const points = trace?.points as unknown as TracePoint[] | undefined;
    const local = points && trace && distanceMeters(points.at(-1)!, gate) <= 80 ? {
      points, lengthMeters: trace.lengthMeters, publishedAt: trace.publishedAt, version: trace.version,
      lowAccuracy: points.some(point => point.accuracy > 35),
    } : null;
    const destination = coordinate(local ? local.points[0] : gate);
    const route = await this.providers.route(input.origin, destination, input.mode);
    return {
      ...route, mode: input.mode,
      entrance: { id: gate.id, label: gate.label, ...coordinate(gate), notes: gate.notes, accuracy: gate.accuracy },
      providerDestination: destination,
      localTrace: local, instructions: { accessNotes: address.accessNotes, entranceNotes: gate.notes, landmarks: address.landmarks.map(({label, notes}) => ({ label, notes })) },
      warnings: [
        'Confirm that the selected entrance is open and accessible before proceeding.',
        ...(local ? ['The local trace was recorded by an address owner. It has no estimated travel time.'] : []),
        ...(local?.lowAccuracy ? ['Some recorded points have low GPS accuracy.'] : []),
        ...(route.segment?.warnings ?? []),
      ],
    };
  }
}

@Controller()
export class ProvidersController {
  constructor(private readonly auth: AuthService, private readonly access: AddressAccessService, private readonly providers: ProvidersService, private readonly navigation: NavigationService, private readonly postcodes: PostcodeService) {}

  @Post('geospatial/reverse-geocode')
  @HttpCode(200)
  @operation('Suggest locality and street for a user-selected coordinate', 'bearer', s.coordinate)
  async reverse(@Req() req: Request, @Body() body: unknown) {
    await this.throttle(req, 'reverse');
    return resource(await this.providers.reverse(read(s.coordinate, body)));
  }

  @Get('geospatial/suggestions')
  @operation('Get optional Nigeria-restricted Places suggestions')
  async places(@Req() req: Request, @Query() query: unknown) {
    await this.throttle(req, 'suggestions');
    return resource(await this.providers.places(read(suggestions, query).q));
  }

  @Get('postcodes/lookup')
  @operation('Look up an approved postcode dataset')
  async postcode(@Req() req: Request, @Query() query: unknown) {
    await this.throttle(req, 'postcodes');
    return resource(await this.postcodes.postcode(read(postcodeQuery, query).code));
  }

  private async throttle(req: Request, scope: string) {
    limitRate(req, scope, 30);
    return (await this.auth.actor(req))!.user.id;
  }

  @Post('addresses/:id/navigation/route')
  @HttpCode(200)
  @operation('Route an authenticated user to an authorized entrance', 'bearer', s.navigation)
  async account(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const actor = await this.throttle(req, 'navigation');
    return resource(await this.navigation.route(await this.access.assertCanView(id, actor), read(s.navigation, body)));
  }

  @Post('public/shares/:token/navigation/route')
  @HttpCode(200)
  @operation('Route a guest link recipient to a selected entrance', 'public', s.navigation)
  async guest(@Req() req: Request, @Param('token') token: string, @Body() body: unknown) {
    limitRate(req, 'navigation', 30);
    return resource(await this.navigation.route(await this.access.byToken(token), read(s.navigation, body)));
  }

  @Post('public/addresses/:code/navigation/route')
  @HttpCode(200)
  @operation('Route a public code recipient to a selected entrance', 'public', s.navigation)
  async publicCode(@Req() req: Request, @Param('code') code: string, @Body() body: unknown) {
    limitRate(req, 'navigation', 30);
    return resource(await this.navigation.route(await this.access.byCode(code), read(s.navigation, body)));
  }
}
