import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSeed } from '../../shared/domain/seed.ts';
import { costTotal, salesIn, stockSnapshot, total } from '../../shared/domain/domain.ts';
import type { Order } from '../../shared/domain/types.ts';
import { paymentOrders, previousYearPeriod, reportQuarter, reportTable } from './reporting.ts';
import { salesDetail } from './sales-detail.ts';
import { salesSummary, salesSummaryReport } from './sales-summary.ts';

test('public details use sample history while retaining stock and reporting rules', () => {
  const db = makeSeed();
  const [product, archived] = db.products;
  db.products = [{ ...product, active: true, reorder: 2 }, { ...archived, active: false, reorder: 50 }];
  const [active, boundary, earlier, never, registered, guest] = [
    'HIST-V1-C-001', 'HIST-V1-C-002', 'HIST-V2-C-0100', 'HIST-V2-C-0101', 'C-registered', 'G-guest',
  ].map((id, index) => ({
    ...db.customers[index], id,
    name: ['ANA Sá La', 'Ana Sala', 'Lina Santos', 'Mila Reyes'][index] ?? id,
    email: 'private-' + index + '@example.com',
  }));
  db.customers = [active, boundary, earlier, never, registered, { ...guest, isGuest: true }];
  const order = (number: number, customerId: string, date: string, overrides: Partial<Order> = {}): Order => ({
    ...db.orders[0],
    id: 'HIST-V1-SO-' + date.slice(0, 4) + '-' + String(number).padStart(5, '0'),
    customerId, date, status: 'Completed', payment: 'Paid', paymentDate: date,
    items: [{ productId: product.id, quantity: 1, price: 100, cost: 40 }],
    ...overrides,
  });
  const atCutoff = order(1, boundary.id, '2025-11-17');
  const processing = order(2, active.id, '2026-11-17', { status: 'Processing', fulfillment: 'Unfulfilled' });
  const refunded = order(3, active.id, '2026-11-15', { payment: 'Refunded' });
  const pending = order(4, active.id, '2026-11-16', { status: 'Pending', payment: 'Pending', paymentDate: undefined });
  const coverage = order(5, earlier.id, '2025-11-16', { id: 'HIST-COVER-V1-SO-0123456789abcdef-01', paymentDate: '2025-11-17' });
  db.orders = [
    atCutoff, processing, refunded, pending, coverage,
    ...Array.from({ length: 200 }, (_, index) => order(index + 100, earlier.id, '2025-01-01')),
    order(6, registered.id, '2026-11-17'),
    order(7, guest.id, '2026-11-17'),
    order(8, never.id, '2026-11-17', { id: 'SO-2026-ABCD1234' }),
  ];
  db.movements = [{ id: 'opening', productId: product.id, date: '2025-01-01', quantity: 3, reason: 'Opening', reference: '' }];
  db.audit = [{ id: 'private-audit', date: '2026-11-17', actor: 'private-staff@example.com', action: 'Private action' }];

  const detail = salesDetail(db, '2025-11-17', '2025-11-17');
  assert.equal(detail.orders.length, 200);
  assert.deepEqual(detail.orders.slice(0, 5).map(({ id, status }) => [id, status]), [
    ['SO-2026-00002', 'Processing'], ['SO-2026-00004', 'Pending'], ['SO-2026-00003', 'Cancelled'],
    ['SO-2025-00001', 'Paid'], ['SO-0123456789abcdef-01', 'Paid'],
  ]);
  assert.deepEqual(detail.inventory, [{ sku: product.id, item: product.name, stock: 2, reorder: 2 }]);
  assert.equal(detail.lowStock, 1);
  assert.deepEqual(detail.customers, [
    { name: active.name, email: 'ana.sa.la@gmail.com', orders: 3, lifetimeValue: 100, lastOrderDate: '2026-11-17' },
    { name: boundary.name, email: 'ana.sala2@gmail.com', orders: 1, lifetimeValue: 100, lastOrderDate: '2025-11-17' },
    { name: earlier.name, email: 'lina.santos@gmail.com', orders: 201, lifetimeValue: 20100, lastOrderDate: '2025-11-16' },
    { name: never.name, email: 'mila.reyes@gmail.com', orders: 0, lifetimeValue: 0, lastOrderDate: null },
  ]);
  assert.equal(detail.activeCustomers, 2);
  assert.deepEqual(detail.activities.slice(0, 2), [
    { action: 'Order paid', user: 'szkc.appliance.staff@gmail.com', target: 'SO-2026-00002', date: '2026-11-17' },
    { action: 'Order placed', user: 'szkc.appliance.staff@gmail.com', target: 'SO-2026-00004', date: '2026-11-16' },
  ]);
  assert.deepEqual(detail.activities.filter(activity => activity.date === '2025-11-17').map(activity => activity.target),
    ['SO-2025-00001', 'SO-0123456789abcdef-01']);
  assert.deepEqual(new Set(detail.activities.map(activity => activity.target)), new Set(detail.orders.map(order => order.id)));
  const publicPayload = JSON.stringify(detail);
  for (const value of [registered.id, guest.id, db.orders.at(-1)!.id, 'HIST-', 'private-', 'Private action']) {
    assert(!publicPayload.includes(value));
  }
  assert.equal(detail.marginPct, 60);
  assert.equal(salesDetail(db, '2025-11-18', '2025-11-18').marginPct, 0);
  db.orders = db.orders.map(order => ({ ...order, id: order.id.replace(/^HIST-V1-/, '') }));
  assert.deepEqual(salesDetail(db, '2025-11-17', '2025-11-17'), detail);
});

test('low stock counts active products at the default reorder point and keeps the saved API value', () => {
  const seed = makeSeed();
  const [product, ...archived] = seed.products.slice(0, 3).map((entry, index) => ({
    ...entry, active: index === 0, reorder: 0,
  }));
  const db = {
    ...seed,
    products: [product, ...archived],
    movements: [{ ...seed.movements[0], productId: product.id, date: '2025-01-01', quantity: 3 }],
    orders: [] as Order[],
  };
  const assertReorderCounts = (available: number) => {
    const stock = stockSnapshot(db);
    const detail = salesDetail(db, '2025-01-01', '2025-01-01');
    const expected = available <= 2 ? 1 : 0;
    assert.equal(stock.available(product.id), available);
    assert.equal(stock.reorderPoint(product), 2);
    assert.equal(db.products.filter(stock.needsReorder).length, expected);
    assert.equal(db.products.filter(stock.isCritical).length, expected);
    assert.equal(detail.lowStock, expected);
    assert.deepEqual(detail.inventory, expected ? [{ sku: product.id, item: product.name, stock: available, reorder: 0 }] : []);
  };
  assertReorderCounts(3);

  db.orders.push({
    ...seed.orders[0], status: 'Pending', fulfillment: 'Unfulfilled',
    items: [{ productId: product.id, quantity: 1, price: 100, cost: 40 }],
  });
  assertReorderCounts(2);
  db.movements[0].quantity = 2;
  assertReorderCounts(1);
  db.movements[0].quantity = 1;
  assertReorderCounts(0);
  assert.equal(stockSnapshot(db).stockLabel(product), 'Out of Stock');
});

test('critical stock and reorder eligibility are independent at positive reorder points', () => {
  const seed = makeSeed();
  const [dueForReorder, critical] = seed.products.slice(0, 2).map((product, index) => ({
    ...product, active: true, reorder: index === 0 ? 5 : 1,
  }));
  const db = {
    ...seed,
    products: [dueForReorder, critical],
    movements: [dueForReorder, critical].map((product, index) => ({
      ...seed.movements[index], productId: product.id, date: '2025-01-01', quantity: index === 0 ? 4 : 2,
    })),
    orders: [],
  };
  const stock = stockSnapshot(db);
  assert.deepEqual(db.products.filter(stock.needsReorder), [dueForReorder]);
  assert.deepEqual(db.products.filter(stock.isCritical), [critical]);
  assert.deepEqual(salesDetail(db, '2025-01-01', '2025-01-01').inventory, [
    { sku: dueForReorder.id, item: dueForReorder.name, stock: 4, reorder: 5 },
  ]);
});

test('sales API includes the entire catalog and reconciles saved sales by product ID', () => {
  const seed = makeSeed();
  const products = seed.products.slice(0, 3).map((p, i) => ({ ...p, id: ['B', 'A', 'C'][i], name: 'Same appliance name', price: 999999, active: i !== 1 }));
  const base = seed.orders.find(o => o.status === 'Completed')!;
  const orders = [
    { ...base, id: 'ORDER-1', date: '2025-01-01', items: [{ productId: 'A', quantity: 2, price: 100, cost: 50 }, { productId: 'B', quantity: 1, price: 200, cost: 90 }] },
    { ...base, id: 'ORDER-2', date: '2025-12-31', payment: 'Refunded' as const, items: [{ productId: 'A', quantity: 1, price: 100, cost: 50 }] },
    ...(['Pending', 'Processing', 'Cancelled'] as const).map(status => ({ ...base, id: status, date: '2025-06-01', status, items: [{ productId: 'C', quantity: 99, price: 999, cost: 1 }] })),
    { ...base, id: 'BEFORE', date: '2024-12-31', items: [{ productId: 'C', quantity: 1, price: 500, cost: 1 }] },
    { ...base, id: 'AFTER', date: '2026-01-01', items: [{ productId: 'C', quantity: 1, price: 500, cost: 1 }] },
  ];
  const report = salesSummaryReport({ products, orders }, '2025-01-01', '2025-12-31');
  assert.equal(report.completedOrders, 2);
  assert.equal(report.unitsSold, 4);
  assert.equal(report.grossSales, 500);
  assert.deepEqual(report.products, [
    { productId: 'A', productName: 'Same appliance name', model: products[1].model, unitsSold: 3, completedOrders: 2, grossSales: 300 },
    { productId: 'B', productName: 'Same appliance name', model: products[0].model, unitsSold: 1, completedOrders: 1, grossSales: 200 },
    { productId: 'C', productName: 'Same appliance name', model: products[2].model, unitsSold: 0, completedOrders: 0, grossSales: 0 },
  ]);
  assert.equal(report.products.reduce((n, p) => n + p.unitsSold, 0), report.unitsSold);
  assert.equal(report.products.reduce((n, p) => n + p.grossSales, 0), report.grossSales);
  assert.equal(report.products.reduce((n, p) => n + p.completedOrders, 0), 3);
  const empty = salesSummaryReport({ products, orders: [] });
  assert.deepEqual(empty.products.map(p => p.productId), ['A', 'B', 'C']);
  assert(empty.products.every(p => !p.unitsSold && !p.completedOrders && !p.grossSales));
  assert.deepEqual(salesSummaryReport({ products: [], orders: [] }).products, []);
  assert.throws(() => salesSummaryReport({ products, orders }, '2025-02-30'));
  assert.throws(() => salesSummaryReport({ products: [], orders }), /missing from the catalog/);
});

test('summary counts units and completed orders using saved prices and includes empty periods', () => {
  const orders = makeSeed().orders;
  const expected = salesIn({ orders } as ReturnType<typeof makeSeed>, '2025-01-01', '2025-12-31');
  const summary = salesSummary(orders, '2025-01-01', '2025-12-31');
  assert.equal(summary.completedOrders, expected.length);
  assert.equal(summary.grossSales, expected.reduce((n, o) => n + total(o), 0));
  assert.equal(summary.unitsSold, expected.flatMap(o => o.items).reduce((n, i) => n + i.quantity, 0));
  assert.equal(salesSummary([]).grossSales, 0);
  for (const date of ['2025-02-30', '2025-13-01', '2023-10-31', '2026-11-18', '']) assert.throws(() => salesSummary(orders, date));
});

test('monthly API totals include zero months, partial dates and year boundaries', () => {
  const seed = makeSeed();
  const base = seed.orders.find(o => o.status === 'Completed')!;
  const order = (id: string, date: string, price: number, quantity = 1) => ({ ...base, id, date, items: [{ ...base.items[0], price, quantity }] });
  const db = { products: seed.products, orders: [
    order('before', '2024-12-14', 999),
    order('first', '2024-12-15', 100, 2),
    order('second', '2024-12-31', 300),
    { ...order('pending', '2025-01-10', 999), status: 'Pending' as const },
    { ...order('cancelled', '2025-01-10', 999), status: 'Cancelled' as const },
    { ...order('refunded', '2025-02-10', 400), payment: 'Refunded' as const },
    order('after', '2025-02-11', 999),
  ] };
  const report = salesSummaryReport(db, '2024-12-15', '2025-02-10');
  assert.deepEqual(report.monthly, [
    { month: '2024-12', grossSales: 500, orders: 2 },
    { month: '2025-01', grossSales: 0, orders: 0 },
    { month: '2025-02', grossSales: 400, orders: 1 },
  ]);
  assert.equal(report.monthly.reduce((n, m) => n + m.grossSales, 0), report.grossSales);
  assert.equal(report.monthly.reduce((n, m) => n + m.orders, 0), report.completedOrders);
  assert.deepEqual(salesSummaryReport(db, '2024-12-15', '2024-12-15').monthly, [{ month: '2024-12', grossSales: 200, orders: 1 }]);
  assert.deepEqual(salesSummaryReport({ products: [], orders: [] }, '2024-02-29', '2024-03-01').monthly, [
    { month: '2024-02', grossSales: 0, orders: 0 }, { month: '2024-03', grossSales: 0, orders: 0 },
  ]);
});

test('equivalent-year periods clamp leap days and reject unavailable history', () => {
  assert.deepEqual(previousYearPeriod('2024-02-01', '2024-02-29'), null);
  assert.deepEqual(previousYearPeriod('2025-02-01', '2025-02-28'), { start: '2024-02-01', end: '2024-02-28' });
});

test('quarter shortcuts select a full past quarter, cap the current quarter, and exclude future quarters', () => {
  const today = '2026-05-14';
  assert.deepEqual(reportQuarter(2025, 4, today), { start: '2025-10-01', end: '2025-12-31' });
  assert.deepEqual(reportQuarter(2026, 1, today), { start: '2026-01-01', end: '2026-03-31' });
  assert.deepEqual(reportQuarter(2026, 2, today), { start: '2026-04-01', end: today });
  assert.equal(reportQuarter(2026, 3, today), null);
});

test('product, category, brand and supplier report exports reconcile across all 36 months', () => {
  const db = makeSeed();
  for (let month = new Date('2023-11-01T00:00Z'); month < new Date('2026-11-01T00:00Z'); month.setUTCMonth(month.getUTCMonth() + 1)) {
    const start = month.toISOString().slice(0, 10);
    const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const orders = salesIn(db, start, end);
    const summary = salesSummaryReport(db, start, end);
    assert.equal(summary.products.length, db.products.length);
    assert.equal(summary.products.reduce((n, p) => n + p.grossSales, 0), summary.grossSales);
    assert.equal(summary.products.reduce((n, p) => n + p.unitsSold, 0), summary.unitsSold);
    for (const kind of ['Products', 'Categories', 'Brands']) {
      const table = reportTable(db, kind, start, end);
      assert.equal(table.rows.reduce((n, row) => n + Number(row[3]), 0), orders.reduce((n, o) => n + total(o), 0));
      assert.equal(table.rows.reduce((n, row) => n + Number(row[1]), 0), orders.reduce((n, o) => n + o.items.reduce((n, i) => n + i.quantity, 0), 0));
    }
    const suppliers = reportTable(db, 'Suppliers', start, end);
    assert.equal(suppliers.rows.reduce((n, row) => n + Number(row[4]), 0), db.purchases.filter(p => p.status === 'Received' && p.receivedDate! >= start && p.receivedDate! <= end).reduce((n, p) => n + costTotal(p), 0));
    assert.equal(reportTable(db, 'Payments', start, end).rows.reduce((n, row) => n + Number(row[4]), 0), paymentOrders(db, start, end).reduce((n, o) => n + total(o), 0));
  }
  assert.equal(previousYearPeriod('2023-11-01', '2024-10-31'), null);
  assert.deepEqual(previousYearPeriod('2026-11-01', '2026-11-17'), { start: '2025-11-01', end: '2025-11-17' });
});

test('collections retain refunded payments and refund reports use the actual recorded date', () => {
  const db = makeSeed(); const order = db.orders.find(o => o.payment === 'Paid')!;
  const input = { ...db, orders: [{ ...order, payment: 'Refunded' as const, refundDate: '2026-11-17' }] };
  assert.equal(paymentOrders(input, order.paymentDate!, order.paymentDate!).length, 1);
  assert.equal(reportTable(input, 'Refunds', '2026-11-17', '2026-11-17').rows[0][2], total(order));
  assert.equal(reportTable(input, 'Refunds', '2026-11-01', '2026-11-16').rows.length, 0);
  const noDates = { ...input, orders: input.orders.map(({ refundDate, ...o }) => o) };
  assert.equal(reportTable(noDates, 'Refunds', '2023-11-01', '2026-11-17').rows.length, 0);
});

test('payment and refund rows sort by their displayed dates instead of order date or storage order', () => {
  const seed = makeSeed();
  const base = { ...seed.orders[0], payment: 'Refunded' as const };
  const db = { ...seed, orders: [
    { ...base, id: 'A', date: '2026-12-02', paymentDate: '2026-12-04', refundDate: '2026-12-08' },
    { ...base, id: 'B', date: '2026-12-03', paymentDate: '2026-12-06', refundDate: '2026-12-07' },
    { ...base, id: 'C', date: '2026-12-01', paymentDate: '2026-12-05', refundDate: '2026-12-09' },
  ] };
  assert.deepEqual(reportTable(db, 'Payments', '2026-12-01', '2026-12-09').rows.map(row => row[0]), ['B', 'C', 'A']);
  assert.deepEqual(reportTable(db, 'Refunds', '2026-12-01', '2026-12-09').rows.map(row => row[0]), ['C', 'A', 'B']);
});

test('supplier aggregation keeps order and receipt date boundaries independent', () => {
  const db = makeSeed();
  const base = db.purchases[0];
  const supplier = db.suppliers[0];
  const purchase = { ...base, supplierId: supplier.id, date: '2025-01-01', receivedDate: '2025-01-31', status: 'Received' as const, items: [{ productId: db.products[0].id, quantity: 2, cost: 100, price: 200 }] };
  db.purchases = [purchase, { ...purchase, id: 'rejected', status: 'Rejected' }, { ...purchase, id: 'earlier', date: '2024-12-31' }, { ...purchase, id: 'later-receipt', receivedDate: '2025-02-01' }];
  const table = reportTable(db, 'Suppliers', '2025-01-01', '2025-01-31');
  assert.deepEqual(table.rows[0], [supplier.name, 2, 400, 4, 400]);
  assert(table.rows.slice(1).every(row => row.slice(1).every(value => value === 0)));
  assert(reportTable({ ...db, purchases: [] }, 'Suppliers', '2025-01-01', '2025-01-31').rows.every(row => row.slice(1).every(value => value === 0)));
});
