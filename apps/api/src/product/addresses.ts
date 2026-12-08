import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { Coordinate } from '@repo/contracts';
import * as s from '../generated/contracts/schemas.js';
import { randomBytes } from 'node:crypto';
import { Prisma, type Address } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PostcodeService } from './postcodes.js';
import { AuthService, digest } from './auth.js';
import { conflict, fail, notFound, operation, page, read, resource, type Input } from './http.js';

export type Tx = Prisma.TransactionClient;
export const activeGrant = () => ({
  revokedAt: null, OR: [{expiresAt: null}, { expiresAt: { gt: new Date() } }],
});
export const uuid = (value: string) => s.uuid.safeParse(value).success ? value : notFound();
export const coordinate = ({latitude, longitude}: Coordinate) => ({ latitude, longitude });
const children = {
  entrances: { orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }] },
  landmarks: { orderBy: [{ position: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.AddressInclude;
type Expanded = Prisma.AddressGetPayload<{ include: typeof children }>;

export function projectAddress(address: Expanded, owner = false, guest = false) {
  return {
    ...(!guest && { id: address.id }), code: address.code, label: address.label,
    building: coordinate(address), addressText: address.addressText, accessNotes: address.accessNotes,
    postalCode: address.postalCode, postalSource: address.postalSource, datasetVersion: address.datasetVersion,
    verifiedAt: address.verifiedAt,
    ...(owner && { visibility: address.visibility, version: address.version }),
    canEdit: owner,
    entrances: address.entrances.map(({ id, label, latitude, longitude, notes, accuracy, isPrimary }) =>
      ({ id, label, latitude, longitude, notes, accuracy, isPrimary })),
    landmarks: address.landmarks.map(({ id, label, notes, latitude, longitude, position }) => ({
      ...(!guest && { id }), label, notes, coordinate: latitude === null || longitude === null ? null : { latitude, longitude }, position,
    })),
  };
}

@Injectable()
export class AddressAccessService {
  constructor(private readonly db: PrismaService) {}

  async assertCanView(id: string, userId: string) {
    const address = await this.db.address.findFirst({
      where: {
        id: uuid(id), status: 'ACTIVE',
        OR: [{ ownerId: userId }, { grants: { some: { recipientId: userId, ...activeGrant() } } }, { visibility: 'PUBLIC' }],
      },
      include: children,
    });
    return address ?? notFound();
  }

  async assertCanEdit(id: string, userId: string, tx: Tx = this.db) {
    const address = await tx.address.findFirst({ where: { id: uuid(id), ownerId: userId, status: 'ACTIVE' } });
    return address ?? notFound();
  }

  async withOwner<T>(id: string, userId: string, update: (tx: Tx, address: Address) => Promise<T>) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Address" WHERE id = ${uuid(id)}::uuid AND "ownerId" = ${userId}::uuid FOR UPDATE`;
      return update(tx, await this.assertCanEdit(id, userId, tx));
    });
  }

  async byCode(code: string) {
    if (!/^NH-[A-F0-9]{16}$/.test(code)) return notFound();
    return (await this.db.address.findFirst({
      where: { code, visibility: 'PUBLIC', status: 'ACTIVE' }, include: children,
    })) ?? notFound();
  }

  async byToken(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return notFound();
    const grant = await this.db.shareGrant.findFirst({
      where: { tokenHash: digest(token), ...activeGrant(), address: { status: 'ACTIVE' } },
      include: { address: { include: children } },
    });
    return grant?.address ?? notFound();
  }
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sortJson(v)]));
  }
  return value;
}
export function idempotencyKey(request: Request) {
  const key = request.get('Idempotency-Key');
  if (key !== undefined && !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    fail(400, 'VALIDATION_ERROR', 'Invalid idempotency key.');
  }
  return key;
}
export async function idempotent<T extends { id: string }>(
  tx: Tx, actorId: string, scope: string, key: string | undefined, body: unknown,
  lookup: (id: string) => Promise<T>, create: () => Promise<T>,
) {
  if (!key) return create();
  const identity = { actorId, scope, key };
  const requestHash = digest(JSON.stringify(sortJson(body)));
  const record = await tx.idempotencyRecord.findUnique({ where: { actorId_scope_key: identity } });
  if (record) {
    if (record.requestHash !== requestHash) conflict('Idempotency key already used for a different request.');
    return lookup(record.resourceId);
  }
  const row = await create();
  await tx.idempotencyRecord.create({ data: { ...identity, requestHash, resourceId: row.id } });
  return row;
}

function landmarkFields({ coordinate: point, ...fields }: Input<ReturnType<typeof s.landmark.partial>>) {
  return { ...fields, ...(point === undefined ? {} : { latitude: point?.latitude ?? null, longitude: point?.longitude ?? null }) };
}
function addressFields(input: Omit<Input<typeof s.createAddress>, 'primaryEntrance' | 'landmarks'> | Omit<Input<typeof s.editAddress>, 'version'>) {
  const { building, postalCode, confirmPostalLookup: _confirmPostalLookup, ...fields } = input;
  return {
    ...fields, ...building,
    ...(postalCode === undefined ? {} : {
      postalCode: postalCode || null, postalSource: postalCode ? 'USER_ENTERED' : null,
      datasetVersion: null, verifiedAt: null,
    }),
  };
}

@Injectable()
export class AddressesService {
  constructor(private readonly db: PrismaService, private readonly access: AddressAccessService, private readonly postcodes: PostcodeService) {}

  private async verifiedPostal(input: { postalCode?: string | null; confirmPostalLookup?: boolean }) {
    if (!input.confirmPostalLookup || !input.postalCode) return {};
    const result = (await this.postcodes.postcode(input.postalCode)).result;
    return result ? { postalSource: result.source, datasetVersion: result.datasetVersion, verifiedAt: new Date(result.verifiedAt) } : {};
  }

  async create(ownerId: string, input: Input<typeof s.createAddress>, key: string | undefined) {
    const { primaryEntrance, landmarks, ...fields } = input;
    const postal = await this.verifiedPostal(fields);
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.db.$transaction(async tx => {
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${ownerId}::uuid FOR UPDATE`;
          return idempotent(tx, ownerId, 'address', key, input,
            async id => (await tx.address.findFirst({ where: { id, ownerId, status: 'ACTIVE' }, include: children })) ?? notFound(),
            () => tx.address.create({
              data: {
                ...addressFields(fields), ...postal,
                label: fields.label, addressText: fields.addressText, ...fields.building,
                ownerId, code: 'NH-' + randomBytes(8).toString('hex').toUpperCase(),
                entrances: { create: { ...primaryEntrance, isPrimary: true } },
                landmarks: { create: landmarks?.map(item => ({ ...landmarkFields(item), label: item.label })) ?? [] },
              },
              include: children,
            }));
        });
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      }
    }
    return fail(503, 'CODE_ALLOCATION_FAILED', 'Could not allocate an address code. Please retry.');
  }

  async list(ownerId: string, { cursor, limit = 20 }: Input<typeof s.paging>) {
    return page((await this.db.address.findMany({
      where: { ownerId, status: 'ACTIVE', ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' }, take: limit + 1, include: children,
    })).map(row => ({ ...projectAddress(row, true), id: row.id })), limit);
  }

  async update(id: string, ownerId: string, {version, ...fields}: Input<typeof s.editAddress>) {
    await this.access.assertCanEdit(id, ownerId);
    const postal = await this.verifiedPostal(fields);
    return this.access.withOwner(id, ownerId, (tx, address) => {
      if (version !== address.version) conflict('Address changed. Reload before editing.');
      return tx.address.update({
        where: { id }, data: { ...addressFields(fields), ...postal, version: { increment: 1 } }, include: children,
      });
    });
  }

  archive(id: string, ownerId: string) {
    return this.access.withOwner(id, ownerId, async tx => {
      await tx.address.update({ where: { id }, data: { status: 'ARCHIVED', version: { increment: 1 } } });
      await tx.auditEvent.create({ data: { addressId: id, actorId: ownerId, action: 'ADDRESS_ARCHIVED' } });
    });
  }

  private async bump(tx: Tx, id: string) {
    await tx.address.update({ where: { id }, data: { version: { increment: 1 } } });
  }

  entrance<T>(id: string, ownerId: string, callback: (tx: Tx) => Promise<T>) {
    return this.access.withOwner(id, ownerId, async tx => {
      const result = await callback(tx);
      await this.bump(tx, id);
      return result;
    });
  }

  async removeEntrance(tx: Tx, id: string, entranceId: string) {
    const selected = await tx.entrance.findUnique({ where: { addressId_id: { addressId: id, id: uuid(entranceId) } } });
    if (!selected) return notFound();
    const replacement = selected.isPrimary ? await tx.entrance.findFirst({
      where: { addressId: id, id: { not: selected.id } }, orderBy: { id: 'asc' },
    }) : null;
    if (selected.isPrimary && !replacement) conflict('An active address requires at least one entrance.');
    await tx.media.updateMany({ where: { addressId: id, entranceId: selected.id, deletedAt: null }, data: { deletedAt: new Date() } });
    await tx.entrance.delete({ where: { id: selected.id } });
    if (replacement) await tx.entrance.update({ where: { id: replacement.id }, data: { isPrimary: true } });
  }

  async primary(tx: Tx, id: string, entranceId: string) {
    if (!(await tx.entrance.findUnique({ where: { addressId_id: { addressId: id, id: uuid(entranceId) } } }))) {
      return notFound();
    }
    await tx.entrance.updateMany({ where: { addressId: id, isPrimary: true }, data: { isPrimary: false } });
    return tx.entrance.update({ where: { id: entranceId }, data: { isPrimary: true } });
  }
}

@Controller('addresses')
export class AddressesController {
  constructor(private readonly auth: AuthService, private readonly access: AddressAccessService, private readonly service: AddressesService) {}
  private async owner(req: Request) { return (await this.auth.actor(req))!.user.id; }

  @Post()
  @operation('Create an address and separate primary entrance atomically', 'bearer', s.createAddress, 201)
  async create(@Req() req: Request, @Body() body: unknown) {
    return resource(projectAddress(await this.service.create(await this.owner(req), read(s.createAddress, body), idempotencyKey(req)), true));
  }

  @Get()
  @operation('List owned active addresses')
  async list(@Req() req: Request, @Query() query: unknown) {
    return this.service.list(await this.owner(req), read(s.paging, query));
  }

  @Get(':id')
  @operation('Read an address with account access')
  async detail(@Req() req: Request, @Param('id') id: string) {
    const userId = await this.owner(req);
    const address = await this.access.assertCanView(id, userId);
    return resource(projectAddress(address, userId === address.ownerId));
  }

  @Patch(':id')
  @operation('Edit an address using its current version', 'bearer', s.editAddress)
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return resource(projectAddress(await this.service.update(id, await this.owner(req), read(s.editAddress, body)), true));
  }

  @Delete(':id')
  @HttpCode(204)
  @operation('Archive address', 'bearer', undefined, 204)
  async archive(@Req() req: Request, @Param('id') id: string) { await this.service.archive(id, await this.owner(req)); }

  @Post(':id/entrances')
  @operation('Add a secondary entrance', 'bearer', s.entrance, 201)
  async addEntrance(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    return resource(await this.service.entrance(id, await this.owner(req), tx =>
      tx.entrance.create({ data: { addressId: id, ...read(s.entrance, body) } })));
  }

  @Patch(':id/entrances/:child')
  @operation('Edit an entrance', 'bearer', s.entrance.partial())
  async editEntrance(@Req() req: Request, @Param('id') id: string, @Param('child') child: string, @Body() body: unknown) {
    return resource(await this.service.entrance(id, await this.owner(req), async tx => {
      const where = { addressId_id: { addressId: id, id: uuid(child) } };
      if (!(await tx.entrance.findUnique({ where }))) return notFound();
      return tx.entrance.update({ where, data: read(s.entrance.partial(), body) });
    }));
  }

  @Delete(':id/entrances/:child')
  @HttpCode(204)
  @operation('Remove an entrance', 'bearer', undefined, 204)
  async removeEntrance(@Req() req: Request, @Param('id') id: string, @Param('child') child: string) {
    await this.service.entrance(id, await this.owner(req), tx => this.service.removeEntrance(tx, id, child));
  }

  @Post(':id/entrances/:child/primary')
  @HttpCode(200)
  @operation('Switch the primary entrance')
  async primary(@Req() req: Request, @Param('id') id: string, @Param('child') child: string) {
    return resource(await this.service.entrance(id, await this.owner(req), tx => this.service.primary(tx, id, child)));
  }

  @Post(':id/landmarks')
  @operation('Add an ordered landmark', 'bearer', s.landmark, 201)
  async addLandmark(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const input = read(s.landmark, body);
    return resource(await this.service.entrance(id, await this.owner(req), tx =>
      tx.landmark.create({ data: { addressId: id, ...landmarkFields(input), label: input.label } })));
  }

  @Patch(':id/landmarks/:child')
  @operation('Edit or reorder a landmark', 'bearer', s.landmark.partial())
  async editLandmark(@Req() req: Request, @Param('id') id: string, @Param('child') child: string, @Body() body: unknown) {
    return resource(await this.service.entrance(id, await this.owner(req), async tx => {
      const where = { id: uuid(child), addressId: id };
      if (!(await tx.landmark.findUnique({ where }))) return notFound();
      return tx.landmark.update({ where, data: landmarkFields(read(s.landmark.partial(), body)) });
    }));
  }

  @Delete(':id/landmarks/:child')
  @HttpCode(204)
  @operation('Remove a landmark', 'bearer', undefined, 204)
  async removeLandmark(@Req() req: Request, @Param('id') id: string, @Param('child') child: string) {
    await this.service.entrance(id, await this.owner(req), async tx => {
      await tx.media.updateMany({ where: { addressId: id, landmarkId: uuid(child), deletedAt: null }, data: { deletedAt: new Date() } });
      if (!(await tx.landmark.deleteMany({ where: { addressId: id, id: uuid(child) } })).count) notFound();
    });
  }
}
