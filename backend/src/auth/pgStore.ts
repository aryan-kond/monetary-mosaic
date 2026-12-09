import type { Pool } from 'pg';
import { EmailTakenError } from './errors.js';
import type { Store, UserRecord } from './store.js';

// Rows come back from Postgres with column names in snake_case.
type UserRow = { id: string; name: string; email: string; password_hash: string };
type SessionRow = UserRow & { created_at: Date; last_seen_at: Date; expires_at: Date };

const toUser = (row: UserRow): UserRecord => ({
  id: row.id,
  name: row.name,
  email: row.email,
  passwordHash: row.password_hash,
});

/** Postgres's code for "this value has to be unique, and it already exists". */
const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';

/**
 * The database side of sign-in. Every value is passed as a parameter ($1, $2, ...), never pasted
 * into the SQL text, so nothing a person types can change what a query does.
 */
export function createPgStore(pool: Pool): Store {
  return {
    async findUserByEmail(email) {
      const { rows } = await pool.query<UserRow>(
        'select id, name, email, password_hash from users where email = $1',
        [email],
      );
      return rows[0] ? toUser(rows[0]) : null;
    },

    async createUser({ name, email, passwordHash }) {
      try {
        const { rows } = await pool.query<UserRow>(
          `insert into users (name, email, password_hash)
           values ($1, $2, $3)
           returning id, name, email, password_hash`,
          [name, email, passwordHash],
        );
        return toUser(rows[0]);
      } catch (error) {
        if (isUniqueViolation(error)) throw new EmailTakenError();
        throw error;
      }
    },

    async createSession({ tokenHash, userId, expiresAt }) {
      await pool.query(
        'insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)',
        [tokenHash, userId, expiresAt],
      );
    },

    async findSession(tokenHash) {
      const { rows } = await pool.query<SessionRow>(
        `select u.id, u.name, u.email, u.password_hash, s.created_at, s.last_seen_at, s.expires_at
         from sessions s
         join users u on u.id = s.user_id
         where s.token_hash = $1 and s.expires_at > now()`,
        [tokenHash],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        user: toUser(row),
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
        expiresAt: row.expires_at,
      };
    },

    async touchSession(tokenHash, expiresAt) {
      await pool.query(
        'update sessions set last_seen_at = now(), expires_at = $2 where token_hash = $1',
        [tokenHash, expiresAt],
      );
    },

    async deleteSession(tokenHash) {
      await pool.query('delete from sessions where token_hash = $1', [tokenHash]);
    },

    async deleteExpiredSessions() {
      const result = await pool.query('delete from sessions where expires_at <= now()');
      return result.rowCount ?? 0;
    },
  };
}
