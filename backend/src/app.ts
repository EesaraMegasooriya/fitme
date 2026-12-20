import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { config } from './config.ts';
import type { DB } from './db.ts';
import { userFromRequest } from './lib/auth.ts';
import { BackgroundRemovalQueue } from './lib/bgQueue.ts';
import { HttpError } from './lib/errors.ts';
import { photoroomConfigured } from './lib/photoroom.ts';
import { TryOnQueue, tryOnProvider } from './lib/tryon.ts';
import fitRoutes from './routes/fit.ts';
import photoRoutes from './routes/photos.ts';
import authRoutes from './routes/auth.ts';
import calendarRoutes from './routes/calendar.ts';
import dashboardRoutes from './routes/dashboard.ts';
import mediaRoutes from './routes/media.ts';
import outfitRoutes from './routes/outfits.ts';
import productRoutes from './routes/products.ts';
import profileRoutes from './routes/profile.ts';
import stylistRoutes from './routes/stylist.ts';
import tryOnRoutes from './routes/tryon.ts';
import wardrobeRoutes from './routes/wardrobe.ts';

export interface AppContext { db: DB; bgQueue: BackgroundRemovalQueue; tryOnQueue: TryOnQueue }
export type App = FastifyInstance;
declare module 'fastify' { interface FastifyInstance { ctx: AppContext } }

export async function buildApp(db: DB, opts: { logger?: boolean; bgQueue?: BackgroundRemovalQueue; tryOnQueue?: TryOnQueue } = {}): Promise<App> {
  const app = Fastify({
    logger: opts.logger ? { level: 'info', redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-api-key"]'] } : false,
    bodyLimit: 1024 * 1024,
    trustProxy: true,
  });

  app.decorate('ctx', { db, bgQueue: opts.bgQueue ?? new BackgroundRemovalQueue(db, config.bgConcurrency), tryOnQueue: opts.tryOnQueue ?? new TryOnQueue(db) });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: config.maxUploadBytes, files: 2, fields: 10, fieldSize: 64 * 1024 } });
  await app.register(rateLimit, { global: true, max: 600, timeWindow: '1 minute' });
  app.addContentTypeParser(['image/png', 'image/webp'], { parseAs: 'buffer', bodyLimit: 8 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  app.decorateRequest('user', null);
  const allowedOrigins = new Set([config.appOrigin, 'http://localhost:3400', 'http://127.0.0.1:3400']);
  app.addHook('onRequest', async (req) => {
    // Basic CSRF defence on top of SameSite=Lax cookies: reject cross-site state changes.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && !allowedOrigins.has(origin)) throw new HttpError(403, 'Cross-origin request rejected', 'bad_origin');
    }
    req.user = userFromRequest(db, req);
  });
  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      const issue = err.issues[0];
      return reply.code(400).send({ error: 'validation', message: issue ? `${issue.path.join('.') || 'input'}: ${issue.message}` : 'Invalid input' });
    }
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: 'request', message: (err as Error).message });
    req.log.error(err);
    if (!opts.logger) console.error('[fitme] unhandled error', (err as Error).message);
    return reply.code(500).send({ error: 'internal', message: 'Something went wrong on our side' });
  });

  app.get('/api/health', async () => ({
    ok: true,
    services: { backgroundRemoval: photoroomConfigured(), tryOn: tryOnProvider().configured() },
    queue: app.ctx.bgQueue.stats,
  }));

  await authRoutes(app); // registered in the root scope (shared decorators)
  await profileRoutes(app); // registered in the root scope (shared decorators)
  await wardrobeRoutes(app); // registered in the root scope (shared decorators)
  await productRoutes(app); // registered in the root scope (shared decorators)
  await outfitRoutes(app); // registered in the root scope (shared decorators)
  await calendarRoutes(app); // registered in the root scope (shared decorators)
  await mediaRoutes(app); // registered in the root scope (shared decorators)
  await stylistRoutes(app); // registered in the root scope (shared decorators)
  await tryOnRoutes(app); // registered in the root scope (shared decorators)
  await photoRoutes(app);
  await fitRoutes(app);
  await dashboardRoutes(app); // registered in the root scope (shared decorators)
  return app;
}
