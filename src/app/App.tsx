import { lazy, useEffect, useState } from 'react';
import { Bell, Boxes, ChartNoAxesCombined, Check, ChevronDown, CircleHelp, Database, LayoutDashboard, LogOut, Menu, Package, Plus, RotateCcw, ShoppingCart, Truck, UserRound, Users, Wallet, X } from 'lucide-react';
import { useStore } from './store';
import { useCustomer } from './customer-store';
import { catalogPositions } from '../features/storefront/shopping';
import { Modal } from '../shared/ui/ui';
import { download } from '../shared/exports';
import { DATABASE_KEY } from '../shared/domain/demo-storage';
import { safeAdminReturn } from '../features/admin/admin-auth';
import { AsyncView } from '../shared/ui/LoadingUI';

const Accounts = lazy(() => import('../features/admin/Accounts'));
const Activity = lazy(() => import('../features/admin/Activity').then(module => ({ default: module.Activity })));
const Dashboard = lazy(() => import('../features/admin/Dashboard').then(module => ({ default: module.Dashboard })));
const Operations = lazy(() => import('../features/admin/Operations').then(module => ({ default: module.Operations })));
const Reports = lazy(() => import('../features/reporting/Reports').then(module => ({ default: module.Reports })));
const Shop = lazy(() => import('../features/storefront/Shop').then(module => ({ default: module.Shop })));

const navigation = [
  { page: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { page: 'products', label: 'Products', icon: Package },
  { page: 'inventory', label: 'Inventory', icon: Boxes },
  { page: 'orders', label: 'Sales Orders', icon: ShoppingCart, expand: true },
  { page: 'customers', label: 'Customers', icon: Users, child: true },
  { page: 'payments', label: 'Payments', icon: Wallet },
  { page: 'purchasing', label: 'Purchasing', icon: Truck, expand: true },
  { page: 'suppliers', label: 'Suppliers', icon: Users, child: true },
  { page: 'returns', label: 'Returns & Warranties', icon: RotateCcw },
  { page: 'reports', label: 'Reports', icon: ChartNoAxesCombined },
  { page: 'accounts', label: 'Accounts', icon: Users },
  { page: 'activity', label: 'Activity', icon: Database },
];

export default function App() {
  const { openCart } = useCustomer();
  const { notice, clearNotice, persistenceError, db, session, signOutAdmin, toast } = useStore();
  const [route, setRoute] = useState(window.location.hash.slice(1) || 'shop');
  const [menu, setMenu] = useState(false);
  const [connection, setConnection] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [salesExpanded, setSalesExpanded] = useState(true);
  const [purchaseExpanded, setPurchaseExpanded] = useState(true);
  const page = route.split('?')[0].split('/')[1] || 'dashboard';
  const title = navigation.find(n => n.page === page)?.label || 'Page not found';
  const isShop = route === 'shop' || route.startsWith('shop/');
  const isLogin = route.split('?')[0] === 'admin/login';
  const returnTo = isLogin ? new URLSearchParams(route.split('?')[1] || '').get('returnTo') : route;
  useEffect(() => {
    if (isShop) return;
    if (!session) window.location.replace(`#shop/sign-in?returnTo=${encodeURIComponent(safeAdminReturn(returnTo))}`);
    else if (session && isLogin) window.location.replace(`#${safeAdminReturn(returnTo)}`);
  }, [route, session, isShop, isLogin, returnTo]);
  useEffect(() => {
    const changed = (event: HashChangeEvent) => { const previous = new URL(event.oldURL).hash.slice(1); if (previous.split('?')[0] === 'shop/catalog') catalogPositions.set(previous, window.scrollY); setRoute(window.location.hash.slice(1) || 'shop'); setMenu(false); if (window.location.hash.split('?')[0] !== '#shop/catalog') window.scrollTo({ top: 0 }); };
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  useEffect(() => { if (!notice) return; const timer = setTimeout(clearNotice, 6500); return () => clearTimeout(timer); }, [notice, clearNotice]);
  useEffect(() => { const closeMenu = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false); }; window.addEventListener('keydown', closeMenu); return () => window.removeEventListener('keydown', closeMenu); }, []);
  if (route === 'shop' || route.startsWith('shop/')) return <><AsyncView view={page === 'product' ? 'product' : page === 'checkout' || page === 'cart' ? 'checkout' : page === 'home' || route === 'shop' ? 'home' : page === 'sign-in' || page === 'register' ? 'auth' : 'catalog'} fullPage resetKey="storefront"><Shop route={route} /></AsyncView><div className="shop-feedback">{persistenceError && <div className="storage-warning" role="alert">{persistenceError}</div>}{notice && <div className={`toast ${notice.error ? 'toast-error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.error ? <CircleHelp size={20} /> : <Check size={20} />}<span>{notice.message}</span>{notice.message === 'Added to your cart.' && <button onClick={openCart}>View cart</button>}<button aria-label="Dismiss message" onClick={clearNotice}><X size={16} /></button></div>}</div></>;
  if (!session) return null;
  if (isLogin) return null;
  const pending = db.orders.filter(o => o.status === 'Pending').length + db.purchases.filter(p => p.status === 'Pending Approval').length;
  return <div className="admin-shell">
    <a href="#main" className="skip-link" onClick={e => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
    <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`}>
      <a className="sidebar-brand" href="#admin/dashboard"><span className="brand-mark">SC</span><span><strong>SZKC</strong><small>Appliance Shop</small></span></a>
      <div className="nav-label">MAIN MENU</div>
      <nav aria-label="Main navigation">{navigation.filter(item => item.page !== 'accounts' || session.manageAccounts).map(({ page: target, label, icon: Icon, child, expand }) => {
        if (target === 'activity' && session.role !== 'manager') return null;
        if ((target === 'customers' && !salesExpanded) || (target === 'suppliers' && !purchaseExpanded)) return null;
        return <div className={`nav-row ${child ? 'nav-child' : ''}`} key={target}>
          <a href={`#admin/${target}`} className={`nav-item ${page === target ? 'active' : ''}`} aria-current={page === target ? 'page' : undefined}><Icon size={17} strokeWidth={1.6} /><span>{label}</span></a>
          {expand && <button className={`nav-expand ${page === target ? 'active' : ''}`} aria-label={`Toggle ${label} submenu`} aria-expanded={target === 'orders' ? salesExpanded : purchaseExpanded} onClick={() => target === 'orders' ? setSalesExpanded(!salesExpanded) : setPurchaseExpanded(!purchaseExpanded)}><ChevronDown size={14} /></button>}
        </div>;
      })}</nav>
      <div className="sidebar-bottom"><button className="sidebar-account" onClick={() => setConnection(true)} aria-label="Open appliance branch details"><span className="account-icon"><UserRound size={17} /></span><span><strong>{session.name}</strong><small>{session.role}</small></span></button><button className="admin-sign-out" onClick={() => { setMenu(false); setConnection(false); setNotifications(false); signOutAdmin(); }}><LogOut size={15} />Sign out</button></div>
    </aside>
    {menu && <button className="sidebar-overlay" onClick={() => setMenu(false)} aria-label="Close navigation" />}
    <div className="admin-body"><header className="admin-header">
      <button className="icon-button mobile-only" aria-label="Open navigation" onClick={() => setMenu(!menu)}><Menu size={21} /></button>
      <div className="header-title"><a href="#admin/dashboard">SZKC</a><h1>{title}</h1></div>
      {page === 'dashboard' && <div className="quick-actions"><a href="#admin/orders?new=1" className="button primary"><ShoppingCart size={15} />New sale</a><a href="#admin/products?new=1" className="button secondary"><Package size={15} />Add product</a><a href="#admin/purchasing?new=1" className="button secondary"><Truck size={15} />Create purchase order</a></div>}
      <div className="header-right"><a className="button secondary small-button" href="#shop">Storefront</a><button className="icon-button notification-button" aria-label={`${pending} items need attention`} onClick={() => setNotifications(true)}><Bell size={17} />{pending > 0 && <i>{pending}</i>}</button><button className="header-user" onClick={() => setConnection(true)}>Shop Admin</button></div>
    </header><main id="main" tabIndex={-1} className="admin-main" key={page}><AsyncView view={page === 'dashboard' ? 'dashboard' : 'records'} resetKey={page} focusId="main">{page === 'dashboard' ? <Dashboard /> : page === 'reports' ? <Reports /> : page === 'activity' ? <Activity /> : page === 'accounts' ? (session.manageAccounts ? <Accounts /> : <div className="empty" role="alert">Account management requires the main admin.</div>) : navigation.some(n => n.page === page) ? <Operations page={page} route={route} /> : <div className="empty"><h2>Page not found</h2><a href="#admin/dashboard">Return to dashboard</a></div>}</AsyncView><footer className="app-footer"><span>SZKC Appliance Shop · Appliance branch</span><button onClick={() => setConnection(true)}><span className="demo-dot" />Branch details</button></footer></main></div>
    {persistenceError && <div className="storage-warning" role="alert">{persistenceError}</div>}
    {notice && <div className={`toast ${notice.error ? 'toast-error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.error ? <CircleHelp size={20} /> : <Check size={20} />}<span>{notice.message}</span><button aria-label="Dismiss message" onClick={clearNotice}><X size={16} /></button></div>}
    {connection && <Modal title="Appliance branch workspace" close={() => setConnection(false)}><div className="connection-card"><Database size={27} /><div><strong>SZKC-APPLIANCE</strong><p>Your appliance branch workspace.</p></div></div><p className="muted">Signed in as {session.name} ({session.role}). Records are saved through the store server. Central integration is awaiting an agreed interface.</p><div className="detail-grid"><div><small>History</small><strong>Nov 2023–Oct 2026</strong></div><div><small>Business date</small><strong>November 17, 2026</strong></div><div><small>Transactions</small><strong>{db.orders.length.toLocaleString()} sales orders</strong></div><div><small>Central connection</small><strong>Awaiting shared database or API</strong></div></div>{session.role === 'manager' && <><a className="button primary" href="/api/branch-export" download>Export appliance branch JSON</a><button className="button secondary" onClick={() => {
      try {
        const legacy = localStorage.getItem(DATABASE_KEY);
        if (legacy) download('szkc-legacy-browser-records.json', legacy, 'application/json');
        else toast('This browser has no earlier saved records.');
      } catch { toast('The earlier browser storage is unavailable.', true); }
    }}>Export earlier browser records</button></>}</Modal>}
    {notifications && <Modal title="What needs your attention?" close={() => setNotifications(false)}><div className="notification-list">{[{ href: 'orders', icon: ShoppingCart, title: `${db.orders.filter(o => o.status === 'Pending').length} orders awaiting payment`, text: 'Review pending customer orders.' }, { href: 'purchasing', icon: Truck, title: `${db.purchases.filter(p => p.status === 'Pending Approval').length} purchase approvals`, text: 'Review your next stock replenishment.' }, { href: 'returns', icon: RotateCcw, title: `${db.claims.filter(c => c.status === 'Open').length} open service requests`, text: 'Help customers with their appliances.' }].map(n => <a key={n.href} href={`#admin/${n.href}`} onClick={() => setNotifications(false)}><n.icon size={22} /><div><strong>{n.title}</strong><p>{n.text}</p></div></a>)}</div></Modal>}
  </div>;
}
