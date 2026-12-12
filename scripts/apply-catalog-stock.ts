import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { supabaseStore } from '../server/branch-store.ts';
import { onHand } from '../src/shared/domain/domain.ts';
import { stockAddition, addCatalogStock, STOCK_ADDITION_ID } from './add-catalog-stock.ts';
import type { Product } from '../src/shared/domain/types.ts';

const root = resolve(import.meta.dirname, '..');
if (!process.argv.includes('--apply')) {
  const { products } = JSON.parse(readFileSync(resolve(root, 'demo-catalog/expansion/catalog.json'), 'utf8')) as { products: Product[] };
  console.log(JSON.stringify({ mode: 'offline plan only', products: products.length, addedUnits: products.reduce((sum, p) => sum + stockAddition(p), 0), large: '+3', televisions: '+4', small: '+5' }));
} else {
  const env = { ...parseEnv(readFileSync(resolve(root, '.env.local'), 'utf8')), ...process.env };
  assert.equal(env.SZKC_STORE, 'relational', 'Expected relational business store');
  assert(env.SUPABASE_SECRET_KEY && (env.SUPABASE_URL || env.VITE_SUPABASE_URL), 'Missing server configuration');
  const store = supabaseStore(env.SUPABASE_URL || env.VITE_SUPABASE_URL!, env.SUPABASE_SECRET_KEY, () => { throw new Error('Refusing store initialization'); }, true);
  const backupDir = resolve(root, 'private-backups');
  mkdirSync(backupDir, { recursive: true });
  const result = await store.change(transaction => {
    const before = transaction.db;
    const next = addCatalogStock(before);
    if (next === before) return { status: 'already applied; unchanged', products: before.products.length };
    for (const p of before.products) assert.equal(onHand(next, p.id), onHand(before, p.id) + stockAddition(p));
    writeFileSync(resolve(backupDir, `stock-${crypto.randomUUID()}.json`), JSON.stringify(before), { flag: 'wx', mode: 0o600 });
    transaction.setDatabase(next);
    return { status: 'applied', products: before.products.length, addedUnits: before.products.reduce((sum, p) => sum + stockAddition(p), 0) };
  });
  const saved = await store.read();
  assert(saved.audit.some(a => a.id === STOCK_ADDITION_ID), 'Stock addition marker missing');
  const additions = saved.movements.filter(m => m.reference.startsWith('User-requested stock addition, 2026-11-25:'));
  assert.equal(additions.length, 100, 'Expected exactly one addition per product');
  for (const p of saved.products) assert.equal(additions.filter(m => m.productId === p.id).reduce((sum, m) => sum + m.quantity, 0), stockAddition(p), 'Saved addition mismatch');
  console.log(JSON.stringify({ ...result, verifiedMovements: additions.length, verifiedAddedUnits: additions.reduce((sum, m) => sum + m.quantity, 0) }));
}
