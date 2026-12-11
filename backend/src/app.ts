import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AuthService } from './auth/authService.js';
import { AppError, errorBody } from './auth/errors.js';
import { authRoutes } from './auth/routes.js';
import type { FinanceService } from './finance/financeService.js';
import { financeRoutes } from './finance/routes.js';
import type { SettingsService } from './settings/settingsService.js';
import { settingsRoutes } from './settings/routes.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AppOptions {
  service: AuthService;
  finance: FinanceService;
  settings: SettingsService;
  /** Throws when the database cannot be reached. */
  checkDatabase: () => Promise<void>;
  allowedOrigins: string[];
  secureCookies: boolean;
  trustProxy: boolean;
  logger?: boolean;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? true,
    trustProxy: options.trustProxy,
    // Names, emails, and passwords are tiny. Anything bigger is refused before it is read.
    bodyLimit: 10_000,
  });

  await app.register(cookie);

  app.addHook('onRequest', async (request, reply) => {
    // Nothing from this API should ever be stored by a browser or a proxy.
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Content-Type-Options', 'nosniff');

    if (SAFE_METHODS.has(request.method)) return;

    // Protection against other websites making a signed-in browser send requests. A form on another
    // site cannot add this header, and its Origin would not be one of ours.
    if (request.headers['x-requested-with'] !== 'monetary-mosaic') {
      throw new AppError(403, 'csrf', 'This request was not recognised.');
    }
    const origin = request.headers.origin;
    if (origin && !options.allowedOrigins.includes(origin)) {
      throw new AppError(403, 'csrf', 'This request was not recognised.');
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      if (error.retryAfterSeconds !== undefined) {
        reply.header('Retry-After', String(error.retryAfterSeconds));
      }
      return reply.code(error.status).send(errorBody(error));
    }

    // Problems Fastify itself found with the request, such as invalid JSON or a body that is too big.
    const status = (error as { statusCode?: unknown }).statusCode;
    if (status === 400) {
      return reply
        .code(400)
        .send(errorBody(new AppError(400, 'validation', 'The request could not be read.')));
    }
    if (status === 413) {
      return reply
        .code(413)
        .send(errorBody(new AppError(413, 'request_too_large', 'That request is too large.')));
    }
    if (status === 415) {
      return reply
        .code(415)
        .send(errorBody(new AppError(415, 'unsupported_media_type', 'Send the request as JSON.')));
    }
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply
        .code(status)
        .send(errorBody(new AppError(status, 'request_failed', 'The request could not be completed.')));
    }

    // Anything else is our mistake. Log the details here, and tell the person nothing about them.
    request.log.error(error);
    return reply
      .code(500)
      .send(
        errorBody(
          new AppError(500, 'server', 'Something went wrong on our side. Please try again in a moment.'),
        ),
      );
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send(errorBody(new AppError(404, 'not_found', 'Not found.'))),
  );

  app.get('/api/health', async (_request, reply) => {
    try {
      await options.checkDatabase();
      return { status: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'database_unavailable' });
    }
  });

  await app.register(authRoutes, {
    service: options.service,
    secureCookies: options.secureCookies,
  });

  await app.register(financeRoutes, {
    auth: options.service,
    finance: options.finance,
    secureCookies: options.secureCookies,
  });

  await app.register(settingsRoutes, {
    auth: options.service,
    settings: options.settings,
    secureCookies: options.secureCookies,
  });

  return app;
}
