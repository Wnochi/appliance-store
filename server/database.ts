import { DatabaseSync } from 'node:sqlite';
import { makeSeed } from '../src/shared/domain/seed.ts';
import type { Database } from '../src/shared/domain/types.ts';

const entities = ['products', 'customers', 'suppliers', 'orders', 'movements', 'purchases', 'claims', 'installments', 'accountProfiles', 'audit'] as const;

export function openDatabase(path: string, seed = true) {
  const sql = new DatabaseSync(path);
  sql.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS records (entity TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (entity, id));
    CREATE TABLE IF NOT EXISTS credentials (account TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts (browser TEXT NOT NULL, request TEXT NOT NULL, command TEXT NOT NULL, response TEXT NOT NULL, PRIMARY KEY (browser, request));
    PRAGMA user_version = 1;
  `);

  function transaction<T>(work: () => T): T {
    sql.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      sql.exec('COMMIT');
      return result;
    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  }

  const list = sql.prepare('SELECT payload FROM records WHERE entity = ? ORDER BY rowid');
  const save = sql.prepare('INSERT INTO records VALUES (?, ?, ?) ON CONFLICT(entity, id) DO UPDATE SET payload = excluded.payload');
  const remove = sql.prepare('DELETE FROM records WHERE entity = ? AND id = ?');
  function read(): Database {
    const data = { version: 1 };
    for (const entity of entities) Object.assign(data, { [entity]: list.all(entity).map(({ payload }) => JSON.parse(String(payload))) });
    if (!(data as Database).accountProfiles?.length) delete (data as Database).accountProfiles;
    (data as Database).audit.reverse();
    return data as Database;
  }
  function write(previous: Partial<Database>, next: Database) {
    for (const entity of entities) {
      if (previous[entity] === next[entity]) continue;
      const old = new Map(previous[entity]?.map(row => [row.id, row]));
      const rows = entity === 'audit' ? [...next[entity]].reverse() : next[entity] ?? [];
      for (const row of rows) {
        const prior = old.get(row.id);
        if (prior !== row) save.run(entity, row.id, JSON.stringify(row));
        old.delete(row.id);
      }
      for (const id of old.keys()) remove.run(entity, id);
    }
  }

  if (seed) transaction(() => {
    if (sql.prepare("SELECT 1 FROM metadata WHERE key = 'seed'").get()) return;
    write({}, makeSeed());
    sql.prepare('INSERT INTO metadata VALUES (?, ?)').run('seed', 'szkc-demo-v1');
  });
  return { sql, read, write, transaction };
}
