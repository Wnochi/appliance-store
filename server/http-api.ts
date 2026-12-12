import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type BranchStore, type Credential } from './branch-store.ts';
import { profile, sessionKey, accounts, updateAccount } from './account-management.ts';
import { execute } from './operations.ts';
import { centralSalesOrders, salesDetail } from '../src/features/reporting/sales-detail.ts';
import { salesSummary, salesSummaryReport } from '../src/features/reporting/sales-summary.ts';
import { customerSession, registerCustomer } from '../src/shared/domain/customer-domain.ts';
const DEMO_ADMIN_EMAIL = 'appliance@szkc.test';
const DEMO_ADMIN_PASSWORD = 'Test1234!';
import { branchDate } from '../src/shared/domain/branch-date.ts';
import { stockSnapshot } from '../src/shared/domain/domain.ts';
import { BRANCH, HISTORY_START, DEMO_DATE, type Database, type Session, type Role } from '../src/shared/domain/types.ts';
import type { Command } from '../src/shared/domain/api-types.ts';

const derive = promisify(scrypt);
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export const sessionLifetime = 8 * 60 * 60;
const staffDefaults = [DEMO_ADMIN_PASSWORD, 'SalesDemo123!', 'WarehouseDemo123!'];
const blockedHostedPasswords = ['admin123!', 'SalesDemo123!', 'WarehouseDemo123!'];
const staffPasswordKeys = ['SZKC_MANAGER_PASSWORD', 'SZKC_SALES_PASSWORD', 'SZKC_WAREHOUSE_PASSWORD'];
export type HostedApi = { origin: string; passwords: string[] };

export function hostedApiOptions(env: NodeJS.ProcessEnv): HostedApi {
  const origin = env.SZKC_PUBLIC_ORIGIN || '';
  const parsed = URL.parse(origin);
  if (parsed?.protocol !== 'https:' || parsed.origin !== origin) throw new Error('SZKC_PUBLIC_ORIGIN must be a canonical HTTPS origin without a trailing slash.');
  const passwords = staffPasswordKeys.map(key => env[key] || '');
  if (new Set(passwords).size !== passwords.length || passwords.some((password, index) =>
    password.length < (index === 0 ? 6 : 16) || password.length > (index === 0 ? 20 : 256) || blockedHostedPasswords.includes(password))) {
    throw new Error('Set a Manager password of 6–20 characters. Sales and Warehouse passwords must be 16–256 characters. Demo passwords are blocked.');
  }
  return { origin, passwords };
}


function view(db: Database, session: Session | null): Database {
  const orders = db.orders.filter(o => o.customerId === session?.customerId);
  const orderIds = new Set(orders.map(o => o.id));
  const stock = new Map<string, number>();
  const today = branchDate();
  for (const movement of db.movements) {
    if (movement.date <= today) stock.set(movement.productId, (stock.get(movement.productId) ?? 0) + movement.quantity);
  }
  for (const order of db.orders) {
    if (orderIds.has(order.id) || !['Pending', 'Processing'].includes(order.status) || order.fulfillment === 'Fulfilled') continue;
    for (const item of order.items) stock.set(item.productId, (stock.get(item.productId) ?? 0) - item.quantity);
  }
  const ownProducts = new Set(orders.flatMap(o => o.items.map(i => i.productId)));
  const products = db.products.filter(p => p.active || ownProducts.has(p.id)).map(p => ({ ...p, cost: 0, supplierId: '' }));
  return {
    version: 1, products, orders: orders.map(o => ({ ...o, items: o.items.map(i => ({ ...i, cost: 0 })) })),
    movements: products.map(p => ({ id: p.id, productId: p.id, date: today, quantity: stock.get(p.id) ?? 0, reason: 'Opening', reference: 'Availability' })),
    customers: db.customers.filter(c => c.id === session?.customerId),
    claims: db.claims.filter(c => orderIds.has(c.orderId)),
    suppliers: [], purchases: [], installments: [], audit: [],
  };
}

async function readBody(req: IncomingMessage) {
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 65536) throw new Error('The request is too large.');
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString());
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid request.');
  return body;
}

export function staffAccounts(hosted?: HostedApi) {
  const staff: { email: string; password: string; role: Role; name: string; manageAccounts?: boolean }[] = [
    { email: DEMO_ADMIN_EMAIL, role: 'manager', name: 'Shop Admin', password: '', manageAccounts: true },
    { email: 'sales@szkc.ph', role: 'sales', name: 'Sales Staff', password: '' },
    { email: 'warehouse@szkc.ph', role: 'warehouse', name: 'Warehouse Staff', password: '' },
  ];
  staff.forEach((user, i) => { user.password = hosted?.passwords[i] ?? (process.env[staffPasswordKeys[i]] || staffDefaults[i]); });
  return staff;
}

export type SessionStore = {
  get(token: string, now: number, staff: boolean): string | Promise<string>;
  remove(token: string): unknown;
  save(token: string, account: string, now: number, expires: number, staff: boolean): unknown;
};

type ApiOptions = {
  branch: BranchStore;
  sessions: SessionStore;
  staff: ReturnType<typeof staffAccounts>;
  staffCredential: (account: string) => Credential | undefined;
  verifyStaff?: (account: string | undefined, password: string) => boolean;
  hosted?: HostedApi;
  sampleCustomerId?: string;
  readOnly?: boolean;
};

const publicActivityTypes = ['Product', 'Stock', 'Order', 'Purchase', 'Customer', 'Supplier', 'Service request'];
const publicActivityVerbs = ['created', 'saved', 'adjusted', 'placed', 'pay', 'fail', 'prepare', 'fulfill', 'cancel', 'approve', 'receive', 'reject', 'opened', 'review', 'repair', 'restock'];

export function createApi({ branch, sessions, staff, staffCredential, verifyStaff, hosted, sampleCustomerId, readOnly }: ApiOptions) {
  const cookieOptions = '; HttpOnly; SameSite=Strict; Path=/api' + (hosted ? '; Secure' : '');
  let authenticationWindow = 0;
  let authenticationAttempts = 0;

  function requireCustomerEmail(email: unknown) {
    if (staff.some(account => account.email === String(email ?? '').trim().toLowerCase())) {
      throw new Error('Use a different email address.');
    }
  }

  async function verify(account: string | undefined, password: string, isStaff: boolean) {
    if (typeof password !== 'string' || password.length > 256) throw new Error('Invalid email or password.');
    if (isStaff && verifyStaff) {
      if (!verifyStaff(account, password)) throw new Error('Invalid email or password.');
      return;
    }
    const row = account ? isStaff ? staffCredential(account) : await branch.credential(account) : undefined;
    const hash = await derive(password, String(row?.salt ?? 'szkc-invalid-account'), 64) as Buffer;
    if (!row || !timingSafeEqual(hash, Buffer.from(String(row.hash), 'hex'))) throw new Error('Invalid email or password.');
  }

  async function issue(account: string, staff = false) {
    const token = newToken();
    const now = Date.now();
    await sessions.save(digest(token), account, now, now + sessionLifetime * 1000, staff);
    return token;
  }

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathname = req.url?.split('?')[0];
    if (!pathname?.startsWith('/api/')) return next();
    const cookies = Object.fromEntries((req.headers.cookie || '').split('; ').map(part => part.split('=', 2)));
    const cookie = (key: string, value: string, age?: number) => {
      const existing = res.getHeader('Set-Cookie') as string[] | undefined;
      res.setHeader('Set-Cookie', [...(existing || []), key + '=' + value + cookieOptions + (age === undefined ? '' : '; Max-Age=' + age)]);
    };
    const reply = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    if (!hosted && (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') || !/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(req.headers.host || ''))) return reply(403, { error: 'The store API is available on this computer only.' });
    try {
      if (pathname === '/api/sales-summary' && (req.method === 'GET' || req.method === 'OPTIONS')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (req.method === 'OPTIONS') {
          res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store' });
          return res.end();
        }
        const params = new URL(req.url!, 'http://localhost').searchParams;
        const start = params.get('start') ?? HISTORY_START;
        const today = branchDate();
        const end = params.get('end') ?? today;
        salesSummary([], start, end, today);
        const db = await branch.read();
        const detail = salesDetail(db, start, end);
        detail.orders = centralSalesOrders(db, detail.orders, end);
        return reply(200, { ...salesSummaryReport(db, start, end, today), ...detail });
      }
      if (pathname === '/api/inventory' || pathname === '/api/activity-log') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (req.method === 'OPTIONS') {
          res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store' });
          return res.end();
        }
        if (req.method !== 'GET') {
          res.setHeader('Allow', 'GET, OPTIONS');
          return reply(405, { error: 'Use GET for this endpoint.' });
        }
        const now = new Date();
        const today = branchDate(now);
        if (pathname === '/api/inventory') {
          const db = await branch.read();
          const stock = stockSnapshot(db, today);
          const products = db.products.map(product => ({
            productId: product.id, model: product.model, name: product.name,
            onHand: stock.onHand(product.id), reserved: stock.reserved(product.id),
            available: stock.available(product.id), reorderPoint: stock.reorderPoint(product),
          }));
          const inventory = db.products.filter(stock.needsReorder).map(product => ({
            sku: product.model, item: product.name, organization: 'Appliances Division', department: 'Appliances',
            stock: stock.available(product.id), reorder: stock.reorderPoint(product),
            status: stock.available(product.id) <= 0 ? 'Critical' : 'Low stock',
          }));
          return reply(200, { branchId: BRANCH, asOf: now.toISOString(), products, inventory });
        }
        const params = new URL(req.url!, 'http://localhost').searchParams;
        const start = params.get('start') ?? HISTORY_START;
        const end = params.get('end') ?? today;
        const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
        if (!validDate(start) || !validDate(end) || start > end || end > today) {
          return reply(400, { error: 'Use valid dates with start on or before end and end no later than today.' });
        }
        const rawLimit = params.get('limit') ?? '50';
        const limit = Number(rawLimit);
        if (!/^\d{1,3}$/.test(rawLimit) || limit < 1 || limit > 100) {
          return reply(400, { error: 'Limit must be an integer from 1 to 100.' });
        }
        const cursor = params.get('cursor');
        const db = await branch.read();
        const entries = db.audit.filter(entry => entry.date >= start && entry.date <= end)
          .sort((a, b) => (b.timestamp ?? b.date).localeCompare(a.timestamp ?? a.date) || b.id.localeCompare(a.id));
        const cursorIndex = cursor === null ? -1 : entries.findIndex(entry => entry.id === cursor);
        if (cursor !== null && cursorIndex === -1) return reply(400, { error: 'Invalid activity cursor for this date range.' });
        const page = entries.slice(cursorIndex + 1, cursorIndex + 1 + limit);
        const productIds = new Set(db.products.map(product => product.id));
        return reply(200, {
          branchId: BRANCH,
          entries: page.map(entry => {
            const entityType = publicActivityTypes.find(type => type === entry.recordType) ?? null;
            const verb = entry.action.toLowerCase().split(/[:\s]/, 1)[0];
            const action = publicActivityVerbs.includes(verb) ? verb : 'updated';
            const entityId = (entityType === 'Product' || entityType === 'Stock') && entry.recordId && productIds.has(entry.recordId) ? entry.recordId : null;
            return {
              id: entry.id, date: entry.date, occurredAt: entry.timestamp ?? null,
              entityType, entityId,
              summary: entityType ? `${entityType} event: ${action}` : `Activity recorded: ${action}`,
            };
          }),
          nextCursor: cursorIndex + 1 + limit < entries.length ? page.at(-1)!.id : null,
        });
      }
      const account = (key: string, staff = false) => /^[\w-]{43}$/.test(cookies[key] || '')
        ? sessions.get(digest(cookies[key]), Date.now(), staff) : '';
      const storedStaffKey = await account('szkc_staff', true);
      const directAdmin = storedStaffKey.startsWith('local-admin:');
      const staffKey = directAdmin ? storedStaffKey.slice('local-admin:'.length) : storedStaffKey;
      const customerKey = await account('szkc_customer');
      const staffAccount = staffKey.split('|')[0];
      const customerAccount = customerKey.split('|')[0];
      const staffDb = staffAccount ? await branch.read() : null;
      const staffUser = staff.find(user => user.email === staffAccount);
      const staffSession = staffUser && staffDb && sessionKey(staffDb, 'staff', staffAccount) === staffKey
        ? { role: staffUser.role, name: profile(staffDb, 'staff', staffAccount)?.name ?? staffUser.name,
          accountId: staffUser.email, manageAccounts: directAdmin && staffUser.manageAccounts || undefined }
        : null;
      if (pathname === '/api/accounts' && !staffSession?.manageAccounts) return reply(403, { error: 'Account management requires the main admin.' });
      if (req.method === 'GET' && pathname === '/api/accounts') return reply(200, accounts(staffDb!, staff));
      const getCustomer = (db: Database) => db.customers.find(c => c.id === customerAccount && sessionKey(db, 'customer', c.id) === customerKey);
      if (req.method === 'GET' && pathname === '/api/branch-export') {
        if (staffSession?.role !== 'manager') return reply(403, { error: 'Export requires a manager account.' });
        res.setHeader('Content-Disposition', 'attachment; filename="szkc-branch-' + DEMO_DATE + '.json"');
        return reply(200, { format: 'szkc-branch-demo-v1', branchId: BRANCH, demoDate: DEMO_DATE, historyStart: HISTORY_START, synthetic: true, ...staffDb!, accountProfiles: undefined });
      }
      if (req.method === 'GET' && pathname === '/api/workspace') {
        if (!/^[\w-]{43}$/.test(cookies.szkc_browser || '')) cookie('szkc_browser', newToken(), sessionLifetime);
        const snapshot = staffDb ?? await branch.read();
        const customer = getCustomer(snapshot);
        const db = { ...snapshot, accountProfiles: undefined };
        const session = customer ? customerSession(customer) : null;
        const staffView = staffSession && staffSession.role !== 'manager'
          ? { ...db, audit: [], ...(staffSession.role === 'warehouse' ? { customers: db.customers.map(c => ({ ...c, email: '' })), claims: [], installments: [] } : {}) }
          : db;
        return reply(200, { storefront: view(db, session), staff: staffSession ? staffView : null, staffSession, customerSession: session, demoStaffAvailable: !hosted, sampleCustomerAvailable: !!sampleCustomerId });
      }
      if (req.method !== 'POST') return reply(404, { error: 'Page not found.' });
      if (req.headers.origin !== (hosted?.origin ?? 'http://' + req.headers.host) || req.headers['content-type'] !== 'application/json') return reply(403, { error: 'The request must come from the store.' });
      if (readOnly && (pathname === '/api/register' || pathname === '/api/commands' || pathname === '/api/accounts')) return reply(403, { error: 'Changes are currently paused. Please try again later.' });
      if (hosted && (pathname === '/api/sign-in' || pathname === '/api/register')) {
        if (Date.now() >= authenticationWindow) {
          authenticationWindow = Date.now() + 60000;
          authenticationAttempts = 0;
        }
        if (authenticationAttempts >= 30) {
          res.setHeader('Retry-After', String(Math.ceil((authenticationWindow - Date.now()) / 1000)));
          return reply(429, { error: 'Too many sign-in or registration attempts. Try again shortly.' });
        }
        authenticationAttempts++;
      }
      const body = await readBody(req);
      if (pathname === '/api/accounts') {
        return reply(200, await branch.change(store => {
          const db = updateAccount(store.db, staff, staffSession!, body);
          store.setDatabase(db);
          return accounts(db, staff);
        }));
      }
      if (pathname === '/api/sign-out') {
        const key = body.audience === 'staff' ? 'szkc_staff' : 'szkc_customer';
        if (cookies[key]) await sessions.remove(digest(cookies[key]));
        cookie(key, '', 0);
        return reply(200, {});
      }
      if (pathname === '/api/sign-in') {
        const email = String(body.email ?? '').trim().toLowerCase();
        const staffUser = staff.find(account => account.email === email);
        const staffEmail = staffUser?.email;
        const db = body.audience === 'staff' ? null : await branch.read();
        const customerId = db?.customers.find(account => !account.isGuest && account.email.toLowerCase() === email)?.id;
        const isStaff = body.audience === 'staff' || (body.audience === undefined && !!staffEmail && !customerId);
        const user = isStaff ? staffEmail : customerId;
        await verify(user, body.password, isStaff);
        const keyForSession = sessionKey(await branch.read(), isStaff ? 'staff' : 'customer', user!);
        if (!keyForSession) throw new Error('Invalid email or password.');
        const key = isStaff ? 'szkc_staff' : 'szkc_customer';
        if (cookies[key]) await sessions.remove(digest(cookies[key]));
        cookie(key, await issue(isStaff && staffUser?.manageAccounts ? 'local-admin:' + keyForSession : keyForSession, isStaff));
        return reply(200, { audience: isStaff ? 'staff' : 'customer' });
      }
      if (pathname === '/api/register') {
        const { password, firstName, lastName, email } = body;
        if (typeof password !== 'string' || password.length < 8 || password.length > 256) throw new Error('Use a password between 8 and 256 characters.');
        requireCustomerEmail(email);
        const salt = newToken();
        const hash = (await derive(password, salt, 64) as Buffer).toString('hex');
        const id = await branch.change(store => {
          const created = registerCustomer(store.db, firstName, lastName, email);
          store.setDatabase(created.db);
          store.saveCredential(created.customer.id, { salt, hash });
          return created.customer.id;
        });
        if (cookies.szkc_customer) await sessions.remove(digest(cookies.szkc_customer));
        const token = await issue(id);
        cookie('szkc_customer', token);
        return reply(200, {});
      }
      if (pathname === '/api/commands') {
        const browser = cookies.szkc_browser;
        if (!/^[\w-]{43}$/.test(browser || '') || !/^[a-f0-9-]{36}$/.test(body.requestId)) throw new Error('Refresh the page and try again.');
        const command = body.command as Command;
        if (!command || typeof command !== 'object') throw new Error('Choose an operation.');
        if (!['staff', 'customer'].includes(body.audience)) throw new Error('Invalid workspace.');

        const staffRequest = body.audience === 'staff';
        if (staffRequest && (!staffSession || command.type === 'checkout')) return reply(403, { error: 'Sign in with the required staff role.' });
        if (!staffRequest && !['checkout', 'orderChange', 'claimCreate', 'customerSave'].includes(command.type)) return reply(403, { error: 'This action requires staff access.' });
        if (command.type === 'checkout' && !customerAccount) return reply(401, { error: 'Sign in with a customer account before checkout.' });
        const owner = staffRequest ? staffAccount : customerAccount;
        const fingerprint = digest(JSON.stringify([owner, command]));
        const result = await branch.change(store => {
          if ((staffRequest && sessionKey(store.db, 'staff', staffAccount) !== staffKey) ||
              (!staffRequest && customerAccount && !getCustomer(store.db))) throw new Error('Sign in again to continue.');
          const previous = store.getReceipt(browser, body.requestId);
          if (previous) {
            if (previous.command !== fingerprint) throw new Error('This request identifier has already been used.');
            return previous.response;
          }
          const db = store.db;
          const customer = getCustomer(db);
          const session = staffRequest ? staffSession : customer ? customerSession(customer) : null;
          if (command.type === 'customerSave') requireCustomerEmail(command.customer.email);
          const completed = execute(db, session, command);
          store.setDatabase(completed.db);
          const response = { orderId: completed.orderId };
          store.saveReceipt(browser, body.requestId, { command: fingerprint, response });
          return response;
        });
        return reply(200, { orderId: result.orderId });
      }
      return reply(404, { error: 'Page not found.' });
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof TypeError) return reply(400, { error: 'Check the submitted details and try again.' });
      if (error instanceof Error && 'code' in error) {
        console.error('Database operation failed:', error.code);
        return reply(503, { error: String(error.code).startsWith('SUPABASE') ? error.message : 'The local database could not complete the request. Try again.' });
      }
      return reply(400, { error: error instanceof Error ? error.message : 'The request could not be completed.' });
    }
  };
}
