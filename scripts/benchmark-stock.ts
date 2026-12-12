import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { makeSeed } from '../src/shared/domain/seed.ts';
import { onHand, reserved, available, stockSnapshot } from '../src/shared/domain/domain.ts';

const db = makeSeed();
// Expand only in memory, preserving the same inputs for both implementations.
const movements = db.movements.slice();
const orders = db.orders.slice();
for (let i = 0; i < 9; i++) { db.movements.push(...movements); db.orders.push(...orders); }
const scan = () => db.products.map(p => [onHand(db, p.id), reserved(db, p.id), available(db, p.id)]);
const indexed = () => { const stock = stockSnapshot(db); return db.products.map(p => [stock.onHand(p.id), stock.reserved(p.id), stock.available(p.id)]); };
assert.deepEqual(indexed(), scan());
function median(work: () => unknown) {
  work();
  const samples = Array.from({ length: 7 }, () => { const start = performance.now(); work(); return performance.now() - start; });
  return samples.sort((a, b) => a - b)[3];
}
const before = median(scan), after = median(indexed);
console.log(JSON.stringify({ products: db.products.length, movements: db.movements.length, orders: db.orders.length, scanMs: before, snapshotMs: after, speedup: before / after }, null, 2));
