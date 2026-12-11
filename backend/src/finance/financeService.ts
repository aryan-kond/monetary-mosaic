import { AppError } from '../auth/errors.js';
import type { FinanceStore } from './store.js';
import {
  isUuid,
  ruleKey,
  validateDetails,
  validateImport,
  validateRule,
  validateSampleRows,
  type Fields,
} from './validation.js';

const notFound = () => new AppError(404, 'not_found', 'That could not be found.');

const invalid = (fields: Fields) =>
  new AppError(400, 'validation', 'Check the details and try again.', { fields });

/** What a signed-in person can do with their transactions. It knows nothing about HTTP or Postgres. */
export function createFinanceService(store: FinanceStore) {
  async function snapshot(userId: string) {
    const [transactions, imports, rules] = await Promise.all([
      store.listTransactions(userId),
      store.listImports(userId),
      store.listRules(userId),
    ]);
    return { transactions, imports, rules };
  }

  async function createImport(userId: string, body: unknown) {
    const checked = validateImport(body);
    if (!checked.ok) throw invalid(checked.fields);
    return store.createImport(userId, checked.value);
  }

  async function undoImport(userId: string, importId: string) {
    if (!isUuid(importId)) throw notFound();
    const record = await store.undoImport(userId, importId);
    if (!record) throw notFound();
    return record;
  }

  async function updateTransaction(userId: string, id: string, body: unknown) {
    if (!isUuid(id)) throw notFound();
    const checked = validateDetails(body);
    if (!checked.ok) throw invalid(checked.fields);

    const existing = await store.getTransaction(userId, id);
    if (!existing) throw notFound();

    // Money in stays income, and spending stays out of the income category.
    if ((existing.direction === 'in') !== (checked.value.categoryId === 'income')) {
      throw invalid({
        categoryId:
          existing.direction === 'in' ? 'Income stays in the income category.' : 'Choose a spending category.',
      });
    }

    const updated = await store.updateTransaction(userId, id, checked.value);
    if (!updated) throw notFound();
    return updated;
  }

  async function deleteTransaction(userId: string, id: string) {
    if (!isUuid(id) || !(await store.deleteTransaction(userId, id))) throw notFound();
  }

  async function restoreTransaction(userId: string, id: string) {
    if (!isUuid(id)) throw notFound();
    const restored = await store.restoreTransaction(userId, id);
    if (!restored) throw notFound();
    return restored;
  }

  async function saveRule(userId: string, body: unknown) {
    const checked = validateRule(body);
    if (!checked.ok) throw invalid(checked.fields);
    const rule = {
      key: ruleKey(checked.value.merchant),
      merchant: checked.value.merchant,
      categoryId: checked.value.categoryId,
    };
    await store.upsertRule(userId, rule);
    return rule;
  }

  async function deleteRule(userId: string, key: unknown) {
    if (typeof key !== 'string' || key.trim() === '' || key.length > 120) throw notFound();
    if (!(await store.deleteRule(userId, key))) throw notFound();
  }

  async function addSampleData(userId: string, body: unknown) {
    const checked = validateSampleRows(body);
    if (!checked.ok) throw invalid(checked.fields);
    const added = await store.addSampleData(userId, checked.value);
    if (!added) throw new AppError(409, 'sample_exists', 'Sample data has already been added.');
    return added;
  }

  async function removeSampleData(userId: string) {
    await store.removeSampleData(userId);
  }

  return {
    snapshot,
    createImport,
    undoImport,
    updateTransaction,
    deleteTransaction,
    restoreTransaction,
    saveRule,
    deleteRule,
    addSampleData,
    removeSampleData,
  };
}

export type FinanceService = ReturnType<typeof createFinanceService>;
