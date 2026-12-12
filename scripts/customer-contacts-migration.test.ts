import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { makeSeed } from '../src/shared/domain/seed.ts';
import { prepareHistory } from './history-import.ts';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import { onHand, reserved } from '../src/shared/domain/domain.ts';
import { salesSummaryReport } from '../src/features/reporting/sales-summary.ts';
import { DEMO_DATE, type Database } from '../src/shared/domain/types.ts';

// Optional isolated SQL integration check; the runtime is not an application dependency.
// npm install --prefix private-backups/sql-test --no-save --package-lock=false --ignore-scripts @electric-sql/pglite
// node --test scripts/customer-contacts-migration.test.ts
const { PGlite } = await import(new URL('../private-backups/sql-test/node_modules/@electric-sql/pglite/dist/index.js', import.meta.url).href);
const sqlFile = (name: string) => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
const originalUpgrade = sqlFile('202611290001_realistic_history.sql');
const upgrade = sqlFile('202611290002_customer_contacts_1500.sql');
const salesCoverage = sqlFile('202611290003_catalog_sales_coverage.sql');
const commit = (sql: string) => sql.replace(/rollback;\s*$/i, 'commit;');

test('customer and sales SQL rehearse, preserve existing records/stock and reject unsafe reruns', async () => {
  const pg = new PGlite();
  try {
    await pg.exec('create role anon; create role authenticated; create role service_role;');
    await pg.exec(sqlFile('202611220002_empty_relational_store.sql'));
    const seed = makeSeed();
    const products = seed.products.map(p => ({ ...p, id: 'DEMO-SZ-' + p.id }));
    const customers = seed.customers.slice(0, 3).map((c, i) => ({ ...c, id: 'REAL-' + i, email: i ? c.email : 'alexrivera+shop@googlemail.com' }));
    const current: Database = {
      version: 1, products: [...products, ...Array.from({ length: 80 }, (_, i) => ({ ...products[i % 20], id: 'CATALOG-' + i, cost: 0 }))],
      suppliers: seed.suppliers, customers,
      orders: seed.orders.slice(-3).map((o, i) => ({ ...o, id: 'REAL-ORDER-' + i, date: DEMO_DATE, customerId: customers[i].id, items: o.items.map(item => ({ ...item, productId: 'DEMO-SZ-' + item.productId })) })),
      movements: products.map(p => ({ id: 'CURRENT-' + p.id, productId: p.id, date: DEMO_DATE, quantity: 20, reason: 'Opening', reference: 'Current opening' })),
      purchases: [], claims: [], installments: [], audit: [],
    };
    const prepared = prepareHistory(current).db;
    const snapshot = { db: prepared, credentials: { 'REAL-0': { salt: 'test-salt', hash: 'test-hash' } }, receipts: { 'browser:request': { command: 'test', response: {} } } };
    await pg.query('select public.appliance_write_store($1, $2, $3::jsonb)', ['SZKC-APPLIANCE', 0, JSON.stringify(snapshot)]);
    await pg.exec(commit(originalUpgrade));
    const read = async () => (await pg.query<{ revision: number; snapshot: typeof snapshot }>("select * from public.appliance_read_store('SZKC-APPLIANCE')")).rows[0];
    const before = await read();
    assert.equal(before.snapshot.db.customers.length, 1603);
    await pg.exec(upgrade);
    assert.deepEqual(await read(), before, 'Rehearsal must roll back everything');

    // An account on any synthetic profile blocks both contact edits and removal.
    await pg.query("insert into public.appliance_credentials values ('HIST-V2-C-1600', 0, $1::jsonb)", ['{"salt":"test","hash":"test"}']);
    await assert.rejects(pg.exec(commit(upgrade)), /login credentials/);
    await pg.exec('rollback;');
    await pg.exec("delete from public.appliance_credentials where id='HIST-V2-C-1600'");
    assert.deepEqual(await read(), before);

    // New nonhistorical orders on a profile to remove require manual review.
    const order = { ...before.snapshot.db.orders[0], id: 'RECENT-SALE', customerId: 'HIST-V2-C-1600' };
    await pg.query('insert into public.appliance_orders (id,position,payload) values ($1,99999,$2::jsonb)', [order.id, JSON.stringify(order)]);
    await assert.rejects(pg.exec(commit(upgrade)), /nonhistorical order/);
    await pg.exec('rollback;');
    await pg.exec("delete from public.appliance_orders where id='RECENT-SALE'");

    await pg.exec(commit(upgrade));
    const after = await read();
    const db = after.snapshot.db;
    validateDatabase(db);
    assert.equal(Number(after.revision), Number(before.revision) + 1);
    assert.equal(db.customers.length, 1503);
    const synthetic = db.customers.filter(c => c.id.startsWith('HIST-'));
    assert.equal(synthetic.length, 1500);
    assert(synthetic.every(c => /^[a-z]+(\.[a-z]+)*@gmail\.com$/.test(c.email)));
    const mailbox = (email: string) => email.split('@')[0].split('+')[0].replaceAll('.', '').toLowerCase();
    assert.equal(new Set(synthetic.map(c => mailbox(c.email))).size, 1500);
    assert(!synthetic.some(c => mailbox(c.email) === 'alexrivera'));
    assert(synthetic.find(c => c.id === 'HIST-V1-C-001')!.name.includes('Miguel'));
    assert(synthetic.every(c => /^[0-9]{11}$/.test(c.phone)));
    assert.equal(db.orders.length, before.snapshot.db.orders.length);
    const ids = new Set(db.customers.map(c => c.id));
    assert(db.orders.every(o => ids.has(o.customerId)));
    for (const customer of current.customers) assert.deepEqual(db.customers.find(c => c.id === customer.id), customer);
    for (const p of before.snapshot.db.products) {
      assert.equal(onHand(db, p.id), onHand(before.snapshot.db, p.id));
      assert.equal(reserved(db, p.id), reserved(before.snapshot.db, p.id));
    }
    assert.deepEqual(after.snapshot.credentials, before.snapshot.credentials);
    assert.deepEqual(after.snapshot.receipts, before.snapshot.receipts);
    await assert.rejects(pg.exec(commit(upgrade)), /already applied/);
    await pg.exec('rollback;');
    assert.deepEqual(await read(), after);

    const previouslyUnsold = salesSummaryReport(db).products.filter(p => !p.completedOrders);
    assert.equal(previouslyUnsold.length, 80);
    await pg.exec(salesCoverage);
    assert.deepEqual(await read(), after, 'Sales rehearsal must leave the database unchanged');
    await pg.exec(commit(salesCoverage));
    const covered = await read();
    const coveredDb = covered.snapshot.db;
    validateDatabase(coveredDb);
    const report = salesSummaryReport(coveredDb);
    assert.equal(report.products.length, 100);
    assert(report.products.every(p => p.completedOrders > 0 && p.grossSales > 0));
    assert.equal(coveredDb.customers.filter(c => c.id.startsWith('HIST-')).length, 1500);
    const additions = coveredDb.orders.filter(o => o.id.startsWith('HIST-COVER-V1-'));
    assert(additions.length >= 80 * 9 && additions.length <= 80 * 18);
    assert(additions.every(o => o.date >= '2023-11-01' && o.date <= '2026-10-31' && o.status === 'Completed' && o.payment === 'Paid' && o.fulfillment === 'Fulfilled'));
    for (const product of previouslyUnsold) {
      const sales = additions.filter(o => o.items.some(i => i.productId === product.productId));
      const years = new Set(sales.map(o => Math.floor(((Number(o.date.slice(0, 4))-2023)*12+Number(o.date.slice(5, 7))-11)/12)));
      assert.equal(years.size, 3, 'Each previously unsold product needs sales in all three historical years');
    }
    for (const table of ['orders', 'movements', 'audit'] as const) {
      const saved = new Map(coveredDb[table].map(row => [row.id, row]));
      for (const original of db[table]) assert.deepEqual(saved.get(original.id), original);
    }
    for (const table of ['products', 'suppliers', 'customers', 'purchases', 'claims', 'installments'] as const) assert.deepEqual(coveredDb[table], db[table]);
    for (const p of db.products) {
      assert.equal(onHand(coveredDb, p.id), onHand(db, p.id));
      assert.equal(reserved(coveredDb, p.id), reserved(db, p.id));
    }
    assert.equal(report.grossSales - salesSummaryReport(db).grossSales, additions.reduce((sum, o) => sum + o.items.reduce((n, i) => n + i.quantity * i.price, 0), 0));
    const ledger = new Map<string, number>();
    for (const m of coveredDb.movements.filter(m => m.id.startsWith('HIST-COVER-V1-')).sort((a, b) => a.date.localeCompare(b.date) || (a.reason === 'Opening' ? -1 : b.reason === 'Opening' ? 1 : a.id.localeCompare(b.id)))) {
      const next = (ledger.get(m.productId) || 0) + m.quantity;
      assert(next >= 0, 'Added historical stock must never become negative');
      ledger.set(m.productId, next);
    }
    assert([...ledger.values()].every(n => n === 0));
    const projection = await pg.query<{ count: number }>("select count(*)::integer count from public.appliance_order_items where order_id like 'HIST-COVER-V1-%'");
    assert.equal(projection.rows[0].count, additions.length);
    const payments = await pg.query<{ count: number }>("select count(*)::integer count from public.appliance_payments where order_id like 'HIST-COVER-V1-%'");
    assert.equal(payments.rows[0].count, additions.length);
    assert.deepEqual(covered.snapshot.credentials, after.snapshot.credentials);
    assert.deepEqual(covered.snapshot.receipts, after.snapshot.receipts);
    await assert.rejects(pg.exec(commit(salesCoverage)), /already applied/);
    await pg.exec('rollback;');
    assert.deepEqual(await read(), covered);
  } finally {
    await pg.close();
  }
});
