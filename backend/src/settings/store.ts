import type { Budgets, HiddenList } from './validation.js';

/** Everything the settings logic needs from the database. Every method is limited to one person. */
export interface SettingsStore {
  /** Null when the person has never set a budget, so the app's starting values apply. */
  getBudgets(userId: string): Promise<Budgets | null>;
  /** Replaces the whole budget: the monthly figure, and every category limit. */
  saveBudgets(userId: string, budgets: Budgets): Promise<void>;

  listHidden(userId: string): Promise<{ list: HiddenList; key: string }[]>;
  countHidden(userId: string, list: HiddenList): Promise<number>;
  /** Hiding something already hidden is fine. */
  addHidden(userId: string, list: HiddenList, key: string): Promise<void>;
  clearHidden(userId: string, list: HiddenList): Promise<void>;
}
