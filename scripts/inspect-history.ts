import { loadEnv } from 'vite';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { branchDate } from '../src/shared/domain/branch-date.ts';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import { monthlySales, onHand, reserved } from '../src/shared/domain/domain.ts';
import { BRANCH, HISTORY_START, type Database } from '../src/shared/domain/types.ts';
import { prepareHistory } from './history-import.ts';

// Read-only inspection: never uses the store initializer or any write RPC.
const env = loadEnv('development', process.cwd(), ['SZKC_', 'SUPABASE_', 'VITE_SUPABASE_URL']);
let db: Database;
const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
if (url && env.SUPABASE_SECRET_KEY) {
  if (env.SZKC_STORE !== 'relational') throw new Error('Only the relational read RPC is supported for remote inspection.');
  const response = await fetch(new URL('/rest/v1/rpc/appliance_read_store', url), { method: 'POST', headers: { apikey: env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_branch: BRANCH }), signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Read-only inspection failed: HTTP ${response.status}.`);
  const rows = await response.json() as { snapshot: { db: Database } }[];
  if (!rows[0]) throw new Error('No branch records returned.');
  db = rows[0].snapshot.db;
  console.log('Backend: configured Supabase relational read RPC. No business writes performed.');
} else {
  const sql = new DatabaseSync(resolve(env.SZKC_DB_PATH || 'appliance.sqlite'), { readOnly: true });
  db = { version: 1 } as Database;
  for (const entity of ['products', 'customers', 'suppliers', 'orders', 'movements', 'purchases', 'claims', 'installments', 'audit'] as const) {
    Object.assign(db, { [entity]: sql.prepare('SELECT payload FROM records WHERE entity = ? ORDER BY rowid').all(entity).map(r => JSON.parse(String(r.payload))) });
  }
  sql.close();
  console.log('Backend: configured SQLite file, opened read-only.');
}
validateDatabase(db);
const today = branchDate();
const months = monthlySales(db, HISTORY_START, '2026-10-31');
const warnings: string[] = [];
const balances = new Map<string, number>();
for (const m of [...db.movements].sort((a, b) => a.date.localeCompare(b.date))) {
  const next = (balances.get(m.productId) || 0) + m.quantity;
  if (next < 0) warnings.push('Negative dated physical stock.');
  balances.set(m.productId, next);
}
if (db.products.some(p => onHand(db, p.id, today) < reserved(db, p.id))) warnings.push('Reservations exceed physical stock.');
if (db.orders.some(o => o.date > today) || db.movements.some(m => m.date > today)) warnings.push('Business transactions extend beyond the current branch date.');
console.log(JSON.stringify({ businessDate: today, products: db.products.length, orders: db.orders.length, historicalMonthsWithCompletedSales: months.filter(m => m.orders > 0).length, expectedHistoricalMonths: months.length, missingMonths: months.filter(m => !m.orders).map(m => m.month), stockMovements: db.movements.length, referenceValidation: 'passed', warnings: [...new Set(warnings)] }, null, 2));
if (process.argv.includes('--rehearse-history')) {
  const prepared = prepareHistory(db);
  const isolated = new DatabaseSync(':memory:');
  isolated.exec('CREATE TABLE rehearsal (snapshot TEXT NOT NULL)');
  isolated.prepare('INSERT INTO rehearsal VALUES (?)').run(JSON.stringify(prepared.db));
  const reloaded = JSON.parse(String(isolated.prepare('SELECT snapshot FROM rehearsal').get()!.snapshot)) as Database;
  validateDatabase(reloaded);
  const repeated = prepareHistory(reloaded);
  if (JSON.stringify(repeated.db) !== JSON.stringify(reloaded)) throw new Error('History rehearsal was not repeatable.');
  console.log(JSON.stringify({ rehearsal: 'Isolated in-memory SQLite only; no live import', sourceFingerprint: prepared.sourceFingerprint, monthlyCoverage: monthlySales(reloaded, HISTORY_START, '2026-10-31').filter(m => m.orders).length, ordersAfterPreparation: reloaded.orders.length, currentStockPreserved: db.products.every(p => onHand(db, p.id) === onHand(reloaded, p.id)), assumptions: prepared.metadata }, null, 2));
  isolated.close();
}
