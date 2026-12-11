import type { Pool } from 'pg';
import type { SettingsStore } from './store.js';
import type { Budgets, HiddenList, SpendingCategoryId } from './validation.js';

const toPaise = (rupees: number): number => Math.round(rupees * 100);

/**
 * Every query includes "user_id = $n" with the signed-in person's id, and every value is passed as a
 * parameter, never pasted into the SQL text.
 */
export function createPgSettingsStore(pool: Pool): SettingsStore {
  return {
    async getBudgets(userId) {
      const budget = await pool.query<{ monthly: number }>(
        'select monthly_budget_paise::float8 / 100 as monthly from budget_settings where user_id = $1',
        [userId],
      );
      if (budget.rows.length === 0) return null;

      const limits = await pool.query<{ category_id: SpendingCategoryId; amount: number }>(
        'select category_id, limit_paise::float8 / 100 as amount from category_limits where user_id = $1',
        [userId],
      );
      const categoryLimits: Budgets['categoryLimits'] = {};
      for (const row of limits.rows) categoryLimits[row.category_id] = row.amount;
      return { monthlyBudget: budget.rows[0].monthly, categoryLimits };
    },

    async saveBudgets(userId, budgets) {
      const client = await pool.connect();
      try {
        // All of it, or none of it, so a half-saved budget can never exist.
        await client.query('begin');
        await client.query(
          `insert into budget_settings (user_id, monthly_budget_paise)
           values ($1, $2)
           on conflict (user_id)
           do update set monthly_budget_paise = excluded.monthly_budget_paise, updated_at = now()`,
          [userId, toPaise(budgets.monthlyBudget)],
        );
        await client.query('delete from category_limits where user_id = $1', [userId]);

        const entries = Object.entries(budgets.categoryLimits) as [SpendingCategoryId, number][];
        if (entries.length > 0) {
          await client.query(
            `insert into category_limits (user_id, category_id, limit_paise)
             select $1::uuid, t.category_id, t.limit_paise
             from unnest($2::text[], $3::bigint[]) as t(category_id, limit_paise)`,
            [userId, entries.map(([id]) => id), entries.map(([, amount]) => toPaise(amount))],
          );
        }
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async listHidden(userId) {
      const { rows } = await pool.query<{ list: HiddenList; key: string }>(
        'select list, key from hidden_items where user_id = $1 order by created_at, key',
        [userId],
      );
      return rows;
    },

    async countHidden(userId, list) {
      const { rows } = await pool.query<{ total: string }>(
        'select count(*) as total from hidden_items where user_id = $1 and list = $2',
        [userId, list],
      );
      return Number(rows[0].total);
    },

    async addHidden(userId, list, key) {
      await pool.query(
        'insert into hidden_items (user_id, list, key) values ($1, $2, $3) on conflict do nothing',
        [userId, list, key],
      );
    },

    async clearHidden(userId, list) {
      await pool.query('delete from hidden_items where user_id = $1 and list = $2', [userId, list]);
    },
  };
}
