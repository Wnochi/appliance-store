import { useEffect, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, ChevronRight, ClipboardList, Eye, EyeOff, HeartHandshake, LoaderCircle, LogOut, Package, RotateCcw, ShieldCheck, ShoppingBag, Truck, UserRound } from 'lucide-react';
import { safeAdminReturn } from '../admin/admin-auth';
import { useStore } from '../../app/store';
import { useCustomer } from '../../app/customer-store';
import { customerOrders, formatMobilePhone, isMobilePhone, mobilePhoneError, safeCustomerReturn } from '../../shared/domain/customer-domain';
import { displayDate, money, orderTotal, returnIssue } from '../../shared/domain/domain';
import { DEMO_DATE, type Claim, type Order } from '../../shared/domain/types';
import { Badge, Empty, Modal } from '../../shared/ui/ui';
import { ProductImage, ShopBrand } from './Shop';
import { OrderPrint } from './OrderPrint';

export function CustomerAuth({ registering, returnTo }: { registering: boolean; returnTo: string | null }) {
  const { customerAuth, signIn, toast } = useStore();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '', confirm: '' });
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setForm({ ...form, [key]: event.target.value }); setError(''); } });
  const finish = async () => {
    if (busy) return;
    if (registering && form.password !== form.confirm) { setError("Your passwords don't match yet."); return; }
    setBusy(true);
    setError('');
    try {
      if (registering) {
        await customerAuth('register', { email: form.email, password: form.password, firstName: form.firstName, lastName: form.lastName });
      } else if (await signIn(form.email, form.password) === 'staff') {
        window.location.hash = safeAdminReturn(returnTo);
        return;
      }
      toast(registering ? 'Your account was created.' : 'Welcome back.');
      window.location.hash = safeCustomerReturn(returnTo);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return <div className="shop-auth-wrap shop-container"><a className="shop-simple-link" href={returnTo === 'checkout' ? '#shop/cart' : '#shop'}>← {returnTo === 'checkout' ? 'Back to your cart' : 'Back to the store'}</a><div className="shop-auth"><section className="shop-auth-story"><ShopBrand /><div><h1>A little more<br /> comfort starts<br /><em>right here.</em></h1><p>Keep your favorites close, your orders in view, and appliance support within easy reach.</p></div><div className="shop-auth-promises"><span><ShoppingBag size={18} />A simpler way to shop</span><span><Truck size={18} />Your orders, easy to follow</span><span><HeartHandshake size={18} />Help after you bring it home</span></div><small>SZKC APPLIANCE SHOP · CUSTOMER ACCOUNT</small></section><section className="shop-auth-form"><h2>{registering ? 'Your everyday, connected.' : 'Welcome back.'}</h2><p>{registering ? 'Create an account to track your orders and request support.' : returnTo === 'checkout' ? 'Sign in to continue checkout. Your cart is right where you left it.' : 'Sign in to find your orders and a little peace of mind.'}</p><div className="shop-auth-tabs"><a href={`#shop/sign-in${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`} aria-current={!registering ? 'page' : undefined}>Sign in</a><a href={`#shop/register${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`} aria-current={registering ? 'page' : undefined}>Create account</a></div><form onSubmit={event => { event.preventDefault(); void finish(); }}>
      {registering && <div className="shop-two-fields"><label>First name<input required autoComplete="given-name" placeholder="Alex" {...field('firstName')} /></label><label>Last name<input required autoComplete="family-name" placeholder="Rivera" {...field('lastName')} /></label></div>}<label>Email address<input type="email" required autoComplete="email" placeholder="you@example.com" {...field('email')} /></label><div className="shop-password-field"><span className="shop-field-label"><label htmlFor="customer-password">Password</label>{!registering && <button type="button" onClick={() => setInfo(true)}>Forgot password?</button>}</span><span className="shop-password-input"><input id="customer-password" required minLength={8} type={visible ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'} placeholder={registering ? 'At least 8 characters' : 'Enter your password'} {...field('password')} /><button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></span></div>{registering && <label>Confirm password<input id="customer-confirm-password" required minLength={8} type={visible ? 'text' : 'password'} autoComplete="new-password" placeholder="One more time" {...field('confirm')} /></label>}{error && <p className="shop-form-error" role="alert">{error}</p>}<button className="shop-button" type="submit" disabled={busy}>{registering ? 'Create account' : 'Sign in'}<ArrowRight size={17} /></button></form><p className="shop-auth-disclosure"><ShieldCheck size={15} /><span>Your password protects access to your account.</span></p></section></div>{info && <Modal title="About account access" close={() => setInfo(false)}><p>Contact the branch team for help accessing your account. Password reset by email is currently unavailable.</p><p className="form-hint">Keep your password private. Staff will never ask you to share it.</p><div className="modal-actions"><button className="shop-button" onClick={() => setInfo(false)}>Got it<Check size={15} /></button></div></Modal>}</div>;
}

export function CustomerGate({ next = 'orders' }: { next?: string }) { return <div className="shop-container shop-gate"><span className="shop-gate-icon"><UserRound size={35} strokeWidth={1.3} /></span><h1>{next === 'checkout' ? 'Sign in to check out' : 'A little space of your own.'}</h1><p>{next === 'checkout' ? 'Sign in or create an account. Your cart will be ready when you return.' : 'Sign in to see your orders, manage your details, and find support for your appliances.'}</p><a className="shop-button" href={`#shop/sign-in?returnTo=${next}`}>Sign in to continue<ArrowRight size={16} /></a>{next === 'checkout' && <a className="shop-simple-link" href="#shop/register?returnTo=checkout">Create an account</a>}<a className="shop-simple-link" href="#shop/catalog">Keep exploring appliances</a></div>; }

export function CustomerAccount({ page, orderId }: { page: string; orderId: string | null }) {
  const { db, mutate, toast } = useStore(); const { session, signOut } = useCustomer();
  const [selectedId, setSelectedId] = useState(orderId); const [request, setRequest] = useState<{ orderId: string; productId: string } | null>(null);
  useEffect(() => setSelectedId(orderId), [orderId]);
  const [status, setStatus] = useState('All orders');
  const customer = db.customers.find(c => c.id === session?.customerId);
  if (!session || !customer) return <CustomerGate next={page} />;
  const orders = customerOrders(db, session); const ownIds = new Set(orders.map(o => o.id)); const claims = db.claims.filter(c => ownIds.has(c.orderId)).sort((a, b) => b.date.localeCompare(a.date));
  const filtered = orders.filter(o => status === 'All orders' || o.status === status);
  const selected = orders.find(o => o.id === selectedId);
  return <div className="shop-container shop-account-page"><div className="shop-page-heading"><h1>Hello, {customer.name.split(' ')[0]}<em>.</em></h1><p>{customer.isGuest ? "Guest checkout · order access is saved in this tab session only." : "Manage your orders, details, and support requests."}</p></div><div className="shop-account-layout"><aside className="shop-account-nav"><div className="shop-account-avatar">{customer.name.split(' ').map(n => n[0]).join('').slice(0, 2)}</div><strong>{customer.name}</strong><small>{customer.email}</small><nav aria-label="Customer account"><a href="#shop/orders" aria-current={page === 'orders' ? 'page' : undefined}><ShoppingBag size={18} />My orders<span>{orders.length}</span></a><a href="#shop/account" aria-current={page === 'account' ? 'page' : undefined}><UserRound size={18} />My details</a><a href="#shop/service" aria-current={page === 'service' ? 'page' : undefined}><HeartHandshake size={18} />Service requests<span>{claims.filter(c => !['Resolved', 'Rejected'].includes(c.status)).length}</span></a><button onClick={signOut}><LogOut size={18} />Sign out</button></nav><p>Your account.<br />Orders and support in one place.</p></aside><section className="shop-account-content">
      {page === 'account' ? <ProfileForm customerId={customer.id} /> : page === 'orders' ? <><div className="shop-account-heading"><div><h2>My orders</h2><p>From your first pick to your front door.</p></div><select aria-label="Filter my orders" value={status} onChange={e => setStatus(e.target.value)}>{['All orders', 'Pending', 'Processing', 'Completed', 'Cancelled'].map(s => <option key={s}>{s}</option>)}</select></div>{filtered.length ? <div className="shop-order-list">{filtered.map(o => <article className="shop-order-card" key={o.id}><header><div><strong>{o.id}</strong><small>Placed {displayDate(o.date)}</small></div><Badge>{o.status}</Badge></header><div className="shop-order-products">{o.items.map(i => { const p = db.products.find(p => p.id === i.productId); return <div key={i.productId}>{p && <ProductImage product={p} caption={false} />}<div><strong>{p?.name || 'Purchased appliance'}</strong><small>Qty {i.quantity} · {money(i.price)}</small></div></div>; })}</div><footer><span>Order total<strong>{money(orderTotal(o))}</strong></span><div><span className="shop-payment-summary">Payment <Badge>{o.payment}</Badge></span><button className="shop-button shop-button-outline" onClick={() => setSelectedId(o.id)}>View order<ChevronRight size={15} /></button></div></footer></article>)}</div> : <Empty title={orders.length ? 'No orders match this filter' : 'Your first good find is waiting'} detail={orders.length ? 'Try another order status.' : 'Your purchases will appear here once you place an order.'} action={<a className="shop-button" href="#shop/catalog">Explore appliances<ArrowRight size={16} /></a>} />}</> : <><div className="shop-account-heading"><div><h2>Service requests</h2><p>A little help when your appliance needs it.</p></div></div><div className="shop-service-intro"><ShieldCheck size={22} /><p>To request a return or warranty assessment, open a completed purchase in <a href="#shop/orders">My orders</a> and choose Request support. Seven-day returns and the item’s listed warranty coverage.</p></div>{claims.length ? claims.map(c => <article className="shop-claim-card" key={c.id}><div><h3>{db.products.find(p => p.id === c.productId)?.name}</h3><small>{c.id} · {c.orderId}</small></div><Badge>{c.status}</Badge><p>{c.reason}</p>{c.resolution && <div className="shop-claim-resolution"><CheckCircle2 size={16} />{c.resolution}</div>}</article>) : <Empty title="Everything feeling like home?" detail="You don’t have any service requests yet. If something needs attention, start from the purchased appliance in My orders." action={<a className="shop-button shop-button-outline" href="#shop/orders">View my orders<ArrowRight size={15} /></a>} />}</>}</section></div>
    {selected && <CustomerOrderModal order={selected} close={() => setSelectedId(null)} request={(productId) => { setSelectedId(null); setRequest({ orderId: selected.id, productId }); }} />}
    {request && <ServiceRequestForm orderId={request.orderId} productId={request.productId} close={() => setRequest(null)} />}
  </div>;
}

function ProfileForm({ customerId }: { customerId: string }) {
  const { db, mutate } = useStore();
  const customer = db.customers.find(c => c.id === customerId)!;
  const [form, setForm] = useState(() => ({
    name: customer.name,
    email: customer.email,
    phone: isMobilePhone(customer.phone) ? formatMobilePhone(customer.phone) : '',
    address: customer.address,
  }));
  const [saving, setSaving] = useState(false);
  const [phoneError, setPhoneError] = useState('');

  return <div className="shop-profile-panel"><div className="shop-account-heading"><div><h2>My details</h2><p>Keep the little things up to date.</p></div><UserRound size={22} /></div><form onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      if (form.phone && !isMobilePhone(form.phone)) {
        setPhoneError(mobilePhoneError);
        return;
      }
      setSaving(true);
      try {
        await mutate({ type: 'customerSave', customer: form }, 'Your details are saved. Earlier orders keep their original address.', 'customer');
      } finally {
        setSaving(false);
      }
    }}><div className="shop-two-fields"><label>Full name<input required autoComplete="name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label><label>Email address<input required type="email" autoComplete="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label></div><label>
      Contact number
      <input type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="0917 555 1000"
        value={form.phone} aria-invalid={!!phoneError} aria-describedby={phoneError ? 'profile-phone-error' : undefined}
        onChange={event => {
          setForm({ ...form, phone: formatMobilePhone(event.target.value) });
          setPhoneError('');
        }} />
    </label>
    {phoneError && <p className="shop-form-error" id="profile-phone-error" role="alert">{phoneError}</p>}
    <label>Saved delivery address<textarea rows={3} autoComplete="street-address" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="House / unit, street, barangay, city" /></label><p className="shop-microcopy">Your saved address won’t change earlier orders.</p><button className="shop-button" type="submit" disabled={saving} aria-busy={saving}>
      {saving ? <>Saving details…<LoaderCircle className="order-action-spinner" size={16} aria-hidden="true" /></> : <>Save my details<Check size={16} /></>}
    </button>
    <span className="visually-hidden" role="status">{saving ? 'Saving details…' : ''}</span></form></div>;
}

function CustomerOrderModal({ order, close, request }: { order: Order; close: () => void; request: (productId: string) => void }) {
  const { db, mutate } = useStore(); const { session } = useCustomer();
  const [cancelling, setCancelling] = useState(false);

  const cancelOrder = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await mutate({ type: 'orderChange', id: order.id, action: 'cancel' }, 'Order cancelled. Your stock reservation has been released.');
    } finally {
      setCancelling(false);
    }
  };

  const current = order.status === 'Cancelled' ? -1 : order.fulfillment === 'Fulfilled' ? 3 : order.fulfillment === 'Ready for Pickup' || order.fulfillment === 'Out for Delivery' ? 2 : order.status === 'Processing' ? 1 : 0;
  return <Modal title={order.id} close={close} wide><div className="detail-badges"><Badge>{order.status}</Badge><Badge>{order.payment}</Badge></div>{order.status !== 'Cancelled' && <ol className="shop-timeline">{['Order placed', 'Preparing', order.delivery === 'Pickup' ? 'Ready for pickup' : 'Out for delivery', order.delivery === 'Pickup' ? 'Collected' : 'Delivered'].map((label, i) => <li key={label} className={i <= current ? 'done' : ''}><span>{i < current ? <Check size={14} /> : i + 1}</span><strong>{label}</strong></li>)}</ol>}<div className="detail-grid"><div><small>Placed</small><strong>{displayDate(order.date)}</strong></div><div><small>Payment</small><strong>{order.method} · {order.payment}</strong></div><div><small>Fulfillment</small><strong>{order.delivery}</strong><span>{order.delivery === 'Delivery' ? order.address : order.fulfillment === 'Fulfilled' ? 'Collected at the appliance branch' : 'Appliance branch · await ready-for-pickup status'}</span>{order.delivery === 'Delivery' && <span>Delivery fee: {money(order.deliveryFee ?? 0)}</span>}</div><div><small>Contact</small><strong>{order.contact}</strong></div></div><div className="shop-modal-items">{order.items.map(i => { const p = db.products.find(p => p.id === i.productId)!; return <div key={i.productId}><ProductImage product={p} caption={false} /><div><strong>{p.name}</strong><small>Qty {i.quantity} · {money(i.price)} each</small></div><strong>{money(i.price * i.quantity)}</strong>{order.status === 'Completed' && <button className="shop-simple-link" onClick={() => request(i.productId)}>Request support<ArrowRight size={13} /></button>}</div>; })}</div><div className="order-total"><span>Order total</span><strong>{money(orderTotal(order))}</strong></div>{order.payment === 'Failed' && <p className="shop-form-error">Payment was not confirmed. Contact the branch team for help or cancel the unpaid order here.</p>}<div className="modal-actions"><OrderPrint order={order} />{['Pending', 'Processing'].includes(order.status) && order.payment !== 'Paid' && <button className="shop-button shop-button-outline" type="button" onClick={cancelOrder} disabled={cancelling} aria-busy={cancelling}>
      {cancelling ? <>Cancelling order…<LoaderCircle className="order-action-spinner" size={16} aria-hidden="true" /></> : 'Cancel unpaid order'}
    </button>}<span className="visually-hidden" role="status">{cancelling ? 'Cancelling order…' : ''}</span></div><p className="shop-microcopy">Follow payment and fulfillment updates here.</p></Modal>;
}

function ServiceRequestForm({ orderId, productId, close }: { orderId: string; productId: string; close: () => void }) {
  const { db, mutate } = useStore(); const { session } = useCustomer(); const [type, setType] = useState<Claim['type']>('Warranty'); const [reason, setReason] = useState('');
  const order = db.orders.find(o => o.id === orderId)!;
  return <Modal title="A little help for your appliance" close={close}><p className="muted">{db.products.find(p => p.id === productId)?.name}<br />Original purchase: {orderId}</p><form className="shop-service-form" onSubmit={async e => { e.preventDefault(); const okay = await mutate({ type: 'claimCreate', orderId, productId, claimType: type, reason }, 'Your service request has been submitted for assessment.'); if (okay) { close(); window.location.hash = 'shop/service'; } }}><label>How can we help?<select value={type} onChange={e => setType(e.target.value as Claim['type'])}><option>Warranty</option><option disabled={!!returnIssue(order)}>Return</option></select></label>{returnIssue(order) && <p className="shop-microcopy">{returnIssue(order)}</p>}<label>Tell us what happened<textarea rows={4} required minLength={10} value={reason} onChange={e => setReason(e.target.value)} placeholder="Describe the concern with your appliance…" /></label><p className="shop-microcopy">One unit per request. Returns are within seven days of purchase; warranty eligibility follows the product’s listed coverage. An assessment does not automatically approve a refund.</p><button className="shop-button" type="submit">Submit request<ArrowRight size={16} /></button></form></Modal>;
}
