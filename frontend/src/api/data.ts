import type { CategoryId } from '../data/categories';
import type { Transaction } from '../data/transactions';
import { request } from './client';

/** One line of import history. */
export interface ImportRecord {
  id: string;
  fileName: string;
  /** ISO timestamp. */
  importedAt: string;
  imported: number;
  skippedDuplicates: number;
  /** Rows left out because they could not be read. */
  excluded: number;
  isSample: boolean;
  /** Set when the import was undone. */
  undoneAt?: string;
}

/** A category the person asked to remember for a merchant. */
export interface RuleItem {
  key: string;
  merchant: string;
  categoryId: CategoryId;
}

/** A transaction to be saved. The server gives it an id. */
export interface NewRow {
  merchant: string;
  date: string;
  categoryId: CategoryId;
  amount: number;
  direction: 'out' | 'in';
  needsReview: boolean;
}

export interface EditDetails {
  merchant: string;
  date: string;
  categoryId: CategoryId;
  amount: number;
  needsReview?: boolean;
}

interface TransactionPayload {
  id: string;
  merchant: string;
  date: string;
  categoryId: CategoryId;
  amount: number;
  direction: 'out' | 'in';
  needsReview: boolean;
  importId: string | null;
  isSample: boolean;
}

interface ImportPayload {
  id: string;
  fileName: string;
  importedAt: string;
  imported: number;
  skippedDuplicates: number;
  excluded: number;
  isSample: boolean;
  undoneAt: string | null;
}

const toTransaction = (payload: TransactionPayload): Transaction => ({
  id: payload.id,
  merchant: payload.merchant,
  date: payload.date,
  categoryId: payload.categoryId,
  amount: payload.amount,
  direction: payload.direction,
  needsReview: payload.needsReview,
  importId: payload.importId ?? undefined,
  isSample: payload.isSample,
});

const toImportRecord = (payload: ImportPayload): ImportRecord => ({
  id: payload.id,
  fileName: payload.fileName,
  importedAt: payload.importedAt,
  imported: payload.imported,
  skippedDuplicates: payload.skippedDuplicates,
  excluded: payload.excluded,
  isSample: payload.isSample,
  undoneAt: payload.undoneAt ?? undefined,
});

/** Everything the person has saved. */
export async function fetchAll(): Promise<{
  transactions: Transaction[];
  imports: ImportRecord[];
  rules: RuleItem[];
}> {
  const data = await request<{
    transactions: TransactionPayload[];
    imports: ImportPayload[];
    rules: RuleItem[];
  }>('/data');
  return {
    transactions: data.transactions.map(toTransaction),
    imports: data.imports.map(toImportRecord),
    rules: data.rules,
  };
}

export async function createImport(input: {
  fileName: string;
  isSample: boolean;
  skippedDuplicates: number;
  excluded: number;
  rows: NewRow[];
}): Promise<{ import: ImportRecord; transactions: Transaction[] }> {
  const data = await request<{ import: ImportPayload; transactions: TransactionPayload[] }>(
    '/imports',
    { method: 'POST', body: input },
  );
  return {
    import: toImportRecord(data.import),
    transactions: data.transactions.map(toTransaction),
  };
}

export async function undoImport(id: string): Promise<ImportRecord> {
  const data = await request<{ import: ImportPayload }>(`/imports/${encodeURIComponent(id)}/undo`, {
    method: 'POST',
  });
  return toImportRecord(data.import);
}

export async function updateTransaction(id: string, details: EditDetails): Promise<Transaction> {
  const data = await request<{ transaction: TransactionPayload }>(
    `/transactions/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: details },
  );
  return toTransaction(data.transaction);
}

export async function deleteTransaction(id: string): Promise<void> {
  await request<void>(`/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function restoreTransaction(id: string): Promise<Transaction> {
  const data = await request<{ transaction: TransactionPayload }>(
    `/transactions/${encodeURIComponent(id)}/restore`,
    { method: 'POST' },
  );
  return toTransaction(data.transaction);
}

export async function saveRule(merchant: string, categoryId: CategoryId): Promise<RuleItem> {
  const data = await request<{ rule: RuleItem }>('/rules', {
    method: 'PUT',
    body: { merchant, categoryId },
  });
  return data.rule;
}

export async function deleteRule(key: string): Promise<void> {
  await request<void>(`/rules?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export async function addSampleData(rows: NewRow[]): Promise<Transaction[]> {
  const data = await request<{ transactions: TransactionPayload[] }>('/sample-data', {
    method: 'POST',
    body: { rows },
  });
  return data.transactions.map(toTransaction);
}

export async function removeSampleData(): Promise<void> {
  await request<void>('/sample-data', { method: 'DELETE' });
}
