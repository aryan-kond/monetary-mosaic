/**
 * A quick end-to-end check of the running backend. Start the backend first, then run: npm run smoke
 * It signs up two throwaway people and tries every endpoint, including the ways they must refuse.
 */
const BASE = process.env.SMOKE_URL ?? 'http://127.0.0.1:4000';
const stamp = Date.now();
const password = 'correct horse battery staple';

let failures = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ->  ${JSON.stringify(detail)}`}`);
}

/** One browser's cookies. */
interface Jar {
  cookie: string;
}

async function call(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: { body?: unknown; header?: boolean; jar?: Jar } = {},
) {
  const { body, header = true, jar } = options;
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(header ? { 'X-Requested-With': 'monetary-mosaic' } : {}),
      ...(jar && jar.cookie ? { Cookie: jar.cookie } : {}),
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
  return { status: response.status, json, setCookies: response.headers.getSetCookie(), text };
}

const sessionFrom = (setCookies: string[]) =>
  setCookies.find((value) => value.startsWith('mm_session='));

const row = (merchant: string, date: string, categoryId: string, amount: number, extra = {}) => ({
  merchant,
  date,
  categoryId,
  amount,
  direction: categoryId === 'income' ? 'in' : 'out',
  needsReview: false,
  ...extra,
});

try {
  const health = await call('GET', '/api/health');
  check('health: the server and the database are up', health.status === 200, health);

  // ---------- Accounts ----------
  const aliceEmail = `smoke-a-${stamp}@example.com`;
  const alice: Jar = { cookie: '' };

  const noHeader = await call('POST', '/api/auth/signup', {
    body: { name: 'Alice Smoke', email: aliceEmail, password },
    header: false,
  });
  check('signup without the safety header is refused (403 csrf)', noHeader.status === 403 && noHeader.json?.error?.code === 'csrf', noHeader);

  const weak = await call('POST', '/api/auth/signup', { body: { name: 'Alice Smoke', email: aliceEmail, password: 'password' } });
  check('signup with a common password is refused, with a message for that field', weak.status === 400 && typeof weak.json?.error?.fields?.password === 'string', weak);

  const signup = await call('POST', '/api/auth/signup', { body: { name: 'Alice Smoke', email: aliceEmail, password } });
  const signupCookie = sessionFrom(signup.setCookies);
  check('signup works (201) and returns the person', signup.status === 201 && signup.json?.user?.email === aliceEmail && signup.json?.user?.name === 'Alice Smoke', signup);
  check('signup never sends the password back', !signup.text.includes(password));
  check('the session cookie is HttpOnly and SameSite=Lax', !!signupCookie && /httponly/i.test(signupCookie) && /samesite=lax/i.test(signupCookie), signupCookie);
  alice.cookie = signupCookie ? signupCookie.split(';')[0] : '';

  const me = await call('GET', '/api/auth/me', { jar: alice });
  check('me: signed in after signing up', me.status === 200 && me.json?.user?.email === aliceEmail, me);

  const duplicate = await call('POST', '/api/auth/signup', { body: { name: 'Someone Else', email: aliceEmail.toUpperCase(), password } });
  check('signing up with the same email again is refused (409)', duplicate.status === 409 && duplicate.json?.error?.code === 'email_taken', duplicate);

  const wrong = await call('POST', '/api/auth/login', { body: { email: aliceEmail, password: 'not the password' } });
  const unknown = await call('POST', '/api/auth/login', { body: { email: `nobody-${stamp}@example.com`, password: 'not the password' } });
  check('login with a wrong password is refused (401)', wrong.status === 401 && wrong.json?.error?.code === 'invalid_credentials', wrong);
  check('a wrong email gets exactly the same answer', unknown.status === wrong.status && unknown.json?.error?.message === wrong.json?.error?.message, unknown);

  const badJson = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'monetary-mosaic' },
    body: '{not json',
  });
  check('broken JSON is a clean 400, not a crash', badJson.status === 400, badJson.status);

  // ---------- Data: signed out ----------
  const signedOutData = await call('GET', '/api/data');
  check('data: signed out gets 401', signedOutData.status === 401, signedOutData);
  const signedOutImport = await call('POST', '/api/imports', { body: { fileName: 'x.csv', rows: [row('A', '2026-10-01', 'other', 1)] } });
  check('importing while signed out gets 401', signedOutImport.status === 401, signedOutImport);

  // ---------- Data: a new account is empty ----------
  const empty = await call('GET', '/api/data', { jar: alice });
  check('data: a new account has nothing yet', empty.status === 200 && empty.json?.transactions?.length === 0 && empty.json?.imports?.length === 0 && empty.json?.rules?.length === 0, empty);

  // ---------- Import ----------
  const rows = [
    row('Zomato', '2026-10-25', 'dining', 620),
    row('Big Bazaar', '2026-10-24', 'groceries', 312.4, { needsReview: true }),
    row('Salary', '2026-10-01', 'income', 125000),
  ];
  const imported = await call('POST', '/api/imports', { jar: alice, body: { fileName: 'oct.csv', skippedDuplicates: 1, excluded: 0, rows } });
  check('import works (201)', imported.status === 201 && imported.json?.transactions?.length === 3 && imported.json?.import?.imported === 3, imported);
  const created = imported.json?.transactions ?? [];
  check('amounts come back exactly, including paise', created[1]?.amount === 312.4 && created[0]?.amount === 620 && created[2]?.amount === 125000, created.map((t: any) => t.amount));
  check('dates come back as plain dates, not shifted by a time zone', created[0]?.date === '2026-10-25' && created[2]?.date === '2026-10-01', created.map((t: any) => t.date));
  check('the review flag is kept', created[1]?.needsReview === true && created[0]?.needsReview === false);

  const afterImport = await call('GET', '/api/data', { jar: alice });
  const listed = afterImport.json?.transactions ?? [];
  check('data: the rows are saved, in the order they were imported', listed.map((t: any) => t.merchant).join() === 'Zomato,Big Bazaar,Salary' && afterImport.json?.imports?.length === 1, listed.map((t: any) => t.merchant));
  check('the history records the counts', afterImport.json?.imports?.[0]?.skippedDuplicates === 1 && afterImport.json?.imports?.[0]?.fileName === 'oct.csv', afterImport.json?.imports);

  const badRow = await call('POST', '/api/imports', { jar: alice, body: { fileName: 'bad.csv', rows: [row('Ok', '2026-10-01', 'other', 5), row('Bad', '2026-10-01', 'other', -5)] } });
  check('an import with one bad row is refused, and says which row', badRow.status === 400 && /^Transaction 2:/.test(badRow.json?.error?.fields?.rows ?? ''), badRow);
  const wrongSide = await call('POST', '/api/imports', { jar: alice, body: { fileName: 'bad.csv', rows: [{ ...row('X', '2026-10-01', 'income', 5), direction: 'out' }] } });
  check('money out cannot be income', wrongSide.status === 400, wrongSide);
  const stillThree = await call('GET', '/api/data', { jar: alice });
  check('a refused import saves nothing', stillThree.json?.transactions?.length === 3 && stillThree.json?.imports?.length === 1, stillThree.json);

  // ---------- Edit ----------
  const reviewId = created[1].id;
  const edited = await call('PATCH', `/api/transactions/${reviewId}`, { jar: alice, body: { merchant: 'Big Bazaar Mumbai', date: '2026-10-24', categoryId: 'shopping', amount: 350.5 } });
  check('edit works, and clears the review flag', edited.status === 200 && edited.json?.transaction?.merchant === 'Big Bazaar Mumbai' && edited.json?.transaction?.categoryId === 'shopping' && edited.json?.transaction?.amount === 350.5 && edited.json?.transaction?.needsReview === false, edited);
  const undoEdit = await call('PATCH', `/api/transactions/${reviewId}`, { jar: alice, body: { merchant: 'Big Bazaar', date: '2026-10-24', categoryId: 'groceries', amount: 312.4, needsReview: true } });
  check('undoing an edit can put the review flag back', undoEdit.status === 200 && undoEdit.json?.transaction?.needsReview === true && undoEdit.json?.transaction?.amount === 312.4, undoEdit);
  const badEdit = await call('PATCH', `/api/transactions/${reviewId}`, { jar: alice, body: { merchant: 'X', date: '2026-02-30', categoryId: 'groceries', amount: 5 } });
  check('an impossible date is refused', badEdit.status === 400 && !!badEdit.json?.error?.fields?.date, badEdit);
  const toIncome = await call('PATCH', `/api/transactions/${reviewId}`, { jar: alice, body: { merchant: 'X', date: '2026-10-24', categoryId: 'income', amount: 5 } });
  check('spending cannot be turned into income', toIncome.status === 400, toIncome);

  // ---------- Another account cannot touch any of it ----------
  const bobEmail = `smoke-b-${stamp}@example.com`;
  const bob: Jar = { cookie: '' };
  const bobSignup = await call('POST', '/api/auth/signup', { body: { name: 'Bob Smoke', email: bobEmail, password } });
  const bobCookie = sessionFrom(bobSignup.setCookies);
  bob.cookie = bobCookie ? bobCookie.split(';')[0] : '';
  check('a second account can sign up', bobSignup.status === 201 && !!bob.cookie, bobSignup);

  const bobData = await call('GET', '/api/data', { jar: bob });
  check('PRIVACY: the second account sees none of the first one\'s data', bobData.status === 200 && bobData.json?.transactions?.length === 0 && bobData.json?.imports?.length === 0, bobData.json);
  const bobEdit = await call('PATCH', `/api/transactions/${reviewId}`, { jar: bob, body: { merchant: 'Hacked', date: '2026-10-24', categoryId: 'other', amount: 1 } });
  check('PRIVACY: it cannot edit them (404)', bobEdit.status === 404, bobEdit);
  const bobDelete = await call('DELETE', `/api/transactions/${reviewId}`, { jar: bob });
  check('PRIVACY: it cannot delete them (404)', bobDelete.status === 404, bobDelete);
  const bobRestore = await call('POST', `/api/transactions/${reviewId}/restore`, { jar: bob });
  check('PRIVACY: it cannot restore them (404)', bobRestore.status === 404, bobRestore);
  const bobUndo = await call('POST', `/api/imports/${imported.json?.import?.id}/undo`, { jar: bob });
  check('PRIVACY: it cannot undo the first one\'s import (404)', bobUndo.status === 404, bobUndo);
  const bobSql = await call('DELETE', `/api/transactions/${encodeURIComponent("' or '1'='1")}`, { jar: bob });
  check('an id made of SQL is just "not found"', bobSql.status === 404, bobSql);
  const aliceIntact = await call('GET', '/api/data', { jar: alice });
  check('the first account\'s data is unchanged', aliceIntact.json?.transactions?.length === 3 && aliceIntact.json?.transactions?.[1]?.merchant === 'Big Bazaar', aliceIntact.json);

  // ---------- Delete and restore ----------
  const deleted = await call('DELETE', `/api/transactions/${created[0].id}`, { jar: alice });
  check('delete works (204)', deleted.status === 204, deleted);
  const afterDelete = await call('GET', '/api/data', { jar: alice });
  check('a deleted transaction is gone from the list', afterDelete.json?.transactions?.length === 2 && !afterDelete.json?.transactions?.some((t: any) => t.id === created[0].id), afterDelete.json);
  const restored = await call('POST', `/api/transactions/${created[0].id}/restore`, { jar: alice });
  check('restore works', restored.status === 200 && restored.json?.transaction?.merchant === 'Zomato', restored);
  const afterRestore = await call('GET', '/api/data', { jar: alice });
  check('a restored transaction is back in its original place', afterRestore.json?.transactions?.map((t: any) => t.merchant).join() === 'Zomato,Big Bazaar,Salary', afterRestore.json?.transactions?.map((t: any) => t.merchant));

  // ---------- Rules ----------
  const rule = await call('PUT', '/api/rules', { jar: alice, body: { merchant: 'Amazon India', categoryId: 'shopping' } });
  check('saving a rule works', rule.status === 200 && rule.json?.rule?.key === 'amazon india', rule);
  const ruleAgain = await call('PUT', '/api/rules', { jar: alice, body: { merchant: 'AMAZON INDIA', categoryId: 'bills' } });
  const withRule = await call('GET', '/api/data', { jar: alice });
  check('saving the same merchant again replaces the rule', ruleAgain.status === 200 && withRule.json?.rules?.length === 1 && withRule.json?.rules?.[0]?.categoryId === 'bills', withRule.json?.rules);
  const bobRule = await call('DELETE', '/api/rules?key=amazon%20india', { jar: bob });
  check('PRIVACY: it cannot delete the first account\'s rule (404)', bobRule.status === 404, bobRule);
  const ruleGone = await call('DELETE', '/api/rules?key=amazon%20india', { jar: alice });
  check('deleting a rule works (204)', ruleGone.status === 204, ruleGone);

  // ---------- Undo an import ----------
  const undone = await call('POST', `/api/imports/${imported.json.import.id}/undo`, { jar: alice });
  check('undoing an import works, and records that it was undone', undone.status === 200 && !!undone.json?.import?.undoneAt, undone);
  const afterUndo = await call('GET', '/api/data', { jar: alice });
  check('undoing an import removes its transactions, and keeps its history entry', afterUndo.json?.transactions?.length === 0 && afterUndo.json?.imports?.length === 1, afterUndo.json);

  // ---------- Sample data ----------
  const sampleRows = [row('Rent', '2026-10-01', 'housing', 16000), row('Salary', '2026-10-01', 'income', 125000)];
  const sample = await call('POST', '/api/sample-data', { jar: alice, body: { rows: sampleRows } });
  check('adding sample data works, and flags it', sample.status === 201 && sample.json?.transactions?.length === 2 && sample.json.transactions.every((t: any) => t.isSample === true), sample);
  const sampleAgain = await call('POST', '/api/sample-data', { jar: alice, body: { rows: sampleRows } });
  check('adding it twice is refused (409)', sampleAgain.status === 409 && sampleAgain.json?.error?.code === 'sample_exists', sampleAgain);
  const bobSample = await call('POST', '/api/sample-data', { jar: bob, body: { rows: sampleRows } });
  check('the second account has its own sample data', bobSample.status === 201, bobSample);
  const sampleGone = await call('DELETE', '/api/sample-data', { jar: alice });
  const afterSample = await call('GET', '/api/data', { jar: alice });
  const bobAfter = await call('GET', '/api/data', { jar: bob });
  check('removing sample data works, and leaves the other account\'s alone', sampleGone.status === 204 && afterSample.json?.transactions?.length === 0 && bobAfter.json?.transactions?.length === 2, { a: afterSample.json?.transactions?.length, b: bobAfter.json?.transactions?.length });

  // ---------- Budgets ----------
  const noSettings = await call('GET', '/api/settings');
  check('settings: signed out gets 401', noSettings.status === 401, noSettings);
  const startSettings = await call('GET', '/api/settings', { jar: alice });
  check('settings: a new account has no budget of its own, and nothing hidden', startSettings.status === 200 && startSettings.json?.budgets === null && startSettings.json?.hidden?.recurring?.length === 0 && startSettings.json?.hidden?.unusual?.length === 0, startSettings.json);

  const savedBudget = await call('PUT', '/api/budgets', { jar: alice, body: { monthlyBudget: 72000.5, categoryLimits: { housing: 21000, dining: 4500.25 } } });
  check('saving a budget works', savedBudget.status === 200 && savedBudget.json?.budgets?.monthlyBudget === 72000.5, savedBudget);
  const readBudget = await call('GET', '/api/settings', { jar: alice });
  check('the budget comes back exactly, including paise', readBudget.json?.budgets?.monthlyBudget === 72000.5 && readBudget.json?.budgets?.categoryLimits?.dining === 4500.25 && readBudget.json?.budgets?.categoryLimits?.housing === 21000, readBudget.json?.budgets);
  const fewerLimits = await call('PUT', '/api/budgets', { jar: alice, body: { monthlyBudget: 72000.5, categoryLimits: { housing: 21000 } } });
  const afterRemove = await call('GET', '/api/settings', { jar: alice });
  check('a limit that is left out is removed, and stays removed', fewerLimits.status === 200 && afterRemove.json?.budgets?.categoryLimits?.dining === undefined && afterRemove.json?.budgets?.categoryLimits?.housing === 21000, afterRemove.json?.budgets);
  const badBudget = await call('PUT', '/api/budgets', { jar: alice, body: { monthlyBudget: -5, categoryLimits: { income: 10 } } });
  check('a bad budget is refused, with a message', badBudget.status === 400 && !!badBudget.json?.error?.fields?.monthlyBudget, badBudget);
  const unknownCategory = await call('PUT', '/api/budgets', { jar: alice, body: { monthlyBudget: 1000, categoryLimits: { crypto: 10 } } });
  check('a limit for an unknown category is refused', unknownCategory.status === 400, unknownCategory);
  const afterBad = await call('GET', '/api/settings', { jar: alice });
  check('a refused budget changes nothing', afterBad.json?.budgets?.monthlyBudget === 72000.5, afterBad.json?.budgets);
  const bobSettings = await call('GET', '/api/settings', { jar: bob });
  check('PRIVACY: the second account sees none of the first one\'s budget', bobSettings.status === 200 && bobSettings.json?.budgets === null, bobSettings.json);

  // ---------- Hidden items ----------
  const hide1 = await call('POST', '/api/hidden', { jar: alice, body: { list: 'recurring', key: 'netflix|monthly' } });
  const hide2 = await call('POST', '/api/hidden', { jar: alice, body: { list: 'recurring', key: 'netflix|monthly' } });
  const hide3 = await call('POST', '/api/hidden', { jar: alice, body: { list: 'unusual', key: 'zomato-2026-10-25' } });
  check('hiding works (204), and hiding the same thing twice is harmless', hide1.status === 204 && hide2.status === 204 && hide3.status === 204, [hide1.status, hide2.status, hide3.status]);
  const hiddenNow = await call('GET', '/api/settings', { jar: alice });
  check('hidden items are saved in their own lists', hiddenNow.json?.hidden?.recurring?.length === 1 && hiddenNow.json?.hidden?.recurring?.[0] === 'netflix|monthly' && hiddenNow.json?.hidden?.unusual?.length === 1, hiddenNow.json?.hidden);
  const badList = await call('POST', '/api/hidden', { jar: alice, body: { list: 'secrets', key: 'a' } });
  check('an unknown list is refused', badList.status === 400, badList);
  const bobHidden = await call('GET', '/api/settings', { jar: bob });
  check('PRIVACY: the second account sees nothing hidden', bobHidden.json?.hidden?.recurring?.length === 0 && bobHidden.json?.hidden?.unusual?.length === 0, bobHidden.json?.hidden);
  const bobClear = await call('DELETE', '/api/hidden?list=recurring', { jar: bob });
  const stillHidden = await call('GET', '/api/settings', { jar: alice });
  check('PRIVACY: it cannot restore the first account\'s hidden items', bobClear.status === 204 && stillHidden.json?.hidden?.recurring?.length === 1, stillHidden.json?.hidden);
  const restoredHidden = await call('DELETE', '/api/hidden?list=recurring', { jar: alice });
  const afterRestoreHidden = await call('GET', '/api/settings', { jar: alice });
  check('restoring clears only that list', restoredHidden.status === 204 && afterRestoreHidden.json?.hidden?.recurring?.length === 0 && afterRestoreHidden.json?.hidden?.unusual?.length === 1, afterRestoreHidden.json?.hidden);
  const badRestore = await call('DELETE', '/api/hidden?list=nope', { jar: alice });
  check('restoring an unknown list is refused', badRestore.status === 400, badRestore);

  // ---------- Signing out ----------
  const out = await call('POST', '/api/auth/logout', { jar: alice });
  check('logout works (204)', out.status === 204, out);
  const dataAfterOut = await call('GET', '/api/data', { jar: alice });
  check('after logging out, data needs a sign-in again (401)', dataAfterOut.status === 401, dataAfterOut);
} catch (error) {
  failures += 1;
  console.error('\nCould not reach the backend. Is it running (npm run dev) on', BASE, '?\n', error);
}

console.log(failures === 0 ? '\nEverything passed.' : `\n${failures} check(s) failed.`);
console.log(`\nTo remove the test people it created, run this in psql:\n  delete from users where email like 'smoke-%@example.com';`);
process.exitCode = failures === 0 ? 0 : 1;
