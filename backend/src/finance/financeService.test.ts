import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError } from '../auth/errors.js';
import { createFinanceService } from './financeService.js';
import type { FinanceStore, ImportRecord, RuleRecord, TransactionRecord } from './store.js';
import type { NewRow } from './validation.js';

/** A stand-in for the database. Like the real one, every call only touches the given person's rows. */
class MemoryFinanceStore implements FinanceStore {
  txs: (TransactionRecord & { userId: string; deletedAt: number | null })[] = [];
  imports: (ImportRecord & { userId: string })[] = [];
  rules: (RuleRecord & { userId: string })[] = [];
  counter = 0;

  private toRecord(t: TransactionRecord & { userId: string; deletedAt: number | null }): TransactionRecord {
    const { userId: _u, deletedAt: _d, ...rest } = t; void _u; void _d;
    return rest;
  }
  private insertRows(userId: string, rows: NewRow[], importId: string | null, isSample: boolean) {
    return rows.map((r) => {
      this.counter += 1;
      const t = { id: `00000000-0000-4000-8000-${String(this.counter).padStart(12, '0')}`, userId, deletedAt: null, importId, isSample, merchant: r.merchant, date: r.date, categoryId: r.categoryId, amount: r.amount, direction: r.direction, needsReview: r.needsReview };
      this.txs.push(t);
      return this.toRecord(t);
    });
  }
  async listTransactions(userId: string) { return this.txs.filter((t) => t.userId === userId && t.deletedAt === null).map((t) => this.toRecord(t)); }
  async listImports(userId: string) { return this.imports.filter((i) => i.userId === userId).map(({ userId: _u, ...rest }) => { void _u; return rest; }); }
  async listRules(userId: string) { return this.rules.filter((r) => r.userId === userId).map(({ userId: _u, ...rest }) => { void _u; return rest; }); }
  async getTransaction(userId: string, id: string) {
    const t = this.txs.find((x) => x.id === id && x.userId === userId && x.deletedAt === null);
    return t ? this.toRecord(t) : null;
  }
  async createImport(userId: string, input: { fileName: string; isSample: boolean; skippedDuplicates: number; excluded: number; rows: NewRow[] }) {
    this.counter += 1;
    const record: ImportRecord & { userId: string } = { id: `11111111-1111-4111-8111-${String(this.counter).padStart(12, '0')}`, userId, fileName: input.fileName, importedAt: new Date(0).toISOString(), imported: input.rows.length, skippedDuplicates: input.skippedDuplicates, excluded: input.excluded, isSample: input.isSample, undoneAt: null };
    this.imports.push(record);
    const transactions = this.insertRows(userId, input.rows, record.id, input.isSample);
    const { userId: _u, ...rest } = record; void _u;
    return { import: rest, transactions };
  }
  async undoImport(userId: string, importId: string) {
    const record = this.imports.find((i) => i.id === importId && i.userId === userId);
    if (!record) return null;
    record.undoneAt = record.undoneAt ?? new Date(1).toISOString();
    this.txs = this.txs.filter((t) => !(t.importId === importId && t.userId === userId));
    const { userId: _u, ...rest } = record; void _u;
    return rest;
  }
  async updateTransaction(userId: string, id: string, input: { merchant: string; date: string; categoryId: TransactionRecord['categoryId']; amount: number; needsReview: boolean }) {
    const t = this.txs.find((x) => x.id === id && x.userId === userId && x.deletedAt === null);
    if (!t) return null;
    Object.assign(t, input);
    return this.toRecord(t);
  }
  async deleteTransaction(userId: string, id: string) {
    const t = this.txs.find((x) => x.id === id && x.userId === userId && x.deletedAt === null);
    if (!t) return false;
    t.deletedAt = 1;
    return true;
  }
  async restoreTransaction(userId: string, id: string) {
    const t = this.txs.find((x) => x.id === id && x.userId === userId && x.deletedAt !== null);
    if (!t) return null;
    t.deletedAt = null;
    return this.toRecord(t);
  }
  async upsertRule(userId: string, rule: RuleRecord) {
    const existing = this.rules.find((r) => r.userId === userId && r.key === rule.key);
    if (existing) Object.assign(existing, rule); else this.rules.push({ ...rule, userId });
  }
  async deleteRule(userId: string, key: string) {
    const before = this.rules.length;
    this.rules = this.rules.filter((r) => !(r.userId === userId && r.key === key));
    return this.rules.length < before;
  }
  async addSampleData(userId: string, rows: NewRow[]) {
    if (this.txs.some((t) => t.userId === userId && t.isSample && t.deletedAt === null)) return null;
    return this.insertRows(userId, rows, null, true);
  }
  async removeSampleData(userId: string) {
    this.txs = this.txs.filter((t) => !(t.userId === userId && t.isSample));
    this.imports = this.imports.filter((i) => !(i.userId === userId && i.isSample));
  }
  async purgeDeleted() { return 0; }
}

const ALICE = 'alice';
const BOB = 'bob';
const row = { merchant: 'Zomato', date: '2026-10-25', categoryId: 'dining', amount: 620, direction: 'out', needsReview: false };
const salary = { merchant: 'Salary', date: '2026-10-01', categoryId: 'income', amount: 125000, direction: 'in', needsReview: false };
const importBody = { fileName: 'oct.csv', skippedDuplicates: 0, excluded: 0, rows: [row, salary] };
const failure = async (promise: Promise<unknown>) => { try { await promise; return null; } catch (e) { if (e instanceof AppError) return e; throw e; } };

function setup() {
  const store = new MemoryFinanceStore();
  return { store, service: createFinanceService(store) };
}

test('a new account starts empty', async () => {
  const { service } = setup();
  assert.deepEqual(await service.snapshot(ALICE), { transactions: [], imports: [], rules: [] });
});

test('an import saves its rows and a history entry, in order', async () => {
  const { service } = setup();
  const result = await service.createImport(ALICE, importBody);
  assert.equal(result.transactions.length, 2);
  assert.equal(result.import.imported, 2);
  assert.equal(result.transactions[0].importId, result.import.id);
  const data = await service.snapshot(ALICE);
  assert.deepEqual(data.transactions.map((t) => t.merchant), ['Zomato', 'Salary']);
  assert.equal(data.imports.length, 1);
});

test('a bad import saves nothing', async () => {
  const { service, store } = setup();
  const error = await failure(service.createImport(ALICE, { ...importBody, rows: [row, { ...row, amount: -3 }] }));
  assert.equal(error?.status, 400);
  assert.equal(store.txs.length, 0);
  assert.equal(store.imports.length, 0);
});

test('PRIVACY: one person never sees another person\'s data', async () => {
  const { service } = setup();
  await service.createImport(ALICE, importBody);
  await service.saveRule(ALICE, { merchant: 'Zomato', categoryId: 'dining' });
  assert.deepEqual(await service.snapshot(BOB), { transactions: [], imports: [], rules: [] });
});

test('PRIVACY: nobody can edit, delete, restore, or undo another person\'s things', async () => {
  const { service } = setup();
  const alice = await service.createImport(ALICE, importBody);
  const id = alice.transactions[0].id;
  const details = { merchant: 'Hacked', date: '2026-10-25', categoryId: 'dining', amount: 1 };

  assert.equal((await failure(service.updateTransaction(BOB, id, details)))?.status, 404);
  assert.equal((await failure(service.deleteTransaction(BOB, id)))?.status, 404);
  assert.equal((await failure(service.restoreTransaction(BOB, id)))?.status, 404);
  assert.equal((await failure(service.undoImport(BOB, alice.import.id)))?.status, 404);
  assert.equal((await failure(service.deleteRule(BOB, 'zomato')))?.status, 404);

  // Nothing about Alice's data changed.
  const data = await service.snapshot(ALICE);
  assert.equal(data.transactions[0].merchant, 'Zomato');
  assert.equal(data.transactions.length, 2);
  assert.equal(data.imports[0].undoneAt, null);
});

test('ids that are not ids at all are "not found", not a crash', async () => {
  const { service } = setup();
  for (const id of ['', 'abc', '1; drop table transactions', '../../etc', 'x'.repeat(500)]) {
    assert.equal((await failure(service.deleteTransaction(ALICE, id)))?.status, 404);
    assert.equal((await failure(service.undoImport(ALICE, id)))?.status, 404);
    assert.equal((await failure(service.updateTransaction(ALICE, id, row)))?.status, 404);
  }
});

test('editing saves the new details and can clear the review flag', async () => {
  const { service } = setup();
  const result = await service.createImport(ALICE, { ...importBody, rows: [{ ...row, needsReview: true }] });
  const updated = await service.updateTransaction(ALICE, result.transactions[0].id, { merchant: 'Zomato Gold', date: '2026-10-24', categoryId: 'groceries', amount: 650.5 });
  assert.equal(updated.merchant, 'Zomato Gold');
  assert.equal(updated.categoryId, 'groceries');
  assert.equal(updated.amount, 650.5);
  assert.equal(updated.needsReview, false);
});

test('undoing an edit can put the review flag back', async () => {
  const { service } = setup();
  const result = await service.createImport(ALICE, { ...importBody, rows: [{ ...row, needsReview: true }] });
  const back = await service.updateTransaction(ALICE, result.transactions[0].id, { ...row, needsReview: true });
  assert.equal(back.needsReview, true);
});

test('income stays income, and spending cannot become income', async () => {
  const { service } = setup();
  const result = await service.createImport(ALICE, importBody);
  const [spend, income] = result.transactions;
  const toIncome = await failure(service.updateTransaction(ALICE, spend.id, { merchant: 'Zomato', date: '2026-10-25', categoryId: 'income', amount: 620 }));
  assert.equal(toIncome?.status, 400);
  const fromIncome = await failure(service.updateTransaction(ALICE, income.id, { merchant: 'Salary', date: '2026-10-01', categoryId: 'shopping', amount: 125000 }));
  assert.equal(fromIncome?.status, 400);
});

test('delete hides a transaction, and restore brings it back', async () => {
  const { service } = setup();
  const result = await service.createImport(ALICE, importBody);
  const id = result.transactions[0].id;
  await service.deleteTransaction(ALICE, id);
  assert.equal((await service.snapshot(ALICE)).transactions.length, 1);
  assert.equal((await failure(service.deleteTransaction(ALICE, id)))?.status, 404, 'deleting twice is not found');
  const restored = await service.restoreTransaction(ALICE, id);
  assert.equal(restored.merchant, 'Zomato');
  assert.equal((await service.snapshot(ALICE)).transactions.length, 2);
});

test('undoing an import removes its transactions and keeps a record that it was undone', async () => {
  const { service } = setup();
  const first = await service.createImport(ALICE, importBody);
  const second = await service.createImport(ALICE, { ...importBody, fileName: 'nov.csv', rows: [{ ...row, merchant: 'Swiggy' }] });
  const record = await service.undoImport(ALICE, first.import.id);
  assert.notEqual(record.undoneAt, null);
  const data = await service.snapshot(ALICE);
  assert.deepEqual(data.transactions.map((t) => t.merchant), ['Swiggy']);
  assert.equal(data.transactions[0].importId, second.import.id);
  assert.equal(data.imports.length, 2);
  // Doing it again changes nothing.
  assert.notEqual((await service.undoImport(ALICE, first.import.id)).undoneAt, null);
});

test('rules: saving the same merchant again replaces it, and delete removes it', async () => {
  const { service } = setup();
  await service.saveRule(ALICE, { merchant: 'Amazon', categoryId: 'shopping' });
  await service.saveRule(ALICE, { merchant: '  AMAZON ', categoryId: 'bills' });
  let rules = (await service.snapshot(ALICE)).rules;
  assert.equal(rules.length, 1);
  assert.deepEqual(rules[0], { key: 'amazon', merchant: 'AMAZON', categoryId: 'bills' });
  await service.deleteRule(ALICE, 'amazon');
  rules = (await service.snapshot(ALICE)).rules;
  assert.equal(rules.length, 0);
  assert.equal((await failure(service.deleteRule(ALICE, 'amazon')))?.status, 404);
  assert.equal((await failure(service.saveRule(ALICE, { merchant: 'X', categoryId: 'income' })))?.status, 400);
});

test('sample data: added once, flagged, and removable without touching real imports', async () => {
  const { service } = setup();
  await service.createImport(ALICE, importBody);
  const added = await service.addSampleData(ALICE, { rows: [row, { ...row, merchant: 'Swiggy' }] });
  assert.ok(added.every((t) => t.isSample && t.importId === null));
  assert.equal((await failure(service.addSampleData(ALICE, { rows: [row] })))?.code, 'sample_exists');
  await service.removeSampleData(ALICE);
  const data = await service.snapshot(ALICE);
  assert.equal(data.transactions.length, 2, 'the real import is untouched');
  assert.equal(data.transactions.some((t) => t.isSample), false);
  // After removing, it can be added again. Bob's sample data is separate from Alice's.
  assert.equal((await service.addSampleData(ALICE, { rows: [row] })).length, 1);
  assert.equal((await service.addSampleData(BOB, { rows: [row] })).length, 1);
  await service.removeSampleData(BOB);
  assert.equal((await service.snapshot(ALICE)).transactions.some((t) => t.isSample), true);
});
