import {
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleDestroy
{
  constructor(config: ConfigService) {
    const adapter = new PrismaPg({
      connectionString:
        config.getOrThrow<string>('DATABASE_URL'),
      connectionTimeoutMillis: 2500,
      statement_timeout: 8000,
      options: '-c timezone=UTC',
    });

    super({ adapter });
    const url = new URL(config.getOrThrow<string>('DATABASE_URL'));
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Invalid DATABASE_URL');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
