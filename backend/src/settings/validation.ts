import { CATEGORY_IDS, type CategoryId } from '../finance/categories.js';
import { isValidAmount, type Fields, type Validated } from '../finance/validation.js';

/** Income is not spending, so it never has a limit. */
export type SpendingCategoryId = Exclude<CategoryId, 'income'>;
export const SPENDING_CATEGORY_IDS: readonly SpendingCategoryId[] = CATEGORY_IDS.filter(
  (id): id is SpendingCategoryId => id !== 'income',
);

export const HIDDEN_LISTS = ['recurring', 'unusual'] as const;
export type HiddenList = (typeof HIDDEN_LISTS)[number];

/** Far more than anyone will ever hide, but small enough that nobody can fill the database. */
export const MAX_HIDDEN_PER_LIST = 2000;
const MAX_KEY_LENGTH = 300;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/;

export interface Budgets {
  /** In rupees. */
  monthlyBudget: number;
  /** In rupees. A category that is left out has no limit. */
  categoryLimits: Partial<Record<SpendingCategoryId, number>>;
}

export interface HiddenInput {
  list: HiddenList;
  key: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isHiddenList = (value: unknown): value is HiddenList =>
  typeof value === 'string' && (HIDDEN_LISTS as readonly string[]).includes(value);

const isSpendingCategory = (value: string): value is SpendingCategoryId =>
  (SPENDING_CATEGORY_IDS as readonly string[]).includes(value);

/** The whole budget at once: the monthly figure and every category limit the person wants to keep. */
export function validateBudgets(body: unknown): Validated<Budgets> {
  const input = isObject(body) ? body : {};
  const fields: Fields = {};

  if (!isValidAmount(input.monthlyBudget)) {
    fields.monthlyBudget = 'Enter a monthly budget in rupees, for example 65000.';
  }

  const categoryLimits: Budgets['categoryLimits'] = {};
  const raw = input.categoryLimits;
  if (raw !== undefined) {
    if (!isObject(raw)) {
      fields.categoryLimits = 'Send the category limits as an object.';
    } else {
      for (const [key, value] of Object.entries(raw)) {
        if (!isSpendingCategory(key)) {
          fields.categoryLimits = `"${key.slice(0, 40)}" is not a category that can have a limit.`;
          break;
        }
        if (!isValidAmount(value)) {
          fields.categoryLimits = `The limit for ${key} must be an amount in rupees.`;
          break;
        }
        categoryLimits[key] = value;
      }
    }
  }

  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: { monthlyBudget: input.monthlyBudget as number, categoryLimits } };
}

export function validateHidden(body: unknown): Validated<HiddenInput> {
  const input = isObject(body) ? body : {};
  const fields: Fields = {};

  if (!isHiddenList(input.list)) fields.list = 'Choose recurring or unusual.';

  const key = typeof input.key === 'string' ? input.key : '';
  if (key === '' || key.length > MAX_KEY_LENGTH || CONTROL_CHARACTERS.test(key)) {
    fields.key = 'That item cannot be hidden.';
  }

  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: { list: input.list as HiddenList, key } };
}
