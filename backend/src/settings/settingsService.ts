import { AppError } from '../auth/errors.js';
import type { Fields } from '../finance/validation.js';
import type { SettingsStore } from './store.js';
import {
  isHiddenList,
  MAX_HIDDEN_PER_LIST,
  validateBudgets,
  validateHidden,
  type HiddenList,
} from './validation.js';

const invalid = (fields: Fields) =>
  new AppError(400, 'validation', 'Check the details and try again.', { fields });

/** Budgets and hidden items. It knows nothing about HTTP or Postgres. */
export function createSettingsService(store: SettingsStore) {
  async function snapshot(userId: string) {
    const [budgets, rows] = await Promise.all([store.getBudgets(userId), store.listHidden(userId)]);
    const hidden: Record<HiddenList, string[]> = { recurring: [], unusual: [] };
    for (const row of rows) hidden[row.list].push(row.key);
    return { budgets, hidden };
  }

  async function saveBudgets(userId: string, body: unknown) {
    const checked = validateBudgets(body);
    if (!checked.ok) throw invalid(checked.fields);
    await store.saveBudgets(userId, checked.value);
    return checked.value;
  }

  async function hide(userId: string, body: unknown) {
    const checked = validateHidden(body);
    if (!checked.ok) throw invalid(checked.fields);
    const { list, key } = checked.value;
    if ((await store.countHidden(userId, list)) >= MAX_HIDDEN_PER_LIST) {
      throw new AppError(409, 'too_many_hidden', 'That list is full. Restore some items first.');
    }
    await store.addHidden(userId, list, key);
  }

  async function restoreHidden(userId: string, list: unknown) {
    if (!isHiddenList(list)) throw invalid({ list: 'Choose recurring or unusual.' });
    await store.clearHidden(userId, list);
  }

  return { snapshot, saveBudgets, hide, restoreHidden };
}

export type SettingsService = ReturnType<typeof createSettingsService>;
