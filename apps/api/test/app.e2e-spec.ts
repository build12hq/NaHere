import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';
import { JwtService } from '@nestjs/jwt';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const origin = 'http://localhost:3000';
const secret = 'integration-test-synthetic-secret-only';
const base = 'http://127.0.0.1:4400/api/v1';
const building = { latitude: 6.5244, longitude: 3.3792 };
const gate = { latitude: 6.5248, longitude: 3.3795, label: 'Primary gate' };
const addressInput = { building, primaryEntrance: gate, label: 'Synthetic home', addressText: 'Fixture road', postalCode: '', accessNotes: 'Turn after the kiosk.' };
const suffix = randomUUID().slice(0, 8);
const password = 'synthetic-fixture-password';
let server: ChildProcess;
let db: pg.Client;
let owner: { id: string; access: string; cookie: string; email: string };
let rider: typeof owner;
let unrelated: typeof owner;
let address: { id: string; code: string; version: number; entrances: {id: string}[] };

async function http(path: string, options: {
  method?: string; input?: unknown; access?: string; cookie?: string; csrf?: boolean; headers?: Record<string, string>;
} = {}) {
  const { method = 'GET', input, access, cookie, csrf, headers = {} } = options;
  const response = await fetch(base + path, {
    method,
    headers: {
      ...headers,
      ...(input === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(access ? { Authorization: 'Bearer ' + access } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { Origin: origin, 'X-NaHere-CSRF': '1' } : {}),
    },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
  const body = response.status === 204 ? null : await response.json();
  return { status: response.status, body, headers: response.headers, cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
}

async function signup(name: string) {
  const email = name + suffix + '@example.invalid';
  const user = await http('/auth/register', { method: 'POST', csrf: true, input: { email, handle: name + suffix, displayName: name, password } });
  expect(user.status, JSON.stringify(user.body)).toBe(201);
  expect(user.headers.get('set-cookie')).toContain('HttpOnly');
  expect(user.body.data.user).not.toHaveProperty('passwordHash');
  return { id: user.body.data.user.id as string, access: user.body.data.accessToken as string, cookie: user.cookie, email };
}

async function login(email: string) {
  const response = await http('/auth/login', { method: 'POST', csrf: true, input: { email, password } });
  expect(response.status).toBe(200);
  return { access: response.body.data.accessToken as string, cookie: response.cookie };
}

beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a disposable migrated PostGIS database.');
  db = new pg.Client({connectionString: process.env.DATABASE_URL});
  await db.connect();
  let failed = false;
  server = spawn(process.execPath, ['dist/main.js'], {
    env: {...process.env, NODE_ENV: 'test', PORT: '4400', JWT_ACCESS_SECRET: secret, FRONTEND_URL: origin, PUBLIC_WEB_URL: origin,
      GOOGLE_MAPS_SERVER_KEY: '', POSTCODE_PROVIDER_URL: '', R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET: ''},
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  server.once('exit', () => { failed = true; });
  let ready = false;
  for (let attempt = 0; attempt < 70 && !failed; attempt++) {
    if (await fetch(base + '/health').then(r => r.ok).catch(() => false)) { ready = true; break; }
    await wait(125);
  }
  expect(ready).toBe(true);
  owner = await signup('owner');
  rider = await signup('rider');
  unrelated = await signup('unrelated');
}, 15000);

afterAll(async () => {
  server?.kill();
  await db?.end();
});

describe.sequential('NaHere HTTP and PostGIS', () => {
  it('preserves greeting, readiness, no-store and request IDs, and rejects foreign origins', async () => {
    expect(await (await fetch(base)).text()).toBe('Hello World!');
    const health = await http('/health');
    expect(health.body).toMatchObject({ status: 'ok', database: 'connected' });
    expect(health.headers.get('x-request-id')).toMatch(/^[a-f0-9-]{36}$/);
    expect(health.headers.get('cache-control')).toContain('no-store');
    expect((await http('/health', { headers: { Origin: 'https://unrelated.example.invalid' } })).status).toBe(403);
    const preflight = await http('/users/me', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } });
    expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);
  });

  it('enforces duplicate, password, login, role and CSRF rules', async () => {
    const baseInput = { email: owner.email.toUpperCase(), handle: 'owner' + suffix, displayName: 'Pilot', password };
    const send = (input: unknown) => http('/auth/register', { method: 'POST', csrf: true, input });
    expect((await send(baseInput)).status).toBe(409);
    expect((await send({ ...baseInput, role: 'ADMIN' })).status).toBe(400);
    expect((await send({ ...baseInput, password: 'too-short' })).status).toBe(400);
    expect((await http('/auth/login', { method: 'POST', input: { email: owner.email, password } })).status).toBe(403);
    expect((await http('/auth/login', { method: 'POST', csrf: true, input: { email: owner.email, password: 'incorrect-password' } })).status).toBe(401);
    expect((await http('/auth/login', { method: 'POST', csrf: true, input: { email: owner.email.toUpperCase(), password } })).status).toBe(200);
    expect((await http('/users/me', { method: 'PATCH', access: rider.access, input: { role: 'RIDER' } })).body.data.role).toBe('RIDER');
    expect((await http('/users/lookup?handle=rider' + suffix, { access: owner.access })).body.data).not.toHaveProperty('email');
    const expired = await new JwtService().signAsync({ sub: owner.id, sid: randomUUID() }, {
      secret, expiresIn: -1, issuer: 'nahere', audience: 'nahere-web',
    });
    expect((await http('/users/me', {access: expired})).status).toBe(401);
  });

  it('rotates concurrently, detects delayed reuse and revokes the family', async () => {
    const user = await login(owner.email);
    const refresh = () => http('/auth/refresh', { method: 'POST', csrf: true, cookie: user.cookie });
    const pair = await Promise.all([refresh(), refresh()]);
    expect(pair.map(r => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    const next = pair.find(r => r.status === 200)!;
    expect(next.cookie).not.toBe(user.cookie);
    await db.query('UPDATE "Session" SET "revokedAt" = (now() AT TIME ZONE \'UTC\') - interval \'7 seconds\' WHERE "tokenHash" = $1', [createHash('sha256').update(user.cookie.split('=')[1]).digest('hex')]);
    expect((await refresh()).status).toBe(401);
    expect((await http('/users/me', { access: next.body.data.accessToken })).status).toBe(401);
    const logout = await login(owner.email);
    expect((await http('/auth/logout', { method: 'POST', csrf: true, cookie: logout.cookie })).status).toBe(204);
    expect((await http('/users/me', { access: logout.access })).status).toBe(401);
    const all = await login(owner.email);
    expect((await http('/auth/logout-all', { method: 'POST', csrf: true, access: all.access, cookie: all.cookie })).status).toBe(204);
    expect((await http('/users/me', { access: all.access })).status).toBe(401);
    owner = { ...owner, ...await login(owner.email) };
  });

  it('creates atomically, validates coordinates and postcode, replays idempotently, and rejects stale writes', async () => {
    const create = (input: unknown, key?: string) => http('/addresses', {
      method: 'POST', access: owner.access, input, headers: key ? { 'Idempotency-Key': key } : {},
    });
    expect((await create({ ...addressInput, building: { ...building, longitude: 181 } })).status).toBe(400);
    expect((await create({ ...addressInput, postalCode: '12345' })).status).toBe(400);
    const key = randomUUID();
    const created = await create(addressInput, key);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    address = created.body.data;
    expect(created.body.data.postalCode).toBeNull();
    expect(created.body.data.entrances[0].latitude).toBe(gate.latitude);
    expect((await create(addressInput, key)).body.data.id).toBe(address.id);
    expect((await create({ ...addressInput, label: 'Different' }, key)).status).toBe(409);
    const update = () => http('/addresses/' + address.id, { method: 'PATCH', access: owner.access, input: { version: 1, postalCode: '000001' } });
    const changed = await update();
    expect(changed.body.data.postalSource).toBe('USER_ENTERED');
    expect((await update()).status).toBe(409);
    const spatial = await db.query('SELECT ST_X(geography::geometry) AS x, ST_Y(geography::geometry) AS y FROM "Address" WHERE id=$1', [address.id]);
    expect(spatial.rows[0]).toEqual({ x: building.longitude, y: building.latitude });
    const constraints = await db.query("SELECT indexname FROM pg_indexes WHERE indexname IN ('address_geography_gist','entrance_geography_gist','one_primary_entrance')");
    expect(constraints.rowCount).toBe(3);
    const boundary = await db.query("SELECT ST_DWithin(a.geography, e.geography, 40) AS inside40, ST_DWithin(a.geography, e.geography, 65) AS inside65, ST_Distance(a.geography,e.geography) AS meters FROM \"Address\" a JOIN \"Entrance\" e ON e.\"addressId\"=a.id WHERE a.id=$1", [address.id]);
    expect(boundary.rows[0]).toMatchObject({inside40: false, inside65: true});
    expect(boundary.rows[0].meters).toBeGreaterThan(50);
    await expect(db.query('DELETE FROM "Entrance" WHERE id=$1', [address.entrances[0].id])).rejects.toMatchObject({ code: '23514' });
  });

  it('serializes primary entrance edits and conceals nested foreign IDs', async () => {
    const root = '/addresses/' + address.id;
    const access = owner.access;
    expect((await http(root + '/entrances/' + address.entrances[0].id, { method: 'DELETE', access })).status).toBe(409);
    const extra = await http(root + '/entrances', { method: 'POST', access, input: { ...gate, label: 'Foot gate' } });
    expect(extra.status).toBe(201);
    const foreign = await http('/addresses', { method: 'POST', access, input: { ...addressInput, label: 'Another synthetic home' } });
    expect((await http(root + '/entrances/' + foreign.body.data.entrances[0].id, { method: 'PATCH', access, input: {label: 'Other'} })).status).toBe(404);
    const switchTo = (id: string) => http(root + '/entrances/' + id + '/primary', { method: 'POST', access });
    expect((await Promise.all([switchTo(extra.body.data.id), switchTo(address.entrances[0].id)])).map(r => r.status)).toEqual([200, 200]);
    const result = await http(root, { access });
    expect(result.body.data.entrances.filter((e: {isPrimary: boolean}) => e.isPrimary)).toHaveLength(1);
    const landmark = await http(root + '/landmarks', {method: 'POST', access, input: {label: 'Blue kiosk', position: 3}});
    expect(landmark.status).toBe(201);
    expect((await http(root + '/landmarks/' + landmark.body.data.id, {method: 'PATCH', access, input: {position: 1}})).body.data.position).toBe(1);
  });

  it('conceals private codes and unauthorized addresses, supports direct grants and guest expiry', async () => {
    const root = '/addresses/' + address.id;
    const access = owner.access;
    expect((await http(root, { access: unrelated.access })).status).toBe(404);
    expect((await http('/public/addresses/' + address.code)).status).toBe(404);
    const direct = await http(root + '/shares/direct', { method: 'POST', access, input: { recipientHandle: 'rider' + suffix } });
    expect(direct.status).toBe(201);
    expect((await http('/shares/received', { access: rider.access })).body.data[0].address.id).toBe(address.id);
    expect((await http(root, { access: rider.access })).body.data.canEdit).toBe(false);
    expect((await http(root, { method: 'PATCH', access: rider.access, input: { version: 1 } })).status).toBe(404);
    expect((await http(root + '/shares/' + direct.body.data.id, { method: 'DELETE', access })).status).toBe(204);
    expect((await http(root, { access: rider.access })).status).toBe(404);
    const link = await http(root + '/shares/links', { method: 'POST', access, input: {} });
    expect(link.body.data.url).toBe(link.body.data.qrPayload);
    const guest = '/public/shares/' + link.body.data.url.split('/').at(-1);
    const view = await http(guest);
    expect(view.status).toBe(200);
    expect(view.body.data).not.toHaveProperty('id');
    expect(view.headers.get('referrer-policy')).toBe('no-referrer');
    await db.query('UPDATE "ShareGrant" SET "expiresAt"=(now() AT TIME ZONE \'UTC\')-interval \'1 hour\' WHERE id=$1', [link.body.data.id]);
    expect((await http(guest)).status).toBe(404);
  });

  it('routes to the gate, discloses only published matching traces, and never fabricates ETA', async () => {
    const root = '/addresses/' + address.id;
    const access = owner.access;
    const entranceId = address.entrances[0].id;
    const link = await http(root + '/shares/links', { method: 'POST', access, input: {} });
    const guest = '/public/shares/' + link.body.data.url.split('/').at(-1);
    const requestRoute = (mode = 'WALK') => http(guest + '/navigation/route', { method: 'POST', input: { origin: building, mode, entranceId } });
    const points = [
      { ...building, accuracy: 50, timestamp: new Date(Date.now() - 60_000).toISOString() },
      { latitude: gate.latitude, longitude: gate.longitude, accuracy: 10, timestamp: new Date(Date.now() - 30_000).toISOString() },
    ];
    const save = (points: unknown[]) => http(root + '/traces', { method: 'POST', access, input: { entranceId, mode: 'WALK', points } });
    expect((await save([...points].reverse())).status).toBe(400);
    expect((await save(Array.from({length: 2001}, () => points[0]))).status).toBe(400);
    expect((await save([points[0], {...points[1], latitude: 20}])).status).toBe(400);
    const draft = await save(points);
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);
    expect(draft.body.data.lengthMeters).toBeGreaterThan(50);
    expect((await requestRoute()).body.data).toMatchObject({
      status: 'PROVIDER_UNAVAILABLE', segment: null, localTrace: null,
      providerDestination: { latitude: gate.latitude, longitude: gate.longitude },
    });
    expect((await http(root + '/traces/' + draft.body.data.id + '/publish', { method: 'POST', access, input: { version: 1 } })).status).toBe(200);
    expect((await requestRoute()).body.data).toMatchObject({ segment: null, providerDestination: building, localTrace: { lowAccuracy: true } });
    expect((await requestRoute('TWO_WHEELER')).body.data).toMatchObject({ status: 'UNSUPPORTED_MODE', segment: null, localTrace: null });
    expect((await http(root + '/shares/' + link.body.data.id, { method: 'DELETE', access })).status).toBe(204);
    expect((await requestRoute()).status).toBe(404);
  });

  it('reviews reports without changing pins, audits moderation, and archives all access', async () => {
    const root = '/addresses/' + address.id;
    const access = owner.access;
    const report = await http(root + '/reports', { method: 'POST', access, input: { category: 'WRONG_PIN', details: 'Synthetic correction' } });
    expect(report.status).toBe(201);
    expect((await http(root + '/reports', { access: unrelated.access })).status).toBe(404);
    const version = (await http(root, {access})).body.data.version;
    expect((await http(root + '/reports/' + report.body.data.id, { method: 'PATCH', access, input: { status: 'RESOLVED' } })).status).toBe(200);
    expect((await http(root, {access})).body.data.building).toEqual(building);
    expect((await http(root + '/media/uploads', { method: 'POST', access, input: { contentType: 'image/png', bytes: 128, entranceId: address.entrances[0].id } })).status).toBe(503);
    expect((await http('/postcodes/lookup?code=000001', { access })).body.data.status).toBe('UNAVAILABLE');
    const moderation = '/admin/addresses/' + address.id + '/status';
    expect((await http(moderation, { method: 'PATCH', access, input: { status: 'HIDDEN' } })).status).toBe(403);
    await db.query('UPDATE users SET role=\'ADMIN\' WHERE id=$1', [unrelated.id]);
    expect((await http(moderation, { method: 'PATCH', access: unrelated.access, input: { status: 'HIDDEN' } })).status).toBe(200);
    expect((await http(root, {access})).status).toBe(404);
    expect((await http(moderation, { method: 'PATCH', access: unrelated.access, input: { status: 'ACTIVE' } })).status).toBe(200);
    expect((await http(root, { method: 'PATCH', access, input: { version: version + 2, visibility: 'PUBLIC' } })).status).toBe(200);
    expect((await http('/public/addresses/' + address.code)).status).toBe(200);
    expect((await http(root, { method: 'DELETE', access })).status).toBe(204);
    expect((await http('/public/addresses/' + address.code)).status).toBe(404);
    const audit = await db.query('SELECT action FROM "AuditEvent" WHERE "addressId"=$1', [address.id]);
    expect(audit.rows.map((row: {action: string}) => row.action)).toEqual(expect.arrayContaining(['REPORT_RESOLVED', 'MODERATION_HIDDEN', 'ADDRESS_ARCHIVED']));
  });

  it('returns a redacted 503 health response against an unreachable database', async () => {
    const broken = spawn(process.execPath, ['dist/main.js'], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: '4401',
        JWT_ACCESS_SECRET: secret,
        DATABASE_URL: 'postgresql://synthetic:fixture@127.0.0.1:1/disposable',
        FRONTEND_URL: origin,
        PUBLIC_WEB_URL: origin,
        GOOGLE_MAPS_SERVER_KEY: '',
        POSTCODE_PROVIDER_URL: '',
        R2_ACCOUNT_ID: '',
        R2_ACCESS_KEY_ID: '',
        R2_SECRET_ACCESS_KEY: '',
        R2_BUCKET: '',
      },
      stdio: 'ignore',
    });

    try {
      let response: Response | null = null;

      for (let attempt = 0; attempt < 120 && !response; attempt++) {
        response = await fetch('http://127.0.0.1:4401/api/v1/health').catch(() => null);
        if (!response) await wait(125);
      }

      expect(response?.status).toBe(503);
      expect(await response?.json()).toMatchObject({ database: 'unavailable' });
    } finally {
      broken.kill();
    }
  });
});