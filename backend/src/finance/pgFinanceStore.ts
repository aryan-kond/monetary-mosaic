import type { Pool, PoolClient } from 'pg';
import type { CategoryId } from './categories.js';
import type { FinanceStore, ImportRecord, RuleRecord, TransactionRecord } from './store.js';
import type { NewRow } from './validation.js';

// Rows come back from Postgres with column names in snake_case.
type TransactionRow = {
  id: string;
  merchant: string;
  date: string;
  category_id: string;
  amount: number;
  direction: 'out' | 'in';
  needs_review: boolean;
  import_id: string | null;
  is_sample: boolean;
};
type ImportRow = {
  id: string;
  file_name: string;
  imported_at: Date;
  imported_count: number;
  skipped_duplicates: number;
  excluded_count: number;
  is_sample: boolean;
  undone_at: Date | null;
};
type RuleRow = { key: string; merchant: string; category_id: string };

/** The date is sent as plain text, so no time zone can ever shift it by a day. Money is turned back into rupees. */
const TRANSACTION_COLUMNS = `id, merchant, to_char(date, 'YYYY-MM-DD') as date, category_id,
  amount_paise::float8 / 100 as amount, direction, needs_review, import_id, is_sample`;

const IMPORT_COLUMNS =
  'id, file_name, imported_at, imported_count, skipped_duplicates, excluded_count, is_sample, undone_at';

const toTransaction = (row: TransactionRow): TransactionRecord => ({
  id: row.id,
  merchant: row.merchant,
  date: row.date,
  categoryId: row.category_id as CategoryId,
  amount: row.amount,
  direction: row.direction,
  needsReview: row.needs_review,
  importId: row.import_id,
  isSample: row.is_sample,
});

const toImport = (row: ImportRow): ImportRecord => ({
  id: row.id,
  fileName: row.file_name,
  importedAt: row.imported_at.toISOString(),
  imported: row.imported_count,
  skippedDuplicates: row.skipped_duplicates,
  excluded: row.excluded_count,
  isSample: row.is_sample,
  undoneAt: row.undone_at ? row.undone_at.toISOString() : null,
});

const toPaise = (rupees: number): number => Math.round(rupees * 100);

/** Runs several queries as one unit: all of them happen, or none do. */
async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Saves many rows in one query, and gives them back in the order they were sent. */
async function insertRows(
  client: PoolClient,
  userId: string,
  importId: string | null,
  isSample: boolean,
  rows: NewRow[],
): Promise<TransactionRecord[]> {
  const result = await client.query<TransactionRow & { seq: string }>(
    `insert into transactions
       (user_id, import_id, merchant, date, category_id, amount_paise, direction, needs_review, is_sample)
     select $1::uuid, $2::uuid, t.merchant, t.txn_date, t.category_id, t.amount_paise, t.direction,
            t.needs_review, $3::boolean
     from unnest($4::text[], $5::date[], $6::text[], $7::bigint[], $8::text[], $9::boolean[])
          with ordinality as t(merchant, txn_date, category_id, amount_paise, direction, needs_review, ord)
     order by t.ord
     returning seq, ${TRANSACTION_COLUMNS}`,
    [
      userId,
      importId,
      isSample,
      rows.map((row) => row.merchant),
      rows.map((row) => row.date),
      rows.map((row) => row.categoryId),
      rows.map((row) => toPaise(row.amount)),
      rows.map((row) => row.direction),
      rows.map((row) => row.needsReview),
    ],
  );

  // "returning" does not promise an order, but the counter does.
  return result.rows
    .sort((a, b) => (BigInt(a.seq) < BigInt(b.seq) ? -1 : 1))
    .map(toTransaction);
}

/**
 * Every query here includes "user_id = $n", with the signed-in person's id. That is what keeps one
 * person's data out of reach of everyone else. Values are always passed as parameters.
 */
export function createPgFinanceStore(pool: Pool): FinanceStore {
  return {
    async listTransactions(userId) {
      const { rows } = await pool.query<TransactionRow>(
        `select ${TRANSACTION_COLUMNS} from transactions
         where user_id = $1 and deleted_at is null
         order by seq`,
        [userId],
      );
      return rows.map(toTransaction);
    },

    async listImports(userId) {
      const { rows } = await pool.query<ImportRow>(
        `select ${IMPORT_COLUMNS} from imports where user_id = $1 order by imported_at, id`,
        [userId],
      );
      return rows.map(toImport);
    },

    async listRules(userId) {
      const { rows } = await pool.query<RuleRow>(
        'select key, merchant, category_id from category_rules where user_id = $1 order by key',
        [userId],
      );
      return rows.map((row): RuleRecord => ({
        key: row.key,
        merchant: row.merchant,
        categoryId: row.category_id as CategoryId,
      }));
    },

    async getTransaction(userId, id) {
      const { rows } = await pool.query<TransactionRow>(
        `select ${TRANSACTION_COLUMNS} from transactions
         where id = $1 and user_id = $2 and deleted_at is null`,
        [id, userId],
      );
      return rows[0] ? toTransaction(rows[0]) : null;
    },

    async createImport(userId, input) {
      return inTransaction(pool, async (client) => {
        const created = await client.query<ImportRow>(
          `insert into imports (user_id, file_name, is_sample, imported_count, skipped_duplicates, excluded_count)
           values ($1, $2, $3, $4, $5, $6)
           returning ${IMPORT_COLUMNS}`,
          [userId, input.fileName, input.isSample, input.rows.length, input.skippedDuplicates, input.excluded],
        );
        const record = toImport(created.rows[0]);
        const transactions = await insertRows(client, userId, record.id, input.isSample, input.rows);
        return { import: record, transactions };
      });
    },

    async undoImport(userId, importId) {
      return inTransaction(pool, async (client) => {
        const updated = await client.query<ImportRow>(
          `update imports set undone_at = coalesce(undone_at, now())
           where id = $1 and user_id = $2
           returning ${IMPORT_COLUMNS}`,
          [importId, userId],
        );
        if (updated.rows.length === 0) return null;
        await client.query('delete from transactions where import_id = $1 and user_id = $2', [
          importId,
          userId,
        ]);
        return toImport(updated.rows[0]);
      });
    },

    async updateTransaction(userId, id, input) {
      const { rows } = await pool.query<TransactionRow>(
        `update transactions
         set merchant = $3, date = $4::date, category_id = $5, amount_paise = $6,
             needs_review = $7, updated_at = now()
         where id = $1 and user_id = $2 and deleted_at is null
         returning ${TRANSACTION_COLUMNS}`,
        [id, userId, input.merchant, input.date, input.categoryId, toPaise(input.amount), input.needsReview],
      );
      return rows[0] ? toTransaction(rows[0]) : null;
    },

    async deleteTransaction(userId, id) {
      const result = await pool.query(
        `update transactions set deleted_at = now()
         where id = $1 and user_id = $2 and deleted_at is null`,
        [id, userId],
      );
      return (result.rowCount ?? 0) > 0;
    },

    async restoreTransaction(userId, id) {
      const { rows } = await pool.query<TransactionRow>(
        `update transactions set deleted_at = null
         where id = $1 and user_id = $2
           and deleted_at is not null and deleted_at > now() - interval '30 days'
         returning ${TRANSACTION_COLUMNS}`,
        [id, userId],
      );
      return rows[0] ? toTransaction(rows[0]) : null;
    },

    async upsertRule(userId, rule) {
      await pool.query(
        `insert into category_rules (user_id, key, merchant, category_id)
         values ($1, $2, $3, $4)
         on conflict (user_id, key)
         do update set merchant = excluded.merchant, category_id = excluded.category_id`,
        [userId, rule.key, rule.merchant, rule.categoryId],
      );
    },

    async deleteRule(userId, key) {
      const result = await pool.query('delete from category_rules where user_id = $1 and key = $2', [
        userId,
        key,
      ]);
      return (result.rowCount ?? 0) > 0;
    },

    async addSampleData(userId, rows) {
      return inTransaction(pool, async (client) => {
        // Two taps at once must not add two sets. This lock is held until the end of the transaction.
        await client.query('select pg_advisory_xact_lock(hashtext($1))', [`sample:${userId}`]);
        const existing = await client.query(
          'select 1 from transactions where user_id = $1 and is_sample and deleted_at is null limit 1',
          [userId],
        );
        if (existing.rows.length > 0) return null;
        return insertRows(client, userId, null, true, rows);
      });
    },

    async removeSampleData(userId) {
      await inTransaction(pool, async (client) => {
        await client.query('delete from transactions where user_id = $1 and is_sample', [userId]);
        await client.query('delete from imports where user_id = $1 and is_sample', [userId]);
      });
    },

    async purgeDeleted(olderThanDays) {
      const result = await pool.query(
        'delete from transactions where deleted_at < now() - make_interval(days => $1::int)',
        [olderThanDays],
      );
      return result.rowCount ?? 0;
    },
  };
}
