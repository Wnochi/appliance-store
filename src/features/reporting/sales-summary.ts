import { monthlySales, total } from '../../shared/domain/domain.ts';
import { BRANCH, DEMO_DATE, HISTORY_START, type Database, type Order } from '../../shared/domain/types.ts';

export function salesSummary(orders: Order[], start = HISTORY_START, end = DEMO_DATE, latestEnd = DEMO_DATE) {
  const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (!validDate(start) || !validDate(end) || start < HISTORY_START || end > latestEnd || start > end) throw new Error(`Choose dates between ${HISTORY_START} and ${latestEnd}, with start on or before end.`);
  const completed = orders.filter(o => o.status === 'Completed' && o.date >= start && o.date <= end);
  return { branchId: BRANCH, start, end, currency: 'PHP', unitsSold: completed.reduce((n, o) => n + o.items.reduce((s, i) => s + i.quantity, 0), 0), completedOrders: completed.length, grossSales: completed.reduce((n, o) => n + total(o), 0) };
}
export type SalesSummary = ReturnType<typeof salesSummary>;

export function salesSummaryReport(db: Pick<Database, 'products' | 'orders'>, start = HISTORY_START, end = DEMO_DATE, latestEnd = DEMO_DATE) {
  const summary = salesSummary(db.orders, start, end, latestEnd);
  const products = new Map(db.products.map(p => [p.id, {
    productId: p.id, productName: p.name, model: p.model,
    unitsSold: 0, completedOrders: 0, grossSales: 0,
  }]));
  for (const order of db.orders) {
    if (order.status !== 'Completed' || order.date < start || order.date > end) continue;
    const counted = new Set<string>();
    for (const item of order.items) {
      const product = products.get(item.productId);
      if (!product) throw new Error('Sales reference a product missing from the catalog.');
      product.unitsSold += item.quantity;
      product.grossSales += item.quantity * item.price;
      if (!counted.has(item.productId)) product.completedOrders++;
      counted.add(item.productId);
    }
  }
  const monthly = monthlySales(db, start, end).map(row => ({ month: row.month, grossSales: row.revenue, orders: row.orders }));
  return { ...summary, products: [...products.values()].sort((a, b) => b.grossSales - a.grossSales || a.productId.localeCompare(b.productId)), monthly };
}
