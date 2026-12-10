import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { expandCatalog, type CatalogExpansion } from './catalog-expansion.ts';
import { openDatabase } from '../server/database.ts';
import { available, onHand, createClaim } from '../src/shared/domain/domain.ts';
import { execute } from '../server/operations.ts';
import { matchesSearch } from '../src/features/storefront/shopping.ts';
import { BRANCH, DEMO_DATE, type Database } from '../src/shared/domain/types.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const catalog = read('../demo-catalog/expansion/catalog.json') as CatalogExpansion;
const original = read('../demo-catalog/catalog.json');
const manager = { role: 'manager' as const, name: 'Isolated test manager' };
function fixture(): Database {
  const p = structuredClone(original.products[0]);
  p.price += 777; p.warranty = 24; p.featured = true;
  return { version: 1, products: [p, ...structuredClone(original.products.slice(1))], suppliers: structuredClone(original.suppliers),
    movements: structuredClone(original.opening), customers: [{ id: 'test-customer', name: 'Test', email: '', phone: '', address: '' }],
    orders: [{ id: 'test-order', branchId: BRANCH, customerId: 'test-customer', date: DEMO_DATE, items: [{ productId: p.id, quantity: 1, price: 12345, cost: 100 }], status: 'Pending', payment: 'Pending', method: 'Cash', fulfillment: 'Unfulfilled', delivery: 'Pickup', address: 'Test address', contact: '' }],
    purchases: [], claims: [], installments: [], audit: [] };
}

test('100-product expansion persists, preserves stock/reservations/prices/transactions, and reruns safely', () => {
  const before = fixture(); const copy = structuredClone(before);
  const next = expandCatalog(before, catalog);
  assert.deepEqual(before, copy, 'Input must not be mutated');
  assert.equal(next.products.length, 100);
  assert.equal(next.suppliers.length, 20);
  for (const table of ['orders', 'customers', 'movements', 'purchases', 'claims', 'installments'] as const) assert.deepEqual(next[table], before[table]);
  for (const p of before.products) {
    assert.deepEqual({ ...next.products.find(v => v.id === p.id), supplierId: p.supplierId }, p);
    assert.equal(onHand(next, p.id), onHand(before, p.id));
    assert.equal(available(next, p.id), available(before, p.id));
  }
  for (const p of next.products) {
    assert.equal(next.suppliers.find(s => s.id === p.supplierId)?.name, p.brand);
    assert(p.photo?.source.startsWith('https://www.smappliance.com/products/'));
    if (p.id.startsWith('CATALOG-')) { assert.equal(onHand(next, p.id), 0); assert.equal(available(next, p.id), 0); }
  }
  assert(next.products.some(p => p.specs?.type === 'Blender' && matchesSearch(p, 'blender')));
  assert(next.products.some(p => p.specs?.type === 'Chest freezer' && p.category === 'Refrigerators'));
  const db = openDatabase(':memory:', false);
  try {
    db.transaction(() => db.write({}, next));
    const saved = db.read();
    assert.deepEqual(saved, next);
    // Staff edits and receipts after the import survive repeat invocation.
    saved.products[25].price += 100;
    saved.movements.push({ id: 'test-receipt', date: DEMO_DATE, productId: saved.products[25].id, quantity: 3, reason: 'Receipt', reference: 'test' });
    assert.equal(expandCatalog(saved, catalog), saved);
    assert.equal(onHand(saved, saved.products[25].id), 3);
  } finally { db.sql.close(); }
});

test('expansion refuses changed supplier references, extra products, identity changes, and modified placeholders', () => {
  const before = fixture(); const p = before.products[0];
  const referenced = structuredClone(before);
  referenced.purchases.push({ id: 'test-po', supplierId: before.suppliers[0].id, date: DEMO_DATE, expected: DEMO_DATE, status: 'Rejected', items: [{ productId: p.id, quantity: 1, price: 1, cost: 1 }] });
  assert.throws(() => expandCatalog(referenced, catalog), /purchase history/);
  const edited = structuredClone(before); edited.suppliers[0].phone = '123456789';
  assert.throws(() => expandCatalog(edited, catalog), /edited/);
  const extra = structuredClone(before); extra.products.push({ ...p, id: 'user-product' });
  assert.throws(() => expandCatalog(extra, catalog), /exactly/);
  const identity = structuredClone(before); identity.products[0].brand = 'Changed';
  assert.throws(() => expandCatalog(identity, catalog), /identity/);
  const omitted = structuredClone(catalog); omitted.suppliers = omitted.suppliers.filter(s => s.id !== before.suppliers[0].id);
  assert.throws(() => expandCatalog(before, omitted), /reuse all five/);
});

test('brand contacts can stay blank; malformed supplied contacts and unauthorized edits fail', () => {
  const db = expandCatalog(fixture(), catalog); const supplier = db.suppliers[0];
  assert.doesNotThrow(() => execute(db, manager, { type: 'supplierSave', id: supplier.id, supplier }));
  for (const changes of [{ email: 'bad-email' }, { phone: '12' }]) assert.throws(() => execute(db, manager, { type: 'supplierSave', id: supplier.id, supplier: { ...supplier, ...changes } }), /valid supplier/);
  assert.throws(() => execute(db, { role: 'warehouse', name: 'Test' }, { type: 'supplierSave', id: supplier.id, supplier }), /role/);
});

test('unrecorded warranty cannot silently grant same-day coverage', () => {
  const db = expandCatalog(fixture(), catalog); const p = db.products[20];
  const order = db.orders[0]; order.items[0].productId = p.id; order.status = 'Completed'; order.payment = 'Paid'; order.fulfillment = 'Fulfilled';
  assert.throws(() => createClaim(db, manager, order.id, p.id, 'Warranty', 'Test warranty concern'), /not recorded/);
});
