import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import * as s from '../generated/contracts/schemas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.js';
import { AddressAccessService, uuid } from './addresses.js';
import { ProductConfig } from './config.js';
import { fail, limitRate, notFound, operation, read, resource, type Input } from './http.js';

const ttl = 120;
const abort = () => AbortSignal.timeout(8000);
const formats: Record<string, string> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
const unavailable = () => fail(503, 'MEDIA_UNAVAILABLE', 'Photo storage is unavailable. Continue without a photo.');

export async function cleanImage(input: Uint8Array, contentType: string) {
  const image = sharp(input, { limitInputPixels: 16_000_000, failOn: 'warning' });
  const metadata = await image.metadata();
  if (metadata.format !== formats[contentType] || (metadata.pages ?? 1) !== 1) throw new Error('Invalid image type');
  return image.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp().toBuffer();
}

@Injectable()
export class MediaService {
  private readonly client?: S3Client;
  private readonly bucket?: string;
  constructor(private readonly db: PrismaService, private readonly access: AddressAccessService, config: ProductConfig) {
    if (config.r2) {
      const { endpoint, bucket, ...credentials } = config.r2;
      this.bucket = bucket;
      this.client = new S3Client({
        region: 'auto', endpoint, credentials, maxAttempts: 1,
        requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
      });
    }
  }

  private storage() {
    if (!this.client || !this.bucket) return unavailable();
    return { client: this.client, Bucket: this.bucket };
  }

  async start(id: string, userId: string, content: Input<typeof s.upload>) {
    await this.access.assertCanEdit(id, userId);
    const { client, Bucket } = this.storage();
    const mediaId = randomUUID();
    const stagingKey = 'staging/' + mediaId;
    const objectKey = 'photos/' + randomUUID();
    const expiresAt = new Date(Date.now() + ttl * 1000);
    const headers = { 'Content-Type': content.contentType };
    const url = await getSignedUrl(client, new PutObjectCommand({
      Bucket, Key: stagingKey, ContentLength: content.bytes, ContentType: content.contentType,
    }), { expiresIn: ttl, signableHeaders: new Set(['content-type', 'content-length']) });
    await this.access.withOwner(id, userId, async tx => {
      const valid = content.entranceId
        ? await tx.entrance.count({ where: { id: content.entranceId, addressId: id } })
        : await tx.landmark.count({ where: { id: content.landmarkId, addressId: id } });
      if (!valid) return notFound();
      await tx.media.create({ data: { id: mediaId, addressId: id, stagingKey, objectKey, expiresAt, ...content } });
    });
    return { id: mediaId, uploadUrl: url, method: 'PUT', headers, expiresAt };
  }

  async complete(id: string, userId: string, mediaId: string) {
    const { client, Bucket } = this.storage();
    await this.access.assertCanEdit(id, userId);
    const media = await this.db.media.findUnique({ where: { id: uuid(mediaId), addressId: id, deletedAt: null } });
    if (!media) return notFound();
    if (media.readyAt) return { id: media.id, status: 'READY' };
    if (+media.expiresAt + 60_000 < Date.now()) return fail(409, 'UPLOAD_EXPIRED', 'Start a new photo upload.');
    const uploaded = await client.send(new GetObjectCommand({
      Bucket, Key: media.stagingKey, Range: `bytes=0-${media.bytes - 1}`,
    }), { abortSignal: abort() }).catch(() => null);
    if (!uploaded?.Body) return fail(409, 'UPLOAD_NOT_FOUND', 'Finish uploading before confirming.');
    if (uploaded.ContentLength !== media.bytes || uploaded.ContentType !== media.contentType ||
        uploaded.ContentRange !== `bytes 0-${media.bytes - 1}/${media.bytes}`) {
      (uploaded.Body as NodeJS.ReadableStream & {destroy?: () => void}).destroy?.();
      return fail(400, 'INVALID_IMAGE', 'Uploaded file has an unexpected size or content type.');
    }
    const input = await uploaded.Body.transformToByteArray();
    const image = await cleanImage(input, media.contentType).catch(() => null);
    if (input.length !== media.bytes || !image) return fail(400, 'INVALID_IMAGE', 'Select a supported single-frame image.');
    return this.access.withOwner(id, userId, async tx => {
      const current = await tx.media.findUnique({ where: { id: media.id, deletedAt: null } });
      if (!current) return notFound();
      if (!current.readyAt) {
        await client.send(new PutObjectCommand({
          Bucket, Key: media.objectKey, ContentType: 'image/webp', Body: image, CacheControl: 'private, no-store',
        }), { abortSignal: AbortSignal.timeout(3000) }).catch(unavailable);
        await tx.media.update({ where: { id: media.id }, data: { readyAt: new Date() } });
      }
      return { id: media.id, status: 'READY' };
    });
  }

  async list(addressId: string) {
    if (!this.client) return [];
    const { client, Bucket } = this.storage();
    const rows = await this.db.media.findMany({
      where: { addressId, readyAt: { not: null }, deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 100,
    });
    return Promise.all(rows.map(async row => ({
      id: row.id, entranceId: row.entranceId, landmarkId: row.landmarkId, expiresInSeconds: ttl,
      url: await getSignedUrl(client, new GetObjectCommand({ Bucket, Key: row.objectKey }), { expiresIn: ttl }),
    })));
  }

  remove(id: string, userId: string, mediaId: string) {
    return this.access.withOwner(id, userId, async tx => {
      if (!(await tx.media.updateMany({ where: { id: uuid(mediaId), addressId: id }, data: { deletedAt: new Date() } })).count) notFound();
    });
  }

  async cleanup() {
    const { client, Bucket } = this.storage();
    const cutoff = new Date(Date.now() - 3600_000);
    const rows = await this.db.media.findMany({
      where: { expiresAt: { lt: cutoff }, OR: [
        { deletedAt: { not: null } }, { readyAt: null }, { address: { status: 'ARCHIVED' } },
      ]},
      take: 100, orderBy: { id: 'asc' },
    });
    for (const row of rows) {
      for (const Key of [row.stagingKey, row.objectKey]) {
        await client.send(new DeleteObjectCommand({ Bucket, Key }), { abortSignal: abort() });
      }
      await this.db.media.delete({ where: { id: row.id } });
    }
    return { removed: rows.length };
  }
}

@Controller()
export class MediaController {
  constructor(private readonly auth: AuthService, private readonly access: AddressAccessService, private readonly media: MediaService) {}
  private async actor(req: Request) { return (await this.auth.actor(req))!.user.id; }

  @Post('addresses/:id/media/uploads')
  @operation('Create a short-lived private photo upload URL', 'bearer', s.upload, 201)
  async start(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const actor = await this.actor(req);
    limitRate(req, 'media-write', 10, actor);
    return resource(await this.media.start(id, actor, read(s.upload, body)));
  }

  @Post('addresses/:id/media/:mediaId/complete')
  @HttpCode(200)
  @operation('Verify uploaded image and strip metadata')
  async complete(@Req() req: Request, @Param('id') id: string, @Param('mediaId') mediaId: string) {
    const actor = await this.actor(req);
    limitRate(req, 'media-write', 10, actor);
    return resource(await this.media.complete(id, actor, mediaId));
  }

  @Delete('addresses/:id/media/:mediaId')
  @HttpCode(204)
  @operation('Remove a photo from address views', 'bearer', undefined, 204)
  async remove(@Req() req: Request, @Param('id') id: string, @Param('mediaId') mediaId: string) {
    await this.media.remove(id, await this.actor(req), mediaId);
  }

  @Get('addresses/:id/media')
  @operation('Mint short-lived photo URLs for account access')
  async list(@Req() req: Request, @Param('id') id: string) {
    await this.access.assertCanView(id, await this.actor(req));
    return resource(await this.media.list(id));
  }

  @Get('public/shares/:token/media')
  @operation('Mint photo URLs for a valid guest grant', 'public')
  async guest(@Param('token') token: string) {
    return resource(await this.media.list((await this.access.byToken(token)).id));
  }

  @Get('public/addresses/:code/media')
  @operation('Mint photo URLs for a public code', 'public')
  async publicCode(@Param('code') code: string) {
    return resource(await this.media.list((await this.access.byCode(code)).id));
  }
}
