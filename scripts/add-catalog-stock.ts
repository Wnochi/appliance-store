import assert from 'node:assert/strict';
import { execute } from '../server/operations.ts';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import { DEMO_DATE, type Database, type Product } from '../src/shared/domain/types.ts';

export const STOCK_ADDITION_ID = 'STOCK-ADDITION-2026-11-25-3-4-5';
export function stockAddition(product: Product) {
  if (['Air Conditioners', 'Refrigerators', 'Washing Machines'].includes(product.category)) return 3;
  if (product.category === 'Televisions') return 4;
  assert.equal(product.category, 'Small Appliances', 'Review unknown appliance category');
  return 5;
}

export function addCatalogStock(db: Database): Database {
  validateDatabase(db);
  if (db.audit.some(a => a.id === STOCK_ADDITION_ID)) return db;
  assert.equal(db.products.length, 100, 'Expected the expanded 100-product catalog');
  let next = db;
  for (const product of db.products) {
    next = execute(next, { role: 'manager', name: 'User-authorized stock adjustment' }, {
      type: 'stockAdjust', productId: product.id, quantity: stockAddition(product),
      reason: 'User-requested stock addition, 2026-11-25: large appliances +3, televisions +4, small appliances +5. Inventory adjustment; not a supplier receipt.',
    }).db;
  }
  next = { ...next, audit: [...next.audit, { id: STOCK_ADDITION_ID, date: DEMO_DATE, timestamp: new Date().toISOString(), actor: 'User-authorized stock adjustment', action: 'Added 3/4/5 units to each of 100 products according to appliance category. Retained previous stock, reservations and transactions.' }] };
  validateDatabase(next);
  return next;
}
