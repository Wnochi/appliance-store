import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from './database.ts';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { applianceApi } from './api.ts';
import { salesDetail } from '../src/features/reporting/sales-detail.ts';
import { salesSummaryReport } from '../src/features/reporting/sales-summary.ts';
import { available, monthlySales, onHand, total } from '../src/shared/domain/domain.ts';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import { HISTORY_START } from '../src/shared/domain/types.ts';
import type { Command } from '../src/shared/domain/api-types.ts';
import type { Database } from '../src/shared/domain/types.ts';

test('local checkout, stock, staff permissions, service, history, and central handoff', async t => {
  const beforeManilaMidnight = Date.parse('2026-12-08T15:59:59Z');
  t.mock.timers.enable({ apis: ['Date'], now: beforeManilaMidnight });
  const handler = applianceApi(':memory:');
  const server = createServer((req, res) => void handler(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;

  function browser() {
    const cookies = new Map<string, string>();
    return async (path: string, body?: object, expected = 200) => {
      const options = body ? { method: 'POST', body: JSON.stringify(body) } : {};
      const response = await fetch(origin + '/api/' + path, {
        ...options, headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; ') },
      });
      for (const value of response.headers.getSetCookie()) {
        const [name, token] = value.split(';')[0].split('=');
        if (token) cookies.set(name, token);
        else cookies.delete(name);
      }
      const result = await response.json();
      assert.equal(response.status, expected, result.error);
      return result;
    };
  }

  const customer = browser();
  const otherCustomer = browser();
  const manager = browser();
  const warehouse = browser();
  const send = (client: ReturnType<typeof browser>, audience: string, command: Command, status = 200, requestId = crypto.randomUUID()) => client('commands', { audience, command, requestId }, status);
  try {
    const publicData = await customer('workspace');
    assert.equal(publicData.staff, null);
    assert.equal(publicData.storefront.customers.length, 0);
    assert.equal(publicData.storefront.orders.length, 0);
    await customer('accounts', undefined, 403);
    await customer('branch-export', undefined, 403);
    const publicSummary = await customer('sales-summary');
    assert.equal(publicSummary.end, '2026-12-08');
    await customer('sales-summary?end=2026-12-09', undefined, 400);
    t.mock.timers.setTime(beforeManilaMidnight + 1000);
    assert.equal((await customer('sales-summary')).end, '2026-12-09');
    assert.equal((await customer('sales-summary?end=2026-12-08')).end, '2026-12-08');
    t.mock.timers.setTime(beforeManilaMidnight);
    assert.deepEqual(Object.keys(publicSummary).sort(), ['branchId', 'start', 'end', 'currency', 'unitsSold', 'completedOrders', 'grossSales', 'products', 'monthly', 'orders', 'inventory', 'customers', 'activities', 'activeCustomers', 'lowStock', 'marginPct'].sort());
    const crossOrigin = await fetch(origin + '/api/sales-summary?start=2025-01-01&end=2025-12-31', { headers: { Origin: 'https://central.example.test' } });
    assert.equal(crossOrigin.status, 200);
    assert.equal(crossOrigin.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal(crossOrigin.headers.get('Access-Control-Allow-Credentials'), null);
    assert.equal(crossOrigin.headers.get('Set-Cookie'), null);
    const preflight = await fetch(origin + '/api/sales-summary', { method: 'OPTIONS', headers: { Origin: 'https://central.example.test', 'Access-Control-Request-Method': 'GET' } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS');
    await customer('sales-summary?start=2025-02-30', undefined, 400);
    await customer('sales-summary?start=2026-01-01&end=2025-01-01', undefined, 400);
    await manager('workspace');
    await manager('sign-in', { email: 'appliance@szkc.test', password: 'incorrect' }, 400);
    await customer('register', { firstName: 'Test', lastName: 'Shopper', email: ' APPLIANCE@szkc.test ', password: 'Customer123!' }, 400);
    assert.equal((await manager('sign-in', { email: 'appliance@szkc.test', password: 'Test1234!' })).audience, 'staff');
    await warehouse('workspace');
    await warehouse('sign-in', { audience: 'staff', email: 'warehouse@szkc.ph', password: 'WarehouseDemo123!' });
    await warehouse('branch-export', undefined, 403);
    const initial: Database = (await manager('workspace')).staff;
    assert.deepEqual(publicSummary.products.map((p: { productId: string }) => p.productId).sort(), initial.products.map(p => p.id).sort());
    for (const product of publicSummary.products) {
      assert.deepEqual(Object.keys(product).sort(), ['productId', 'productName', 'model', 'unitsSold', 'completedOrders', 'grossSales'].sort());
    }
    assert.equal(publicSummary.monthly.reduce((n: number, m: { orders: number }) => n + m.orders, 0), publicSummary.completedOrders);
    assert.equal(publicSummary.monthly.reduce((n: number, m: { grossSales: number }) => n + m.grossSales, 0), publicSummary.grossSales);
    for (const month of publicSummary.monthly) assert.deepEqual(Object.keys(month).sort(), ['month', 'grossSales', 'orders'].sort());
    const expectedReport = (start = HISTORY_START, end = '2026-12-08') => ({
      ...salesSummaryReport(initial, start, end, '2026-12-08'), ...salesDetail(initial, start, end),
    });
    assert.deepEqual(await warehouse('sales-summary'), expectedReport());
    assert.deepEqual(publicSummary, expectedReport());
    assert.deepEqual(await crossOrigin.json(), expectedReport('2025-01-01', '2025-12-31'));
    assert.deepEqual(await manager('sales-summary?start=2025-01-01&end=2025-12-31'), expectedReport('2025-01-01', '2025-12-31'));
    await manager('sales-summary?start=2025-02-30', undefined, 400);
    await manager('sales-summary?start=2026-01-01&end=2025-01-01', undefined, 400);
    assert.equal((await warehouse('workspace')).staff.audit.length, 0);
    await otherCustomer('sample-customer', {}, 404);
    const product = initial.products.find(p => p.active && available(initial, p.id) >= 2);
    assert(product);
    await customer('register', { firstName: 'Test', lastName: 'Customer', email: 'customer@example.test', password: 'Test12345!' });
    assert.deepEqual(await customer('sales-summary'), publicSummary);
    await customer('sign-out', { audience: 'customer' });
    await customer('sign-in', { audience: 'customer', email: 'customer@example.test', password: 'incorrect' }, 400);
    assert.equal((await customer('sign-in', { email: 'customer@example.test', password: 'Test12345!' })).audience, 'customer');
    const details = { method: 'GCash / Maya', delivery: 'Pickup', address: '', phone: '09175551000' } as const;
    const checkout = { type: 'checkout', cart: [{ productId: product.id, quantity: 1 }], details } as const;
    const command: Command = { ...checkout, cart: [...checkout.cart] };
    const requestId = crypto.randomUUID();
    const { orderId } = await send(customer, 'customer', command, 200, requestId);
    assert.equal((await send(customer, 'customer', command, 200, requestId)).orderId, orderId);
    const afterOrder: Database = (await manager('workspace')).staff;
    assert.equal(afterOrder.orders.length, initial.orders.length + 1);
    assert.equal(available(afterOrder, product.id), available(initial, product.id) - 1);
    assert.equal(onHand(afterOrder, product.id), onHand(initial, product.id));
    assert.equal(afterOrder.orders.at(-1)?.payment, 'Pending');
    assert.equal(afterOrder.orders.at(-1)?.date, '2026-12-08');
    const publicAfterOrder = await customer('sales-summary');
    const sampleDetail = salesDetail(afterOrder, HISTORY_START, '2026-12-08');
    assert.deepEqual({ ...publicAfterOrder, orders: sampleDetail.orders }, {
      ...salesSummaryReport(afterOrder, HISTORY_START, '2026-12-08', '2026-12-08'),
      ...sampleDetail,
    });
    const orderRow = publicAfterOrder.orders.find((row: { id: string }) => row.id === orderId);
    assert.deepEqual(orderRow, {
      id: orderId, customer: 'Test Customer', date: '2026-12-08',
      amount: total(afterOrder.orders.at(-1)!), status: 'Pending',
    });
    assert(publicAfterOrder.orders.length <= 200);
    const demoDaySummary = 'sales-summary?start=2026-12-08&end=2026-12-08';
    assert.equal((await customer(demoDaySummary)).completedOrders, 0);
    await otherCustomer('workspace');
    await otherCustomer('register', { firstName: 'Other', lastName: 'Customer', email: 'other@example.test', password: 'Other12345!' });
    assert(!(await otherCustomer('workspace')).storefront.orders.some((order: { id: string }) => order.id === orderId));
    await send(otherCustomer, 'customer', { type: 'orderChange', id: orderId, action: 'cancel' }, 400);
    await send(customer, 'customer', { type: 'orderChange', id: orderId, action: 'fulfill' }, 400);
    await send(warehouse, 'staff', { type: 'orderChange', id: orderId, action: 'pay' }, 400);
    await send(warehouse, 'staff', { type: 'orderChange', id: orderId, action: 'prepare' }, 400);
    await send(customer, 'customer', { type: 'orderChange', id: orderId, action: 'pay' }, 400);
    await send(manager, 'staff', { type: 'orderChange', id: orderId, action: 'fail' });
    assert.equal((await customer('workspace')).storefront.orders[0].payment, 'Failed');
    await send(manager, 'staff', { type: 'orderChange', id: orderId, action: 'pay' });
    await send(manager, 'staff', { type: 'orderChange', id: orderId, action: 'pay' }, 400);
    await send(warehouse, 'staff', { type: 'orderChange', id: orderId, action: 'prepare' });
    await send(warehouse, 'staff', { type: 'orderChange', id: orderId, action: 'fulfill' });
    await send(warehouse, 'staff', { type: 'orderChange', id: orderId, action: 'fulfill' }, 400);
    const afterFulfill: Database = (await manager('workspace')).staff;
    const completedOrder = afterFulfill.orders.find(order => order.id === orderId);
    assert.equal(completedOrder?.date, '2026-12-08');
    assert.equal(completedOrder?.paymentDate, '2026-12-08');
    assert.equal(afterFulfill.movements.find(movement => movement.reference === orderId)?.date, '2026-12-08');
    assert.equal((await customer(demoDaySummary)).completedOrders, 1);
    assert.equal(onHand(afterFulfill, product.id), onHand(initial, product.id) - 1);
    assert.equal((await customer('workspace')).storefront.orders[0].status, 'Completed');

    await send(manager, 'staff', { type: 'purchaseCreate', supplierId: product.supplierId, expected: '2026-12-09', lines: [{ productId: product.id, quantity: 3 }] });
    const purchaseId = (await manager('workspace')).staff.purchases.at(-1).id;
    await send(warehouse, 'staff', { type: 'purchaseChange', id: purchaseId, action: 'approve' }, 400);
    await send(manager, 'staff', { type: 'purchaseChange', id: purchaseId, action: 'approve' });
    assert.equal(onHand((await manager('workspace')).staff, product.id), onHand(afterFulfill, product.id));
    await send(warehouse, 'staff', { type: 'purchaseChange', id: purchaseId, action: 'receive' });
    await send(warehouse, 'staff', { type: 'purchaseChange', id: purchaseId, action: 'receive' }, 400);
    assert.equal(onHand((await manager('workspace')).staff, product.id), onHand(afterFulfill, product.id) + 3);

    await send(customer, 'customer', { type: 'claimCreate', orderId, productId: product.id, claimType: 'Return', reason: 'Fictional return for the local rehearsal.' });
    const claimId = (await customer('workspace')).storefront.claims[0].id;
    await send(manager, 'staff', { type: 'claimChange', id: claimId, action: 'restock' });
    await send(manager, 'staff', { type: 'claimChange', id: claimId, action: 'restock' }, 400);
    assert.equal((await customer('workspace')).storefront.orders[0].payment, 'Refunded');

    const exportData = await manager('branch-export');
    const report = (path: string, method = 'GET') =>
      fetch(origin + '/api/' + path, { method, headers: { Origin: 'https://central.example.test' } });
    for (const path of ['inventory', 'activity-log']) {
      const preflight = await report(path, 'OPTIONS');
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');
      assert.equal((await report(path, 'POST')).status, 405);
    }
    const inventoryResponse = await report('inventory');
    assert.equal(inventoryResponse.status, 200);
    assert.equal(inventoryResponse.headers.get('Access-Control-Allow-Origin'), '*');
    const inventory = await inventoryResponse.json();
    assert.deepEqual(Object.keys(inventory).sort(), ['asOf', 'branchId', 'inventory', 'products']);
    const stockRow = inventory.products[0];
    assert.equal(stockRow.available, stockRow.onHand - stockRow.reserved);
    assert(!('cost' in stockRow));
    const expectedAlerts = (exportData as Database).products.filter(product => {
      const row = inventory.products.find((item: { productId: string }) => item.productId === product.id);
      return product.active && row.available <= row.reorderPoint;
    }).map(product => {
      const row = inventory.products.find((item: { productId: string }) => item.productId === product.id);
      return { sku: product.model, item: product.name, organization: 'Appliances Division', department: 'Appliances', stock: row.available, reorder: row.reorderPoint, status: row.available <= 0 ? 'Critical' : 'Low stock' };
    });
    assert.deepEqual(inventory.inventory, expectedAlerts);

    const firstResponse = await report('activity-log?start=2026-12-08&end=2026-12-08&limit=1');
    assert.equal(firstResponse.status, 200);
    assert.equal(firstResponse.headers.get('Access-Control-Allow-Origin'), '*');
    const first = await firstResponse.json();
    assert.deepEqual(Object.keys(first).sort(), ['branchId', 'entries', 'nextCursor']);
    assert.equal(first.entries.length, 1);
    assert.equal(first.entries[0].date, '2026-12-08');
    assert.deepEqual(Object.keys(first.entries[0]).sort(), ['date', 'entityId', 'entityType', 'id', 'occurredAt', 'summary']);
    assert(first.nextCursor);
    const next = await (await report('activity-log?start=2026-12-08&end=2026-12-08&limit=1&cursor=' + encodeURIComponent(first.nextCursor))).json();
    assert(next.entries[0]?.id);
    assert.notEqual(next.entries[0].id, first.entries[0].id);
    const activity = await (await report('activity-log?limit=100')).json();
    const orderEvents = activity.entries.filter((entry: { entityType: string }) => entry.entityType === 'Order');
    assert(orderEvents.length > 0);
    assert(orderEvents.every((entry: { entityId: string | null; summary: string }) =>
      entry.entityId === null && /^Order event: [a-z]+$/.test(entry.summary)));
    assert.equal((await report('activity-log?start=2026-02-30')).status, 400);
    assert.equal((await report('activity-log?limit=101')).status, 400);
    assert.equal(exportData.branchId, 'SZKC-APPLIANCE');
    validateDatabase(exportData);
    const historical = monthlySales(exportData, '2023-11-01', '2026-10-31');
    assert.equal(historical.length, 36);
    assert(historical.every(month => month.orders > 0));
    const independentRevenue = (exportData as Database).orders.filter(o => o.status === 'Completed' && o.date < '2026-11-01').reduce((sum, order) => sum + total(order), 0);
    assert.equal(historical.reduce((sum, month) => sum + month.revenue, 0), independentRevenue);
    assert.equal(exportData.orders.find((order: { id: string }) => order.id === orderId).payment, 'Refunded');

    const visitor = browser();
    await visitor('workspace');
    await send(visitor, 'customer', command, 401);
    await visitor('commands', { audience: 'customer', requestId: crypto.randomUUID(), command: {
      ...command, guest: { name: 'Sample Guest', email: 'guest@example.test' },
    } }, 401);
    const afterDeniedCheckout: Database = (await manager('workspace')).staff;
    assert.equal(afterDeniedCheckout.orders.length, exportData.orders.length);
    assert.equal(afterDeniedCheckout.customers.length, exportData.customers.length);
    const admin = manager;
    await warehouse('accounts', { action: 'status' }, 403);
    const listed = await admin('accounts');
    assert.equal(listed.some((row: { email: string }) => row.email === 'appliance@szkc.test'), false);
    for (const target of [
      { browser: customer, kind: 'customer', email: 'customer@example.test', password: 'Test12345!', key: 'customerSession' },
      { browser: warehouse, kind: 'staff', email: 'warehouse@szkc.ph', password: 'WarehouseDemo123!', key: 'staffSession' },
    ]) {
      const row = listed.find((account: { email: string }) => account.email === target.email);
      assert.ok(row);
      const item = { kind: target.kind, id: row.id };
      const edited = await admin('accounts', { ...item, action: 'edit', name: 'Updated Name', phone: '09171234567',
        address: 'New Address', contactEmail: 'contact@example.test', email: 'changed@example.test' });
      assert.ok(edited.some((entry: typeof row) => entry.email === target.email && entry.name === 'Updated Name'));
      const login = { audience: target.kind, email: target.email, password: target.password };
      await target.browser('sign-in', login);
      await admin('accounts', { ...item, action: 'status', active: false });
      assert.equal((await target.browser('workspace'))[target.key], null);
      await target.browser('sign-in', login, 400);
      await admin('accounts', { ...item, action: 'status', active: true });
      assert.equal((await target.browser('workspace'))[target.key], null);
      await target.browser('sign-in', login);
      assert.equal((await target.browser('workspace'))[target.key].name, 'Updated Name');
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('reopening the database retains changes without reseeding', () => {
  const directory = mkdtempSync(join(tmpdir(), 'szkc-db-'));
  const file = join(directory, 'store.sqlite');
  try {
    const first = openDatabase(file);
    let orderCount: number;
    try {
      first.transaction(() => {
        const db = first.read();
        orderCount = db.orders.length;
        first.write(db, { ...db, customers: [...db.customers, { id: 'test-restart', name: 'Test customer', phone: '', address: '', email: 'restart@example.test' }] });
      });
    } finally {
      first.sql.close();
    }
    const second = openDatabase(file);
    try {
      const restored = second.read();
      assert.equal(restored.orders.length, orderCount!);
      assert.equal(restored.customers.filter(customer => customer.id === 'test-restart').length, 1);
    } finally {
      second.sql.close();
    }
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test('Supabase retries a conflicting update against the latest branch revision', async t => {
  const { supabaseStore } = await import('./branch-store.ts');
  const { makeSeed } = await import('../src/shared/domain/seed.ts');
  const calls: [string, string][] = [];
  let row = { revision: 0, snapshot: { db: makeSeed(), credentials: {}, receipts: {} } };
  let raced = false;
  t.mock.method(globalThis, 'fetch', async (input: string, options?: RequestInit) => {
    const method = options?.method || 'GET';
    calls.push([method, input]);
    if (method === 'GET') return Response.json([row]);
    if (!raced) {
      raced = true;
      row.revision++;
      return Response.json([]);
    }
    assert.match(input, /revision=eq\.1/);
    row = JSON.parse(String(options?.body));
    return Response.json([{ revision: row.revision }]);
  });
  const store = supabaseStore('https://example.test', 'sb_secret_test', () => row.snapshot);
  await store.change(tx => tx.saveReceipt('browser', 'request', { command: 'checkout', response: { orderId: 'test-order' } }));
  assert.equal(row.revision, 2);
  assert.equal(await store.change(tx => tx.getReceipt('browser', 'request')?.response.orderId), 'test-order');
  assert.deepEqual(calls.map(([method]) => method), ['GET', 'PATCH', 'GET', 'PATCH', 'GET']);
});
