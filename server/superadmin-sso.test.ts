import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { digest } from './http-api.ts';

test('Worker issues a Manager session only for a fresh, authorized central handoff', async t => {
  // The SSO endpoint executes in the Worker before the Cloudflare Node bridge.
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      return specifier === 'cloudflare:node'
        ? { url: 'data:text/javascript,export const handleAsNodeRequest = () => {}', shortCircuit: true }
        : nextResolve(specifier, context);
    },
  });
  const { default: worker } = await import('./worker.ts').finally(() => hooks.deregister());
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(readFileSync(new URL('../cloudflare/migrations/0001_auth_sessions.sql', import.meta.url), 'utf8'));
    const managerPassword = 'isolated-manager-123';
    const salesPassword = 'isolated-sales-password';
    const warehousePassword = 'isolated-warehouse-password';
    const accountId = 'central-admin';
    const secret = 'isolated-superadmin-test-secret-12345678';
    type Statement = Parameters<Parameters<typeof worker.fetch>[1]['AUTH_DB']['batch']>[0][number];
    t.mock.method(globalThis, 'fetch', async () => Response.json([{ revision: 0, snapshot: { db: {} } }]));
    const env = {
      SUPABASE_URL: 'https://store.example.test',
      SUPABASE_SECRET_KEY: 'sb_secret_test',
      SZKC_STORE: 'relational',
      SZKC_PUBLIC_ORIGIN: 'https://appliance.example.test',
      SZKC_MANAGER_PASSWORD: managerPassword,
      SZKC_SALES_PASSWORD: salesPassword,
      SZKC_WAREHOUSE_PASSWORD: warehousePassword,
      APPLIANCE_SSO_SECRET: secret,
      APPLIANCE_SSO_SUPERADMIN_ID: accountId,
      AUTH_DB: {
        prepare(sql: string) {
          const query = db.prepare(sql);
          let values: (string | number)[] = [];
          const statement: Statement = {
            bind(...args) { values = args; return statement; },
            async first<T>(column: string) { return (query.get(...values)?.[column] ?? null) as T | null; },
            async run() { query.run(...values); },
          };
          return statement;
        },
        async batch(statements: Statement[]) {
          db.exec('BEGIN');
          try {
            for (const statement of statements) await statement.run();
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        },
      },
    };
    function token(overrides: Record<string, unknown> = {}, key = secret) {
      const now = Math.floor(Date.now() / 1000);
      const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url');
      const header = encode({ alg: 'HS256' });
      const payload = encode({ iss: 'szkc-portal', aud: 'szkc-appliance', sub: accountId,
        dept: 'super', iat: now, exp: now + 60, jti: randomUUID(), ...overrides });
      const signed = header + '.' + payload;
      return signed + '.' + createHmac('sha256', key).update(signed).digest('base64url');
    }
    const redeem = (handoff: string) => worker.fetch(new Request(env.SZKC_PUBLIC_ORIGIN + '/api/sso?token=' + handoff), env);
    for (const handoff of [token({ dept: 'appliance' }), token({ sub: 'another-superadmin' }),
      token({ aud: 'szkc-musical' }), token({ exp: 1 }), token({}, 'incorrect-secret')]) {
      const response = await redeem(handoff);
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('Set-Cookie'), null);
    }
    const handoff = token();
    const response = await redeem(handoff);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('Location'), '/#admin/dashboard');
    const cookie = response.headers.get('Set-Cookie') ?? '';
    const staffToken = /^szkc_staff=([\w-]{43}); HttpOnly; SameSite=Strict; Secure; Path=\/api$/.exec(cookie)?.[1];
    assert(staffToken);
    const session = db.prepare('SELECT account, scope FROM auth_sessions WHERE token = ?').get(digest(staffToken));
    assert.equal(session?.account, 'appliance@szkc.test');
    assert.equal(session?.scope, 'staff:' + digest([managerPassword, salesPassword, warehousePassword].join(':')));
    const replay = await redeem(handoff);
    assert.equal(replay.status, 403);
    assert.equal(replay.headers.get('Set-Cookie'), null);
    assert.equal(db.prepare('SELECT count(*) AS total FROM auth_sessions').get()?.total, 2);
  } finally {
    db.close();
  }
});
