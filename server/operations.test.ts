import test from 'node:test';
import assert from 'node:assert/strict';
import { execute } from './operations.ts';
import { openDatabase } from './database.ts';
import { addAudit } from '../src/shared/domain/domain.ts';
import { makeSeed } from '../src/shared/domain/seed.ts';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import type { Session, Database } from '../src/shared/domain/types.ts';
import { photoFor } from '../src/features/storefront/product-photos.ts';

const manager: Session = { role: 'manager', name: 'Manager', accountId: 'manager@example.test' };

test('customer profile accepts an optional mobile number and rejects invalid numbers', () => {
  const db = makeSeed();
  const customer = db.customers[0];
  const actor: Session = { role: 'customer', name: customer.name, customerId: customer.id };
  for (const phone of ['', '0999 999 9998']) {
    const result = execute(db, actor, { type: 'customerSave', customer: { ...customer, phone } });
    assert.equal(result.db.customers[0].phone, phone);
  }
  assert.throws(() => execute(db, actor, {
    type: 'customerSave', customer: { ...customer, phone: 'asd123' },
  }), /11-digit mobile number/);
});

test('catalog maintenance saves validated metadata and preserves historical prices', () => {
  const db = makeSeed(); const original = db.products[0];
  const product = { ...original, price: original.price + 100, warranty: 24, featured: true, specs: { dimensions: '90 × 30 × 22 cm', type: 'Split type' }, photo: { src: '/products/catalog/ac-1.jpg', alt: 'White wall mounted air conditioner', source: 'https://example.test/product' } };
  const { db: updated } = execute(db, manager, { type: 'productSave', id: original.id, product });
  assert.equal(updated.products[0].photo?.src, product.photo.src);
  assert.equal(updated.products[0].photo?.alt, product.photo.alt);
  assert.equal(updated.products[0].photo?.source, product.photo.source);
  assert.equal(updated.products[0].warranty, 24);
  assert.equal(updated.products[0].featured, true);
  assert.deepEqual(updated.orders, db.orders);
  assert.deepEqual(updated.audit[0].changes?.price, { before: original.price, after: product.price });
  assert.equal(updated.audit[0].recordId, original.id);
  const cleared = execute(updated, manager, { type: 'productSave', id: original.id, product: { ...product, photo: null } }).db;
  assert.equal(photoFor(cleared.products[0]), undefined);
  validateDatabase(cleared);
  validateDatabase(updated);
  for (const src of ['javascript:alert(1)', 'data:image/svg+xml,bad', '/products/../.env', '//example.test/image.jpg']) {
    assert.throws(() => execute(db, manager, { type: 'productSave', id: original.id, product: { ...product, photo: { ...product.photo, src } } }), /photo/);
  }
  assert.throws(() => execute(db, manager, { type: 'productSave', id: original.id, product: { ...product, warranty: -1 } }), /warranty/);
  assert.throws(() => execute(db, { role: 'sales', name: 'Sales' }, { type: 'productSave', id: original.id, product }), /role/);
});

test('empty suppliers and inactive or unrelated purchase items cannot change stock', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-17T04:00:00Z') });
  const db = makeSeed(); const supplier = { id: 'empty', name: 'Supplier', email: 'supplier@example.test', phone: '021234567', leadDays: 3 };
  const input = { ...db, suppliers: [supplier, ...db.suppliers] };
  const command = { type: 'purchaseCreate' as const, supplierId: supplier.id, expected: '2026-11-20', lines: [] as { productId: string; quantity: number }[] };
  assert.throws(() => execute(input, manager, command), /at least one/);
  const product = { ...db.products[0], supplierId: supplier.id, active: false };
  assert.throws(() => execute({ ...input, products: [product] }, manager, { ...command, lines: [{ productId: product.id, quantity: 1 }] }), /selected products/);
  const { db: saved } = execute({ ...input, products: [{ ...product, active: true }] }, manager, { ...command, lines: [{ productId: product.id, quantity: 1 }] });
  assert.equal(saved.purchases.at(-1)?.items[0].productId, product.id);
  assert.deepEqual(saved.movements, db.movements);
});

test('activity retains more than 200 entries with actor and record identity through SQLite persistence', () => {
  const store = openDatabase(':memory:', false);
  let db: Database = { ...makeSeed(), audit: [] };
  for (let i = 0; i < 205; i++) db = addAudit(db, manager, 'Updated stock', { type: 'Stock', id: 'P-001', before: { quantity: i }, after: { quantity: i + 1 } });
  store.transaction(() => store.write({}, db));
  const saved = store.read();
  assert.equal(saved.audit.length, 205);
  assert.equal(saved.audit.at(-1)?.actorId, manager.accountId);
  assert.equal(saved.audit[0].actorRole, 'manager');
  assert.ok(Number.isFinite(Date.parse(saved.audit[0].timestamp!)));
  assert.deepEqual(saved.audit.at(-1)?.changes?.quantity, { before: 0, after: 1 });
  store.sql.close();
});

test('installment decisions stay disabled while business terms are unresolved', () => {
  assert.throws(() => execute(makeSeed(), manager, { type: 'installmentReview', id: 'any', status: 'Approved' }), /unavailable/);
});
