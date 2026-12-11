import { cleanName } from '../auth/validation.js';
import { isCategoryId, type CategoryId } from './categories.js';

export type Fields = Record<string, string>;
export type Validated<T> = { ok: true; value: T } | { ok: false; fields: Fields };

export const MAX_MERCHANT_LENGTH = 120;
export const MAX_FILE_NAME_LENGTH = 255;
/** One import or sample load can carry this many rows. */
export const MAX_ROWS_PER_REQUEST = 5000;
export const MAX_AMOUNT = 99_999_999.99;

const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID_PATTERN.test(value);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The details of one transaction, as sent by the app and checked here. Amounts are in rupees. */
export interface TransactionDetails {
  merchant: string;
  date: string;
  categoryId: CategoryId;
  amount: number;
}

export interface NewRow extends TransactionDetails {
  direction: 'out' | 'in';
  needsReview: boolean;
}

export interface ImportInput {
  fileName: string;
  isSample: boolean;
  skippedDuplicates: number;
  excluded: number;
  rows: NewRow[];
}

export interface RuleInput {
  merchant: string;
  categoryId: CategoryId;
}

function readMerchant(raw: unknown, fields: Fields): string {
  const merchant = typeof raw === 'string' ? cleanName(raw) : '';
  if (merchant === '') fields.merchant = 'Enter a merchant or description.';
  else if (merchant.length > MAX_MERCHANT_LENGTH) {
    fields.merchant = `Use ${MAX_MERCHANT_LENGTH} characters or fewer.`;
  } else if (CONTROL_CHARACTERS.test(merchant)) fields.merchant = 'Use letters, numbers, and spaces only.';
  return merchant;
}

/** A real calendar date between 2000 and 2100. "2026-02-30" is refused. */
function readDate(raw: unknown, fields: Fields): string {
  const text = typeof raw === 'string' ? raw : '';
  const match = DATE_PATTERN.exec(text);
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    const real =
      date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    if (real && year >= 2000 && year <= 2100) return text;
  }
  fields.date = 'Choose a valid date.';
  return text;
}

/** Whole rupees or paise, up to a limit. Anything with a third decimal place is refused, not rounded. */
export function isValidAmount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_AMOUNT &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-6
  );
}

function readAmount(raw: unknown, fields: Fields): number {
  if (isValidAmount(raw)) return raw;
  fields.amount = 'Enter an amount in rupees, for example 1250 or 312.40.';
  return 0;
}

function readCategory(raw: unknown, fields: Fields): CategoryId {
  if (isCategoryId(raw)) return raw;
  fields.categoryId = 'Choose a category.';
  return 'other';
}

/** The details a person can change on an existing transaction. */
export function validateDetails(
  body: unknown,
): Validated<TransactionDetails & { needsReview: boolean }> {
  const input = isObject(body) ? body : {};
  const fields: Fields = {};

  const merchant = readMerchant(input.merchant, fields);
  const date = readDate(input.date, fields);
  const categoryId = readCategory(input.categoryId, fields);
  const amount = readAmount(input.amount, fields);

  let needsReview = false;
  if (input.needsReview !== undefined) {
    if (typeof input.needsReview === 'boolean') needsReview = input.needsReview;
    else fields.needsReview = 'This must be true or false.';
  }

  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: { merchant, date, categoryId, amount, needsReview } };
}

/** A new row from an import. Money in is always income, and income is always money in. */
function validateRow(raw: unknown): Validated<NewRow> {
  const input = isObject(raw) ? raw : {};
  const fields: Fields = {};

  const merchant = readMerchant(input.merchant, fields);
  const date = readDate(input.date, fields);
  const categoryId = readCategory(input.categoryId, fields);
  const amount = readAmount(input.amount, fields);

  const direction = input.direction;
  if (direction !== 'out' && direction !== 'in') fields.direction = 'Choose money out or money in.';
  else if ((direction === 'in') !== (categoryId === 'income') && !fields.categoryId) {
    fields.categoryId = 'Money in is income, and income is always money in.';
  }

  let needsReview = false;
  if (input.needsReview !== undefined) {
    if (typeof input.needsReview === 'boolean') needsReview = input.needsReview;
    else fields.needsReview = 'This must be true or false.';
  }

  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: { merchant, date, categoryId, amount, direction: direction as 'out' | 'in', needsReview },
  };
}

function validateRows(raw: unknown, fields: Fields): NewRow[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    fields.rows = 'Send at least one transaction.';
    return [];
  }
  if (raw.length > MAX_ROWS_PER_REQUEST) {
    fields.rows = `Send at most ${MAX_ROWS_PER_REQUEST} transactions at a time.`;
    return [];
  }

  const rows: NewRow[] = [];
  for (const [index, item] of raw.entries()) {
    const checked = validateRow(item);
    if (!checked.ok) {
      const [first] = Object.values(checked.fields);
      fields.rows = `Transaction ${index + 1}: ${first}`;
      return [];
    }
    rows.push(checked.value);
  }
  return rows;
}

function readCount(raw: unknown, name: string, fields: Fields): number {
  if (raw === undefined) return 0;
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 1_000_000) return raw;
  fields[name] = 'This must be a whole number.';
  return 0;
}

export function validateImport(body: unknown): Validated<ImportInput> {
  const input = isObject(body) ? body : {};
  const fields: Fields = {};

  const fileName = typeof input.fileName === 'string' ? input.fileName.trim() : '';
  if (fileName === '') fields.fileName = 'A file name is needed.';
  else if (fileName.length > MAX_FILE_NAME_LENGTH || CONTROL_CHARACTERS.test(fileName)) {
    fields.fileName = 'That file name cannot be used.';
  }

  let isSample = false;
  if (input.isSample !== undefined) {
    if (typeof input.isSample === 'boolean') isSample = input.isSample;
    else fields.isSample = 'This must be true or false.';
  }

  const skippedDuplicates = readCount(input.skippedDuplicates, 'skippedDuplicates', fields);
  const excluded = readCount(input.excluded, 'excluded', fields);
  const rows = validateRows(input.rows, fields);

  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: { fileName, isSample, skippedDuplicates, excluded, rows } };
}

export function validateSampleRows(body: unknown): Validated<NewRow[]> {
  const input = isObject(body) ? body : {};
  const fields: Fields = {};
  const rows = validateRows(input.rows, fields);
  return Object.keys(fields).length > 0 ? { ok: false, fields } : { ok: true, value: rows };
}

/** A remembered category for a merchant. Income is not a category you can choose for spending. */
export function validateRule(body: unknown): Validated<RuleInput> {
  const input = isObject(body) ? body : {};
  const fields: Fields = {};

  const merchant = readMerchant(input.merchant, fields);
  const categoryId = readCategory(input.categoryId, fields);
  if (!fields.categoryId && categoryId === 'income') fields.categoryId = 'Choose a spending category.';

  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: { merchant, categoryId } };
}

/** The key a rule is stored under: the merchant in lower case. It matches the app's own key. */
export const ruleKey = (merchant: string): string => merchant.trim().toLowerCase();
