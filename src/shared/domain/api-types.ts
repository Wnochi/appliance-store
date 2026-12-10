import type { CartItem, Claim, Customer, Database, Product, Session, Supplier } from './types.ts';
import type { changeOrder, changePurchase, resolveClaim } from './domain.ts';
import type { checkoutCustomer } from './customer-domain.ts';

export type CheckoutDetails = Parameters<typeof checkoutCustomer>[3];
export type Command =
  | { type: 'checkout'; cart: CartItem[]; details: CheckoutDetails }
  | { type: 'orderCreate'; customerId: string; cart: CartItem[]; details: CheckoutDetails }
  | { type: 'orderChange'; id: string; action: Parameters<typeof changeOrder>[3] }
  | { type: 'purchaseChange'; id: string; action: Parameters<typeof changePurchase>[3] }
  | { type: 'purchaseCreate'; supplierId: string; expected: string; lines: CartItem[] }
  | { type: 'claimCreate'; orderId: string; productId: string; claimType: Claim['type']; reason: string }
  | { type: 'claimChange'; id: string; action: Parameters<typeof resolveClaim>[3] }
  | { type: 'productSave'; id?: string; product: Omit<Product, 'id'> }
  | { type: 'stockAdjust'; productId: string; quantity: number; reason: string }
  | { type: 'customerSave'; id?: string; customer: Omit<Customer, 'id' | 'isGuest'> }
  | { type: 'supplierSave'; id?: string; supplier: Omit<Supplier, 'id'> }
  | { type: 'installmentReview'; id: string; status: 'Approved' | 'Rejected' };

export type Workspace = {
  storefront: Database;
  staff: Database | null;
  customerSession: Session | null;
  demoStaffAvailable: boolean;
  sampleCustomerAvailable: boolean;
  staffSession: Session | null;
};
export type CommandResult = { orderId?: string };
