import type { FastifyPluginAsync } from 'fastify';
import type { AuthService } from './authService.js';
import { clearSessionCookie, SESSION_COOKIE, setSessionCookie } from './cookies.js';
import { AppError, errorBody } from './errors.js';

interface RouteOptions {
  service: AuthService;
  /** True in production, so the cookie is only ever sent over HTTPS. */
  secureCookies: boolean;
}

/** The four endpoints from docs/api-auth.md. They are thin: the real work is in AuthService. */
export const authRoutes: FastifyPluginAsync<RouteOptions> = async (app, options) => {
  const { service, secureCookies } = options;

  app.post('/api/auth/signup', async (request, reply) => {
    const grant = await service.signUp(request.ip, request.body);
    setSessionCookie(reply, grant.token, grant.expiresAt, secureCookies);
    return reply.code(201).send({ user: grant.user });
  });

  app.post('/api/auth/login', async (request, reply) => {
    const grant = await service.logIn(request.ip, request.body);
    setSessionCookie(reply, grant.token, grant.expiresAt, secureCookies);
    return reply.code(200).send({ user: grant.user });
  });

  app.post('/api/auth/logout', async (request, reply) => {
    await service.logOut(request.cookies[SESSION_COOKIE]);
    clearSessionCookie(reply);
    return reply.code(204).send();
  });

  app.get('/api/auth/me', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    const session = await service.getSession(token);

    if (!session) {
      clearSessionCookie(reply);
      return reply
        .code(401)
        .send(errorBody(new AppError(401, 'unauthorized', 'You need to sign in.')));
    }

    // Using the session pushed its expiry out, so the browser's copy of the cookie follows.
    if (session.extended && token) setSessionCookie(reply, token, session.expiresAt, secureCookies);
    return reply.code(200).send({ user: session.user });
  });
};
