import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ruleKey, validateDetails, validateImport, validateRule, validateSampleRows } from './validation.js';

const row = { merchant: 'Zomato', date: '2026-10-25', categoryId: 'dining', amount: 620, direction: 'out' };

test('details are accepted and tidied', () => {
  const r = validateDetails({ merchant: '  Big   Bazaar ', date: '2026-10-24', categoryId: 'groceries', amount: 312.4 });
  assert.deepEqual(r, { ok: true, value: { merchant: 'Big Bazaar', date: '2026-10-24', categoryId: 'groceries', amount: 312.4, needsReview: false } });
});

test('needsReview can be sent, and must be true or false', () => {
  const ok = validateDetails({ ...row, needsReview: true });
  assert.equal(ok.ok && ok.value.needsReview, true);
  assert.equal(validateDetails({ ...row, needsReview: 'yes' }).ok, false);
});

test('amounts: paise are fine, a third decimal place, zero, negatives, and huge values are not', () => {
  const amountOk = (amount: unknown) => validateDetails({ ...row, amount }).ok;
  assert.equal(amountOk(0.01), true);
  assert.equal(amountOk(312.4), true);
  assert.equal(amountOk(1250), true);
  assert.equal(amountOk(99_999_999.99), true);
  assert.equal(amountOk(1.005), false);
  assert.equal(amountOk(0), false);
  assert.equal(amountOk(-5), false);
  assert.equal(amountOk(100_000_000), false);
  assert.equal(amountOk('500'), false);
  assert.equal(amountOk(NaN), false);
  assert.equal(amountOk(Infinity), false);
  assert.equal(amountOk(null), false);
});

test('dates must be real calendar days between 2000 and 2100', () => {
  const dateOk = (date: unknown) => validateDetails({ ...row, date }).ok;
  assert.equal(dateOk('2026-10-25'), true);
  assert.equal(dateOk('2024-02-29'), true);
  assert.equal(dateOk('2026-02-29'), false);
  assert.equal(dateOk('2026-02-30'), false);
  assert.equal(dateOk('2026-13-01'), false);
  assert.equal(dateOk('1999-12-31'), false);
  assert.equal(dateOk('2101-01-01'), false);
  assert.equal(dateOk('25/10/2026'), false);
  assert.equal(dateOk('2026-10-25T00:00:00Z'), false);
  assert.equal(dateOk(20261025), false);
});

test('merchant: required, tidied, limited, and free of control characters', () => {
  const merchantOf = (merchant: unknown) => { const r = validateDetails({ ...row, merchant }); return r.ok ? r.value.merchant : r.fields.merchant; };
  assert.equal(merchantOf(''), 'Enter a merchant or description.');
  assert.equal(merchantOf('   '), 'Enter a merchant or description.');
  assert.equal(merchantOf('x'.repeat(121)), 'Use 120 characters or fewer.');
  assert.equal(merchantOf('x'.repeat(120)), 'x'.repeat(120));
  assert.equal(merchantOf('Bad\u0000Name'), 'Use letters, numbers, and spaces only.');
  assert.equal(merchantOf('Café Coffee Day'), 'Café Coffee Day');
  assert.equal(merchantOf(123), 'Enter a merchant or description.');
});

test('an unknown category is refused', () => {
  assert.equal(validateDetails({ ...row, categoryId: 'crypto' }).ok, false);
  assert.equal(validateDetails({ ...row, categoryId: undefined }).ok, false);
});

test('an import with good rows is accepted', () => {
  const r = validateImport({ fileName: 'oct.csv', skippedDuplicates: 1, excluded: 2, rows: [row, { ...row, merchant: 'Salary', categoryId: 'income', direction: 'in', amount: 125000 }] });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.rows.length, 2);
    assert.equal(r.value.isSample, false);
    assert.equal(r.value.skippedDuplicates, 1);
  }
});

test('money in must be income and income must be money in', () => {
  assert.equal(validateImport({ fileName: 'a.csv', rows: [{ ...row, direction: 'in' }] }).ok, false);
  assert.equal(validateImport({ fileName: 'a.csv', rows: [{ ...row, categoryId: 'income' }] }).ok, false);
  assert.equal(validateImport({ fileName: 'a.csv', rows: [{ ...row, direction: 'sideways' }] }).ok, false);
});

test('an import must have a file name and at least one row, and says which row is wrong', () => {
  assert.equal(validateImport({ rows: [row] }).ok, false);
  assert.equal(validateImport({ fileName: 'a.csv', rows: [] }).ok, false);
  assert.equal(validateImport({ fileName: 'a.csv' }).ok, false);
  const bad = validateImport({ fileName: 'a.csv', rows: [row, row, { ...row, amount: -1 }] });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.fields.rows, /^Transaction 3: /);
});

test('too many rows, and nonsense counts, are refused', () => {
  const many = Array.from({ length: 5001 }, () => row);
  assert.equal(validateImport({ fileName: 'a.csv', rows: many }).ok, false);
  assert.equal(validateImport({ fileName: 'a.csv', rows: Array.from({ length: 5000 }, () => row) }).ok, true);
  assert.equal(validateImport({ fileName: 'a.csv', rows: [row], excluded: -1 }).ok, false);
  assert.equal(validateImport({ fileName: 'a.csv', rows: [row], skippedDuplicates: 1.5 }).ok, false);
  assert.equal(validateImport({ fileName: 'a.csv', rows: [row], isSample: 'yes' }).ok, false);
});

test('anything that is not an object is handled, not a crash', () => {
  for (const body of [null, undefined, 'x', 5, [], [1]]) {
    assert.equal(validateImport(body).ok, false);
    assert.equal(validateDetails(body).ok, false);
    assert.equal(validateRule(body).ok, false);
    assert.equal(validateSampleRows(body).ok, false);
  }
});

test('rules: a merchant and a spending category, and the key is the merchant in lower case', () => {
  assert.deepEqual(validateRule({ merchant: ' Amazon  India ', categoryId: 'shopping' }), { ok: true, value: { merchant: 'Amazon India', categoryId: 'shopping' } });
  assert.equal(validateRule({ merchant: 'Salary', categoryId: 'income' }).ok, false);
  assert.equal(validateRule({ merchant: '', categoryId: 'shopping' }).ok, false);
  assert.equal(ruleKey('  Amazon India '), 'amazon india');
});
