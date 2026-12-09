import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateLogIn, validateSignUp } from './validation.js';

const good = { name: 'Aryan Kondhalkar', email: 'aryan@example.com', password: 'correct horse battery' };

test('a good sign-up is accepted and tidied', () => {
  const result = validateSignUp({ name: '  Aryan   Kondhalkar ', email: '  ARYAN@Example.COM ', password: good.password });
  assert.deepEqual(result, { ok: true, value: { name: 'Aryan Kondhalkar', email: 'aryan@example.com', password: good.password } });
});

test('every problem is reported at once, with the same words the screens use', () => {
  const result = validateSignUp({});
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.fields.name, 'Enter your name.');
    assert.equal(result.fields.email, 'Enter your email address.');
    assert.equal(result.fields.password, 'Choose a password.');
  }
});

test('the body being something other than an object is handled', () => {
  for (const body of [null, undefined, 'text', 42, [], [1, 2]]) {
    assert.equal(validateSignUp(body).ok, false);
    assert.equal(validateLogIn(body).ok, false);
  }
});

test('password length: 7 is too short, 8 and 128 are fine, 129 is too long', () => {
  const run = (password: string) => validateSignUp({ ...good, password });
  const fieldsOf = (password: string) => { const r = run(password); return r.ok ? {} : r.fields; };
  assert.equal(fieldsOf('x7chars').password, 'Use at least 8 characters.');
  assert.equal(run('Zq7!mK2p').ok, true);
  assert.equal(run('Zq7!mK2p'.repeat(16)).ok, true);
  assert.equal(fieldsOf('Zq7!mK2p'.repeat(16) + 'x').password, 'Use 128 characters or fewer.');
});

test('very common passwords are refused, in any letter case', () => {
  for (const password of ['password', 'PassWord123', '12345678', 'qwertyui', 'aaaaaaaa', '99999999', 'MonetaryMosaic']) {
    const r = validateSignUp({ ...good, password });
    assert.equal(r.ok, false, password);
    if (!r.ok) assert.equal(r.fields.password, 'That password is too common. Choose another.');
  }
});

test('a long passphrase with spaces is welcome', () => {
  assert.equal(validateSignUp({ ...good, password: 'a b c d e f g h' }).ok, true);
});

test('names: accents and other scripts are fine, control characters are not, 81 characters is too long', () => {
  const nameResult = (name: string) => { const r = validateSignUp({ ...good, name }); return r.ok ? r.value.name : r.fields.name; };
  assert.equal(nameResult('Émile Zola'), 'Émile Zola');
  assert.equal(nameResult('आर्यन कोंडाळकर'), 'आर्यन कोंडाळकर');
  assert.equal(nameResult('Bad\u0000Name'), 'Use letters, numbers, and spaces only.');
  assert.equal(nameResult('x'.repeat(81)), 'Use 80 characters or fewer.');
  assert.equal(nameResult('x'.repeat(80)), 'x'.repeat(80));
});

test('emails: bad formats and over-long addresses are refused', () => {
  const emailError = (email: string) => { const r = validateSignUp({ ...good, email }); return r.ok ? null : r.fields.email; };
  assert.equal(emailError('nope'), 'Enter a valid email address, for example name@example.com.');
  assert.equal(emailError('a@b'), 'Enter a valid email address, for example name@example.com.');
  assert.equal(emailError('a b@c.com'), 'Enter a valid email address, for example name@example.com.');
  assert.equal(emailError('a'.repeat(250) + '@b.co'), 'Enter a valid email address, for example name@example.com.');
  assert.equal(emailError('ok@example.com'), null);
});

test('values that are not text are treated as empty, not as a crash', () => {
  const r = validateSignUp({ name: { x: 1 }, email: ['a@b.co'], password: 12345678 });
  assert.equal(r.ok, false);
});

test('log in: email and password are required, and a huge password is refused before it is hashed', () => {
  assert.equal(validateLogIn({ email: 'a@b.co', password: 'x' }).ok, true);
  const empty = validateLogIn({ email: '', password: '' });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.deepEqual(Object.keys(empty.fields).sort(), ['email', 'password']);
  const huge = validateLogIn({ email: 'a@b.co', password: 'x'.repeat(1025) });
  assert.equal(huge.ok, false);
});

test('log in does not judge the email format, so a wrong address looks like any other wrong answer', () => {
  assert.equal(validateLogIn({ email: 'not-an-email', password: 'x' }).ok, true);
});
