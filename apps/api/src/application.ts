import { ArgumentsHost, Catch, ExceptionFilter, HttpException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import express, {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { randomUUID } from 'node:crypto';
import * as helmet from 'helmet';
import { Prisma } from './generated/prisma/client.js';
import { ProductConfig } from './product/config.js';
import { limitRate } from './product/http.js';

const prefix = 'api/v1';
const statusCodes: Record<number, string> = {
  400: 'VALIDATION_ERROR', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
  409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 429: 'RATE_LIMITED', 500: 'INTERNAL_ERROR', 503: 'DEPENDENCY_UNAVAILABLE',
};

@Catch()
class ErrorEnvelope implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<Request>();
    let status = error instanceof HttpException ? error.getStatus() : 500;
    const body = error instanceof HttpException ? error.getResponse() : null;
    const details = body && typeof body === 'object' ? body as { code?: string; message?: string; fieldErrors?: unknown } : {};
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P1001', 'P1002', 'P1017', 'P2024'].includes(error.code)) status = 503;
    if (req.path === '/api/v1/health' && status === 503 && body && typeof body === 'object') {
      res.status(503).json(body);
      return;
    }
    res.status(status).json({
      error: {
        code: details.code ?? statusCodes[status] ?? 'REQUEST_FAILED',
        message: status >= 500 ? 'Service temporarily unavailable.' : details.message ?? 'Request could not be completed.',
        requestId: res.getHeader('X-Request-Id'),
        ...(details.fieldErrors ? { fieldErrors: details.fieldErrors } : {}),
      },
    });
  }
}

export function openApi(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('NaHere API')
    .setDescription('Digital addresses, sharing, and entrance directions')
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth('nh_refresh')
    .build();
  const doc = SwaggerModule.createDocument(app, config);
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of ['get','post','patch','delete'] as const) {
      const op = item[method];
      if (!op) continue;
      const cookie = /^\/api\/v1\/auth\/(refresh|logout)$/.test(path);
      const csrf = path.startsWith('/api/v1/auth/');
      if (cookie) op.security = [{ cookie: [] }];
      if (csrf) {
        op.parameters ??= [];
        op.parameters.push({ in: 'header', name: 'X-NaHere-CSRF', required: true, schema: { type: 'string', enum: ['1'] } });
      }
    }
  }
  return doc;
}

export function configure(app: INestApplication) {
  const config = app.get(ProductConfig);
  app.setGlobalPrefix(prefix);
  if (config.proxyIps.length) {
    const server: express.Express = app.getHttpAdapter().getInstance();
    server.set('trust proxy', config.proxyIps);
  }
  app.enableShutdownHooks();
  // Vercel's compiler can expose Helmet through an extra default wrapper.
  const candidate: unknown = helmet.default;
  const factory = typeof candidate === 'function' ? candidate
    : candidate && typeof candidate === 'object' && 'default' in candidate ? candidate.default
    : undefined;

  if (typeof factory !== 'function') {
    throw new TypeError('Helmet middleware factory is unavailable');
  }

  app.use((factory as () => RequestHandler)());
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();
    const start = Date.now();
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.on('finish', () => {
      if (process.env.NODE_ENV !== 'test') console.info(JSON.stringify({
        requestId, method: req.method, status: res.statusCode, durationMs: Date.now() - start,
      }));
    });
    const origin = req.get('origin');
    if (origin && origin !== config.frontend) {
      res.status(403).json({ error: { code: 'ORIGIN_REJECTED', message: 'Origin not allowed.', requestId } });
      return;
    }
    next();
  });
  app.enableCors({
    origin: config.frontend, credentials: true, methods: ['GET','POST','PATCH','DELETE','OPTIONS'],
    allowedHeaders: ['Authorization','Content-Type','X-NaHere-CSRF','Idempotency-Key'],
    exposedHeaders: ['Retry-After','X-Request-Id'],
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    try {
      limitRate(req, 'http', 300);
      next();
    } catch {
      res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Try again shortly.', requestId: res.getHeader('X-Request-Id') } });
    }
  });
  app.use(express.json({ limit: '384kb' }));
  app.use((error: {status?: number}, _req: Request, res: Response, _next: NextFunction) => {
    const status = error.status === 413 ? 413 : 400;
    res.status(status).json({ error: {
      code: statusCodes[status], message: status === 413 ? 'Request exceeds the body size limit.' : 'Invalid JSON body.',
      requestId: res.getHeader('X-Request-Id'),
    } });
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ErrorEnvelope());
  if (!config.production) SwaggerModule.setup('docs', app, openApi(app));
}
