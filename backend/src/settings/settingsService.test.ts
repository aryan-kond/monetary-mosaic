import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError } from '../auth/errors.js';
import { createSettingsService } from './settingsService.js';
import type { SettingsStore } from './store.js';
import { MAX_HIDDEN_PER_LIST, type Budgets, type HiddenList } from './validation.js';

/** A stand-in for the database. Like the real one, every call only touches the given person's rows. */
class MemorySettingsStore implements SettingsStore {
  budgets = new Map<string, Budgets>();
  hidden: { userId: string; list: HiddenList; key: string }[] = [];

  async getBudgets(userId: string) { return this.budgets.get(userId) ?? null; }
  async saveBudgets(userId: string, budgets: Budgets) { this.budgets.set(userId, { monthlyBudget: budgets.monthlyBudget, categoryLimits: { ...budgets.categoryLimits } }); }
  async listHidden(userId: string) { return this.hidden.filter((h) => h.userId === userId).map(({ list, key }) => ({ list, key })); }
  async countHidden(userId: string, list: HiddenList) { return this.hidden.filter((h) => h.userId === userId && h.list === list).length; }
  async addHidden(userId: string, list: HiddenList, key: string) {
    if (!this.hidden.some((h) => h.userId === userId && h.list === list && h.key === key)) this.hidden.push({ userId, list, key });
  }
  async clearHidden(userId: string, list: HiddenList) { this.hidden = this.hidden.filter((h) => !(h.userId === userId && h.list === list)); }
}

const ALICE = 'alice';
const BOB = 'bob';
const failure = async (promise: Promise<unknown>) => { try { await promise; return null; } catch (e) { if (e instanceof AppError) return e; throw e; } };

function setup() {
  const store = new MemorySettingsStore();
  return { store, service: createSettingsService(store) };
}

test('a new account has no budget of its own and nothing hidden', async () => {
  const { service } = setup();
  assert.deepEqual(await service.snapshot(ALICE), { budgets: null, hidden: { recurring: [], unusual: [] } });
});

test('saving a budget replaces the whole thing, so a removed limit stays removed', async () => {
  const { service } = setup();
  await service.saveBudgets(ALICE, { monthlyBudget: 65000, categoryLimits: { housing: 21000, dining: 5000 } });
  await service.saveBudgets(ALICE, { monthlyBudget: 70000, categoryLimits: { housing: 21000 } });
  const { budgets } = await service.snapshot(ALICE);
  assert.deepEqual(budgets, { monthlyBudget: 70000, categoryLimits: { housing: 21000 } });
});

test('a bad budget is refused with a message, and saves nothing', async () => {
  const { service, store } = setup();
  const error = await failure(service.saveBudgets(ALICE, { monthlyBudget: -1, categoryLimits: { income: 5 } }));
  assert.equal(error?.status, 400);
  assert.equal(error?.code, 'validation');
  assert.ok(error?.fields?.monthlyBudget);
  assert.equal(store.budgets.size, 0);
});

test('hiding works, is repeatable, and restore clears only that list', async () => {
  const { service } = setup();
  await service.hide(ALICE, { list: 'recurring', key: 'netflix' });
  await service.hide(ALICE, { list: 'recurring', key: 'netflix' });
  await service.hide(ALICE, { list: 'recurring', key: 'jio' });
  await service.hide(ALICE, { list: 'unusual', key: 'zomato-1' });
  let { hidden } = await service.snapshot(ALICE);
  assert.deepEqual(hidden.recurring, ['netflix', 'jio']);
  assert.deepEqual(hidden.unusual, ['zomato-1']);
  await service.restoreHidden(ALICE, 'recurring');
  ({ hidden } = await service.snapshot(ALICE));
  assert.deepEqual(hidden, { recurring: [], unusual: ['zomato-1'] });
});

test('an unknown list is refused', async () => {
  const { service } = setup();
  assert.equal((await failure(service.hide(ALICE, { list: 'secrets', key: 'a' })))?.status, 400);
  assert.equal((await failure(service.restoreHidden(ALICE, 'secrets')))?.status, 400);
  assert.equal((await failure(service.restoreHidden(ALICE, undefined)))?.status, 400);
});

test('a list cannot grow without end', async () => {
  const { service, store } = setup();
  for (let i = 0; i < MAX_HIDDEN_PER_LIST; i += 1) store.hidden.push({ userId: ALICE, list: 'recurring', key: `k${i}` });
  const error = await failure(service.hide(ALICE, { list: 'recurring', key: 'one-more' }));
  assert.equal(error?.status, 409);
  assert.equal(error?.code, 'too_many_hidden');
  // Another list, and another person, are not affected.
  await service.hide(ALICE, { list: 'unusual', key: 'fine' });
  await service.hide(BOB, { list: 'recurring', key: 'fine' });
});

test('PRIVACY: one person never sees, or changes, another person\'s settings', async () => {
  const { service } = setup();
  await service.saveBudgets(ALICE, { monthlyBudget: 65000, categoryLimits: { housing: 21000 } });
  await service.hide(ALICE, { list: 'recurring', key: 'netflix' });

  assert.deepEqual(await service.snapshot(BOB), { budgets: null, hidden: { recurring: [], unusual: [] } });

  await service.saveBudgets(BOB, { monthlyBudget: 1, categoryLimits: {} });
  await service.restoreHidden(BOB, 'recurring');

  const alice = await service.snapshot(ALICE);
  assert.deepEqual(alice.budgets, { monthlyBudget: 65000, categoryLimits: { housing: 21000 } });
  assert.deepEqual(alice.hidden.recurring, ['netflix']);
});
