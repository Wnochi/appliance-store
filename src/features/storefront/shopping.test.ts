import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSeed } from '../../shared/domain/seed.ts';
import { catalogHash, comparisonIssue, emptyFilters, enrichProduct, homeProducts, matchesSearch, parseDatabase, readCatalog } from './shopping.ts';
import { checkoutCustomer, customerOrders, customerSession, registerCustomer } from '../../shared/domain/customer-domain.ts';
import { saveDemoChange, type WorkingDatabase } from '../../shared/domain/demo-storage.ts';

const details = { method: 'Credit Card', delivery: 'Delivery' as const, address: '123 Fictional Road, Sample City', phone: '09175551000' };
test('home products preserve featured selection and fall back to active appliances', () => {
  const products = makeSeed().products;
  assert.deepEqual(homeProducts(products), products.filter(p => p.active && p.featured).slice(0, 10));
  const imported = products.map((p, i) => ({ ...p, featured: false, active: i !== 0 }));
  assert.deepEqual(homeProducts(imported), imported.slice(1, 11));
  const inactiveFeatured = imported.map((p, i) => ({ ...p, featured: i === 0 }));
  assert.deepEqual(homeProducts(inactiveFeatured), inactiveFeatured.slice(1, 11));
  const manyFeatured = products.map(p => ({ ...p, featured: true }));
  assert.deepEqual(homeProducts(manyFeatured), manyFeatured.slice(0, 10));
  assert.deepEqual(homeProducts(products.map(p => ({ ...p, active: false }))), []);
  assert.deepEqual(homeProducts([]), []);
});

test('old saved records gain only known sample specifications without changing orders or custom products', () => {
  const original = makeSeed(); const legacy = { ...original, products: original.products.map(({ specs, fulfillment, ...p }) => p) };
  const restored = parseDatabase(JSON.stringify(legacy));
  assert.equal(restored.products[0].specs?.demo, true);
  assert.deepEqual(restored.orders, original.orders);
  assert.deepEqual(restored.movements, original.movements);
  const custom = { ...legacy.products[0], id: 'P-custom', model: 'CUSTOM-1' };
  assert.deepEqual(enrichProduct(custom), custom);
  const changed = { ...original.products[0], specs: { dimensions: 'Custom dimensions' } };
  assert.deepEqual(enrichProduct(changed).specs, changed.specs);
  assert.equal(parseDatabase(JSON.stringify(restored)).products[0].specs?.demo, true);
  assert.throws(() => parseDatabase(JSON.stringify({ ...original, customers: original.customers.map((c, i) => i === 0 ? { ...c, isGuest: 'yes' } : c) })), /guest/);
  assert.throws(() => parseDatabase(JSON.stringify({ ...original, products: original.products.map((p, i) => i === 0 ? { ...p, specs: { dimensions: 42 } } : p) })), /specifications/);
});
test('search understands common appliance names and token order', () => {
  const db = makeSeed();
  assert.equal(matchesSearch(db.products[4], 'LG fridge'), true);
  assert.equal(matchesSearch(db.products[0], 'aircon 1.5 LG'), true);
  assert.equal(matchesSearch(db.products[8], 'washer front load'), true);
  assert.equal(matchesSearch(db.products[13], 'OLED tv'), true);
  assert.equal(matchesSearch(db.products[4], 'fridge washer'), false);
  assert.equal(matchesSearch(db.products[4], ''), true);
});
test('catalog URLs preserve search, filters and sorting independently', () => {
  const filters = { ...emptyFilters, category: 'Televisions', capacity: '55 inch', display: 'QLED / 4K', maxPrice: '50000', inStock: true };
  const hash = catalogHash(filters, 'TCL tv', 'low');
  const params = new URLSearchParams(hash.split('?')[1]);
  assert.deepEqual(readCatalog(params), filters);
  assert.equal(params.get('q'), 'TCL tv'); assert.equal(params.get('sort'), 'low');
  assert.equal(new URLSearchParams(catalogHash(emptyFilters, 'TCL tv', 'low').split('?')[1]).get('q'), 'TCL tv');
  assert.equal(catalogHash(emptyFilters, '', 'featured'), '#shop/catalog');
});
test('comparison accepts same-category products and lets selected items be removed at the limit', () => {
  const p = makeSeed().products;
  assert.equal(comparisonIssue([p[0]], p[1]), '');
  assert.match(comparisonIssue([p[0]], p[4]), /same category/);
  assert.match(comparisonIssue(p.slice(0, 3), p[3]), /up to 3/);
  assert.equal(comparisonIssue(p.slice(0, 3), p[0]), '');
});
test('an existing guest can view their order and needs an account to check out again', () => {
  const seed = makeSeed();
  const guest = { ...seed.customers[0], id: 'G-existing', email: 'guest@example.test', isGuest: true };
  const order = { ...seed.orders[0], id: 'SO-existing-guest', customerId: guest.id };
  const db = { ...seed, customers: [...seed.customers, guest], orders: [...seed.orders, order] };
  const session = customerSession(guest);
  assert.deepEqual(customerOrders(db, session), [order]);
  const cart = [{ productId: seed.products[0].id, quantity: 1 }];
  assert.throws(() => checkoutCustomer(db, session, cart, details), /Sign in with a customer account/);
  const registered = registerCustomer(db, 'New', 'Account', guest.email);
  assert.deepEqual(customerOrders(registered.db, customerSession(registered.customer)), []);
});

test('invalid saved rows and broken references are rejected before they reach screens', () => {
  const db = makeSeed();
  const invalid = [
    { ...db, orders: [{ id: 'broken' }] },
    { ...db, orders: [{ ...db.orders[0], items: null }] },
    { ...db, orders: [{ ...db.orders[0], customerId: 'missing' }] },
    { ...db, orders: [{ ...db.orders[0], status: 'Unknown' }] },
    { ...db, products: [null] },
    { ...db, products: [{ ...db.products[0], price: -1 }] },
    { ...db, suppliers: [db.suppliers[0], db.suppliers[0]] },
    { ...db, movements: [{ ...db.movements[0], quantity: 0.5 }] },
    { ...db, claims: [{ ...db.claims[0], orderId: 'missing' }] },
    { ...db, purchases: [{ ...db.purchases[0], date: '2026-02-30' }] },
    { ...db, installments: [{ ...db.installments[0], months: 0 }] },
  ];
  for (const value of invalid) assert.throws(() => parseDatabase(JSON.stringify(value)));
  assert.deepEqual(parseDatabase(JSON.stringify(db)), JSON.parse(JSON.stringify(db)));
});

test('successive changes survive full storage and can later be saved together', () => {
  const initial = makeSeed(); let saved = JSON.stringify(initial); let full = true;
  const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { if (full) throw new Error('Quota exceeded'); saved = value; } };
  let current: WorkingDatabase = { db: initial, unsaved: false };
  const edit = (index: number, name: string) => (db: typeof initial) => ({ ...db, customers: db.customers.map((c, i) => i === index ? { ...c, name } : c) });
  current = saveDemoChange(current, storage, edit(0, 'First unsaved edit'));
  current = saveDemoChange(current, storage, edit(1, 'Second unsaved edit'));
  assert.equal(current.unsaved, true);
  assert.equal(current.db.customers[0].name, 'First unsaved edit');
  full = false;
  current = saveDemoChange(current, storage, edit(2, 'Third edit'));
  assert.equal(current.unsaved, false);
  const restored = parseDatabase(saved);
  assert.deepEqual(restored.customers.slice(0, 3).map(c => c.name), ['First unsaved edit', 'Second unsaved edit', 'Third edit']);
  assert.throws(() => saveDemoChange(current, storage, () => { throw new Error('Rejected action'); }), /Rejected action/);
  assert.equal(saved, JSON.stringify(current.db));
});

test('temporary recovery never overwrites unreadable storage and clean changes use latest records', () => {
  const db = makeSeed(); let writes = 0;
  const storage = { getItem: () => 'broken', setItem: () => { writes++; } };
  assert.throws(() => saveDemoChange({ db, unsaved: false }, storage, data => data));
  assert.equal(writes, 0);
  const temporary = saveDemoChange({ db, unsaved: true }, null, data => ({ ...data, audit: [] }));
  assert.equal(temporary.unsaved, true);
  const latest = { ...db, customers: db.customers.map((c, i) => i === 0 ? { ...c, name: 'Other tab edit' } : c) };
  const result = saveDemoChange({ db, unsaved: false }, { ...storage, getItem: () => JSON.stringify(latest) }, data => data);
  assert.equal(result.db.customers[0].name, 'Other tab edit');
});
