import { buildApp } from './app.js';
import { argon2Hasher } from './auth/argon2Hasher.js';
import { createAuthService } from './auth/authService.js';
import { createPgStore } from './auth/pgStore.js';
import { createFinanceService } from './finance/financeService.js';
import { createPgFinanceStore } from './finance/pgFinanceStore.js';
import { createPgSettingsStore } from './settings/pgSettingsStore.js';
import { createSettingsService } from './settings/settingsService.js';
import { RateLimiter } from './auth/rateLimiter.js';
import { config } from './config.js';
import { createPool } from './db.js';

const pool = createPool(config.databaseUrl);

// Check the database before starting, and say plainly what to do if something is wrong.
try {
  await pool.query('select 1 from users limit 1');
  await pool.query('select 1 from transactions limit 1');
  await pool.query('select 1 from hidden_items limit 1');
} catch (error) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === '42P01') {
    console.error('\nThe database is reachable, but its tables do not exist yet.\nRun:  npm run migrate\n');
  } else if (code === '28P01') {
    console.error('\nPostgreSQL refused the password. Check the password in DATABASE_URL in backend/.env.\n');
  } else if (code === '28000' || code === '3D000') {
    console.error('\nThe user or the database in DATABASE_URL does not exist. Check the names, or create them (see the setup steps).\n');
  } else if (code === 'ECONNREFUSED') {
    console.error('\nCould not connect to PostgreSQL. Check that it is running, and the port in DATABASE_URL.\n');
  } else {
    console.error('\nCould not use the database:', error);
  }
  process.exit(1);
}

const store = createPgStore(pool);
const limiter = new RateLimiter();
const service = createAuthService({ store, hasher: argon2Hasher, limiter });
const financeStore = createPgFinanceStore(pool);
const finance = createFinanceService(financeStore);
const settings = createSettingsService(createPgSettingsStore(pool));

const app = await buildApp({
  service,
  finance,
  settings,
  checkDatabase: async () => {
    await pool.query('select 1');
  },
  allowedOrigins: config.appOrigins,
  secureCookies: config.production,
  trustProxy: config.trustProxy,
});

// Tidy up now and then: forget finished rate-limit windows, and delete expired sessions and old deletions.
const housekeeping = setInterval(() => {
  limiter.prune();
  store.deleteExpiredSessions().catch((error: unknown) => app.log.error(error));
  // Transactions deleted more than 30 days ago can no longer be restored, so remove them for good.
  financeStore.purgeDeleted(30).catch((error: unknown) => app.log.error(error));
}, 10 * 60 * 1000);
housekeeping.unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    clearInterval(housekeeping);
    await app.close();
    await pool.end();
    process.exit(0);
  });
}

await app.listen({ host: config.host, port: config.port });
