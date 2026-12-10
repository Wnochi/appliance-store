import { BRANCH, categories } from './types.ts';

type Row = Record<string, unknown>;
function check(valid: unknown): asserts valid { if (!valid) throw new Error('Saved records contain invalid fields or references.'); }
function row(value: unknown): asserts value is Row { check(value && typeof value === 'object' && !Array.isArray(value)); }
const strings = (value: Row, keys: string[]) => keys.every(key => typeof value[key] === 'string');
const number = (value: unknown, min = 0) => typeof value === 'number' && Number.isFinite(value) && value >= min;
const integer = (value: unknown, min = 0) => number(value, min) && Number.isSafeInteger(value);
const date = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const optionalDate = (value: unknown) => value === undefined || date(value);

export function validateDatabase(value: unknown) {
  row(value);
  const tables = ['products', 'customers', 'suppliers', 'orders', 'purchases', 'claims', 'movements', 'installments', 'audit'] as const;
  const records = {} as Record<typeof tables[number], Row[]>;
  const ids = {} as Record<typeof tables[number], Set<unknown>>;
  for (const table of tables) {
    const entries = value[table]; check(Array.isArray(entries));
    const seen = new Set<unknown>();
    for (const entry of entries) { row(entry); check(typeof entry.id === 'string' && entry.id.trim() && !seen.has(entry.id)); seen.add(entry.id); }
    records[table] = entries; ids[table] = seen;
  }
  for (const p of records.products) {
    check(strings(p, ['name', 'brand', 'model', 'supplierId', 'capacity', 'description']) && categories.includes(p.category as typeof categories[number]) && number(p.price, Number.MIN_VALUE) && number(p.cost) && integer(p.reorder) && integer(p.warranty) && typeof p.active === 'boolean' && (p.featured === undefined || typeof p.featured === 'boolean') && ids.suppliers.has(p.supplierId));
    if (p.photo !== undefined && p.photo !== null) { row(p.photo); check(strings(p.photo, ['src', 'alt', 'source']) && (p.photo.representative === undefined || typeof p.photo.representative === 'boolean')); }
  }
  for (const c of records.customers) check(strings(c, ['name', 'email', 'phone', 'address']));
  for (const s of records.suppliers) check(strings(s, ['name', 'email', 'phone']) && integer(s.leadDays));
  const items = (value: unknown) => {
    check(Array.isArray(value) && value.length > 0);
    const seen = new Set<unknown>();
    for (const item of value) {
      row(item); check(ids.products.has(item.productId) && !seen.has(item.productId) && integer(item.quantity, 1) && number(item.price) && number(item.cost));
      seen.add(item.productId);
    }
  };
  for (const o of records.orders) {
    check(o.branchId === BRANCH && ids.customers.has(o.customerId) && date(o.date) && optionalDate(o.paymentDate) && optionalDate(o.refundDate) && strings(o, ['method', 'address', 'contact']) && (o.paymentRef === undefined || typeof o.paymentRef === 'string'));
    check(['Pending', 'Processing', 'Completed', 'Cancelled'].includes(String(o.status)) && ['Pending', 'Paid', 'Failed', 'Refunded'].includes(String(o.payment)) && ['Unfulfilled', 'Ready for Pickup', 'Out for Delivery', 'Fulfilled'].includes(String(o.fulfillment)) && ['Pickup', 'Delivery'].includes(String(o.delivery)));
    check(o.deliveryFee === undefined || (number(o.deliveryFee) && (o.delivery === 'Delivery' || o.deliveryFee === 0)));
    items(o.items);
  }
  for (const p of records.purchases) {
    check(ids.suppliers.has(p.supplierId) && date(p.date) && date(p.expected) && optionalDate(p.receivedDate) && ['Pending Approval', 'Approved', 'Received', 'Rejected'].includes(String(p.status)));
    items(p.items);
  }
  const orders = new Map(records.orders.map(o => [o.id, o]));
  for (const c of records.claims) {
    const order = orders.get(c.orderId);
    const item = (order?.items as Row[] | undefined)?.find(i => i.productId === c.productId);
    check(item && integer(c.quantity, 1) && (c.quantity as number) <= (item.quantity as number) && date(c.date) && strings(c, ['reason']) && ['Return', 'Warranty'].includes(String(c.type)) && ['Open', 'Under Review', 'Resolved', 'Rejected'].includes(String(c.status)) && (c.resolution === undefined || typeof c.resolution === 'string'));
  }
  for (const m of records.movements) check(ids.products.has(m.productId) && date(m.date) && typeof m.quantity === 'number' && Number.isSafeInteger(m.quantity) && strings(m, ['reference']) && ['Opening', 'Receipt', 'Sale', 'Return', 'Adjustment'].includes(String(m.reason)));
  for (const i of records.installments) check(ids.orders.has(i.orderId) && integer(i.months, 1) && date(i.date) && ['Pending', 'Approved', 'Rejected'].includes(String(i.status)));
  for (const a of records.audit) check(date(a.date) && strings(a, ['actor', 'action']));
}
