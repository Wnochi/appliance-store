import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareHistory } from './history-import.ts';
import { makeSeed } from '../src/shared/domain/seed.ts';
import { available, monthlySales, onHand } from '../src/shared/domain/domain.ts';
import { openDatabase } from '../server/database.ts';

test('history preparation maps catalog IDs, preserves current data/stock and reruns without duplicates', () => {
  const seed = makeSeed();
  const input = { ...seed, products: seed.products.map(p => ({ ...p, id: 'CAT-' + p.id })), orders: [], purchases: [], claims: [], installments: [], movements: seed.products.map(p => ({ id: 'opening-' + p.id, productId: 'CAT-' + p.id, date: '2026-11-01', quantity: 8, reason: 'Opening' as const, reference: 'Current opening' })) };
  const prepared = prepareHistory(input);
  assert.deepEqual(prepared.db.products, input.products);
  assert.deepEqual(prepared.db.suppliers, input.suppliers);
  assert.equal(monthlySales(prepared.db, '2023-11-01', '2026-10-31').filter(m => m.orders > 0).length, 36);
  for (const p of input.products) { assert.equal(onHand(prepared.db, p.id), 8); assert.equal(available(prepared.db, p.id), 8); }
  const repeated = prepareHistory(prepared.db);
  assert.deepEqual(repeated, prepared);
  assert.throws(() => prepareHistory({ ...prepared.db, audit: [...prepared.db.audit, { id: 'MIGRATION-REALISTIC-HISTORY-V2', date: '2026-11-17', actor: 'Migration', action: 'Upgraded synthetic history' }] }), /Do not reapply/);
  const normalized = JSON.parse(JSON.stringify(prepared.db), (_key, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
  assert.deepEqual(prepareHistory(normalized).db, normalized, 'Database JSON key ordering must not prevent reruns');
  const modified = { ...prepared.db, orders: prepared.db.orders.map((o, i) => i ? o : { ...o, contact: 'Changed by the owner' }) };
  assert.throws(() => prepareHistory(modified), /reviewed merge/);
  const isolated = openDatabase(':memory:', false);
  isolated.transaction(() => isolated.write({}, prepared.db));
  assert.deepEqual(isolated.read().orders, prepared.db.orders);
  const balances = new Map<string, number>();
  for (const m of [...prepared.db.movements].sort((a, b) => a.date.localeCompare(b.date))) { const next = (balances.get(m.productId) || 0) + m.quantity; assert.ok(next >= 0); balances.set(m.productId, next); }
  isolated.sql.close();
  assert.throws(() => prepareHistory(seed), /reviewed merge/);
});
