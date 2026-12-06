import { NestFactory } from '@nestjs/core';
import { randomBytes } from 'node:crypto';
import { AppModule } from '../dist/app.module.js';
import { PrismaService } from '../dist/prisma/prisma.service.js';
import { AuthService } from '../dist/product/auth.js';
import { AddressesService } from '../dist/product/addresses.js';
import { MediaService } from '../dist/product/media.js';

const [action, email] = process.argv.slice(2);
if (!['seed', 'promote-admin', 'media-cleanup'].includes(action)) throw new Error('Choose seed, promote-admin, or media-cleanup.');
if (action === 'seed' && (process.env.NODE_ENV === 'production' || process.env.NAHERE_ALLOW_SYNTHETIC_SEED !== '1')) {
  throw new Error('Seed only a disposable database with NAHERE_ALLOW_SYNTHETIC_SEED=1.');
}
if (action === 'promote-admin' && (!email || process.env.NAHERE_CONFIRM_ADMIN !== '1')) {
  throw new Error('Provide the exact registered operator email and set NAHERE_CONFIRM_ADMIN=1.');
}
const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
try {
  const db = app.get(PrismaService);
  if (action === 'seed') {
    const email = 'fixture-resident@example.invalid';
    let user = await db.user.findUnique({ where: { email } });
    if (!user) {
      const password = process.env.NAHERE_SEED_PASSWORD ?? randomBytes(24).toString('base64url');
      if (password.length < 12 || password.length > 128) throw new Error('Set a seed password of 12–128 characters.');
      const auth = await app.get(AuthService).register({ email, handle: 'fixture_resident', password, displayName: 'Fixture Resident', role: 'USER' });
      user = auth.body.user;
      await db.session.deleteMany({ where: { userId: user.id } });
    }
    const address = await app.get(AddressesService).create(user.id, {
      building: { latitude: 6.5244, longitude: 3.3792 },
      primaryEntrance: { label: 'Synthetic gate', latitude: 6.5248, longitude: 3.3795 },
      label: 'Pilot fixture', addressText: 'Synthetic demonstration only',
    }, 'synthetic-seed-v1');
    console.log('Synthetic fixture ready:', address.code);
  } else if (action === 'promote-admin') {
    const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user?.passwordHash) throw new Error('Register the operator account before promotion.');
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } }),
      db.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    console.log('Operator promoted. Sign in again.');
  } else {
    const result = await app.get(MediaService).cleanup();
    console.log('Photo records cleaned:', result.removed);
  }
} finally { await app.close(); }
