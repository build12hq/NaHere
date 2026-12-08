import { Body, Controller, Get, HttpCode, Injectable, OnModuleInit, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import { hash, verify, argon2id } from 'argon2';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import * as schemas from '../generated/contracts/schemas.js';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma, type User } from '../generated/prisma/client.js';
import { ProductConfig } from './config.js';
import { conflict, fail, limitRate, notFound, operation, read, resource, type Input } from './http.js';

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const opaque = () => randomBytes(32).toString('base64url');
const lifetime = 7 * 86400_000;
const tokenShape = /^[A-Za-z0-9_-]{43}$/;
const safeUser = (user: User) => ({
  id: user.id, email: user.email, handle: user.handle, displayName: user.displayName, role: user.role,
});
const denied = () => fail(401, 'UNAUTHENTICATED', 'Authentication required.');

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly jwt = new JwtService();
  private fallbackHash = '';

  constructor(private readonly db: PrismaService, private readonly config: ProductConfig) {}

  async onModuleInit() {
    this.fallbackHash = await hash(opaque(), { type: argon2id });
  }

  async register(input: Input<typeof schemas.register>) {
    const { password, ...fields } = input;
    const passwordHash = await hash(password, { type: argon2id });
    try {
      return await this.db.$transaction(async tx => {
        const user = await tx.user.create({ data: { ...fields, passwordHash } });
        return this.issue(tx, user, randomUUID(), new Date(Date.now() + lifetime));
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        conflict('Email or handle is already registered.');
      }
      throw error;
    }
  }

  async login(input: Input<typeof schemas.login>) {
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    const ok = await verify(user?.passwordHash ?? this.fallbackHash, input.password);
    if (!user?.passwordHash || !ok) return fail(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    return this.db.$transaction(async tx => {
      await this.lockUser(tx, user.id);
      return this.issue(tx, user, randomUUID(), new Date(Date.now() + lifetime));
    });
  }

  private async lockUser(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
  }

  private async issue(tx: Prisma.TransactionClient, user: User, family: string, expiresAt: Date, rotatedFromId?: string) {
    const token = opaque();
    await tx.session.create({ data: { userId: user.id, family, expiresAt, rotatedFromId, tokenHash: digest(token) } });
    const accessToken = await this.jwt.signAsync({ sub: user.id, sid: family }, {
      secret: this.config.secret, algorithm: 'HS256', expiresIn: '15m', issuer: 'nahere', audience: 'nahere-web',
    });
    return { token, expiresAt, body: { user: safeUser(user), accessToken } };
  }

  async actor(req: Request, optional = false) {
    const auth = req.get('authorization');
    if (!auth && optional) return null;
    const match = /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(auth ?? '');
    if (!match || match[1].length > 2048) return denied();
    let claims: { sub: string; sid: string };
    try {
      claims = await this.jwt.verifyAsync(match[1], {
        secret: this.config.secret, algorithms: ['HS256'], issuer: 'nahere', audience: 'nahere-web',
      });
    } catch { return denied(); }
    const session = await this.db.session.findFirst({
      where: { userId: claims.sub, family: claims.sid, revokedAt: null, expiresAt: { gt: new Date() } },
      include: { user: true },
    });
    if (!session) return denied();
    return { user: session.user, family: claims.sid };
  }

  async refresh(token: string | undefined) {
    if (!token || !tokenShape.test(token)) return denied();
    const tokenHash = digest(token);
    const owner = await this.db.session.findUnique({ where: { tokenHash }, select: { userId: true } });
    if (!owner) return denied();
    const result = await this.db.$transaction(async tx => {
      await this.lockUser(tx, owner.userId);
      const current = await tx.session.findUnique({ where: { tokenHash }, include: { user: true, successor: true } });
      const now = new Date();
      if (!current || current.expiresAt <= now) return { kind: 'denied' } as const;
      if (current.revokedAt) {
        if (current.successor && !current.successor.revokedAt && +now - +current.revokedAt < 5000) {
          return { kind: 'concurrent' } as const;
        }
        await tx.session.updateMany({ where: { family: current.family, revokedAt: null }, data: { revokedAt: now } });
        return { kind: 'denied' } as const;
      }
      await tx.session.update({ where: { id: current.id }, data: { revokedAt: now } });
      return { kind: 'ok', result: await this.issue(tx, current.user, current.family, current.expiresAt, current.id) } as const;
    });
    if (result.kind === 'concurrent') return conflict('Refresh already rotated. Retry with the updated cookie.');
    if (result.kind === 'denied') return denied();
    return result.result;
  }

  async revoke(req: Request, token: string | undefined, all: boolean) {
    const actor = all ? await this.actor(req) : null;
    const session = !all && token && tokenShape.test(token)
      ? await this.db.session.findUnique({ where: { tokenHash: digest(token) } }) : null;
    const userId = actor?.user.id ?? session?.userId;
    if (!userId) return;
    await this.db.$transaction(async tx => {
      await this.lockUser(tx, userId);
      await tx.session.updateMany({
        where: { userId, ...(all ? {} : { family: session?.family }), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }

  async update(user: User, input: Input<typeof schemas.profile>) {
    if (user.role === 'ADMIN' && input.role) return fail(403, 'FORBIDDEN', 'Operator roles are managed separately.');
    return safeUser(await this.db.user.update({ where: { id: user.id }, data: input }));
  }

  async lookup(handle: string) {
    const user = await this.db.user.findFirst({
      where: { handle, role: { in: ['USER', 'RIDER'] } }, select: { id: true, handle: true, displayName: true },
    });
    return user ?? notFound();
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly config: ProductConfig) {}

  private cookieOptions() {
    return { httpOnly: true, secure: this.config.production, sameSite: 'lax' as const, path: '/api/v1/auth' };
  }

  private cookie(req: Request) {
    if (req.get('origin') !== this.config.frontend || req.get('x-nahere-csrf') !== '1') {
      return fail(403, 'CSRF_REJECTED', 'Request origin or CSRF header rejected.');
    }
    return /(?:^|;\s*)nh_refresh=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.get('cookie') ?? '')?.[1];
  }

  private respond(res: Response, result: Awaited<ReturnType<AuthService['login']>>) {
    res.cookie('nh_refresh', result.token, { ...this.cookieOptions(), expires: result.expiresAt });
    return resource(result.body);
  }

  @Post('register')
  @operation('Register a user or rider', 'public', schemas.register, 201)
  async register(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    limitRate(req, 'register', 6);
    this.cookie(req);
    return this.respond(res, await this.auth.register(read(schemas.register, body)));
  }

  @Post('login')
  @HttpCode(200)
  @operation('Sign in', 'public', schemas.login)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    limitRate(req, 'login', 20);
    this.cookie(req);
    const input = read(schemas.login, body);
    limitRate(req, 'login-identity', 8, digest(input.email));
    return this.respond(res, await this.auth.login(input));
  }

  @Post('refresh')
  @HttpCode(200)
  @operation('Rotate refresh token', 'cookie')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    limitRate(req, 'refresh', 30);
    return this.respond(res, await this.auth.refresh(this.cookie(req)));
  }

  @Post('logout')
  @HttpCode(204)
  @operation('Revoke current session', 'cookie', undefined, 204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.revoke(req, this.cookie(req), false);
    res.clearCookie('nh_refresh', this.cookieOptions());
  }

  @Post('logout-all')
  @HttpCode(204)
  @operation('Revoke all sessions', 'bearer', undefined, 204)
  async logoutAll(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.revoke(req, this.cookie(req), true);
    res.clearCookie('nh_refresh', this.cookieOptions());
  }
}

@Controller('users')
export class UsersController {
  constructor(private readonly auth: AuthService) {}

  @Get('me')
  @operation('Read current profile')
  async me(@Req() req: Request) { return resource(safeUser((await this.auth.actor(req))!.user)); }

  @Patch('me')
  @operation('Update current profile', 'bearer', schemas.profile)
  async update(@Req() req: Request, @Body() body: unknown) {
    return resource(await this.auth.update((await this.auth.actor(req))!.user, read(schemas.profile, body)));
  }

  @Get('lookup')
  @operation('Find a recipient by exact handle')
  async lookup(@Req() req: Request, @Query() query: unknown) {
    const actor = (await this.auth.actor(req))!;
    limitRate(req, 'handle-lookup', 30, actor.user.id);
    return resource(await this.auth.lookup(read(z.strictObject({ handle: schemas.handle }), query).handle));
  }
}
