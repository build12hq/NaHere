import { Injectable } from '@nestjs/common';
import type { Coordinate, TracePoint } from '@repo/contracts';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Tx } from './addresses.js';
import { fail } from './http.js';

export function distanceMeters(a: Coordinate, b: Coordinate) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const haversine = Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return 6371008.8 * 2 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function validateTrace(points: TracePoint[]) {
  if (points.length < 2 || points.length > 2000) fail(400, 'INVALID_TRACE', 'Record between 2 and 2,000 points.');
  if (+new Date(points.at(-1)!.timestamp) > Date.now() + 60_000) {
    fail(400, 'INVALID_TRACE', 'Trace timestamps cannot be in the future.');
  }
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1];
    const current = points[index];
    const seconds = (Date.parse(current.timestamp) - Date.parse(previous.timestamp)) / 1000;
    const separation = distanceMeters(previous, current);
    if (seconds <= 0 || separation > 80 * seconds + Math.min(previous.accuracy + current.accuracy, 60)) {
      fail(400, 'INVALID_TRACE', 'Trace points must be chronological and contain no implausible jumps.');
    }
  }
}

@Injectable()
export class SpatialRepository {
  constructor(private readonly db: PrismaService) {}

  async nearby(origin: Coordinate, radius: number, actorId: string) {
    if (!Number.isFinite(radius) || radius < 0 || radius > 10000) {
      fail(400, 'VALIDATION_ERROR', 'Radius must be between zero and 10,000 meters.');
    }
    return this.db.$queryRaw<{id: string; distance: number}[]>`
      WITH anchor AS (SELECT ST_SetSRID(ST_MakePoint(${origin.longitude}, ${origin.latitude}),4326)::geography as point)
      SELECT a.id, ST_Distance(a.geography, anchor.point) AS distance FROM "Address" a CROSS JOIN anchor
      WHERE a.status = 'ACTIVE' AND ST_DWithin(a.geography, anchor.point, ${radius})
        AND (a.visibility = 'PUBLIC' OR a."ownerId" = ${actorId}::uuid OR EXISTS (
          SELECT 1 FROM "ShareGrant" g WHERE g."addressId" = a.id AND g."recipientId" = ${actorId}::uuid
            AND g."revokedAt" IS NULL AND (g."expiresAt" IS NULL OR g."expiresAt" > ${new Date()})
        ))
      ORDER BY distance, a.id LIMIT 100`;
  }

  async writeTrace(tx: Tx, id: string, points: TracePoint[]) {
    const wkt = 'LINESTRING(' + points.map(p => `${p.longitude} ${p.latitude}`).join(',') + ')';
    await tx.$executeRaw`
      UPDATE "RouteTrace" SET line = ST_GeogFromText(${'SRID=4326;' + wkt}),
        "lengthMeters" = ST_Length(ST_GeogFromText(${'SRID=4326;' + wkt}))
      WHERE id = ${id}::uuid`;
  }
}
