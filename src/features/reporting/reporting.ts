import { costTotal, orderTotal, stockSnapshot, salesIn } from '../../shared/domain/domain.ts';
import { shiftDateByMonths } from '../../shared/domain/branch-date.ts';
import { HISTORY_START, type Database } from '../../shared/domain/types.ts';

export function previousYearPeriod(start: string, end: string) {
  const prior = { start: shiftDateByMonths(start, -12), end: shiftDateByMonths(end, -12) };
  return prior.start >= HISTORY_START ? prior : null;
}

export function reportQuarter(year: number, quarter: number, today: string) {
  const start = new Date(Date.UTC(year, (quarter - 1) * 3, 1)).toISOString().slice(0, 10);
  if (start > today) return null;
  const lastDay = new Date(Date.UTC(year, quarter * 3, 0)).toISOString().slice(0, 10);
  return { start, end: lastDay < today ? lastDay : today };
}

export function paymentOrders(db: Database, start: string, end: string) {
  return db.orders.filter(o => ['Paid', 'Refunded'].includes(o.payment) && !!o.paymentDate && o.paymentDate >= start && o.paymentDate <= end);
}

export type ReportTable = { headers: string[]; rows: (string | number)[][]; moneyColumns: number[] };
export function reportTable(db: Database, kind: string, start: string, end: string): ReportTable {
  const orders = salesIn(db, start, end);
  if (['Products', 'Categories', 'Brands'].includes(kind)) {
    const groups = new Map<string, { label: string; units: number; revenue: number; orders: Set<string> }>();
    const products = new Map(db.products.map(p => [p.id, p]));
    for (const order of orders) for (const item of order.items) {
      const p = products.get(item.productId);
      const key = kind === 'Products' ? item.productId : kind === 'Categories' ? p?.category || 'Unclassified' : p?.brand || 'Unclassified';
      const row = groups.get(key) || { label: kind === 'Products' ? `${p?.name || item.productId} · ${p?.model || ''}` : key, units: 0, revenue: 0, orders: new Set<string>() };
      row.units += item.quantity; row.revenue += item.quantity * item.price; row.orders.add(order.id); groups.set(key, row);
    }
    return { headers: [kind.slice(0, -1) === 'Categorie' ? 'Category' : kind.slice(0, -1), 'Units sold', 'Completed orders', 'Gross sales'], rows: [...groups.values()].sort((a, b) => b.revenue - a.revenue).map(r => [r.label, r.units, r.orders.size, r.revenue]), moneyColumns: [3] };
  }
  if (kind === 'Suppliers') {
    const totals = new Map(db.suppliers.map(s => [s.id, { orders: 0, ordered: 0, units: 0, received: 0 }]));
    for (const purchase of db.purchases) {
      const row = totals.get(purchase.supplierId);
      if (!row) continue;
      if (purchase.status !== 'Rejected' && purchase.date >= start && purchase.date <= end) { row.orders++; row.ordered += costTotal(purchase); }
      if (purchase.status === 'Received' && purchase.receivedDate && purchase.receivedDate >= start && purchase.receivedDate <= end) {
        row.units += purchase.items.reduce((sum, item) => sum + item.quantity, 0);
        row.received += costTotal(purchase);
      }
    }
    return { headers: ['Supplier', 'Purchase orders', 'Ordered cost', 'Received units', 'Received cost'], rows: db.suppliers.map(s => { const row = totals.get(s.id)!; return [s.name, row.orders, row.ordered, row.units, row.received]; }), moneyColumns: [2, 4] };
  }
  if (kind === 'Payments') {
    const rows = paymentOrders(db, start, end)
      .sort((a, b) => b.paymentDate!.localeCompare(a.paymentDate!))
      .map(o => [o.id, o.paymentDate!, o.method, o.payment, orderTotal(o)]);
    return { headers: ['Order', 'Payment date', 'Method', 'Status', 'Gross collected'], rows, moneyColumns: [4] };
  }
  if (kind === 'Refunds') {
    const rows = db.orders.filter(o => o.payment === 'Refunded' && !!o.refundDate && o.refundDate >= start && o.refundDate <= end)
      .sort((a, b) => b.refundDate!.localeCompare(a.refundDate!))
      .map(o => [o.id, o.refundDate!, orderTotal(o)]);
    return { headers: ['Order', 'Refund date', 'Amount'], rows, moneyColumns: [2] };
  }
  if (kind === 'Stock') {
    const stock = stockSnapshot(db, end);
    return { headers: ['Product', 'Model', 'On hand as of date', 'Retail stock value'], rows: db.products.map(p => { const units = stock.onHand(p.id); return [p.name, p.model, units, units * p.price]; }), moneyColumns: [3] };
  }
  if (kind === 'Purchasing') {
    const suppliers = new Map(db.suppliers.map(s => [s.id, s.name]));
    return { headers: ['Purchase order', 'Supplier', 'Order date', 'Status', 'Purchase cost'], rows: db.purchases.filter(p => p.date >= start && p.date <= end).sort((a, b) => b.date.localeCompare(a.date)).map(p => [p.id, suppliers.get(p.supplierId) || '', p.date, p.status, costTotal(p)]), moneyColumns: [4] };
  }
  return { headers: ['Request', 'Original order', 'Submitted', 'Type', 'Status'], rows: db.claims.filter(c => c.date >= start && c.date <= end).sort((a, b) => b.date.localeCompare(a.date)).map(c => [c.id, c.orderId, c.date, c.type, c.status]), moneyColumns: [] };
}
