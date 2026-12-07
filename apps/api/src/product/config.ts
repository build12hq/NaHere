import { isIP } from 'node:net';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

function origin(value: string, name: string, production: boolean) {
  const url = new URL(value);
  if (url.origin !== value || !['http:', 'https:'].includes(url.protocol) || (production && url.protocol !== 'https:')) {
    throw new Error(`Invalid ${name}`);
  }
  return value;
}

@Injectable()
export class ProductConfig {
  readonly production: boolean;
  readonly frontend: string;
  readonly publicWeb: string;
  readonly secret: string;
  readonly port: number;
  readonly host: string;
  readonly proxyIps: string[];
  readonly twoWheeler: boolean;
  readonly r2?: { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };

  constructor(private readonly config: ConfigService) {
    this.production = config.get('NODE_ENV') === 'production';
    this.frontend = origin(config.get('FRONTEND_URL') ?? 'http://localhost:3000', 'FRONTEND_URL', this.production);
    this.publicWeb = origin(config.get('PUBLIC_WEB_URL') ?? this.frontend, 'PUBLIC_WEB_URL', this.production);
    this.secret = config.get('JWT_ACCESS_SECRET') ?? '';
    if (Buffer.byteLength(this.secret) < 32 || this.secret.startsWith('REPLACE_WITH_')) throw new Error('JWT_ACCESS_SECRET must contain at least 32 bytes');
    const guestSecret = this.get('GUEST_LINK_SECRET');
    if (guestSecret !== undefined && (Buffer.byteLength(guestSecret) < 32 || guestSecret.startsWith('REPLACE_WITH_'))) {
      throw new Error('GUEST_LINK_SECRET must contain at least 32 bytes');
    }
    this.port = Number(config.get('PORT') ?? 4000);
    if (!Number.isInteger(this.port) || this.port < 1 || this.port > 65535) throw new Error('Invalid PORT');
    this.host = config.get('BIND_HOST') ?? '127.0.0.1';
    if (!isIP(this.host)) throw new Error('Invalid BIND_HOST');
    this.proxyIps = (config.get<string>('TRUST_PROXY_IPS') ?? '').split(',').map(value => value.trim()).filter(Boolean);
    if (this.proxyIps.some(value => !isIP(value))) throw new Error('TRUST_PROXY_IPS expects literal IP addresses');
    this.twoWheeler = config.get('GOOGLE_TWO_WHEELER_ENABLED') === 'true';
    const account = config.get<string>('R2_ACCOUNT_ID');
    const bucket = config.get<string>('R2_BUCKET');
    const accessKeyId = config.get<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = config.get<string>('R2_SECRET_ACCESS_KEY');
    if (account || bucket || accessKeyId || secretAccessKey) {
      if (!account || !/^[a-f0-9]{32}$/.test(account) || !bucket || !accessKeyId || !secretAccessKey) {
        throw new Error('Incomplete R2 configuration');
      }
      this.r2 = { endpoint: `https://${account}.r2.cloudflarestorage.com`, bucket, accessKeyId, secretAccessKey };
    }
    const postcodeUrl = this.get('POSTCODE_PROVIDER_URL');
    if (postcodeUrl) {
      const url = new URL(postcodeUrl);
      if (url.protocol !== 'https:' || url.username || url.password || !this.get('POSTCODE_PROVIDER_TOKEN')) {
        throw new Error('Invalid postcode provider configuration');
      }
    }
  }

  get(name: string) { return this.config.get<string>(name); }
}
