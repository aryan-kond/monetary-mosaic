import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createAuthService,
  LOGIN_IP_LIMIT,
  LOGIN_PAIR_LIMIT,
  REFRESH_AFTER_MS,
  SESSION_IDLE_DAYS,
  SESSION_MAX_DAYS,
  SIGNUP_IP_LIMIT,
  type PasswordHasher,
} from './authService.js';
import { AppError, EmailTakenError } from './errors.js';
import { RateLimiter } from './rateLimiter.js';
import type { SessionRecord, Store, UserRecord } from './store.js';
import { hashSessionToken } from './tokens.js';

const DAY = 24 * 60 * 60 * 1000;

/** A stand-in for the database, kept in memory. */
class MemoryStore implements Store {
  users: UserRecord[] = [];
  sessions = new Map<string, { userId: string; createdAt: Date; lastSeenAt: Date; expiresAt: Date }>();
  clock: () => Date;
  constructor(clock: () => Date) { this.clock = clock; }

  async findUserByEmail(email: string) { return this.users.find((u) => u.email === email) ?? null; }
  async createUser(input: { name: string; email: string; passwordHash: string }) {
    if (this.users.some((u) => u.email === input.email)) throw new EmailTakenError();
    const user = { id: `user-${this.users.length + 1}`, ...input };
    this.users.push(user);
    return user;
  }
  async createSession(input: { tokenHash: Buffer; userId: string; expiresAt: Date }) {
    const now = this.clock();
    this.sessions.set(input.tokenHash.toString('hex'), { userId: input.userId, createdAt: now, lastSeenAt: now, expiresAt: input.expiresAt });
  }
  async findSession(tokenHash: Buffer): Promise<SessionRecord | null> {
    const row = this.sessions.get(tokenHash.toString('hex'));
    if (!row || row.expiresAt <= this.clock()) return null;
    const user = this.users.find((u) => u.id === row.userId)!;
    return { user, createdAt: row.createdAt, lastSeenAt: row.lastSeenAt, expiresAt: row.expiresAt };
  }
  async touchSession(tokenHash: Buffer, expiresAt: Date) {
    const row = this.sessions.get(tokenHash.toString('hex'))!;
    row.lastSeenAt = this.clock();
    row.expiresAt = expiresAt;
  }
  async deleteSession(tokenHash: Buffer) { this.sessions.delete(tokenHash.toString('hex')); }
  async deleteExpiredSessions() { return 0; }
}

function setup() {
  let current = new Date('2026-10-30T10:00:00Z');
  const clock = () => current;
  const store = new MemoryStore(clock);
  const verified: string[] = [];
  const hasher: PasswordHasher = {
    hash: async (password) => `hashed(${password})`,
    verify: async (hash, password) => { verified.push(hash); return hash === `hashed(${password})`; },
  };
  const limiter = new RateLimiter(() => current.getTime());
  let counter = 0;
  // Real tokens are 43 characters. These are too, but predictable, so tests can look them up.
  const newToken = () => `token${String(++counter).padStart(38, '0')}`;
  const service = createAuthService({ store, hasher, limiter, now: clock, newToken });
  return { service, store, verified, limiter, advance: (ms: number) => { current = new Date(current.getTime() + ms); } };
}

const signUpBody = { name: 'Aryan K', email: 'Aryan@Example.com', password: 'correct horse battery' };
const code = async (promise: Promise<unknown>) => { try { await promise; return null; } catch (e) { return e instanceof AppError ? e : (() => { throw e; })(); } };

test('sign up creates the account, stores only a hash of the password, and signs the person in', async () => {
  const { service, store } = setup();
  const grant = await service.signUp('1.1.1.1', signUpBody);
  assert.deepEqual(grant.user, { id: 'user-1', name: 'Aryan K', email: 'aryan@example.com' });
  assert.equal(store.users[0].passwordHash, 'hashed(correct horse battery)');
  assert.notEqual(store.users[0].passwordHash, signUpBody.password);
  assert.equal(grant.expiresAt.getTime(), new Date('2026-10-30T10:00:00Z').getTime() + SESSION_IDLE_DAYS * DAY);
});

test('the session value is never stored, only its hash', async () => {
  const { service, store } = setup();
  const grant = await service.signUp('1.1.1.1', signUpBody);
  const storedKeys = [...store.sessions.keys()];
  assert.equal(storedKeys.length, 1);
  assert.equal(storedKeys[0], hashSessionToken(grant.token).toString('hex'));
  assert.ok(!storedKeys[0].includes(grant.token));
});

test('sign up: a taken email, in any letter case, is refused with 409', async () => {
  const { service } = setup();
  await service.signUp('1.1.1.1', signUpBody);
  const error = await code(service.signUp('1.1.1.1', { ...signUpBody, email: 'ARYAN@example.com' }));
  assert.equal(error?.status, 409);
  assert.equal(error?.code, 'email_taken');
});

test('sign up: bad details give a 400 with a message per field, and create nothing', async () => {
  const { service, store } = setup();
  const error = await code(service.signUp('1.1.1.1', { name: '', email: 'x', password: 'password' }));
  assert.equal(error?.status, 400);
  assert.equal(error?.code, 'validation');
  assert.deepEqual(Object.keys(error?.fields ?? {}).sort(), ['email', 'name', 'password']);
  assert.equal(store.users.length, 0);
});

test('sign up is rate limited per address', async () => {
  const { service } = setup();
  for (let i = 0; i < SIGNUP_IP_LIMIT; i += 1) {
    await code(service.signUp('2.2.2.2', { ...signUpBody, email: `person${i}@example.com` }));
  }
  const error = await code(service.signUp('2.2.2.2', { ...signUpBody, email: 'one-more@example.com' }));
  assert.equal(error?.status, 429);
  assert.equal(error?.code, 'too_many_attempts');
  assert.ok((error?.retryAfterSeconds ?? 0) > 0);
  // Another address is not affected.
  assert.equal(await code(service.signUp('3.3.3.3', { ...signUpBody, email: 'other@example.com' })), null);
});

test('log in works, and the email is not case sensitive', async () => {
  const { service } = setup();
  await service.signUp('1.1.1.1', signUpBody);
  const grant = await service.logIn('1.1.1.1', { email: 'ARYAN@EXAMPLE.COM', password: signUpBody.password });
  assert.equal(grant.user.name, 'Aryan K');
});

test('a wrong password and an unknown email give exactly the same answer', async () => {
  const { service } = setup();
  await service.signUp('1.1.1.1', signUpBody);
  const wrongPassword = await code(service.logIn('1.1.1.1', { email: 'aryan@example.com', password: 'not it at all' }));
  const unknownEmail = await code(service.logIn('1.1.1.1', { email: 'nobody@example.com', password: 'not it at all' }));
  assert.equal(wrongPassword?.status, 401);
  assert.equal(wrongPassword?.code, 'invalid_credentials');
  assert.equal(unknownEmail?.status, wrongPassword?.status);
  assert.equal(unknownEmail?.code, wrongPassword?.code);
  assert.equal(unknownEmail?.message, wrongPassword?.message);
});

test('an unknown email still costs a full password check, so timing gives nothing away', async () => {
  const { service, verified } = setup();
  await service.signUp('1.1.1.1', signUpBody);
  verified.length = 0;
  await code(service.logIn('1.1.1.1', { email: 'nobody@example.com', password: 'whatever it is' }));
  assert.equal(verified.length, 1, 'verify must run even when the email is unknown');
  assert.ok(verified[0].startsWith('hashed('), 'it checks against a dummy hash');
});

test('five wrong guesses for one email lock it for that address, even if the next one is right', async () => {
  const { service } = setup();
  await service.signUp('1.1.1.1', signUpBody);
  for (let i = 0; i < LOGIN_PAIR_LIMIT; i += 1) {
    const error = await code(service.logIn('9.9.9.9', { email: 'aryan@example.com', password: `wrong${i}` }));
    assert.equal(error?.code, 'invalid_credentials');
  }
  const blocked = await code(service.logIn('9.9.9.9', { email: 'aryan@example.com', password: 'wrong again' }));
  assert.equal(blocked?.status, 429);
  const stillBlocked = await code(service.logIn('9.9.9.9', { email: 'aryan@example.com', password: signUpBody.password }));
  assert.equal(stillBlocked?.status, 429, 'the right password must not get through, or the answer would reveal it');
  // The real owner, from another address, is not locked out by someone else's guessing.
  const owner = await service.logIn('4.4.4.4', { email: 'aryan@example.com', password: signUpBody.password });
  assert.equal(owner.user.email, 'aryan@example.com');
});

test('the lock lifts after the window, and a success clears earlier failures', async () => {
  const { service, advance } = setup();
  await service.signUp('1.1.1.1', signUpBody);
  for (let i = 0; i < LOGIN_PAIR_LIMIT; i += 1) {
    await code(service.logIn('9.9.9.9', { email: 'aryan@example.com', password: 'wrong' }));
  }
  advance(15 * 60 * 1000 + 1000);
  await service.logIn('9.9.9.9', { email: 'aryan@example.com', password: signUpBody.password });
  // Four more failures are now allowed again, because the success cleared the count.
  for (let i = 0; i < LOGIN_PAIR_LIMIT - 1; i += 1) {
    const error = await code(service.logIn('9.9.9.9', { email: 'aryan@example.com', password: 'wrong' }));
    assert.equal(error?.code, 'invalid_credentials');
  }
});

test('too many attempts from one address are stopped, whatever the email', async () => {
  const { service } = setup();
  for (let i = 0; i < LOGIN_IP_LIMIT; i += 1) {
    await code(service.logIn('8.8.8.8', { email: `person${i}@example.com`, password: 'wrong' }));
  }
  const error = await code(service.logIn('8.8.8.8', { email: 'another@example.com', password: 'wrong' }));
  assert.equal(error?.status, 429);
});

test('log in with missing details is a 400, not a 401', async () => {
  const { service } = setup();
  const error = await code(service.logIn('1.1.1.1', { email: '', password: '' }));
  assert.equal(error?.status, 400);
  assert.equal(error?.code, 'validation');
});

test('a valid session value returns the person', async () => {
  const { service } = setup();
  const grant = await service.signUp('1.1.1.1', signUpBody);
  const status = await service.getSession(grant.token);
  assert.equal(status?.user.email, 'aryan@example.com');
  assert.equal(status?.extended, false);
});

test('missing, malformed, and unknown session values all mean "not signed in"', async () => {
  const { service } = setup();
  await service.signUp('1.1.1.1', signUpBody);
  assert.equal(await service.getSession(undefined), null);
  assert.equal(await service.getSession(''), null);
  assert.equal(await service.getSession('short'), null);
  assert.equal(await service.getSession('x'.repeat(43)), null);
  assert.equal(await service.getSession("'; drop table users; --" + 'x'.repeat(30)), null);
});

test('a session ends after 14 days without use', async () => {
  const early = setup();
  const earlyGrant = await early.service.signUp('1.1.1.1', signUpBody);
  early.advance((SESSION_IDLE_DAYS - 1) * DAY);
  assert.notEqual(await early.service.getSession(earlyGrant.token), null);

  const late = setup();
  const lateGrant = await late.service.signUp('1.1.1.1', signUpBody);
  late.advance((SESSION_IDLE_DAYS + 1) * DAY);
  assert.equal(await late.service.getSession(lateGrant.token), null);
});

test('using a session within the 14 days keeps it alive past them', async () => {
  const { service, advance } = setup();
  const grant = await service.signUp('1.1.1.1', signUpBody);
  advance(13 * DAY);
  assert.notEqual(await service.getSession(grant.token), null);
  advance(2 * DAY);
  assert.notEqual(await service.getSession(grant.token), null, 'day 15, but it was used on day 13');
});

test('using a session extends it, but only once an hour', async () => {
  const { service, advance } = setup();
  const grant = await service.signUp('1.1.1.1', signUpBody);
  advance(REFRESH_AFTER_MS - 1000);
  assert.equal((await service.getSession(grant.token))?.extended, false);
  advance(2000);
  const refreshed = await service.getSession(grant.token);
  assert.equal(refreshed?.extended, true);
  assert.ok((refreshed?.expiresAt.getTime() ?? 0) > grant.expiresAt.getTime());
  // Straight afterwards, nothing more to do.
  assert.equal((await service.getSession(grant.token))?.extended, false);
});

test('however often it is used, a session never lasts past 90 days', async () => {
  const { service, advance } = setup();
  const grant = await service.signUp('1.1.1.1', signUpBody);
  const start = new Date('2026-10-30T10:00:00Z').getTime();
  let lastStatus = null;
  for (let day = 1; day <= SESSION_MAX_DAYS - 1; day += 1) {
    advance(DAY);
    lastStatus = await service.getSession(grant.token);
    assert.notEqual(lastStatus, null, `still signed in on day ${day}`);
  }
  assert.ok((lastStatus?.expiresAt.getTime() ?? 0) <= start + SESSION_MAX_DAYS * DAY);
  advance(2 * DAY);
  assert.equal(await service.getSession(grant.token), null);
});

test('signing out ends the session, and doing it twice is harmless', async () => {
  const { service } = setup();
  const grant = await service.signUp('1.1.1.1', signUpBody);
  await service.logOut(grant.token);
  assert.equal(await service.getSession(grant.token), null);
  await service.logOut(grant.token);
  await service.logOut(undefined);
  await service.logOut('garbage');
});

test('every sign-in gets its own new session', async () => {
  const { service, store } = setup();
  const first = await service.signUp('1.1.1.1', signUpBody);
  const second = await service.logIn('1.1.1.1', { email: 'aryan@example.com', password: signUpBody.password });
  assert.notEqual(first.token, second.token);
  assert.equal(store.sessions.size, 2);
});
