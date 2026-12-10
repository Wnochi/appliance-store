import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addCatalogStock, stockAddition } from './add-catalog-stock.ts';
import { onHand, available } from '../src/shared/domain/domain.ts';
import { BRANCH, DEMO_DATE, type Database } from '../src/shared/domain/types.ts';

test('stock additions preserve existing balances/reservations/transactions and are applied once', () => {
  const catalog = JSON.parse(readFileSync(new URL('../demo-catalog/expansion/catalog.json', import.meta.url), 'utf8'));
  const p = catalog.products[0];
  const db: Database = { version: 1, products: catalog.products, suppliers: catalog.suppliers, movements: [{ id: 'existing', productId: p.id, date: DEMO_DATE, quantity: 7, reason: 'Adjustment', reference: 'Existing stock' }], customers: [{ id: 'test', name: 'Test', email: '', phone: '', address: '' }], orders: [{ id: 'test-order', branchId: BRANCH, customerId: 'test', date: DEMO_DATE, items: [{ productId: p.id, quantity: 2, price: 100, cost: 10 }], status: 'Pending', payment: 'Pending', method: 'Cash', fulfillment: 'Unfulfilled', delivery: 'Pickup', address: '', contact: '' }], purchases: [], claims: [], installments: [], audit: [] };
  const original = structuredClone(db);
  const next = addCatalogStock(db);
  assert.deepEqual(db, original);
  assert.equal(next.movements.length - db.movements.length, 100);
  assert.equal(next.movements.slice(1).reduce((sum, m) => sum + m.quantity, 0), 388);
  for (const product of db.products) {
    assert.equal(onHand(next, product.id), onHand(db, product.id) + stockAddition(product));
    assert.equal(available(next, product.id), available(db, product.id) + stockAddition(product));
  }
  for (const key of ['products', 'suppliers', 'orders', 'customers', 'purchases', 'claims', 'installments'] as const) assert.deepEqual(next[key], db[key]);
  assert.equal(addCatalogStock(next), next);
  assert.throws(() => addCatalogStock({ ...db, products: db.products.slice(1), movements: [], orders: [] }), /100-product/);
});
