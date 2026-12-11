import type { FastifyPluginAsync } from 'fastify';
import type { AuthService } from '../auth/authService.js';
import { requireSignedIn, signedInUserId } from '../auth/requireUser.js';
import type { SettingsService } from './settingsService.js';

interface RouteOptions {
  auth: AuthService;
  settings: SettingsService;
  secureCookies: boolean;
}

/** The endpoints for budgets and hidden items, from docs/api-data.md. Every one needs a signed-in person. */
export const settingsRoutes: FastifyPluginAsync<RouteOptions> = async (app, options) => {
  const { auth, settings, secureCookies } = options;

  requireSignedIn(app, { auth, secureCookies });

  app.get('/api/settings', async (request) => settings.snapshot(signedInUserId(request)));

  app.put('/api/budgets', async (request) => ({
    budgets: await settings.saveBudgets(signedInUserId(request), request.body),
  }));

  app.post('/api/hidden', async (request, reply) => {
    await settings.hide(signedInUserId(request), request.body);
    return reply.code(204).send();
  });

  app.delete('/api/hidden', async (request, reply) => {
    const { list } = request.query as { list?: unknown };
    await settings.restoreHidden(signedInUserId(request), list);
    return reply.code(204).send();
  });
};
