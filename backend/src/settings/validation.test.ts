import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateBudgets, validateHidden } from './validation.js';

test('a normal budget is accepted, with paise', () => {
  const r = validateBudgets({ monthlyBudget: 65000.5, categoryLimits: { housing: 21000, dining: 5000.25 } });
  assert.deepEqual(r, { ok: true, value: { monthlyBudget: 65000.5, categoryLimits: { housing: 21000, dining: 5000.25 } } });
});

test('a budget with no limits at all is fine, and so is leaving the limits out', () => {
  assert.equal(validateBudgets({ monthlyBudget: 1000, categoryLimits: {} }).ok, true);
  const r = validateBudgets({ monthlyBudget: 1000 });
  assert.deepEqual(r, { ok: true, value: { monthlyBudget: 1000, categoryLimits: {} } });
});

test('the monthly budget must be a real positive amount', () => {
  for (const monthlyBudget of [0, -5, 1.005, NaN, Infinity, '65000', null, undefined, 100_000_000]) {
    assert.equal(validateBudgets({ monthlyBudget }).ok, false, String(monthlyBudget));
  }
});

test('limits: income, unknown categories, and bad amounts are refused', () => {
  assert.equal(validateBudgets({ monthlyBudget: 1, categoryLimits: { income: 5 } }).ok, false);
  assert.equal(validateBudgets({ monthlyBudget: 1, categoryLimits: { crypto: 5 } }).ok, false);
  assert.equal(validateBudgets({ monthlyBudget: 1, categoryLimits: { housing: -1 } }).ok, false);
  assert.equal(validateBudgets({ monthlyBudget: 1, categoryLimits: { housing: '5' } }).ok, false);
  assert.equal(validateBudgets({ monthlyBudget: 1, categoryLimits: [1, 2] }).ok, false);
  assert.equal(validateBudgets({ monthlyBudget: 1, categoryLimits: 'x' }).ok, false);
});

test('a hostile category name is refused and never echoed in full', () => {
  const r = validateBudgets({ monthlyBudget: 1, categoryLimits: { ['x'.repeat(500)]: 1 } });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.fields.categoryLimits.length < 100);
});

test('anything that is not an object is handled, not a crash', () => {
  for (const body of [null, undefined, 'x', 5, [], [1]]) {
    assert.equal(validateBudgets(body).ok, false);
    assert.equal(validateHidden(body).ok, false);
  }
});

test('hidden items need a known list and a sensible key', () => {
  assert.deepEqual(validateHidden({ list: 'recurring', key: 'netflix|monthly' }), { ok: true, value: { list: 'recurring', key: 'netflix|monthly' } });
  assert.equal(validateHidden({ list: 'unusual', key: 'abc' }).ok, true);
  assert.equal(validateHidden({ list: 'everything', key: 'abc' }).ok, false);
  assert.equal(validateHidden({ list: 'recurring', key: '' }).ok, false);
  assert.equal(validateHidden({ list: 'recurring', key: 'x'.repeat(301) }).ok, false);
  assert.equal(validateHidden({ list: 'recurring', key: 'bad\u0000key' }).ok, false);
  assert.equal(validateHidden({ list: 'recurring', key: 42 }).ok, false);
});
