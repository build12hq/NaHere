import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { TracePoint } from '@repo/contracts';
import * as s from '../generated/contracts/schemas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.js';
import { AddressAccessService, uuid, type Tx } from './addresses.js';
import { conflict, fail, notFound, operation, page, read, resource, type Input } from './http.js';
import { distanceMeters, SpatialRepository, validateTrace } from './spatial.js';

@Injectable()
export class TracesService {
  constructor(private readonly db: PrismaService, private readonly access: AddressAccessService, private readonly spatial: SpatialRepository) {}

  private async entrance(tx: Tx, id: string, entranceId: string) {
    return (await tx.entrance.findUnique({ where: { addressId_id: { addressId: id, id: entranceId } } })) ?? notFound();
  }

  async list(id: string, userId: string, {cursor, limit = 20}: Input<typeof s.paging>) {
    await this.access.assertCanEdit(id, userId);
    return page(await this.db.routeTrace.findMany({
      where: { addressId: id, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' }, take: limit + 1,
    }), limit);
  }

  save(id: string, userId: string, input: Input<typeof s.trace>, edit?: { id: string; version: number }) {
    validateTrace(input.points);
    return this.access.withOwner(id, userId, async tx => {
      await this.entrance(tx, id, input.entranceId);
      let traceId: string;
      if (edit) {
        const where = { addressId: id, id: uuid(edit.id) };
        const previous = await tx.routeTrace.findUnique({ where });
        if (!previous) return notFound();
        if (previous.publishedAt) conflict('Create a new draft to replace a published trace.');
        if (previous.version !== edit.version) conflict('Trace changed. Reload before editing.');
        const row = await tx.routeTrace.update({ where, data: { ...input, version: { increment: 1 } } });
        traceId = row.id;
      } else {
        const row = await tx.routeTrace.create({ data: { addressId: id, ...input, lengthMeters: 0 } });
        traceId = row.id;
      }
      await this.spatial.writeTrace(tx, traceId, input.points);
      return tx.routeTrace.findUniqueOrThrow({ where: { id: traceId } });
    });
  }

  publish(id: string, userId: string, traceId: string, version: number) {
    return this.access.withOwner(id, userId, async tx => {
      const where = { addressId: id, id: uuid(traceId) };
      const draft = await tx.routeTrace.findUnique({ where });
      if (!draft) return notFound();
      if (draft.version !== version) conflict('Trace changed. Review it before publishing.');
      if (draft.publishedAt) return draft;
      const entrance = await this.entrance(tx, id, draft.entranceId);
      const points = draft.points as unknown as TracePoint[];
      if (draft.lengthMeters < 5 || distanceMeters(points.at(-1)!, entrance) > 80) {
        fail(400, 'INVALID_TRACE', 'A trail must travel at least five meters and finish within 80 meters of its entrance.');
      }
      await tx.routeTrace.updateMany({
        where: { addressId: id, entranceId: draft.entranceId, mode: draft.mode, publishedAt: { not: null } },
        data: { publishedAt: null, version: { increment: 1 } },
      });
      return tx.routeTrace.update({ where, data: { publishedAt: new Date(), version: { increment: 1 } } });
    });
  }

  remove(id: string, userId: string, traceId: string) {
    return this.access.withOwner(id, userId, async tx => {
      if (!(await tx.routeTrace.deleteMany({ where: { addressId: id, id: uuid(traceId) } })).count) notFound();
    });
  }
}

@Controller('addresses/:id/traces')
export class TracesController {
  constructor(private readonly auth: AuthService, private readonly traces: TracesService) {}
  private async actor(req: Request) { return (await this.auth.actor(req))!.user.id; }

  @Get()
  @operation('List owner trace drafts and publications')
  async list(@Req() req: Request, @Param('id') id: string, @Query() query: unknown) {
    return this.traces.list(id, await this.actor(req), read(s.paging, query));
  }

  @Post()
  @operation('Save recorded and trimmed trace as a draft', 'bearer', s.trace, 201)
  async create(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return resource(await this.traces.save(id, await this.actor(req), read(s.trace, body)));
  }

  @Patch(':traceId')
  @operation('Replace draft points and settings', 'bearer', s.traceEdit)
  async edit(@Req() req: Request, @Param('id') id: string, @Param('traceId') traceId: string, @Body() body: unknown) {
    const {version, ...input} = read(s.traceEdit, body);
    return resource(await this.traces.save(id, await this.actor(req), input, { id: traceId, version }));
  }

  @Post(':traceId/publish')
  @HttpCode(200)
  @operation('Publish the reviewed trace version', 'bearer', s.tracePublish)
  async publish(@Req() req: Request, @Param('id') id: string, @Param('traceId') traceId: string, @Body() body: unknown) {
    return resource(await this.traces.publish(id, await this.actor(req), traceId, read(s.tracePublish, body).version));
  }

  @Delete(':traceId')
  @HttpCode(204)
  @operation('Remove or unpublish a trace', 'bearer', undefined, 204)
  async remove(@Req() req: Request, @Param('id') id: string, @Param('traceId') traceId: string) {
    await this.traces.remove(id, await this.actor(req), traceId);
  }
}
