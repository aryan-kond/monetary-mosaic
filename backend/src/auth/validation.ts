import { isCommonPassword } from './commonPasswords.js';

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_NAME_LENGTH = 80;
export const MAX_EMAIL_LENGTH = 254;
/** Far more than any real password, but small enough that nobody can send something huge to hash. */
const MAX_LOGIN_PASSWORD_LENGTH = 1024;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/;

export type Fields = Record<string, string>;
export type Validated<T> = { ok: true; value: T } | { ok: false; fields: Fields };

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
}

export interface LogInInput {
  email: string;
  password: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Tidies a name: one form of each letter, single spaces, nothing at the ends. */
export function cleanName(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Emails are stored in lower case, so "A@B.com" and "a@b.com" are the same account. */
export function cleanEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function checkEmail(raw: string, fields: Fields): string {
  const email = cleanEmail(raw);
  if (email === '') fields.email = 'Enter your email address.';
  else if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    fields.email = 'Enter a valid email address, for example name@example.com.';
  }
  return email;
}

export function validateSignUp(body: unknown): Validated<SignUpInput> {
  const input = isObject(body) ? body : {};
  const fields: Fields = {};

  const name = cleanName(asString(input.name));
  if (name === '') fields.name = 'Enter your name.';
  else if (name.length > MAX_NAME_LENGTH) fields.name = `Use ${MAX_NAME_LENGTH} characters or fewer.`;
  else if (CONTROL_CHARACTERS.test(name)) fields.name = 'Use letters, numbers, and spaces only.';

  const email = checkEmail(asString(input.email), fields);

  const password = asString(input.password);
  if (password === '') fields.password = 'Choose a password.';
  else if (password.length < MIN_PASSWORD_LENGTH) {
    fields.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  } else if (password.length > MAX_PASSWORD_LENGTH) {
    fields.password = `Use ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  } else if (isCommonPassword(password)) {
    fields.password = 'That password is too common. Choose another.';
  }

  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: { name, email, password } };
}

export function validateLogIn(body: unknown): Validated<LogInInput> {
  const input = isObject(body) ? body : {};
  const fields: Fields = {};

  const email = cleanEmail(asString(input.email));
  if (email === '') fields.email = 'Enter your email address.';
  else if (email.length > MAX_EMAIL_LENGTH) fields.email = 'That email address is too long.';

  const password = asString(input.password);
  if (password === '') fields.password = 'Enter your password.';
  else if (password.length > MAX_LOGIN_PASSWORD_LENGTH) fields.password = 'That password is too long.';

  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: { email, password } };
}
