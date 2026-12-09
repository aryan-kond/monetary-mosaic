import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { AuthService } from './authService.js';
import { AppError, errorBody } from './errors.js';

export const SESSION_COOKIE = 'mm_session';

interface RouteOptions {
  service: AuthService;
  /** True in production, so the cookie is only ever sent over HTTPS. */
  secureCookies: boolean;
}

/** The four endpoints from docs/api-auth.md. They are thin: the real work is in AuthService. */
export const authRoutes: FastifyPluginAsync<RouteOptions> = async (app, options) => {
  const { service, secureCookies } = options;

  const setSessionCookie = (reply: FastifyReply, token: string, expiresAt: Date) => {
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true, // the page's JavaScript cannot read it
      sameSite: 'lax', // not sent on requests started by other sites
      secure: secureCookies,
      path: '/',
      expires: expiresAt,
    });
  };

  const clearSessionCookie = (reply: FastifyReply) => {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
  };

  app.post('/api/auth/signup', async (request, reply) => {
    const grant = await service.signUp(request.ip, request.body);
    setSessionCookie(reply, grant.token, grant.expiresAt);
    return reply.code(201).send({ user: grant.user });
  });

  app.post('/api/auth/login', async (request, reply) => {
    const grant = await service.logIn(request.ip, request.body);
    setSessionCookie(reply, grant.token, grant.expiresAt);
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
    if (session.extended && token) setSessionCookie(reply, token, session.expiresAt);
    return reply.code(200).send({ user: session.user });
  });
};
