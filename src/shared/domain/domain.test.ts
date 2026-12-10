import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSeed } from './seed.ts';
import { available, changeOrder, changePurchase, createClaim, createOrder, csvCell, monthlySales, onHand, reserved, resolveClaim, returnIssue, total } from './domain.ts';
import { DEMO_DATE, type Session } from './types.ts';

const manager: Session = { role: 'manager', name: 'Test manager', customerId: 'C-001' };

test('history is reproducible, spans every month, reconciles stock, and has no future records', () => {
  const db = makeSeed();
  assert.deepEqual(db, makeSeed());
  const months = new Set(db.orders.filter(o => o.date < '2026-11-01').map(o => o.date.slice(0, 7)));
  assert.equal(months.size, 36);
  assert.ok(months.has('2023-11') && months.has('2026-10'));
  assert.ok(db.orders.every(o => o.date <= DEMO_DATE && o.items.every(i => i.quantity > 0 && i.price > 0)));
  const balances = new Map<string, number>();
  for (const m of [...db.movements].sort((a, b) => a.date.localeCompare(b.date))) {
    balances.set(m.productId, (balances.get(m.productId) || 0) + m.quantity);
    assert.ok(balances.get(m.productId)! >= 0, `Negative historical stock: ${m.productId}, ${m.date}`);
  }
  db.products.forEach(p => { assert.equal(onHand(db, p.id), balances.get(p.id)); assert.ok(available(db, p.id) >= 0); });
  const rows = monthlySales(db, '2023-11-01', '2026-10-31');
  assert.equal(rows.length, 36);
  assert.equal(rows.reduce((sum, row) => sum + row.revenue, 0), db.orders.filter(o => o.status === 'Completed' && o.date < '2026-11-01').reduce((sum, o) => sum + total(o), 0));
  assert.ok(db.claims.every(c => c.date >= db.orders.find(o => o.id === c.orderId)!.date));
});

test('sale reserves stock, validates merged quantities, and deducts physical stock only once', () => {
  let db = makeSeed(); const p = db.products[0]; const stock = onHand(db, p.id); const free = available(db, p.id);
  assert.throws(() => createOrder(db, manager, [{ productId: p.id, quantity: free }, { productId: p.id, quantity: 1 }], 'Cash', 'Pickup', '', '09175551000'), /available/);
  assert.throws(() => createOrder(db, manager, [{ productId: p.id, quantity: .5 }], 'Cash', 'Pickup', '', '09175551000'), /whole/);
  db = createOrder(db, manager, [{ productId: p.id, quantity: 1 }], 'Cash', 'Pickup', '', '09175551000');
  const order = db.orders.at(-1)!;
  assert.equal(onHand(db, p.id), stock);
  assert.equal(available(db, p.id), free - 1);
  assert.throws(() => changeOrder(db, manager, order.id, 'fulfill'), /payment/);
  db = changeOrder(db, manager, order.id, 'pay');
  assert.throws(() => changeOrder(db, manager, order.id, 'pay'), /already recorded/);
  db = changeOrder(db, manager, order.id, 'fulfill');
  assert.equal(onHand(db, p.id), stock - 1);
  assert.equal(available(db, p.id), free - 1);
  assert.throws(() => changeOrder(db, manager, order.id, 'fulfill'), /closed/);
});

test('cancellation releases a reservation and customer cannot change another customer’s order', () => {
  let db = makeSeed(); const p = db.products[0]; const free = available(db, p.id);
  db = createOrder(db, manager, [{ productId: p.id, quantity: 1 }], 'Cash', 'Pickup', '', '09175551000');
  const id = db.orders.at(-1)!.id;
  assert.throws(() => changeOrder(db, { role: 'customer', name: 'Other', customerId: 'C-002' }, id, 'cancel'), /not available/);
  db = changeOrder(db, manager, id, 'cancel');
  assert.equal(available(db, p.id), free);
  assert.equal(reserved(db, p.id), onHand(db, p.id) - free);
});

test('purchase approval preserves stock; verified receipt adds it once with role enforcement', () => {
  let db = makeSeed(); const po = db.purchases.find(p => p.status === 'Pending Approval')!;
  const productId = po.items[0].productId; const before = onHand(db, productId);
  assert.throws(() => changePurchase(db, { role: 'sales', name: 'Sales' }, po.id, 'approve'), /cannot perform/);
  db = changePurchase(db, manager, po.id, 'approve');
  assert.equal(onHand(db, productId), before);
  db = changePurchase(db, { role: 'warehouse', name: 'Warehouse' }, po.id, 'receive');
  assert.equal(onHand(db, productId), before + po.items[0].quantity);
  assert.throws(() => changePurchase(db, manager, po.id, 'receive'), /cannot be processed again/);
});

test('CSV export quotes embedded fields and neutralizes spreadsheet formulas', () => {
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell('=HYPERLINK("bad")'), '"\'=HYPERLINK(""bad"")"');
  assert.equal(csvCell(123), '"123"');
});

test('unsupported partial returns fail at intake while single-unit refunds restock only once', () => {
  for (const cart of [
    [{ productId: 'P-001', quantity: 2 }],
    [{ productId: 'P-001', quantity: 1 }, { productId: 'P-002', quantity: 1 }],
    [{ productId: 'P-001', quantity: 1 }],
  ]) {
    let db = createOrder(makeSeed(), manager, cart, 'Cash', 'Pickup', '', '09175551000');
    const orderId = db.orders.at(-1)!.id;
    db = changeOrder(db, manager, orderId, 'pay');
    db = changeOrder(db, manager, orderId, 'fulfill');
    if (cart.length > 1 || cart[0].quantity > 1) {
      assert.match(returnIssue(db.orders.at(-1)!), /return review/);
      assert.throws(() => createClaim(db, manager, orderId, 'P-001', 'Return', 'Damaged appliance test'), /return review/);
      assert.doesNotThrow(() => createClaim(db, manager, orderId, 'P-001', 'Warranty', 'Damaged appliance test'));
    } else {
      const stock = onHand(db, 'P-001');
      db = createClaim(db, manager, orderId, 'P-001', 'Return', 'Damaged appliance test');
      const claimId = db.claims[0].id;
      db = resolveClaim(db, manager, claimId, 'restock');
      assert.equal(onHand(db, 'P-001'), stock + 1);
      assert.equal(db.orders.at(-1)!.payment, 'Refunded');
      assert.throws(() => resolveClaim(db, manager, claimId, 'restock'), /closed/);
      assert.throws(() => createClaim(db, manager, orderId, 'P-001', 'Return', 'Damaged appliance test'), /paid order/);
    }
  }
});
