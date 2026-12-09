/**
 * A quick end-to-end check of the running backend. Start the backend first, then run: npm run smoke
 * It signs up a throwaway person and tries every endpoint, including the ways they should refuse.
 */
const BASE = process.env.SMOKE_URL ?? 'http://127.0.0.1:4000';
const email = `smoke-${Date.now()}@example.com`;
const password = 'correct horse battery staple';

let cookie = '';
let failures = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ->  ${JSON.stringify(detail)}`}`);
}

async function call(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; header?: boolean; withCookie?: boolean } = {},
) {
  const { body, header = true, withCookie = true } = options;
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(header ? { 'X-Requested-With': 'monetary-mosaic' } : {}),
      ...(withCookie && cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON.
  }
  const setCookies = response.headers.getSetCookie();
  return { status: response.status, json, setCookies, text };
}

const sessionFrom = (setCookies: string[]) =>
  setCookies.find((value) => value.startsWith('mm_session='));

try {
  const health = await call('GET', '/api/health');
  check('health: the server and the database are up', health.status === 200, health);

  const noHeader = await call('POST', '/api/auth/signup', {
    body: { name: 'Smoke Test', email, password },
    header: false,
  });
  check('signup without the safety header is refused (403 csrf)', noHeader.status === 403 && noHeader.json?.error?.code === 'csrf', noHeader);

  const weak = await call('POST', '/api/auth/signup', { body: { name: 'Smoke Test', email, password: 'password' } });
  check('signup with a common password is refused, with a message for that field', weak.status === 400 && typeof weak.json?.error?.fields?.password === 'string', weak);

  const signup = await call('POST', '/api/auth/signup', { body: { name: 'Smoke Test', email, password } });
  const signupCookie = sessionFrom(signup.setCookies);
  check('signup works (201) and returns the person', signup.status === 201 && signup.json?.user?.email === email && signup.json?.user?.name === 'Smoke Test', signup);
  check('signup never sends the password back', !signup.text.includes(password));
  check('the session cookie is HttpOnly and SameSite=Lax', !!signupCookie && /httponly/i.test(signupCookie) && /samesite=lax/i.test(signupCookie), signupCookie);
  cookie = signupCookie ? signupCookie.split(';')[0] : '';

  const me = await call('GET', '/api/auth/me');
  check('me: signed in after signing up', me.status === 200 && me.json?.user?.email === email, me);

  const duplicate = await call('POST', '/api/auth/signup', { body: { name: 'Someone Else', email: email.toUpperCase(), password } });
  check('signing up with the same email again is refused (409)', duplicate.status === 409 && duplicate.json?.error?.code === 'email_taken', duplicate);

  const out = await call('POST', '/api/auth/logout');
  check('logout works (204)', out.status === 204, out);
  const meAfter = await call('GET', '/api/auth/me');
  check('me: signed out after logging out (401)', meAfter.status === 401 && meAfter.json?.error?.code === 'unauthorized', meAfter);

  const wrong = await call('POST', '/api/auth/login', { body: { email, password: 'not the password' }, withCookie: false });
  const unknown = await call('POST', '/api/auth/login', { body: { email: `nobody-${Date.now()}@example.com`, password: 'not the password' }, withCookie: false });
  check('login with a wrong password is refused (401)', wrong.status === 401 && wrong.json?.error?.code === 'invalid_credentials', wrong);
  check('a wrong email gets exactly the same answer', unknown.status === wrong.status && unknown.json?.error?.message === wrong.json?.error?.message, unknown);

  const login = await call('POST', '/api/auth/login', { body: { email: email.toUpperCase(), password }, withCookie: false });
  const loginCookie = sessionFrom(login.setCookies);
  check('login with the right details works (200), whatever the email letter case', login.status === 200 && login.json?.user?.email === email, login);
  check('a new session is created, not the old one reused', !!loginCookie && loginCookie.split(';')[0] !== signupCookie?.split(';')[0]);
  cookie = loginCookie ? loginCookie.split(';')[0] : '';

  const meAgain = await call('GET', '/api/auth/me');
  check('me: signed in after logging in', meAgain.status === 200, meAgain);

  const noCookie = await call('GET', '/api/auth/me', { withCookie: false });
  check('me without a cookie is 401', noCookie.status === 401, noCookie);

  const badJson = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'monetary-mosaic' },
    body: '{not json',
  });
  check('broken JSON is a clean 400, not a crash', badJson.status === 400, badJson.status);
} catch (error) {
  failures += 1;
  console.error('\nCould not reach the backend. Is it running (npm run dev) on', BASE, '?\n', error);
}

console.log(failures === 0 ? '\nEverything passed.' : `\n${failures} check(s) failed.`);
console.log(`\nTo remove the test people it created, run this in psql:\n  delete from users where email like 'smoke-%@example.com';`);
process.exitCode = failures === 0 ? 0 : 1;
