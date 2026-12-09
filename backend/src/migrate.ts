import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { createPool } from './db.js';

/** Runs every .sql file in backend/migrations that has not been run yet, in order. */
const directory = fileURLToPath(new URL('../migrations/', import.meta.url));
const pool = createPool(config.databaseUrl);

try {
  await pool.query(`
    create table if not exists schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  const done = await pool.query<{ name: string }>('select name from schema_migrations');
  const applied = new Set(done.rows.map((row) => row.name));
  const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
  let ran = 0;

  for (const file of files) {
    if (applied.has(file)) continue;

    const sql = await readFile(`${directory}${file}`, 'utf8');
    const client = await pool.connect();
    try {
      // All of a file or none of it, so a mistake never leaves the database half changed.
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into schema_migrations (name) values ($1)', [file]);
      await client.query('commit');
      console.log(`Applied ${file}`);
      ran += 1;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  console.log(ran === 0 ? 'The database is already up to date.' : 'Done.');
} catch (error) {
  console.error('\nThe migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
