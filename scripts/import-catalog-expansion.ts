import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { parseEnv } from 'node:util';
import { supabaseStore } from '../server/branch-store.ts';
import { expandCatalog, type CatalogExpansion } from './catalog-expansion.ts';
import type { Database } from '../src/shared/domain/types.ts';

const root = resolve(import.meta.dirname, '..');
const catalog = JSON.parse(readFileSync(resolve(root, 'demo-catalog/expansion/catalog.json'), 'utf8')) as CatalogExpansion;
for (const p of catalog.products) {
  assert(p.photo?.src.startsWith('/products/catalog/'), 'Expected a bundled matching catalog photo');
  const path = resolve(root, 'public' + p.photo.src);
  assert(path.startsWith(resolve(root, 'public/products/catalog') + sep), 'Photo path outside catalog');
  assert(statSync(path).size > 1000, 'Missing or empty bundled photo');
}
const baseline = JSON.parse(readFileSync(resolve(root, 'demo-catalog/catalog.json'), 'utf8'));
const fixture: Database = { version: 1, products: baseline.products, suppliers: baseline.suppliers, movements: baseline.opening, customers: [], orders: [], purchases: [], claims: [], installments: [], audit: [] };
const rehearsed = expandCatalog(fixture, catalog);
assert.equal(expandCatalog(rehearsed, catalog), rehearsed);
assert.deepEqual(rehearsed.movements, fixture.movements);
if (!process.argv.includes('--apply')) {
  console.log(JSON.stringify({ mode: 'isolated validation only; no network', products: rehearsed.products.length, additions: 80, suppliers: catalog.suppliers.length, newStockMovements: 0 }));
} else {
  const env = { ...parseEnv(readFileSync(resolve(root, '.env.local'), 'utf8')), ...process.env };
  assert.equal(env.SZKC_STORE, 'relational', 'Refusing import outside relational mode');
  assert(env.SUPABASE_SECRET_KEY && (env.SUPABASE_URL || env.VITE_SUPABASE_URL), 'Server configuration missing');
  const store = supabaseStore(env.SUPABASE_URL || env.VITE_SUPABASE_URL!, env.SUPABASE_SECRET_KEY, () => { throw new Error('Refusing initialization'); }, true);
  const backupDir = resolve(root, 'private-backups');
  mkdirSync(backupDir, { recursive: true });
  const result = await store.change(transaction => {
    const next = expandCatalog(transaction.db, catalog);
    if (next === transaction.db) return 'already applied; unchanged';
    // Back up the actual revision used by each optimistic transaction attempt.
    writeFileSync(resolve(backupDir, `catalog-${crypto.randomUUID()}.json`), JSON.stringify(transaction.db), { flag: 'wx', mode: 0o600 });
    transaction.setDatabase(next);
    return 'applied';
  });
  const saved = await store.read();
  assert(saved.audit.some(a => a.id === 'IMPORT-' + catalog.importId), 'Import marker missing');
  for (const p of catalog.products) assert(saved.products.some(v => v.id === p.id && saved.suppliers.find(s => s.id === v.supplierId)?.name === v.brand), 'Saved brand mapping mismatch');
  console.log(JSON.stringify({ mode: result, products: saved.products.length, newStockMovements: 0 }));
}
