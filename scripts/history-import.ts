import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { makeSeed } from '../src/shared/domain/seed.ts';
import { onHand } from '../src/shared/domain/domain.ts';
import { validateDatabase } from '../src/shared/domain/database-validation.ts';
import { BRANCH, DEMO_DATE, HISTORY_START, type Database } from '../src/shared/domain/types.ts';

const prefix = 'HIST-V1-';
const end = '2026-10-31';
export const historyAssumptions = {
  synthetic: true, generator: 'szkc-history-v1', branchId: BRANCH, start: HISTORY_START, end, businessDate: DEMO_DATE,
  catalog: 'Category and position mapping to the supplied catalog. Assumes catalog availability throughout history; actual product introduction dates must be reviewed before live import.',
  stock: 'Historical closing stock is cleared by a dated boundary adjustment before existing current records. Existing current stock and reservations are unchanged.',
  central: 'No central transfer or acknowledgment is implemented.',
};

// Pure preparation only. This module has no remote transport or live apply operation.
export function prepareHistory(current: Database) {
  validateDatabase(current);
  if (current.audit.some(a => a.id === 'MIGRATION-REALISTIC-HISTORY-V2')) {
    throw new Error('History was upgraded by the realistic-history migration. Do not reapply the original V1 generator.');
  }
  const source = makeSeed();
  const mapping = new Map<string, string>();
  for (const category of new Set(source.products.map(p => p.category))) {
    const targets = current.products.filter(p => p.category === category && p.active);
    const originals = source.products.filter(p => p.category === category);
    if (!targets.length) throw new Error(`No active catalog mapping for ${category}.`);
    originals.forEach((p, i) => mapping.set(p.id, targets[i % targets.length].id));
  }
  const targets = new Map(current.products.map(p => [p.id, p]));
  const item = (i: Database['orders'][number]['items'][number]) => {
    const productId = mapping.get(i.productId)!;
    const target = targets.get(productId)!;
    const original = source.products.find(p => p.id === i.productId)!;
    return { ...i, productId, price: Math.round(i.price / original.price * target.price), cost: target.cost };
  };
  const managed = (id: string) => id.startsWith(prefix);
  const base = {
    ...current,
    customers: current.customers.filter(r => !managed(r.id)), orders: current.orders.filter(r => !managed(r.id)),
    purchases: current.purchases.filter(r => !managed(r.id)), movements: current.movements.filter(r => !managed(r.id)),
    claims: current.claims.filter(r => !managed(r.id)),
  };
  if (base.orders.some(o => o.date <= end) || base.movements.some(m => m.date <= end) || base.purchases.some(p => p.date <= end) || base.claims.some(c => c.date <= end)) {
    throw new Error('Existing historical records require a reviewed merge; no records were replaced.');
  }
  const orders = source.orders.filter(o => o.date <= end).map(o => ({ ...o, id: prefix + o.id, customerId: prefix + o.customerId, items: o.items.map(item), ...(o.paymentRef ? { paymentRef: 'PAY-' + prefix + o.id } : {}) }));
  const orderIds = new Set(orders.map(o => o.id));
  const purchases = source.purchases.filter(p => p.status === 'Received' && p.receivedDate! <= end).map(p => ({ ...p, id: prefix + p.id, supplierId: targets.get(mapping.get(p.items[0].productId)!)!.supplierId, items: p.items.map(item) }));
  const purchaseIds = new Set(purchases.map(p => p.id));
  const movements = source.movements.filter(m => m.date <= end).map(m => ({ ...m, id: prefix + m.id, productId: mapping.get(m.productId)!, reference: m.reason === 'Opening' ? 'Historical opening balance' : prefix + m.reference }));
  for (const m of movements) if (m.reason === 'Receipt' && !purchaseIds.has(m.reference) || m.reason === 'Sale' && !orderIds.has(m.reference)) throw new Error('Unmapped historical movement.');
  const historical = { ...base, movements };
  const boundary = [...new Set(mapping.values())].map(productId => ({ id: prefix + 'BOUNDARY-' + productId, productId, date: '2026-11-01', quantity: -onHand(historical, productId, end), reason: 'Adjustment' as const, reference: 'Historical boundary reconciliation to current opening balances' })).filter(m => m.quantity !== 0);
  const merged: Database = {
    ...base, products: current.products, suppliers: current.suppliers,
    customers: [...base.customers, ...source.customers.map(c => ({ ...c, id: prefix + c.id }))],
    orders: [...base.orders, ...orders], purchases: [...base.purchases, ...purchases],
    movements: [...movements, ...boundary, ...base.movements],
    claims: [...base.claims, ...source.claims.filter(c => c.date <= end && orderIds.has(prefix + c.orderId)).map(c => ({ ...c, id: prefix + c.id, orderId: prefix + c.orderId, productId: mapping.get(c.productId)! }))],
  };
  validateDatabase(merged);
  for (const table of ['customers', 'orders', 'purchases', 'movements', 'claims'] as const) {
    const generated = new Map(merged[table].filter(r => managed(r.id)).map(r => [r.id, r]));
    if (current[table].some(r => managed(r.id) && !isDeepStrictEqual(generated.get(r.id), r))) {
      throw new Error('Existing generated history has changed; a reviewed merge is required. No records were replaced.');
    }
  }
  if (current.products.some(p => onHand(current, p.id) !== onHand(merged, p.id))) throw new Error('Preparation would change current stock.');
  return { metadata: historyAssumptions, catalogMapping: Object.fromEntries(mapping), sourceFingerprint: createHash('sha256').update(JSON.stringify(base)).digest('hex'), db: merged };
}
