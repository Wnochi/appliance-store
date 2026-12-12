import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { loadEnv } from 'vite';
import { supabaseStore } from '../server/branch-store.ts';
import { prepareHistory } from './history-import.ts';
import { monthlySales, onHand, reserved } from '../src/shared/domain/domain.ts';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import { DEMO_DATE, HISTORY_START } from '../src/shared/domain/types.ts';

const env = loadEnv('development', process.cwd(), ['SZKC_', 'SUPABASE_', 'VITE_SUPABASE_URL']);
assert.equal(env.SZKC_STORE, 'relational');
const store = supabaseStore(env.SUPABASE_URL || env.VITE_SUPABASE_URL, env.SUPABASE_SECRET_KEY, () => { throw new Error('Refusing initialization'); }, true);
const before = await store.read();
const prepared = prepareHistory(before);
assert.equal(monthlySales(prepared.db, HISTORY_START, '2026-10-31').filter(m => m.orders > 0).length, 36);
if (!process.argv.includes('--apply')) {
  console.log(JSON.stringify({ mode: 'preview', ordersBefore: before.orders.length, ordersAfter: prepared.db.orders.length, metadata: prepared.metadata }, null, 2));
} else {
  const directory = resolve('backups');
  mkdirSync(directory, { recursive: true });
  const backup = resolve(directory, `before-history-${Date.now()}.json`);
  writeFileSync(backup, JSON.stringify(before), { flag: 'wx' });
  const result = await store.change(transaction => {
    const candidate = prepareHistory(transaction.db);
    assert.equal(candidate.sourceFingerprint, prepared.sourceFingerprint, 'Live data changed; rerun to back up the latest records.');
    if (isDeepStrictEqual(candidate.db, transaction.db)) return 'already imported';
    transaction.setDatabase({ ...candidate.db, audit: [...candidate.db.audit, { id: 'IMPORT-HIST-V1', date: DEMO_DATE, timestamp: new Date().toISOString(), actor: 'History importer', action: 'Imported synthetic history for November 2023–October 2026; preserved current records and stock. Assumes historical catalog availability.' }] });
    return 'imported';
  });
  const saved = await store.read();
  validateDatabase(saved);
  for (const entity of ['customers', 'orders', 'purchases', 'movements', 'claims', 'products', 'suppliers', 'installments', 'audit'] as const) {
    const rows = new Map(saved[entity].map(r => [r.id, JSON.stringify(r)]));
    for (const row of before[entity]) assert.equal(rows.get(row.id), JSON.stringify(row), `Existing ${entity} record changed`);
  }
  for (const p of before.products) {
    assert.equal(onHand(saved, p.id), onHand(before, p.id));
    assert.equal(reserved(saved, p.id), reserved(before, p.id));
  }
  const months = monthlySales(saved, HISTORY_START, '2026-10-31');
  assert.equal(months.filter(m => m.orders > 0).length, 36);
  assert.deepEqual(prepareHistory(saved).db, saved, 'Rerun would change data');
  console.log(JSON.stringify({ result, backup, ordersBefore: before.orders.length, ordersAfter: saved.orders.length, historicalMonths: months.length, currentStockAndReservationsPreserved: true, existingRecordsPreserved: true }, null, 2));
}
