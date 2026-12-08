import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import * as s from '../generated/contracts/schemas.js';
import { ProductConfig } from './config.js';
import { providerRequest } from './provider-http.js';

const postcodeResult = z.object({
  code: s.postcode, locality: z.string().min(1).max(200), datasetVersion: z.string().min(1).max(100), verifiedAt: z.iso.datetime(),
});

@Injectable()
export class PostcodeService {
  constructor(private readonly config: ProductConfig) {}
  async postcode(code: string) {
    const endpoint = this.config.get('POSTCODE_PROVIDER_URL');
    if (!endpoint) return { status: 'UNAVAILABLE', result: null };
    const url = new URL(endpoint);
    url.searchParams.set('code', code);
    const response = await providerRequest(url, { headers: { Authorization: 'Bearer ' + this.config.get('POSTCODE_PROVIDER_TOKEN') } });
    if (response.status === 404) return { status: 'NO_MATCH', result: null };
    const result = postcodeResult.safeParse(response.body);
    return result.success && result.data.code === code
      ? { status: 'AVAILABLE', result: { ...result.data, source: 'AUTHORIZED_LOOKUP' } }
      : { status: 'UNAVAILABLE', result: null };
  }
}
