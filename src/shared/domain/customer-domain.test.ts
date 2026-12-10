import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSeed } from './seed.ts';
import { available, deliveryFeeFor, onHand, orderTotal, reserved, total } from './domain.ts';
import { checkoutCustomer, checkoutIssues, customerOrders, customerSession, registerCustomer, safeCustomerReturn, updateCart } from './customer-domain.ts';
import { productPhotos } from '../../features/storefront/product-photos.ts';

test('cart merges products, removes items and rejects unavailable or invalid quantities', () => {
  const db = makeSeed(); const p = db.products[0];
  let cart = updateCart(db, [], p.id, 1); cart = updateCart(db, cart, p.id, 2);
  assert.deepEqual(cart, [{ productId: p.id, quantity: 2 }]);
  assert.throws(() => updateCart(db, cart, p.id, .5), /whole/);
  assert.throws(() => updateCart(db, cart, p.id, available(db, p.id) + 1), /available/);
  const archived = { ...db, products: db.products.map(v => v.id === p.id ? { ...v, active: false } : v) };
  assert.throws(() => updateCart(archived, cart, p.id, 1), /no longer/);
  assert.deepEqual(updateCart(archived, cart, p.id, 0), []);
  assert.equal(checkoutIssues(archived, cart).length, 1);
});

test('demo registration normalizes identity, prevents duplicate profiles and stores no password', () => {
  const db = makeSeed(); const result = registerCustomer(db, '  Avery ', ' Sample ', ' Avery@Example.test ');
  assert.equal(result.customer.name, 'Avery Sample'); assert.equal(result.customer.email, 'avery@example.test');
  assert.equal(result.db.customers.length, db.customers.length + 1);
  assert.equal('password' in result.customer, false);
  assert.throws(() => registerCustomer(result.db, 'Avery', 'Other', 'AVERY@example.test'), /already/);
  assert.throws(() => registerCustomer(db, '', 'Sample', 'bad'), /Enter/);
  assert.deepEqual(customerOrders(result.db, customerSession(result.customer)), []);
});

test('checkout creates a staff-visible pending order and reserves stock without changing history', () => {
  const original = makeSeed(); const p = original.products[0]; const actor = customerSession(original.customers[0]);
  const initialStock = onHand(original, p.id); const free = available(original, p.id);
  const result = checkoutCustomer(original, actor, [{ productId: p.id, quantity: 1 }], { method: 'GCash / Maya', delivery: 'Delivery', address: '12 Fictional Street, Sample City', phone: '09175551000' });
  const order = result.db.orders.find(o => o.id === result.orderId)!;
  assert.equal(order.customerId, actor.customerId); assert.equal(order.payment, 'Pending'); assert.equal(order.status, 'Pending');
  assert.equal(total(order), p.price); assert.equal(order.address, '12 Fictional Street, Sample City');
  assert.equal(order.deliveryFee, deliveryFeeFor(p.price, 'Delivery'));
  assert.equal(orderTotal(order), p.price + order.deliveryFee!);
  assert.equal(onHand(result.db, p.id), initialStock); assert.equal(available(result.db, p.id), free - 1);
  assert.deepEqual(result.db.orders.slice(0, original.orders.length), original.orders);
  assert.ok(customerOrders(result.db, actor).some(o => o.id === order.id));
  assert.ok(!customerOrders(result.db, customerSession(original.customers[1])).some(o => o.id === order.id));
  assert.deepEqual(customerOrders(result.db, null), []);
  assert.throws(() => checkoutCustomer(original, { role: 'manager', name: 'Admin' }, [], { method: 'Cash', delivery: 'Pickup', address: '', phone: '09175551000' }), /customer account/);
});

test('all methods await staff confirmation and checkout rechecks availability', () => {
  const db = makeSeed(); const actor = customerSession(db.customers[0]); const p = db.products[0]; const cart = [{ productId: p.id, quantity: 1 }];
  for (const method of ['Cash', 'Credit Card', 'GCash / Maya']) {
    const result = checkoutCustomer(db, actor, cart, { method, delivery: 'Pickup', address: '', phone: '09175551000' });
    const order = result.db.orders.at(-1)!;
    assert.equal(order.payment, 'Pending'); assert.equal(order.status, 'Pending');
    assert.equal(order.deliveryFee, 0);
    assert.equal(orderTotal(order), total(order));
    assert.equal(order.paymentRef, undefined); assert.equal(reserved(result.db, p.id), reserved(db, p.id) + 1);
  }
  const tooMany = [{ productId: p.id, quantity: available(db, p.id) + 1 }];
  assert.equal(checkoutIssues(db, tooMany).length, 1);
  assert.throws(() => checkoutCustomer(db, actor, tooMany, { method: 'Cash', delivery: 'Pickup', address: '', phone: '09175551000' }), /available/);
  assert.equal(safeCustomerReturn('https://example.com'), '#shop/account');
  assert.equal(safeCustomerReturn('checkout'), '#shop/checkout');
});

test('delivery fees round to the nearest five pesos, cap at 1000, and preserve saved totals', () => {
  assert.equal(deliveryFeeFor(4099.99, 'Delivery'), 100);
  assert.equal(deliveryFeeFor(4100, 'Delivery'), 105);
  assert.equal(deliveryFeeFor(39800, 'Delivery'), 995);
  assert.equal(deliveryFeeFor(40000, 'Delivery'), 1000);
  assert.equal(deliveryFeeFor(50000, 'Delivery'), 1000);
  assert.equal(deliveryFeeFor(1999, 'Pickup'), 0);
  const historical = makeSeed().orders.find(order => order.delivery === 'Delivery')!;
  assert.equal(orderTotal(historical), total(historical));
  assert.equal(orderTotal({ ...historical, deliveryFee: 19.99 }), total(historical) + 19.99);
});

test('customer checkout accepts a spaced mobile number and rejects invalid formats', () => {
  const db = makeSeed();
  const actor = customerSession(db.customers[0]);
  const cart = [{ productId: db.products[0].id, quantity: 1 }];
  const details = { method: 'Cash', delivery: 'Pickup', address: '' } as const;
  const result = checkoutCustomer(db, actor, cart, { ...details, phone: '0999 999 9998' });
  assert.equal(result.db.orders.at(-1)?.contact, '0999 999 9998');
  for (const phone of ['0999999999', '08999999998', '099999999988', '0999x9999998']) {
    assert.throws(() => checkoutCustomer(db, actor, cart, { ...details, phone }), /11-digit mobile number/);
  }
});

test('all bundled product photos are nonempty JPEGs with source attribution', () => {
  for (const photo of Object.values(productPhotos)) {
    const bytes = readFileSync(new URL(`../../../public${photo.src}`, import.meta.url));
    assert.ok(bytes.length > 1000); assert.equal(bytes[0], 0xff); assert.equal(bytes[1], 0xd8);
    assert.ok(photo.alt.length > 10); assert.ok(photo.source.startsWith('https://www.lg.com/'));
  }
});
