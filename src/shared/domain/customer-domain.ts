import { available, addAudit, createOrder } from './domain.ts';
import { type CartItem, type Customer, type Database, type Session } from './types.ts';

export function updateCart(db: Database, cart: CartItem[], productId: string, quantity: number): CartItem[] {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Choose a valid whole-number quantity.');
  if (quantity === 0) return cart.filter(i => i.productId !== productId);
  const product = db.products.find(p => p.id === productId && p.active);
  if (!product) throw new Error('This appliance is no longer available. Remove it from your cart.');
  const units = Math.max(0, available(db, productId));
  if (quantity > units) throw new Error(`Only ${units} ${product.name} unit${units === 1 ? '' : 's'} available.`);
  return cart.some(i => i.productId === productId) ? cart.map(i => i.productId === productId ? { productId, quantity } : i) : [...cart, { productId, quantity }];
}

export function customerSession(customer: Customer): Session { return { role: 'customer', name: customer.name, customerId: customer.id, accountId: customer.id }; }

export function registerCustomer(db: Database, firstName: string, lastName: string, email: string): { db: Database; customer: Customer } {
  const normalizedEmail = email.trim().toLowerCase();
  if (!firstName.trim() || !lastName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Enter your name and a valid email address.');
  if (db.customers.some(c => !c.isGuest && c.email.toLowerCase() === normalizedEmail)) throw new Error('This email already has an account. Sign in to continue.');
  const customer: Customer = { id: `C-${crypto.randomUUID().slice(0, 8)}`, name: `${firstName.trim()} ${lastName.trim()}`, email: normalizedEmail, address: '', phone: '' };
  return { db: addAudit({ ...db, customers: [...db.customers, customer] }, customerSession(customer), 'Created customer account'), customer };
}

export function customerOrders(db: Database, session: Session | null) { return session?.role === 'customer' ? db.orders.filter(o => o.customerId === session.customerId).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)) : []; }
export function checkoutIssues(db: Database, cart: CartItem[]) { return cart.flatMap(i => { const p = db.products.find(p => p.id === i.productId); if (!p?.active) return ['An appliance is no longer available.']; const free = Math.max(0, available(db, p.id)); return i.quantity > free ? [`${p.name}: only ${free} unit${free === 1 ? '' : 's'} available.`] : []; }); }
export function safeCustomerReturn(value: string | null) { return value === 'checkout' ? '#shop/checkout' : value === 'orders' ? '#shop/orders' : value === 'service' ? '#shop/service' : '#shop/account'; }

export function formatMobilePhone(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  return [digits.slice(0, 4), digits.slice(4, 7), digits.slice(7)].filter(Boolean).join(' ');
}

export const mobilePhoneError = 'Enter an 11-digit mobile number starting with 09.';

export function isMobilePhone(phone: string) {
  return /^09[0-9]{9}$/.test(phone.replace(/\s/g, ''));
}

export function checkoutCustomer(db: Database, session: Session, cart: CartItem[], details: { method: string; delivery: 'Pickup' | 'Delivery'; address: string; phone: string }) {
  if (session.role !== 'customer' || !db.customers.some(customer => customer.id === session.customerId && !customer.isGuest)) {
    throw new Error('Sign in with a customer account before checkout.');
  }
  if (!isMobilePhone(details.phone)) throw new Error(mobilePhoneError);
  const next = createOrder(db, session, cart, details.method, details.delivery, details.address, details.phone);
  const id = next.orders.at(-1)!.id;
  return { db: next, orderId: id };
}

