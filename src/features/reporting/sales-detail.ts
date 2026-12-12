import { stockSnapshot, total } from '../../shared/domain/domain.ts';
import { DEMO_DATE, type Database, type Order } from '../../shared/domain/types.ts';

const sampleCustomerId = /^HIST-(?:V1-C-\d{3}|V2-C-\d{4})$/;
const sampleOrderId = /^(?:(?:HIST-V1-)?SO-\d{4}-\d{5}|HIST-COVER-V1-SO-[a-f0-9]{16}-\d{2})$/;
const sampleStaffEmail = 'szkc.appliance.staff@gmail.com';
const sampleSortId = (id: string) => id.replace(/^HIST-V1-/, '');

function orderStatus(order: Order) {
  if (order.status === 'Cancelled' || order.payment === 'Refunded') return 'Cancelled';
  if (order.status === 'Processing') return 'Processing';
  if (order.status === 'Completed' && order.payment === 'Paid') return 'Paid';
  return 'Pending';
}

export function centralSalesOrders(db: Database, sampleRows: ReturnType<typeof salesDetail>['orders'], end: string) {
  const names = new Map(db.customers
    .filter(customer => !sampleCustomerId.test(customer.id))
    .map(customer => [customer.id, customer.name]));
  const recentOrders = db.orders.filter(order =>
    order.date <= end && !sampleOrderId.test(order.id) && names.has(order.customerId))
    .map(order => ({
      id: order.id,
      customer: names.get(order.customerId)!,
      date: order.date,
      amount: total(order),
      status: orderStatus(order),
    }));
  return [...recentOrders, ...sampleRows]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .slice(0, 200);
}

export function salesDetail(db: Database, start: string, end: string) {
  const mailboxCounts = new Map<string, number>();
  const customersById = new Map(db.customers.filter(customer => sampleCustomerId.test(customer.id))
    .map(customer => {
      const name = customer.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const username = name.replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '') || 'customer';
      const mailbox = username.replaceAll('.', '');
      const count = (mailboxCounts.get(mailbox) ?? 0) + 1;
      mailboxCounts.set(mailbox, count);
      return [customer.id, {
        name: customer.name,
        email: username + (count > 1 ? String(count) : '') + '@gmail.com',
        orders: 0,
        lifetimeValue: 0,
        lastOrderDate: null as string | null,
      }];
    }));
  const sampleOrders = db.orders.filter(order => sampleOrderId.test(order.id) && customersById.has(order.customerId))
    .sort((a, b) => b.date.localeCompare(a.date) || sampleSortId(b.id).localeCompare(sampleSortId(a.id)));

  const activeSince = (Number(DEMO_DATE.slice(0, 4)) - 1) + DEMO_DATE.slice(4);
  const activeCustomerIds = new Set<string>();
  let sales = 0;
  let costs = 0;
  for (const order of sampleOrders) {
    const customer = customersById.get(order.customerId)!;
    const amount = total(order);
    customer.orders += 1;
    customer.lastOrderDate ??= order.date;
    if (order.date >= activeSince && order.date <= DEMO_DATE) activeCustomerIds.add(order.customerId);
    if (order.payment === 'Paid' && order.status !== 'Cancelled') customer.lifetimeValue += amount;
    if (order.status === 'Completed' && order.date >= start && order.date <= end) {
      sales += amount;
      costs += order.items.reduce((sum, item) => sum + item.quantity * item.cost, 0);
    }
  }
  const recent = sampleOrders.slice(0, 200).map(order => ({
    order,
    publicId: order.id.replace(/^HIST-(?:V1|COVER-V1)-/, ''),
    activityDate: order.paymentDate ?? order.date,
  }));
  const orders = recent.map(({ order, publicId }) => ({
    id: publicId,
    customer: customersById.get(order.customerId)!.name,
    date: order.date,
    amount: total(order),
    status: orderStatus(order),
  }));
  const activities = recent.sort((a, b) => b.activityDate.localeCompare(a.activityDate) || sampleSortId(b.order.id).localeCompare(sampleSortId(a.order.id)))
    .map(({ order, publicId, activityDate }) => ({
      action: order.paymentDate ? 'Order paid' : 'Order placed',
      user: sampleStaffEmail,
      target: publicId,
      date: activityDate,
    }));

  const stock = stockSnapshot(db);
  const inventory = db.products.filter(stock.needsReorder).map(product => ({
    sku: product.id,
    item: product.name,
    stock: stock.available(product.id),
    reorder: product.reorder,
  }))
    .sort((a, b) => a.stock - b.stock || a.sku.localeCompare(b.sku));

  return {
    orders,
    inventory,
    customers: [...customersById.values()],
    activities,
    activeCustomers: activeCustomerIds.size,
    lowStock: inventory.length,
    marginPct: sales ? Number((((sales - costs) / sales) * 100).toFixed(2)) : 0,
  };
}
