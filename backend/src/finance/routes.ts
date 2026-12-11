import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { AuthService } from '../auth/authService.js';
import { requireSignedIn, signedInUserId } from '../auth/requireUser.js';
import type { FinanceService } from './financeService.js';

interface RouteOptions {
  auth: AuthService;
  finance: FinanceService;
  secureCookies: boolean;
}

/** An import or sample load can carry thousands of rows, so these routes accept a bigger body. */
const BIG_BODY = { bodyLimit: 2_000_000 };

const idFrom = (request: FastifyRequest): string => (request.params as { id: string }).id;

/** The endpoints from docs/api-data.md. Every one needs a signed-in person, and only touches their data. */
export const financeRoutes: FastifyPluginAsync<RouteOptions> = async (app, options) => {
  const { auth, finance, secureCookies } = options;

  requireSignedIn(app, { auth, secureCookies });
  const userId = signedInUserId;

  app.get('/api/data', async (request) => finance.snapshot(userId(request)));

  app.post('/api/imports', BIG_BODY, async (request, reply) => {
    const result = await finance.createImport(userId(request), request.body);
    return reply.code(201).send(result);
  });

  app.post('/api/imports/:id/undo', async (request) => ({
    import: await finance.undoImport(userId(request), idFrom(request)),
  }));

  app.patch('/api/transactions/:id', async (request) => ({
    transaction: await finance.updateTransaction(userId(request), idFrom(request), request.body),
  }));

  app.delete('/api/transactions/:id', async (request, reply) => {
    await finance.deleteTransaction(userId(request), idFrom(request));
    return reply.code(204).send();
  });

  app.post('/api/transactions/:id/restore', async (request) => ({
    transaction: await finance.restoreTransaction(userId(request), idFrom(request)),
  }));

  app.put('/api/rules', async (request) => ({
    rule: await finance.saveRule(userId(request), request.body),
  }));

  app.delete('/api/rules', async (request, reply) => {
    const { key } = request.query as { key?: unknown };
    await finance.deleteRule(userId(request), key);
    return reply.code(204).send();
  });

  app.post('/api/sample-data', BIG_BODY, async (request, reply) => {
    const transactions = await finance.addSampleData(userId(request), request.body);
    return reply.code(201).send({ transactions });
  });

  app.delete('/api/sample-data', async (request, reply) => {
    await finance.removeSampleData(userId(request));
    return reply.code(204).send();
  });

};
