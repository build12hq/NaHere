import { afterEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { coordinate, createAddress, trace } from '../generated/contracts/schemas.js';
import { cleanImage } from './media.js';
import { distanceMeters, validateTrace } from './spatial.js';
import { ProvidersService } from './providers.js';
import type { ProductConfig } from './config.js';

const pin = { latitude: 6.5244, longitude: 3.3792 };
const gate = { latitude: 6.5254, longitude: 3.3792 };

afterEach(() => vi.unstubAllGlobals());

describe('Location and media validation', () => {
  it('rejects nonfinite and out-of-range coordinates and validates Nigeria postcode format', () => {
    expect(coordinate.safeParse({ ...pin, latitude: NaN }).success).toBe(false);
    expect(coordinate.safeParse({ ...pin, longitude: -181 }).success).toBe(false);
    const address = { building: pin, primaryEntrance: { ...gate, label: 'Gate' }, label: 'Home', addressText: 'Synthetic' };
    expect(createAddress.safeParse({ ...address, postalCode: '000001' }).success).toBe(true);
    expect(createAddress.safeParse({ ...address, postalCode: '12' }).success).toBe(false);
    expect(distanceMeters(pin, gate)).toBeCloseTo(111.195, 1);
  });

  it('rejects impossible speed and nonmonotonic time without dropping low-accuracy points', () => {
    const first = { ...pin, accuracy: 70, timestamp: '2025-01-01T00:00:00.000Z' };
    const last = { ...gate, accuracy: 80, timestamp: '2025-01-01T00:00:30.000Z' };
    expect(() => validateTrace([first, last])).not.toThrow();
    expect(() => validateTrace([last, first])).toThrow();
    expect(() => validateTrace([first, { ...last, latitude: 30 }])).toThrow();
    expect(trace.safeParse({entranceId: 'no', mode: 'WALK', points: [first, last]}).success).toBe(false);
  });

  it('rejects disguised images and emits WebP without EXIF', async () => {
    const png = await sharp({create: { width: 5, height: 5, channels: 3, background: '#aa8822' }}).png().toBuffer();
    await expect(cleanImage(png, 'image/jpeg')).rejects.toThrow();
    await expect(cleanImage(Buffer.from('fake image'), 'image/png')).rejects.toThrow();
    const encoded = await cleanImage(png, 'image/png');
    expect(await sharp(encoded).metadata()).toMatchObject({ format: 'webp', width: 5, height: 5 });
    expect((await sharp(encoded).metadata()).exif).toBeUndefined();
  });
});

describe('Provider contract', () => {
  const config = { twoWheeler: true, get: (key: string) => key === 'GOOGLE_MAPS_SERVER_KEY' ? 'mock-only-key' : undefined } as ProductConfig;

  it('passes through selected coordinates and two-wheeler mode', async () => {
    const provider = new ProvidersService(config);
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      routes: [{ distanceMeters: 200, duration: '40s', polyline: { encodedPolyline: 'sample' } }],
    }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await provider.route(pin, gate, 'TWO_WHEELER')).toMatchObject({status: 'ROUTED', segment: { durationSeconds: 40 }});
    const [, options] = fetchMock.mock.calls[0] as [string, {body: string}];
    expect(JSON.parse(options.body)).toMatchObject({destination: {location: {latLng: gate}}, travelMode: 'TWO_WHEELER'});
  });

  it('normalizes missing routes and performs only one transient retry', async () => {
    const provider = new ProvidersService(config);
    const fetchMock = vi.fn().mockRejectedValue(new Error('connection failed'));
    vi.stubGlobal('fetch', fetchMock);
    expect(await provider.route(pin, gate, 'WALK')).toEqual({status: 'PROVIDER_UNAVAILABLE', segment: null});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValueOnce(Response.json({}));
    expect(await provider.route(pin, gate, 'WALK')).toEqual({status: 'NO_ROUTE', segment: null});
  });
});
