import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AuthService, PublicUser } from './authService.js';
import { clearSessionCookie, SESSION_COOKIE, setSessionCookie } from './cookies.js';
import { AppError } from './errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: PublicUser | null;
  }
}

/**
 * Makes every route in this group need a signed-in person. It runs before anything else, even before
 * the body is read, so signed-out requests cost nothing. Call it once at the top of a route group.
 */
export function requireSignedIn(
  app: FastifyInstance,
  options: { auth: AuthService; secureCookies: boolean },
): void {
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    const session = await options.auth.getSession(token);
    if (!session) {
      clearSessionCookie(reply);
      throw new AppError(401, 'unauthorized', 'You need to sign in.');
    }
    if (session.extended && token) {
      setSessionCookie(reply, token, session.expiresAt, options.secureCookies);
    }
    request.user = session.user;
  });
}

/** The signed-in person's id. Every query is limited to this id. */
export function signedInUserId(request: FastifyRequest): string {
  if (!request.user) throw new AppError(401, 'unauthorized', 'You need to sign in.');
  return request.user.id;
}
