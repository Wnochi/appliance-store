import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { applianceApi } from './api.ts';
import { available, onHand } from '../src/shared/domain/domain.ts';

test('competing checkouts reserve the final unit once and request retries do not duplicate orders', async () => {
  const handler = applianceApi(':memory:');
  const server = createServer((req, res) => void handler(req, res, () => res.end()));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const client = () => {
    const cookies = new Map<string, string>();
    return async (path: string, body?: object) => {
      const response = await fetch(origin + '/api/' + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; ') } });
      for (const cookie of response.headers.getSetCookie()) { const [key, value] = cookie.split(';')[0].split('='); cookies.set(key, value); }
      return { status: response.status, data: await response.json() };
    };
  };
  try {
    const manager = client(); await manager('workspace');
    assert.equal((await manager('sign-in', { audience: 'staff', email: 'appliance@szkc.test', password: 'Test1234!' })).status, 200);
    const initial = (await manager('workspace')).data.staff;
    const product = initial.products[0];
    const adjustment = 1 - available(initial, product.id);
    if (adjustment) assert.equal((await manager('commands', { audience: 'staff', requestId: crypto.randomUUID(), command: { type: 'stockAdjust', productId: product.id, quantity: adjustment, reason: 'Isolated concurrency test' } })).status, 200);
    const before = (await manager('workspace')).data.staff;
    const clients = [client(), client()];
    await Promise.all(clients.map(c => c('workspace')));
    await Promise.all(clients.map(async (c, i) => {
      const registration = await c('register', { firstName: 'Concurrency', lastName: String(i), email: `concurrency${i}@example.test`, password: 'ConcurrentCustomer123!' });
      assert.equal(registration.status, 200, registration.data.error);
    }));
    const requests = clients.map(() => ({ audience: 'customer', requestId: crypto.randomUUID(), command: { type: 'checkout', cart: [{ productId: product.id, quantity: 1 }], details: { method: 'Credit Card', delivery: 'Pickup', address: '', phone: '09175551234', outcome: 'success' } } }));
    const results = await Promise.all(clients.map((c, i) => c('commands', requests[i])));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
    const winner = results.findIndex(r => r.status === 200);
    const again = await clients[winner]('commands', requests[winner]);
    assert.equal(again.data.orderId, results[winner].data.orderId);
    const after = (await manager('workspace')).data.staff;
    assert.equal(after.orders.length, before.orders.length + 1);
    assert.equal(available(after, product.id), 0);
    assert.equal(onHand(after, product.id), onHand(before, product.id));
    assert.equal(after.orders.at(-1).payment, 'Pending'); // Legacy result fields cannot grant payment authority.
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
