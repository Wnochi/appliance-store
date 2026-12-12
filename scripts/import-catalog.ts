import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { supabaseStore } from '../server/branch-store.ts';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import { DEMO_DATE, categories, type Database, type Product, type Supplier, type Movement } from '../src/shared/domain/types.ts';

const root = resolve(import.meta.dirname, '..');
const catalog = JSON.parse(readFileSync(resolve(root, 'demo-catalog/catalog.json'), 'utf8')) as {
  importId: string; openingDate: string; suppliers: Supplier[]; products: Product[]; opening: Movement[];
};
assert.equal(catalog.products.length, 20);
assert.equal(catalog.suppliers.length, 5);
assert.equal(new Set(catalog.products.map(p=>p.model)).size, 20, 'Duplicate model');
assert.equal(catalog.openingDate, DEMO_DATE, 'Opening date must match the demo clock');
for (const category of categories) assert.equal(catalog.products.filter(p=>p.category===category).length, 4);
for (const product of catalog.products) {
  assert(product.price > product.cost && product.cost >= 0, 'Invalid price/cost');
  assert(product.photo && ['https://commons.wikimedia.org/', 'https://www.smappliance.com/products/'].some(prefix=>product.photo!.source.startsWith(prefix)), 'Photo source missing');
  assert(existsSync(resolve(root, 'public' + product.photo.src)), 'Photo file missing');
  const movements = catalog.opening.filter(m=>m.productId===product.id);
  assert.equal(movements.length, 1);
  assert(Number.isSafeInteger(movements[0].quantity) && movements[0].quantity >= 0);
}
const empty: Database = { version: 1, suppliers: [], products: [], movements: [], customers: [], orders: [], purchases: [], claims: [], installments: [], audit: [] };
const candidate = { ...empty, suppliers: catalog.suppliers, products: catalog.products, movements: catalog.opening };
validateDatabase(candidate);
const summary = { importId: catalog.importId, suppliers: 5, products: 20, openingMovements: 20, units: catalog.opening.reduce((n,m)=>n+m.quantity,0) };
if (!process.argv.includes('--apply')) { console.log(JSON.stringify({ mode: 'validation only', ...summary })); }
else {
  const env = { ...parseEnv(readFileSync(resolve(root, '.env.local'), 'utf8')), ...process.env };
  assert.equal(env.SZKC_STORE, 'relational', 'Refusing import outside relational mode');
  assert(env.SUPABASE_SECRET_KEY && (env.SUPABASE_URL || env.VITE_SUPABASE_URL), 'Supabase server configuration missing');
  const store = supabaseStore(env.SUPABASE_URL || env.VITE_SUPABASE_URL!, env.SUPABASE_SECRET_KEY, () => { throw new Error('Refusing initialization'); }, true);
  if (catalog.importId === 'REAL-CATALOG-V2') {
    const backupPath = resolve(root, 'demo-catalog/before-real-catalog.json');
    if (!existsSync(backupPath)) {
      const before = await store.read();
      writeFileSync(backupPath, JSON.stringify({ products: before.products, suppliers: before.suppliers }, null, 2) + '\n');
    }
  }
  const result = await store.change(transaction => {
    const db = transaction.db;
    const marker = 'IMPORT-' + catalog.importId;
    if (db.audit.some(a=>a.id===marker)) {
      for (const p of catalog.products) assert(db.products.some(v=>v.id===p.id), 'Partial import');
      for (const m of catalog.opening) assert(db.movements.some(v=>v.id===m.id && v.quantity===m.quantity), 'Opening balance mismatch');
      return 'already imported; no changes';
    }
    if (catalog.importId === 'REAL-CATALOG-V2' && db.audit.some(a=>a.id==='IMPORT-DEMO-CATALOG-V1')) {
      // Replace catalog metadata in place; retain IDs, opening ledger, reservations,
      // customers, historic order item prices, payments and all subsequent stock.
      for (const p of catalog.products) assert.equal(db.products.filter(v=>v.id===p.id).length, 1, 'Original catalog item missing');
      for (const s of catalog.suppliers) assert.equal(db.suppliers.filter(v=>v.id===s.id).length, 1, 'Original supplier missing');
      for (const m of catalog.opening) assert(db.movements.some(v=>v.id===m.id && v.quantity===m.quantity), 'Opening ledger changed');
      for (const p of catalog.products) assert(!db.products.some(v=>v.id!==p.id && v.model===p.model), 'Real model collision');
      const next = { ...db, products: db.products.map(p=>catalog.products.find(v=>v.id===p.id) || p), suppliers: db.suppliers.map(s=>catalog.suppliers.find(v=>v.id===s.id) || s), audit: [...db.audit, { id: marker, date: DEMO_DATE, actor: 'Catalog importer', action: 'Replaced fictional catalog metadata with 20 real appliance models and matching photos. Preserved stock ledger and existing transactions; prices, costs and supplier arrangements remain sample values.' }] };
      validateDatabase(next);
      transaction.setDatabase(next);
      return 'updated catalog; stock and orders preserved';
    }
    // Fail on any collision, preserving user-created and previously imported records.
    for (const s of catalog.suppliers) assert(!db.suppliers.some(v=>v.id===s.id), 'Supplier ID collision');
    for (const p of catalog.products) assert(!db.products.some(v=>v.id===p.id || v.model===p.model), 'Product/model collision');
    for (const m of catalog.opening) assert(!db.movements.some(v=>v.id===m.id || (v.productId===m.productId && v.reason==='Opening')), 'Opening stock collision');
    const next = { ...db, suppliers: [...db.suppliers, ...catalog.suppliers], products: [...db.products, ...catalog.products], movements: [...db.movements, ...catalog.opening], audit: [...db.audit, { id: marker, date: DEMO_DATE, actor: 'Catalog importer', action: 'Imported ' + catalog.importId + ': 5 suppliers, 20 products and 20 opening balances.' }] };
    validateDatabase(next);
    transaction.setDatabase(next);
    return 'imported';
  });
  const db = await store.read();
  for (const m of catalog.opening) assert.equal(db.movements.filter(v=>v.id===m.id).length, 1);
  console.log(JSON.stringify({ mode: result, ...summary, savedProducts: db.products.filter(p=>catalog.products.some(c=>c.id===p.id)).length }));
}
