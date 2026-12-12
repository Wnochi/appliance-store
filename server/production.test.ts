import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { available, onHand } from '../src/shared/domain/domain.ts';
import type { Database } from '../src/shared/domain/types.ts';
import { applianceServer } from './production.ts';
import { writePaused } from './write-policy.ts';
import { hostedApiOptions } from './http-api.ts';

test('hosted staff enforce their role password lengths and block demo defaults', () => {
  const env = { SZKC_PUBLIC_ORIGIN: 'https://appliance.example.test', SZKC_MANAGER_PASSWORD: 'Test1234!', SZKC_SALES_PASSWORD: 'isolated-sales-password', SZKC_WAREHOUSE_PASSWORD: 'isolated-warehouse-password' };
  assert.equal(hostedApiOptions(env).passwords[0], env.SZKC_MANAGER_PASSWORD);
  assert.equal(hostedApiOptions({ ...env, SZKC_MANAGER_PASSWORD: 'Test1234!' }).passwords[0], 'Test1234!');
  assert.equal(hostedApiOptions({ ...env, SZKC_MANAGER_PASSWORD: '123456' }).passwords[0], '123456');
  assert.throws(() => hostedApiOptions({ ...env, SZKC_MANAGER_PASSWORD: '12345' }));
  assert.throws(() => hostedApiOptions({ ...env, SZKC_MANAGER_PASSWORD: '123456789012345678901' }));
  assert.throws(() => hostedApiOptions({ ...env, SZKC_MANAGER_PASSWORD: 'admin123!' }));
  assert.throws(() => hostedApiOptions({ ...env, SZKC_SALES_PASSWORD: '9p@ssword' }));
});

test('write pause follows each request setting, including changes in a reused isolate', () => {
  for (const path of ['/api/register', '/api/commands']) {
    for (const setting of ['true', undefined, false, 'False', ' false ']) assert.equal(writePaused('POST', path, setting), true);
    assert.equal(writePaused('POST', path, 'false'), false);
    assert.equal(writePaused('POST', path, 'true'), true);
    assert.equal(writePaused('POST', path, 'false'), false);
  }
  for (const path of ['/api/workspace', '/api/sign-in', '/api/sign-out', '/healthz']) assert.equal(writePaused('POST', path, 'true'), false);
  assert.equal(writePaused('GET', '/api/register', 'true'), false);
});

test('public hosting serves the storefront without granting staff access', async () => {
  const dist = await mkdtemp(join(tmpdir(), 'szkc-public-'));
  await writeFile(join(dist, 'index.html'), '<title>ApplianceStore</title>');
  const hosted = {
    origin: 'https://appliance.example.test',
    passwords: ['isolated-manager-password', 'isolated-sales-password', 'isolated-warehouse-password'],
  };
  const server = applianceServer({ dist, database: ':memory:', hosted, accessPassword: '' });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    assert(address && typeof address !== 'string');
    const url = 'http://127.0.0.1:' + address.port;
    assert.equal((await fetch(url + '/#shop/catalog')).status, 200);
    const workspace = await fetch(url + '/api/workspace');
    assert.equal(workspace.status, 200);
    const { staff, staffSession, demoStaffAvailable, storefront } = await workspace.json();
    assert.equal(staff, null);
    assert.equal(staffSession, null);
    assert.equal(demoStaffAvailable, false);
    assert.deepEqual(storefront.suppliers, []);
    const summary = await fetch(url + '/api/sales-summary', { headers: { Origin: 'https://central.example.test' } });
    assert.equal(summary.status, 200);
    assert.equal(summary.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal(summary.headers.get('Set-Cookie'), null);
    const { orders, inventory, customers, activities, activeCustomers, lowStock, marginPct } = await summary.json();
    assert.deepEqual({ orders, customers, activities, activeCustomers, marginPct }, {
      orders: [], customers: [], activities: [], activeCustomers: 0, marginPct: 0,
    });
    assert.equal(lowStock, inventory.length);
    assert.equal((await fetch(url + '/api/branch-export')).status, 403);
    assert.equal((await fetch(url + '/products/missing.jpg')).status, 404);
    assert.equal((await fetch(url + '/api/missing')).status, 404);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dist, { recursive: true });
  }
});

test('hosted preview gates access and supports a complete order with secure sessions', async () => {
  const dist = await mkdtemp(join(tmpdir(), 'szkc-hosted-'));
  await writeFile(join(dist, 'index.html'), '<title>ApplianceStore</title>');
  const origin = 'https://appliance.example.test';
  const accessPassword = 'isolated-preview-access-password';
  const passwords = ['isolated-manager-password', 'isolated-sales-password', 'isolated-warehouse-password'];
  const server = applianceServer({ dist, database: ':memory:', hosted: { origin, passwords }, accessPassword });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    assert(address && typeof address !== 'string');
    const url = 'http://127.0.0.1:' + address.port;
    for (const path of ['/', '/api/workspace']) assert.equal((await fetch(url + path)).status, 401);
    assert.equal(await (await fetch(url + '/healthz')).text(), 'ok');
    const authorization = 'Basic ' + Buffer.from('preview:' + accessPassword).toString('base64');
    const page = await fetch(url, { headers: { authorization } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /ApplianceStore/);

    function client() {
      const cookies = new Map<string, string>();
      return async (path: string, data?: object, expected = 200, requestOrigin = origin) => {
        const response = await fetch(url + '/api/' + path, {
          ...(data && { method: 'POST', body: JSON.stringify(data) }),
          headers: { authorization, origin: requestOrigin, 'Content-Type': 'application/json',
            cookie: [...cookies].map(([name, value]) => name + '=' + value).join('; ') },
        });
        for (const cookie of response.headers.getSetCookie()) {
          assert.match(cookie, /; Secure\b/);
          assert.match(cookie, /; HttpOnly\b/);
          const [name, value] = cookie.split(';')[0].split('=');
          cookies.set(name, value);
        }
        const result = await response.json();
        assert.equal(response.status, expected, result.error);
        return result;
      };
    }
    const manager = client();
    const visitor = client();
    const login = { audience: 'staff', email: 'appliance@szkc.test', password: passwords[0] };
    await manager('sign-in', login, 403, 'https://elsewhere.example.test');
    await manager('sign-in', { ...login, password: 'Test1234!' }, 400);
    assert.equal((await manager('workspace')).demoStaffAvailable, false);
    await manager('sign-in', login);
    const initial: Database = (await manager('workspace')).staff;
    const product = initial.products.find(row => row.active && available(initial, row.id) > 0);
    assert(product);
    await visitor('workspace');
    const checkout = { audience: 'customer', requestId: crypto.randomUUID(), command: {
      type: 'checkout', cart: [{ productId: product.id, quantity: 1 }],
      details: { method: 'GCash / Maya', delivery: 'Pickup', address: '', phone: '09175551000' },
    } };
    await visitor('commands', checkout, 401);
    await visitor('register', { firstName: 'Preview', lastName: 'Customer', email: 'preview@example.test', password: 'PreviewCustomer123!' });
    const { orderId } = await visitor('commands', checkout);
    const reserved: Database = (await manager('workspace')).staff;
    assert.equal(available(reserved, product.id), available(initial, product.id) - 1);
    assert.equal(onHand(reserved, product.id), onHand(initial, product.id));
    await manager('commands', { audience: 'staff', requestId: crypto.randomUUID(), command: { type: 'orderChange', id: orderId, action: 'pay' } });
    await manager('commands', { audience: 'staff', requestId: crypto.randomUUID(), command: { type: 'orderChange', id: orderId, action: 'fulfill' } });
    assert.equal((await visitor('workspace')).storefront.orders.find((order: { id: string }) => order.id === orderId)?.status, 'Completed');
    assert.equal(onHand((await manager('workspace')).staff, product.id), onHand(initial, product.id) - 1);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dist, { recursive: true });
  }
});
