/** The same ids the app uses on screen. */
export const CATEGORY_IDS = [
  'housing',
  'groceries',
  'dining',
  'shopping',
  'transport',
  'bills',
  'health',
  'other',
  'income',
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

export const isCategoryId = (value: unknown): value is CategoryId =>
  typeof value === 'string' && (CATEGORY_IDS as readonly string[]).includes(value);
