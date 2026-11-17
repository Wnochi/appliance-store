import { BRANCH, DEMO_DATE, type Database, type Order, type CartItem, type Session, type Product, type Purchase, type Claim } from './types.ts';

export const money = (value: number) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 }).format(value);
export const compact = (value: number) => value >= 1000000 ? `₱${(value / 1000000).toFixed(2)}M` : value >= 1000 ? `₱${(value / 1000).toFixed(1)}K` : money(value);
export const displayDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const total = (order: Pick<Order, 'items'>) => order.items.reduce((sum, item) => sum + item.quantity * item.price, 0);
export const costTotal = (purchase: Pick<Purchase, 'items'>) => purchase.items.reduce((sum, item) => sum + item.quantity * item.cost, 0);
export const onHand = (db: Database, productId: string, date = DEMO_DATE) => db.movements.filter(m => m.productId === productId && m.date <= date).reduce((sum, m) => sum + m.quantity, 0);
export const reserved = (db: Database, productId: string) => db.orders.filter(o => ['Pending', 'Processing'].includes(o.status) && o.fulfillment !== 'Fulfilled').reduce((sum, o) => sum + o.items.filter(i => i.productId === productId).reduce((n, i) => n + i.quantity, 0), 0);
export const available = (db: Database, productId: string) => onHand(db, productId) - reserved(db, productId);
export const stockLabel = (db: Database, p: Product) => available(db, p.id) <= 0 ? 'Out of Stock' : available(db, p.id) <= 2 ? 'Critical' : available(db, p.id) <= p.reorder ? 'Low Stock' : 'In Stock';
export function assertStaff(session: Session | null, roles: Session['role'][]) { if (!session || !roles.includes(session.role)) throw new Error('Your demo role cannot perform this action.'); }
export function addAudit(db: Database, session: Session, action: string): Database { return { ...db, audit: [{ id: crypto.randomUUID(), date: DEMO_DATE, actor: session.name, action }, ...db.audit].slice(0, 200) }; }
export function createOrder(db: Database, session: Session, cart: CartItem[], method: string, delivery: 'Pickup' | 'Delivery', address: string, contact: string): Database {
  if (!['customer', 'manager', 'sales'].includes(session.role) || !session.customerId) throw new Error('Choose a customer account before placing an order.');
  if (!db.customers.some(c => c.id === session.customerId)) throw new Error('Customer account was not found.');
  if (!cart.length) throw new Error('Add an appliance to your cart first.');
  if (!['Cash', 'GCash / Maya', 'Credit Card'].includes(method) || !['Pickup', 'Delivery'].includes(delivery)) throw new Error('Choose a valid payment and fulfillment method.');
  if (delivery === 'Delivery' && address.trim().length < 10) throw new Error('Enter a complete delivery address.');
  if (contact.replace(/\D/g, '').length < 10) throw new Error('Enter a valid contact number.');
  const merged = new Map<string, number>();
  cart.forEach(i => { if (!Number.isSafeInteger(i.quantity) || i.quantity < 1) throw new Error('Quantities must be positive whole numbers.'); merged.set(i.productId, (merged.get(i.productId) || 0) + i.quantity); });
  const items = [...merged].map(([productId, quantity]) => { const p = db.products.find(p => p.id === productId); if (!p?.active) throw new Error('An appliance in your cart is no longer available.'); if (quantity > available(db, p.id)) throw new Error(`Only ${Math.max(0, available(db, p.id))} ${p.name} units are available.`); return { productId, quantity, price: p.price, cost: p.cost }; });
  const id = `SO-2026-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const order: Order = { id, branchId: BRANCH, customerId: session.customerId, date: DEMO_DATE, items, method, delivery, address: address.trim(), contact: contact.trim(), status: 'Pending', payment: 'Pending', fulfillment: 'Unfulfilled' };
  return addAudit({ ...db, orders: [...db.orders, order] }, session, `Placed ${id}`);
}
export function changeOrder(db: Database, session: Session, id: string, action: 'pay' | 'fail' | 'prepare' | 'fulfill' | 'cancel'): Database {
  const order = db.orders.find(o => o.id === id);
  if (!order) throw new Error('Order not found.');
  if (session.role === 'customer') { if (order.customerId !== session.customerId || action !== 'cancel') throw new Error('This action is not available for your account.'); }
  else assertStaff(session, action === 'fulfill' || action === 'prepare' ? ['manager', 'warehouse'] : ['manager', 'sales']);
  if (['Completed', 'Cancelled'].includes(order.status)) throw new Error('This order is already closed.');
  let updated = { ...order };
  let movements = db.movements;
  if (action === 'pay' || action === 'fail') { if (order.payment === 'Paid') throw new Error('Payment is already recorded.'); updated = { ...updated, payment: action === 'pay' ? 'Paid' : 'Failed', status: action === 'pay' ? 'Processing' : 'Pending', ...(action === 'pay' ? { paymentDate: DEMO_DATE, paymentRef: `DEMO-${id}` } : {}) }; }
  if (action === 'cancel') { if (order.payment === 'Paid') throw new Error('Paid orders require a return and refund review.'); updated.status = 'Cancelled'; }
  if (action === 'prepare' || action === 'fulfill') {
    if (order.payment !== 'Paid') throw new Error('Record the demo payment before fulfillment.');
    if (action === 'prepare') updated = { ...updated, status: 'Processing', fulfillment: order.delivery === 'Pickup' ? 'Ready for Pickup' : 'Out for Delivery' };
    else { for (const i of order.items) if (onHand(db, i.productId) < i.quantity) throw new Error('There is not enough physical stock to fulfill this order.'); updated = { ...updated, status: 'Completed', fulfillment: 'Fulfilled' }; movements = [...movements, ...order.items.map(i => ({ id: crypto.randomUUID(), productId: i.productId, date: DEMO_DATE, quantity: -i.quantity, reason: 'Sale' as const, reference: id }))]; }
  }
  return addAudit({ ...db, movements, orders: db.orders.map(o => o.id === id ? updated : o) }, session, `${action}: ${id}`);
}
export function changePurchase(db: Database, session: Session, id: string, action: 'approve' | 'receive' | 'reject'): Database {
  assertStaff(session, action === 'receive' ? ['manager', 'warehouse'] : ['manager']);
  const po = db.purchases.find(p => p.id === id); if (!po) throw new Error('Purchase order not found.');
  if (action === 'receive' ? po.status !== 'Approved' : po.status !== 'Pending Approval') throw new Error('This purchase order cannot be processed again in its current state.');
  return addAudit({ ...db, purchases: db.purchases.map(p => p.id === id ? { ...p, status: action === 'approve' ? 'Approved' : action === 'reject' ? 'Rejected' : 'Received', ...(action === 'receive' ? { receivedDate: DEMO_DATE } : {}) } : p), movements: action !== 'receive' ? db.movements : [...db.movements, ...po.items.map(i => ({ id: crypto.randomUUID(), productId: i.productId, date: DEMO_DATE, quantity: i.quantity, reason: 'Receipt' as const, reference: id }))] }, session, `${action}: ${id}`);
}
export function createClaim(db: Database, session: Session, orderId: string, productId: string, type: Claim['type'], reason: string): Database {
  const order = db.orders.find(o => o.id === orderId);
  if (!order || order.fulfillment !== 'Fulfilled' || !order.items.some(i => i.productId === productId)) throw new Error('Choose a fulfilled order and a purchased appliance.');
  if (session.role === 'customer' ? order.customerId !== session.customerId : !['manager', 'sales'].includes(session.role)) throw new Error('You cannot create this request.');
  if (reason.trim().length < 10) throw new Error('Describe the issue in at least 10 characters.');
  if (db.claims.some(c => c.orderId === orderId && c.productId === productId && !['Rejected', 'Resolved'].includes(c.status))) throw new Error('This appliance already has an open request.');
  if (type === 'Return') {
    const previous = db.claims.filter(c => c.orderId === orderId && c.productId === productId && c.type === 'Return' && c.status !== 'Rejected').reduce((n, c) => n + c.quantity, 0);
    if (previous >= order.items.find(i => i.productId === productId)!.quantity) throw new Error('All purchased units already have a return request.');
    if (Date.parse(DEMO_DATE) - Date.parse(order.date) > 7 * 86400000) throw new Error('Demo returns are accepted within 7 days of purchase. Choose warranty for older eligible purchases.');
  } else {
    const warrantyEnd = new Date(`${order.date}T00:00:00Z`); warrantyEnd.setUTCMonth(warrantyEnd.getUTCMonth() + (db.products.find(p => p.id === productId)?.warranty || 12));
    if (Date.parse(DEMO_DATE) > warrantyEnd.getTime()) throw new Error('This purchase is outside its demo warranty period.');
  }
  const claim: Claim = { id: `RW-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, orderId, productId, quantity: 1, type, reason: reason.trim(), date: DEMO_DATE, status: 'Open' };
  return addAudit({ ...db, claims: [claim, ...db.claims] }, session, `Opened ${claim.id}`);
}
export function resolveClaim(db: Database, session: Session, id: string, action: 'review' | 'repair' | 'restock' | 'reject'): Database {
  assertStaff(session, ['manager']); const claim = db.claims.find(c => c.id === id); if (!claim || ['Resolved', 'Rejected'].includes(claim.status)) throw new Error('This request is already closed.');
  if (action === 'restock' && claim.type !== 'Return') throw new Error('Warranty repairs do not add stock.');
  const order = db.orders.find(o => o.id === claim.orderId)!;
  if (action === 'restock' && (order.items.length !== 1 || order.items[0].quantity !== claim.quantity || order.payment !== 'Paid')) throw new Error('Partial returns need a refund review; use repair resolution for warranties.');
  const resolution = action === 'restock' ? 'Inspected, fit for resale. Demo refund recorded.' : action === 'repair' ? 'Inspected and repaired. No stock change.' : action === 'reject' ? 'Request declined after review.' : undefined;
  return addAudit({ ...db, claims: db.claims.map(c => c.id === id ? { ...c, status: action === 'review' ? 'Under Review' : action === 'reject' ? 'Rejected' : 'Resolved', resolution } : c), orders: action !== 'restock' ? db.orders : db.orders.map(o => o.id === order.id ? { ...o, payment: 'Refunded' } : o), movements: action !== 'restock' ? db.movements : [...db.movements, { id: crypto.randomUUID(), productId: claim.productId, date: DEMO_DATE, quantity: claim.quantity, reason: 'Return', reference: id }] }, session, `${action}: ${id}`);
}
export function salesIn(db: Database, start: string, end: string) { return db.orders.filter(o => o.status === 'Completed' && o.date >= start && o.date <= end); }
export function monthlySales(db: Database, start: string, end: string) { const values = new Map<string, { month: string; revenue: number; orders: number }>(); for (let d = new Date(`${start.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 10) <= end; d.setUTCMonth(d.getUTCMonth() + 1)) { const month = d.toISOString().slice(0, 7); values.set(month, { month, revenue: 0, orders: 0 }); } salesIn(db, start, end).forEach(o => { const row = values.get(o.date.slice(0, 7)); if (row) { row.revenue += total(o); row.orders++; } }); return [...values.values()]; }
export function csvCell(value: unknown) { return `"${String(value ?? '').replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""')}"`; }
