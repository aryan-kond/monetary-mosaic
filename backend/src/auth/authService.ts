import { AppError, EmailTakenError } from './errors.js';
import type { RateLimiter } from './rateLimiter.js';
import type { Store, UserRecord } from './store.js';
import { hashSessionToken, isWellFormedToken, newSessionToken } from './tokens.js';
import { validateLogIn, validateSignUp } from './validation.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A session ends after this many days without use. */
export const SESSION_IDLE_DAYS = 14;
/** And never lasts longer than this, however often it is used. */
export const SESSION_MAX_DAYS = 90;
/** Using a session extends it, but at most once an hour, so reads do not turn into writes. */
export const REFRESH_AFTER_MS = 60 * 60 * 1000;

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
/** Any attempts from one address. */
export const LOGIN_IP_LIMIT = 20;
/** Failed attempts for one email from one address. */
export const LOGIN_PAIR_LIMIT = 5;
export const SIGNUP_WINDOW_MS = 60 * 60 * 1000;
export const SIGNUP_IP_LIMIT = 10;

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
}

/** A new session, to be put in the cookie. */
export interface SessionGrant {
  token: string;
  expiresAt: Date;
  user: PublicUser;
}

export interface SessionStatus {
  user: PublicUser;
  expiresAt: Date;
  /** True when this call pushed the expiry out, so the cookie should be refreshed too. */
  extended: boolean;
}

interface AuthServiceDeps {
  store: Store;
  hasher: PasswordHasher;
  limiter: RateLimiter;
  now?: () => Date;
  newToken?: () => string;
}

const toPublicUser = (user: UserRecord): PublicUser => ({
  id: user.id,
  name: user.name,
  email: user.email,
});

const tooManyAttempts = (retryAfterSeconds: number) =>
  new AppError(429, 'too_many_attempts', 'Too many attempts. Please wait a moment and try again.', {
    retryAfterSeconds,
  });

/** Sign up, sign in, check, and sign out. It knows nothing about HTTP or about Postgres. */
export function createAuthService(deps: AuthServiceDeps) {
  const { store, hasher, limiter } = deps;
  const now = deps.now ?? (() => new Date());
  const newToken = deps.newToken ?? newSessionToken;

  // Used when an email is unknown, so checking it takes as long as a real check would.
  const dummyHash = hasher.hash('a password nobody has, used only for timing');

  async function grantSession(user: UserRecord): Promise<SessionGrant> {
    const token = newToken();
    const expiresAt = new Date(now().getTime() + SESSION_IDLE_DAYS * DAY_MS);
    await store.createSession({ tokenHash: hashSessionToken(token), userId: user.id, expiresAt });
    return { token, expiresAt, user: toPublicUser(user) };
  }

  async function signUp(ip: string, body: unknown): Promise<SessionGrant> {
    const key = `signup-ip:${ip}`;
    if (limiter.record(key, SIGNUP_WINDOW_MS) > SIGNUP_IP_LIMIT) {
      throw tooManyAttempts(limiter.status(key).retryAfterSeconds);
    }

    const checked = validateSignUp(body);
    if (!checked.ok) {
      throw new AppError(400, 'validation', 'Check the details and try again.', { fields: checked.fields });
    }
    const { name, email, password } = checked.value;

    const passwordHash = await hasher.hash(password);
    try {
      const user = await store.createUser({ name, email, passwordHash });
      return await grantSession(user);
    } catch (error) {
      if (error instanceof EmailTakenError) {
        throw new AppError(409, 'email_taken', 'An account with this email already exists.');
      }
      throw error;
    }
  }

  async function logIn(ip: string, body: unknown): Promise<SessionGrant> {
    const ipKey = `login-ip:${ip}`;
    if (limiter.record(ipKey, LOGIN_WINDOW_MS) > LOGIN_IP_LIMIT) {
      throw tooManyAttempts(limiter.status(ipKey).retryAfterSeconds);
    }

    const checked = validateLogIn(body);
    if (!checked.ok) {
      throw new AppError(400, 'validation', 'Check the details and try again.', { fields: checked.fields });
    }
    const { email, password } = checked.value;

    // Too many failures for this email from this address: stop before checking the password at all,
    // so the answer cannot be used to guess it.
    const pairKey = `login-pair:${ip}|${email}`;
    const pair = limiter.status(pairKey);
    if (pair.count >= LOGIN_PAIR_LIMIT) throw tooManyAttempts(pair.retryAfterSeconds);

    const user = await store.findUserByEmail(email);
    const valid = await hasher.verify(user ? user.passwordHash : await dummyHash, password);

    if (!user || !valid) {
      limiter.record(pairKey, LOGIN_WINDOW_MS);
      // The same answer for a wrong email and a wrong password.
      throw new AppError(401, 'invalid_credentials', 'The email or password is incorrect.');
    }

    limiter.reset(pairKey);
    return grantSession(user);
  }

  async function getSession(token: string | undefined): Promise<SessionStatus | null> {
    if (!token || !isWellFormedToken(token)) return null;

    const tokenHash = hashSessionToken(token);
    const session = await store.findSession(tokenHash);
    if (!session) return null;

    const current = now().getTime();
    let expiresAt = session.expiresAt;
    let extended = false;

    if (current - session.lastSeenAt.getTime() > REFRESH_AFTER_MS) {
      const idleLimit = current + SESSION_IDLE_DAYS * DAY_MS;
      const absoluteLimit = session.createdAt.getTime() + SESSION_MAX_DAYS * DAY_MS;
      const next = new Date(Math.min(idleLimit, absoluteLimit));
      if (next.getTime() > session.expiresAt.getTime()) {
        await store.touchSession(tokenHash, next);
        expiresAt = next;
        extended = true;
      }
    }

    return { user: toPublicUser(session.user), expiresAt, extended };
  }

  async function logOut(token: string | undefined): Promise<void> {
    if (!token || !isWellFormedToken(token)) return;
    await store.deleteSession(hashSessionToken(token));
  }

  return { signUp, logIn, getSession, logOut };
}

export type AuthService = ReturnType<typeof createAuthService>;
