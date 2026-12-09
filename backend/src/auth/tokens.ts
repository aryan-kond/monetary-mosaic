import { createHash, randomBytes } from 'node:crypto';

/** A new random session value: 256 bits, safe to put in a cookie. */
export const newSessionToken = (): string => randomBytes(32).toString('base64url');

/** Only this hash is stored. A stolen copy of the database cannot be used to sign in. */
export const hashSessionToken = (token: string): Buffer =>
  createHash('sha256').update(token).digest();

/** A real session value is exactly 43 characters. Anything else is rejected without asking the database. */
export const isWellFormedToken = (token: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(token);
