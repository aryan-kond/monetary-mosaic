import type { CategoryId } from './categories.js';
import type { NewRow } from './validation.js';

export interface TransactionRecord {
  id: string;
  merchant: string;
  /** YYYY-MM-DD. */
  date: string;
  categoryId: CategoryId;
  /** In rupees. */
  amount: number;
  direction: 'out' | 'in';
  needsReview: boolean;
  importId: string | null;
  isSample: boolean;
}

export interface ImportRecord {
  id: string;
  fileName: string;
  /** ISO timestamp. */
  importedAt: string;
  imported: number;
  skippedDuplicates: number;
  excluded: number;
  isSample: boolean;
  undoneAt: string | null;
}

export interface RuleRecord {
  key: string;
  merchant: string;
  categoryId: CategoryId;
}

/**
 * Everything the finance logic needs from the database. Every method takes the person's id first,
 * and only ever touches that person's rows.
 */
export interface FinanceStore {
  listTransactions(userId: string): Promise<TransactionRecord[]>;
  listImports(userId: string): Promise<ImportRecord[]>;
  listRules(userId: string): Promise<RuleRecord[]>;

  getTransaction(userId: string, id: string): Promise<TransactionRecord | null>;
  createImport(
    userId: string,
    input: { fileName: string; isSample: boolean; skippedDuplicates: number; excluded: number; rows: NewRow[] },
  ): Promise<{ import: ImportRecord; transactions: TransactionRecord[] }>;
  /** Returns null when the import is not theirs. Doing it twice is harmless. */
  undoImport(userId: string, importId: string): Promise<ImportRecord | null>;

  updateTransaction(
    userId: string,
    id: string,
    input: { merchant: string; date: string; categoryId: CategoryId; amount: number; needsReview: boolean },
  ): Promise<TransactionRecord | null>;
  /** Hides it for 30 days, so it can be restored. False when it is not theirs. */
  deleteTransaction(userId: string, id: string): Promise<boolean>;
  restoreTransaction(userId: string, id: string): Promise<TransactionRecord | null>;

  upsertRule(userId: string, rule: RuleRecord): Promise<void>;
  deleteRule(userId: string, key: string): Promise<boolean>;

  /** Returns null when they already have sample data. */
  addSampleData(userId: string, rows: NewRow[]): Promise<TransactionRecord[] | null>;
  removeSampleData(userId: string): Promise<void>;

  /** Permanently removes transactions that were deleted more than this many days ago. */
  purgeDeleted(olderThanDays: number): Promise<number>;
}
