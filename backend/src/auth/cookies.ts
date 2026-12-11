import type { FastifyReply } from 'fastify';

export const SESSION_COOKIE = 'mm_session';

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: Date, secure: boolean) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true, // the page's JavaScript cannot read it
    sameSite: 'lax', // not sent on requests started by other sites
    secure,
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}
