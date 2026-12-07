import { BadRequestException, HttpException, HttpStatus, applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';

export type Input<T extends z.ZodType> = z.output<T>;
export const resource = <T>(data: T) => ({ data });
export const page = <T extends { id: string }>(rows: T[], limit: number) => ({
  data: rows.slice(0, limit),
  meta: { nextCursor: rows.length > limit ? rows[limit - 1].id : null },
});

export function read<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const fields: Record<string, string[]> = Object.create(null);
    for (const issue of parsed.error.issues) {
      (fields[issue.path.join('.') || 'body'] ??= []).push(issue.message);
    }
    throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Check the request fields.', fieldErrors: fields });
  }
  return parsed.data;
}

export function operation(
  summary: string, access: 'bearer' | 'public' | 'cookie' = 'bearer',
  body?: z.ZodType, status = 200,
) {
  const decorators = [ApiOperation({ summary }), ApiResponse({ status, description: 'Successful request' })];
  if (access === 'bearer') decorators.push(ApiBearerAuth());
  if (body) decorators.push(ApiBody({
    schema: z.toJSONSchema(body, { target: 'openapi-3.0', io: 'input', unrepresentable: 'any' }),
  } as Parameters<typeof ApiBody>[0]));
  return applyDecorators(...decorators);
}

export function fail(status: number, code: string, message: string): never {
  throw new HttpException({ code, message }, status);
}

export function notFound(): never {
  return fail(404, 'NOT_FOUND', 'Resource not found.');
}

export function conflict(message: string): never {
  return fail(409, 'CONFLICT', message);
}

const quotas = new Map<string, { count: number; end: number }>();
let nextSweep = 0;
export function limitRate(req: Request, scope: string, max: number, identity?: string) {
  const now = Date.now();
  if (now >= nextSweep) {
    for (const [key, entry] of quotas) if (entry.end <= now) quotas.delete(key);
    nextSweep = now + 60_000;
  }
  const key = JSON.stringify([scope, identity ?? req.ip ?? req.socket.remoteAddress ?? 'unknown']);
  if (quotas.size >= 50_000 && !quotas.has(key)) {
    fail(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', 'Try again shortly.');
  }
  let entry = quotas.get(key);
  if (!entry || entry.end <= now) {
    entry = { count: 0, end: now + 60_000 };
    quotas.set(key, entry);
  }
  if (++entry.count > max) {
    req.res?.setHeader('Retry-After', Math.ceil((entry.end - now) / 1000));
    fail(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', 'Try again shortly.');
  }
}
