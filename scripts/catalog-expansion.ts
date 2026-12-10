import assert from 'node:assert/strict';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import { DEMO_DATE, type Database, type Product, type Supplier } from '../src/shared/domain/types.ts';

export type CatalogExpansion = {
  importId: string; originalProducts: Product[]; originalSuppliers: Supplier[];
  products: Product[]; suppliers: Supplier[];
};

export function expandCatalog(db: Database, catalog: CatalogExpansion): Database {
  validateDatabase(db);
  assert.equal(catalog.importId, 'BRAND-CATALOG-100-V1');
  assert.equal(catalog.originalProducts.length, 20);
  assert.equal(catalog.products.length, 100);
  assert.equal(new Set(catalog.products.map(p => p.model.toUpperCase())).size, 100, 'Duplicate model');
  const marker = 'IMPORT-' + catalog.importId;
  if (db.audit.some(a => a.id === marker)) {
    assert.equal(db.products.length, 100, 'Catalog count changed after import; review manually');
    for (const p of catalog.products) assert(db.products.some(v => v.id === p.id), 'Partial catalog import');
    return db; // Preserve staff edits and verified receipts made after this import.
  }
  assert.equal(db.products.length, 20, 'Expected exactly the existing 20 products; review extra/missing products');
  for (const original of catalog.originalProducts) {
    const saved = db.products.find(p => p.id === original.id);
    assert(saved && saved.model === original.model && saved.brand === original.brand, 'Original identity changed; review manually');
    const planned = catalog.products.find(p => p.id === original.id);
    assert(planned, 'Original product omitted');
    assert.deepEqual({ ...planned, supplierId: original.supplierId }, original, 'Original metadata must not be overwritten');
  }
  const oldIds = new Set(catalog.originalSuppliers.map(s => s.id));
  assert.equal(oldIds.size, 5);
  for (const original of catalog.originalSuppliers) {
    assert.deepEqual(db.suppliers.find(s => s.id === original.id), original, 'Placeholder supplier edited; review before renaming');
    assert(!db.purchases.some(p => p.supplierId === original.id), 'Supplier has purchase history; refusing to rename it');
    assert(!db.products.some(p => p.supplierId === original.id && !catalog.originalProducts.some(v => v.id === p.id)), 'Supplier has another product reference');
    assert(catalog.suppliers.some(s => s.id === original.id), 'Relational store retains omitted suppliers; reuse all five IDs');
  }
  for (const supplier of catalog.suppliers) {
    assert.equal(supplier.email, '', 'Do not invent brand contact details');
    assert.equal(supplier.phone, '', 'Do not invent brand contact details');
    assert(!db.suppliers.some(s => !oldIds.has(s.id) && (s.id === supplier.id || s.name.toLowerCase() === supplier.name.toLowerCase())), 'Brand supplier collision');
  }
  const additions = catalog.products.filter(p => !catalog.originalProducts.some(v => v.id === p.id));
  assert.equal(additions.length, 80);
  for (const product of additions) {
    assert(!db.products.some(p => p.id === product.id || p.model.toUpperCase() === product.model.toUpperCase()), 'New product collision');
    assert(!db.movements.some(m => m.productId === product.id), 'New product already has stock movements');
    assert.equal(product.warranty, 0, 'Unconfirmed warranty must remain unrecorded');
    assert.equal(product.cost, 0, 'Unconfirmed purchase cost must remain unrecorded');
  }
  for (const product of catalog.products) assert.equal(catalog.suppliers.find(s => s.id === product.supplierId)?.name, product.brand, 'Product must link to its exact brand supplier');
  const next: Database = {
    ...db,
    products: [...db.products.map(p => ({ ...p, supplierId: catalog.products.find(v => v.id === p.id)!.supplierId })), ...structuredClone(additions)],
    // Renaming unreferenced placeholders avoids relying on unsupported relational deletion.
    suppliers: [...db.suppliers.filter(s => !oldIds.has(s.id)), ...structuredClone(catalog.suppliers)],
    audit: [...db.audit, { id: marker, date: DEMO_DATE, actor: 'Catalog importer', action: 'Added 80 sourced products with zero stock; mapped 100 products to brand-named suppliers. Existing stock ledger and transactions preserved; supplier relationships, costs and warranty terms require verification.' }],
  };
  validateDatabase(next);
  assert.equal(next.products.length, 100);
  return next;
}
