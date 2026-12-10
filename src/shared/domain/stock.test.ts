import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSeed } from './seed.ts';
import { available, onHand, reserved, stockLabel, stockSnapshot } from './domain.ts';
import { DEMO_DATE } from './types.ts';

test('bulk stock matches individual calculations at current and historical dates', () => {
  const db = makeSeed();
  const productId = db.products[0].id;
  db.movements.push({ ...db.movements[0], id: 'negative-stock', productId, date: DEMO_DATE, quantity: -100000 });
  const base = db.orders[0];
  for (const status of ['Pending', 'Processing', 'Completed', 'Cancelled'] as const) {
    for (const fulfillment of ['Unfulfilled', 'Fulfilled'] as const) db.orders.push({ ...base, id: status + fulfillment, status, fulfillment, items: [{ productId, quantity: 3, price: 1, cost: 1 }] });
  }
  for (const date of ['2023-01-01', '2024-06-01', DEMO_DATE]) {
    const stock = stockSnapshot(db, date);
    for (const id of [...db.products.map(p => p.id), 'missing']) {
      assert.equal(stock.onHand(id), onHand(db, id, date));
      assert.equal(stock.reserved(id), reserved(db, id));
      assert.equal(stock.available(id), onHand(db, id, date) - reserved(db, id));
    }
  }
  const stock = stockSnapshot(db);
  for (const p of db.products) { assert.equal(stock.available(p.id), available(db, p.id)); assert.equal(stock.stockLabel(p), stockLabel(db, p)); }
  assert(stock.available(productId) < 0);
  db.movements.push({ ...db.movements[0], id: 'new-stock', productId, date: DEMO_DATE, quantity: 7 });
  assert.equal(stockSnapshot(db).onHand(productId), stock.onHand(productId) + 7);
});
