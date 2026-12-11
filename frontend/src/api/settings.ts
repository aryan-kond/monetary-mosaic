import type { BudgetCategoryId } from '../data/budgets';
import { request } from './client';

export interface Budgets {
  /** In rupees. */
  monthlyBudget: number;
  /** In rupees. A category that is left out has no limit. */
  categoryLimits: Partial<Record<BudgetCategoryId, number>>;
}

/** The lists of things a person can hide. */
export type HiddenList = 'recurring' | 'unusual';

export interface Settings {
  /** Null until the person changes their budget, so the app's starting values apply. */
  budgets: Budgets | null;
  hidden: Record<HiddenList, string[]>;
}

export const fetchSettings = (): Promise<Settings> => request<Settings>('/settings');

/** Saves the whole budget at once. */
export async function saveBudgets(budgets: Budgets): Promise<Budgets> {
  const data = await request<{ budgets: Budgets }>('/budgets', { method: 'PUT', body: budgets });
  return data.budgets;
}

export const hideItem = (list: HiddenList, key: string): Promise<void> =>
  request<void>('/hidden', { method: 'POST', body: { list, key } });

/** Brings back everything hidden in one list. */
export const restoreHidden = (list: HiddenList): Promise<void> =>
  request<void>(`/hidden?list=${encodeURIComponent(list)}`, { method: 'DELETE' });
