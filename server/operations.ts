import { addAudit, assertStaff, available, changeOrder, changePurchase, createClaim, createOrder, resolveClaim } from '../src/shared/domain/domain.ts';
import { checkoutCustomer, isMobilePhone, mobilePhoneError } from '../src/shared/domain/customer-domain.ts';
import { branchDate } from '../src/shared/domain/branch-date.ts';
import { categories, type Database, type Session } from '../src/shared/domain/types.ts';
import type { Command } from '../src/shared/domain/api-types.ts';

function requireRule(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function execute(db: Database, session: Session | null, command: Command): { db: Database; orderId?: string } {
  if (command.type === 'checkout') {
    requireRule(session, 'Sign in with a customer account before checkout.');
    return checkoutCustomer(db, session, command.cart, command.details);
  }

  requireRule(session, 'Sign in before making this change.');
  switch (command.type) {
    case 'orderCreate': {
      assertStaff(session, ['manager', 'sales']);
      const { method, delivery, address, phone } = command.details;
      return { db: createOrder(db, { ...session, customerId: command.customerId }, command.cart, method, delivery, address, phone) };
    }
    case 'orderChange':
      requireRule(['pay', 'fail', 'prepare', 'fulfill', 'cancel'].includes(command.action), 'Unknown order action.');
      return { db: changeOrder(db, session, command.id, command.action) };
    case 'purchaseChange':
      requireRule(['approve', 'receive', 'reject'].includes(command.action), 'Unknown purchasing action.');
      return { db: changePurchase(db, session, command.id, command.action) };
    case 'claimCreate':
      requireRule(['Return', 'Warranty'].includes(command.claimType), 'Unknown service request type.');
      return { db: createClaim(db, session, command.orderId, command.productId, command.claimType, command.reason) };
    case 'claimChange':
      requireRule(['review', 'repair', 'restock', 'reject'].includes(command.action), 'Unknown service action.');
      return { db: resolveClaim(db, session, command.id, command.action) };
    case 'purchaseCreate': {
      assertStaff(session, ['manager']);
      const { lines, expected, supplierId } = command;
      const today = branchDate();
      requireRule(/^\d{4}-\d{2}-\d{2}$/.test(expected) && expected >= today && Number.isFinite(Date.parse(expected)) && new Date(expected).toISOString().slice(0, 10) === expected, 'Enter an expected delivery date on or after the business date.');
      requireRule(lines.length && db.suppliers.some(s => s.id === supplierId), 'Choose a supplier and at least one product.');
      const quantities = new Map<string, number>();
      for (const { productId, quantity } of lines) {
        requireRule(Number.isSafeInteger(quantity) && quantity > 0, 'Use positive whole quantities.');
        quantities.set(productId, (quantities.get(productId) ?? 0) + quantity);
      }
      const items = [...quantities].map(([productId, quantity]) => {
        const product = db.products.find(p => p.id === productId && p.active && p.supplierId === supplierId);
        requireRule(product && Number.isSafeInteger(quantity) && Number.isSafeInteger(quantity * product.cost), 'Check the selected products and quantities.');
        return { productId, quantity, price: product.price, cost: product.cost };
      });
      const id = 'PO-2026-' + crypto.randomUUID();
      return { db: addAudit({ ...db, purchases: [...db.purchases, { id, supplierId, date: today, expected, status: 'Pending Approval', items }] }, session, 'Created ' + id, { type: 'Purchase', id, after: { supplierId, expected, items } }) };
    }
    case 'productSave': {
      assertStaff(session, ['manager']);
      const { id, product: input } = command;
      const { name, model, brand, category, price, cost, reorder, supplierId, capacity, description, active } = input;
      const existing = db.products.find(p => p.id === id);
      requireRule(!id || existing, 'Product not found.');
      requireRule(name.trim() && model.trim() && brand.trim() && capacity.trim() && typeof description === 'string' && typeof active === 'boolean', 'Enter complete product details.');
      requireRule(categories.includes(category) && db.suppliers.some(s => s.id === supplierId) && [price, cost, reorder].every(Number.isSafeInteger) && price > 0 && cost >= 0 && reorder >= 0, 'Check the category, supplier, price, cost, and reorder level.');
      requireRule(!db.products.some(p => p.id !== id && p.model.toLowerCase() === model.trim().toLowerCase()), 'That model already exists.');
      const { warranty = existing?.warranty ?? 12, featured = existing?.featured ?? false, specs, photo } = input;
      requireRule(Number.isSafeInteger(warranty) && warranty >= 0 && warranty <= 120 && typeof featured === 'boolean', 'Check warranty months and featured selection.');
      requireRule(specs === undefined || (specs && typeof specs === 'object' && !Array.isArray(specs) && ['dimensions', 'type', 'capacity', 'display'].every(k => { const value = specs[k as keyof typeof specs]; return value === undefined || typeof value === 'string' && value.length <= 500; })), 'Check the product specifications.');
      const https = (value: string) => { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; } };
      requireRule(photo === undefined || photo === null || (photo && typeof photo === 'object' && typeof photo.src === 'string' && (https(photo.src) || /^\/products\/[\w/.-]+$/.test(photo.src) && !photo.src.split('/').includes('..')) && typeof photo.alt === 'string' && photo.alt.trim() && typeof photo.source === 'string' && https(photo.source) && ['author', 'license', 'licenseUrl', 'changes'].every(k => photo[k as keyof typeof photo] === undefined || typeof photo[k as keyof typeof photo] === 'string') && (!photo.licenseUrl || https(photo.licenseUrl))), 'Use a valid product photo, description, and HTTPS source.');
      const savedSpecs = specs ? { dimensions: specs.dimensions, type: specs.type, capacity: specs.capacity, display: specs.display } : existing?.specs;
      const savedPhoto = photo ? { src: photo.src, alt: photo.alt.trim(), source: photo.source, author: photo.author, license: photo.license, licenseUrl: photo.licenseUrl, changes: photo.changes, representative: photo.representative === true } : photo === null ? null : existing?.photo;
      const product = { ...existing, id: id || 'P-' + crypto.randomUUID(), name: name.trim(), model: model.trim(), brand, category, price, cost, reorder, supplierId, capacity, description, active, warranty, featured, specs: savedSpecs, photo: savedPhoto };
      return { db: addAudit({ ...db, products: id ? db.products.map(p => p.id === id ? product : p) : [...db.products, product] }, session, 'Saved ' + product.model, { type: 'Product', id: product.id, before: existing, after: product }) };
    }
    case 'stockAdjust': {
      assertStaff(session, ['manager', 'warehouse']);
      const { productId, quantity, reason } = command;
      requireRule(db.products.some(p => p.id === productId) && Number.isSafeInteger(quantity) && quantity !== 0 && reason.trim().length >= 5, 'Choose a product, whole-number adjustment, and reason.');
      requireRule(available(db, productId) + quantity >= 0 && Number.isSafeInteger(available(db, productId) + quantity), 'This adjustment would create invalid available stock.');
      return { db: addAudit({ ...db, movements: [...db.movements, { id: crypto.randomUUID(), productId, quantity, date: branchDate(), reason: 'Adjustment', reference: reason.trim() }] }, session, 'Adjusted ' + productId, { type: 'Stock', id: productId, before: { available: available(db, productId) }, after: { available: available(db, productId) + quantity, quantity, reason: reason.trim() } }) };
    }
    case 'customerSave': {
      const id = session.role === 'customer' ? session.customerId : command.id;
      if (session.role !== 'customer') assertStaff(session, ['manager', 'sales']);
      const existing = db.customers.find(c => c.id === id);
      requireRule(!id || existing, 'Customer not found.');
      const { name, email, phone, address } = command.customer;
      requireRule(name.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && typeof phone === 'string' && typeof address === 'string', 'Enter a name and a valid email address.');
      if (session.role === 'customer' && phone.trim()) requireRule(isMobilePhone(phone), mobilePhoneError);
      const normalized = email.trim().toLowerCase();
      requireRule(existing?.isGuest || !db.customers.some(c => c.id !== id && !c.isGuest && c.email.toLowerCase() === normalized), 'That email belongs to another account.');
      const customer = { ...existing, id: id || 'C-' + crypto.randomUUID(), name: name.trim(), email: normalized, phone, address };
      return { db: addAudit({ ...db, customers: id ? db.customers.map(c => c.id === id ? customer : c) : [...db.customers, customer] }, session, 'Saved customer ' + customer.id, { type: 'Customer', id: customer.id, after: { updatedFields: ['name', 'email', 'phone', 'address'] } }) };
    }
    case 'supplierSave': {
      assertStaff(session, ['manager']);
      const { id, supplier: { name, email, phone, leadDays } } = command;
      requireRule(name.trim() && (!email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) && (!phone.trim() || phone.replace(/\D/g, '').length >= 7) && Number.isSafeInteger(leadDays) && leadDays >= 0, 'Enter valid supplier details.');
      requireRule(!id || db.suppliers.some(s => s.id === id), 'Supplier not found.');
      const supplier = { id: id || 'SUP-' + crypto.randomUUID(), name, email, phone, leadDays };
      return { db: addAudit({ ...db, suppliers: id ? db.suppliers.map(s => s.id === id ? supplier : s) : [...db.suppliers, supplier] }, session, 'Saved supplier ' + supplier.id, { type: 'Supplier', id: supplier.id, before: db.suppliers.find(s => s.id === id), after: supplier }) };
    }
    case 'installmentReview': {
      assertStaff(session, ['manager']);
      throw new Error('Installment review is unavailable until terms and application rules are agreed.');
    }
    default:
      throw new Error('Unknown operation.');
  }
}
