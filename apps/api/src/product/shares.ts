import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import * as s from '../generated/contracts/schemas.js';
import { createHmac, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ShareGrant } from '../generated/prisma/client.js';
import { AuthService, digest } from './auth.js';
import { ProductConfig } from './config.js';
import { activeGrant, AddressAccessService, idempotencyKey, idempotent, projectAddress, uuid } from './addresses.js';
import { conflict, notFound, operation, page, read, resource, type Input } from './http.js';

const shareView = ({id, recipientId, expiresAt, revokedAt, createdAt}: ShareGrant) => ({
  id, kind: recipientId ? 'DIRECT' : 'LINK', recipientId, expiresAt, revokedAt, createdAt,
});
const expires = (hours?: number) => hours ? new Date(Date.now() + hours * 3600_000) : null;

@Injectable()
export class SharesService {
  constructor(private readonly db: PrismaService, private readonly access: AddressAccessService, private readonly config: ProductConfig) {}

  private token(id: string) {
    return createHmac('sha256', this.config.get('GUEST_LINK_SECRET') ?? this.config.secret)
      .update('nahere-guest-link:' + id).digest('base64url');
  }

  async link(id: string, actorId: string, input: Input<typeof s.createLink>, key?: string) {
    const grant = await this.access.withOwner(id, actorId, tx =>
      idempotent(tx, actorId, 'link:' + id, key, input,
        async grantId => (await tx.shareGrant.findFirst({ where: { id: grantId, ...activeGrant() } })) ?? notFound(),
        () => {
          const grantId = randomUUID();
          return tx.shareGrant.create({
            data: { id: grantId, addressId: id, tokenHash: digest(this.token(grantId)), expiresAt: expires(input.expiresInHours) },
          });
        }));
    const token = this.token(grant.id);
    if (digest(token) !== grant.tokenHash) conflict('The link signing key changed. Create a new link.');
    const url = this.config.publicWeb + '/s/' + token;
    return { ...shareView(grant), url, qrPayload: url };
  }

  async direct(id: string, actorId: string, input: Input<typeof s.directShare>, key?: string) {
    const grant = await this.access.withOwner(id, actorId, tx => idempotent(tx, actorId, 'direct:' + id, key, input,
      async grantId => (await tx.shareGrant.findFirst({ where: { id: grantId, ...activeGrant() } })) ?? notFound(),
      async () => {
        const recipient = await tx.user.findFirst({ where: { handle: input.recipientHandle, role: { in: ['USER','RIDER'] } } });
        if (!recipient) return notFound();
        if (recipient.id === actorId) return conflict('This address already belongs to you.');
        const where = { addressId: id, recipientId: recipient.id };
        const existing = await tx.shareGrant.findFirst({ where: { ...where, ...activeGrant() } });
        if (existing) return existing;
        await tx.shareGrant.updateMany({ where: { ...where, revokedAt: null }, data: { revokedAt: new Date() } });
        return tx.shareGrant.create({ data: { ...where, expiresAt: expires(input.expiresInHours) } });
      }));
    return shareView(grant);
  }

  async list(id: string, userId: string, { cursor, limit = 20 }: Input<typeof s.paging>) {
    await this.access.assertCanEdit(id, userId);
    return page((await this.db.shareGrant.findMany({
      where: { addressId: id, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' }, take: limit + 1,
    })).map(shareView), limit);
  }

  async received(userId: string, { cursor, limit = 20 }: Input<typeof s.paging>) {
    return page((await this.db.shareGrant.findMany({
      where: { recipientId: userId, ...activeGrant(), address: { status: 'ACTIVE' }, ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' }, take: limit + 1,
      include: { address: { select: { id: true, code: true, label: true } } },
    })).map(row => ({ id: row.id, expiresAt: row.expiresAt, address: row.address })), limit);
  }

  revoke(id: string, userId: string, shareId: string) {
    return this.access.withOwner(id, userId, async tx => {
      const result = await tx.shareGrant.updateMany({
        where: { id: uuid(shareId), addressId: id }, data: { revokedAt: new Date() },
      });
      if (!result.count) return notFound();
      await tx.auditEvent.create({ data: { addressId: id, actorId: userId, action: 'SHARE_REVOKED' } });
    });
  }
}

@Controller()
export class SharesController {
  constructor(private readonly auth: AuthService, private readonly access: AddressAccessService, private readonly service: SharesService) {}
  private async actor(req: Request) { return (await this.auth.actor(req))!.user.id; }

  @Post('addresses/:id/shares/links')
  @operation('Create an expiring guest link and QR payload', 'bearer', s.createLink, 201)
  async link(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return resource(await this.service.link(id, await this.actor(req), read(s.createLink, body), idempotencyKey(req)));
  }

  @Post('addresses/:id/shares/direct')
  @operation('Share with an exact account handle', 'bearer', s.directShare, 201)
  async direct(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return resource(await this.service.direct(id, await this.actor(req), read(s.directShare, body), idempotencyKey(req)));
  }

  @Get('addresses/:id/shares')
  @operation('List issued grants')
  async list(@Req() req: Request, @Param('id') id: string, @Query() query: unknown) {
    return this.service.list(id, await this.actor(req), read(s.paging, query));
  }

  @Delete('addresses/:id/shares/:shareId')
  @HttpCode(204)
  @operation('Revoke a grant', 'bearer', undefined, 204)
  async revoke(@Req() req: Request, @Param('id') id: string, @Param('shareId') shareId: string) {
    await this.service.revoke(id, await this.actor(req), shareId);
  }

  @Get('shares/received')
  @operation('List active direct grants in the recipient inbox')
  async received(@Req() req: Request, @Query() query: unknown) {
    return this.service.received(await this.actor(req), read(s.paging, query));
  }

  @Get('public/shares/:token')
  @operation('Read a guest link without signing in', 'public')
  async guest(@Param('token') token: string) {
    return resource(projectAddress(await this.access.byToken(token), false, true));
  }

  @Get('public/addresses/:code')
  @operation('Resolve an active public address code', 'public')
  async publicCode(@Param('code') code: string) {
    return resource(projectAddress(await this.access.byCode(code), false, true));
  }
}
