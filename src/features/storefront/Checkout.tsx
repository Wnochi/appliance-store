import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, CircleAlert, CreditCard, LoaderCircle, MapPin, PackageCheck, ShieldCheck, ShoppingBag, Trash2, Truck, UserRound, Wallet } from 'lucide-react';
import { useStore } from '../../app/store';
import { useCustomer } from '../../app/customer-store';
import type { Customer } from '../../shared/domain/types';
import { checkoutIssues, customerOrders, formatMobilePhone, isMobilePhone, mobilePhoneError } from '../../shared/domain/customer-domain';
import { available, deliveryFeeFor, deliveryFeeIncrement, deliveryFeePercent, displayDate, maximumDeliveryFee, money, orderTotal } from '../../shared/domain/domain';
import { Badge, Empty, Modal } from '../../shared/ui/ui';
import { Breadcrumb, ProductImage, Quantity } from './Shop';
import { CustomerGate } from './CustomerAccount';
import { OrderPrint } from './OrderPrint';

export function CartPage() { return <CartContents />; }
export function CartDrawer({ close }: { close: () => void }) { return <Modal title="Your cart" drawer close={close}><CartContents drawer close={close} /></Modal>; }
function CartContents({ drawer = false, close }: { drawer?: boolean; close?: () => void }) {
  const { db } = useStore(); const { cart, setQuantity } = useCustomer();
  const subtotal = cart.reduce((n, i) => n + (db.products.find(p => p.id === i.productId)?.price || 0) * i.quantity, 0);
  const issues = checkoutIssues(db, cart);
  return <div className={drawer ? "shop-drawer-content" : "shop-container shop-cart-page"} onClick={e => { if (!e.defaultPrevented && (e.target as HTMLElement).closest('a[href]')) close?.(); }}>{!drawer && <Breadcrumb current="Your cart" />}<div className="shop-page-heading">{!drawer && <h1>Your cart</h1>}<p>{cart.length ? `${cart.reduce((n, i) => n + i.quantity, 0)} appliance${cart.reduce((n, i) => n + i.quantity, 0) === 1 ? '' : 's'} in your cart.` : 'Add an appliance to get started.'}</p></div>{!cart.length ? <Empty title="Your cart is empty" detail="Browse appliances to find what you need." action={<a className="shop-button" href="#shop/catalog">Explore appliances<ArrowRight size={16} /></a>} /> : <div className="shop-cart-layout"><section className="shop-cart-items" aria-label="Cart items">{issues.length > 0 && <div className="shop-form-error" role="alert"><strong>Check your cart</strong>{issues.map(v => <p key={v}>{v}</p>)}</div>}{cart.map(item => { const p = db.products.find(p => p.id === item.productId); return <article className="shop-cart-item" key={item.productId}>{p ? <a href={`#shop/product/${p.id}`}><ProductImage product={p} caption={false} /></a> : <div className="shop-cart-unavailable"><CircleAlert size={24} /></div>}<div className="shop-cart-item-info"><span className="shop-product-brand">{p?.brand || 'Unavailable appliance'}</span><a href={p ? `#shop/product/${p.id}` : '#shop/catalog'}><h2>{p?.name || 'This appliance is no longer available'}</h2></a><p>{p?.capacity} {p ? `· ${p.model}` : ''}</p><span className={`shop-availability ${!p?.active || available(db, item.productId) < item.quantity ? 'unavailable' : ''}`}><i />{!p?.active ? 'Currently unavailable' : `${Math.max(0, available(db, p.id))} available`}</span><div className="shop-cart-item-controls"><Quantity value={item.quantity} max={p ? Math.max(item.quantity, available(db, p.id)) : item.quantity} change={n => setQuantity(item.productId, n)} /><button className="shop-remove-button" onClick={() => setQuantity(item.productId, 0)} aria-label={`Remove ${p?.name || 'unavailable appliance'}`}><Trash2 size={14} />Remove</button></div></div><div className="shop-cart-item-price"><strong>{money((p?.price || 0) * item.quantity)}</strong><small>{money(p?.price || 0)} each</small></div></article>; })}{drawer ? <button className="shop-simple-link" onClick={close}><ArrowLeft size={15} />Continue shopping</button> : <a href="#shop/catalog" className="shop-simple-link"><ArrowLeft size={15} />Continue shopping</a>}</section><aside className="shop-order-summary"><h2>Order summary</h2><div><span>Subtotal</span><strong>{money(subtotal)}</strong></div><p>Pickup is free. Delivery costs {deliveryFeePercent}% of your subtotal, rounded to the nearest {money(deliveryFeeIncrement)} with a {money(maximumDeliveryFee)} cap.</p><a className={`shop-button ${issues.length ? 'disabled-link' : ''}`} aria-disabled={issues.length > 0} href={issues.length ? '#shop/cart' : '#shop/checkout'} onClick={e => { if (issues.length) e.preventDefault(); }}>Continue to checkout<ArrowRight size={16} /></a><span className="shop-microcopy"><ShieldCheck size={13} />Payment confirmed by the branch team</span></aside></div>}{!drawer && !!cart.length && <div className="shop-sticky-purchase"><div><small>Subtotal</small><strong>{money(subtotal)}</strong></div><a className={`shop-button ${issues.length ? 'disabled-link' : ''}`} aria-disabled={issues.length > 0} href={issues.length ? '#shop/cart' : '#shop/checkout'} onClick={e => { if (issues.length) e.preventDefault(); }}>Checkout<ArrowRight size={16} /></a></div>}</div>;
}

export function Checkout() {
  const { db } = useStore();
  const { session } = useCustomer();
  const customer = db.customers.find(c => c.id === session?.customerId && !c.isGuest);
  if (!customer) return <CustomerGate next="checkout" />;
  return <CheckoutForm key={customer.id} customer={customer} />;
}

function PaymentDetails({ method }: { method: string }) {
  if (method === 'Cash') return null;
  return (
    <fieldset className="shop-payment-details">
      <legend>{method === 'Credit Card' ? 'Card details' : 'Wallet details'}</legend>
      {method === 'Credit Card' ? (
        <>
          <label>
            Card number
            <input required inputMode="numeric" pattern="[0-9]{16}|[0-9]{4}( [0-9]{4}){3}"
              maxLength={19} placeholder="0000 0000 0000 0000" title="Enter a 16-digit card number." />
          </label>
          <div className="shop-two-fields">
            <label>
              Expiration date
              <input required pattern="(0[1-9]|1[0-2])/[0-9]{2}"
                maxLength={5} placeholder="MM/YY" title="Enter an expiration date in MM/YY format." />
            </label>
            <label>
              Security code (CVV)
              <input required inputMode="numeric" pattern="[0-9]{3,4}"
                maxLength={4} placeholder="•••" title="Enter a 3- or 4-digit security code." />
            </label>
          </div>
        </>
      ) : (
        <label>
          Mobile number
          <input required type="tel" inputMode="numeric" pattern="09[0-9]{2} [0-9]{3} [0-9]{4}"
            onChange={event => { event.currentTarget.value = formatMobilePhone(event.currentTarget.value); }}
            placeholder="09XX XXX XXXX" title={mobilePhoneError} />
        </label>
      )}
      <p className="shop-microcopy">Use test payment details only.</p>
    </fieldset>
  );
}

function CheckoutForm({ customer }: { customer: Customer }) {
  const { db, mutate } = useStore();
  const { cart, clearCart } = useCustomer();
  const [step, setStep] = useState(0); const [delivery, setDelivery] = useState<'Pickup' | 'Delivery'>('Pickup'); const [phone, setPhone] = useState(() => {
    const saved = customer.phone || '';
    return isMobilePhone(saved) ? formatMobilePhone(saved) : '';
  }); const [address, setAddress] = useState(customer.address || ''); const [method, setMethod] = useState('Cash'); const [error, setError] = useState('');
  const submitting = useRef(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (step !== 2) return;
    reviewHeading.current?.focus({ preventScroll: true });
    reviewHeading.current?.scrollIntoView({ block: 'start' });
  }, [step]);
  if (!cart.length) return <div className="shop-container"><Empty title="Your cart needs a good find first" detail="Add an appliance before heading to checkout." action={<a className="shop-button" href="#shop/catalog">Shop appliances<ArrowRight size={16} /></a>} /></div>;
  const subtotal = cart.reduce((n, i) => n + (db.products.find(p => p.id === i.productId)?.price || 0) * i.quantity, 0);
  const issues = checkoutIssues(db, cart);
  const deliveryFee = deliveryFeeFor(subtotal, delivery);
  const validate = () => { if (!isMobilePhone(phone)) { setError(mobilePhoneError); return false; } if (delivery === 'Delivery' && address.trim().length < 10) { setError('Add a complete delivery address.'); return false; } setError(''); return true; };
  const details = { method, delivery, address, phone };

  const place = async () => {
    if (submitting.current || !validate() || issues.length) return;
    submitting.current = true;
    setPlacingOrder(true);
    try {
      const result = await mutate({
        type: 'checkout', cart, details,
      }, 'Your order has been placed. Payment is awaiting confirmation.', 'customer');
      if (result?.orderId) {
        window.location.hash = `shop/confirmation/${result.orderId}`;
        clearCart();
      }
    } finally {
      submitting.current = false;
      setPlacingOrder(false);
    }
  };
  const summaryTotals = (
    <>
      <div><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
      <div>
        <span>{delivery === 'Pickup' ? 'Store pickup' : 'Delivery fee (' + deliveryFeePercent + '%)'}</span>
        <span>{delivery === 'Pickup' ? 'Free' : money(deliveryFee)}</span>
      </div>
      <div className="shop-summary-total"><span>Total</span><strong>{money(subtotal + deliveryFee)}</strong></div>
    </>
  );

  return <div className="shop-container shop-checkout-page"><a className="shop-simple-link" href="#shop/cart"><ArrowLeft size={15} />Back to your cart</a><div className="shop-page-heading"><h1>Checkout</h1><p>Enter your details and review your order.</p></div><ol className="shop-checkout-steps">{['Details & fulfillment', 'Payment', 'Review your order'].map((s, i) => <li key={s} className={i === step ? 'current' : i < step ? 'complete' : ''}><span>{i < step ? <Check size={15} /> : i + 1}</span><strong>{s}</strong></li>)}</ol><div className="shop-cart-layout"><section className="shop-checkout-panel">{step === 0 ? <><h2>Pickup or delivery</h2><p>Choose what works for you.</p><div className="shop-fulfillment-options">{[{ value: 'Pickup', icon: MapPin, title: 'I’ll pick it up', detail: 'We’ll confirm when your order is ready.' }, { value: 'Delivery', icon: Truck, title: 'Bring it to my door', detail: 'Delivery fee: ' + money(deliveryFeeFor(subtotal, 'Delivery')) }].map(v => <label className={`shop-choice ${delivery === v.value ? 'selected' : ''}`} key={v.value}><input type="radio" name="delivery" value={v.value} checked={delivery === v.value} onChange={() => setDelivery(v.value as 'Pickup' | 'Delivery')} /><v.icon size={23} /><strong>{v.title}</strong><span>{v.detail}</span></label>)}</div><form id="checkout-details" onSubmit={e => { e.preventDefault(); if (validate()) setStep(1); }}><div className="shop-two-fields"><label>Full name<input required autoComplete="name" value={customer.name} readOnly /></label><label>Email address<input required type="email" autoComplete="email" value={customer.email} readOnly /></label></div><label>Contact number<input type="tel" inputMode="numeric" required autoComplete="tel-national" value={phone} onChange={e => setPhone(formatMobilePhone(e.target.value))} placeholder="0917 555 1000" /></label>{delivery === 'Delivery' ? <label>Delivery address<textarea required minLength={10} rows={3} autoComplete="street-address" value={address} onChange={e => setAddress(e.target.value)} placeholder="House / unit, street, barangay, city" /></label> : <div className="shop-checkout-note"><MapPin size={20} /><div><strong>Collect at the SZKC appliance branch</strong><p>Wait for your order to be marked Ready for Pickup before collecting.</p></div></div>}<p className="shop-microcopy">Check your contact details. Installation is not included.</p>{error && <p className="shop-form-error" role="alert">{error}</p>}<button type="submit" className="shop-button">Continue to payment<ArrowRight size={16} /></button></form></> : step === 1 ? <><h2>Payment method</h2><p>Payment remains pending until the branch team confirms it.</p>
    <form autoComplete="off" onSubmit={event => { event.preventDefault(); setStep(2); }}>
      <div className="shop-payment-options">{[{ value: 'Cash', icon: Wallet, title: 'Cash', detail: delivery === 'Pickup' ? 'Pay when collecting · payment stays pending.' : 'Cash on delivery · payment stays pending.' }, { value: 'GCash / Maya', icon: Wallet, title: 'GCash / Maya', detail: 'Arrange payment with the branch team.' }, { value: 'Credit Card', icon: CreditCard, title: 'Credit card', detail: 'Arrange payment with the branch team.' }].map(v => <label className={`shop-choice ${method === v.value ? 'selected' : ''}`} key={v.value}><input type="radio" name="payment-method" checked={method === v.value} onChange={() => setMethod(v.value)} /><v.icon size={22} /><strong>{v.title}</strong><span>{v.detail}</span></label>)}</div>
      {import.meta.env.MODE === 'test' && <PaymentDetails key={method} method={method} />}
      <div className="shop-checkout-actions">
        <button type="button" className="shop-simple-link" onClick={() => setStep(0)}><ArrowLeft size={15} />Back</button>
        <button type="submit" className="shop-button">Review my order<ArrowRight size={16} /></button>
      </div>
    </form></> : <>
      <h2 ref={reviewHeading} tabIndex={-1}>Review your order</h2>
      <p>Check your contact details, payment method, and items.</p>
      <dl className="shop-review-details">
        <div>
          <dt><UserRound size={18} aria-hidden="true" />Contact</dt>
          <dd><strong>{customer.name}</strong><span>{phone}</span></dd>
        </div>
        <div>
          <dt>
            {delivery === 'Pickup' ? <MapPin size={18} aria-hidden="true" /> : <Truck size={18} aria-hidden="true" />}
            {delivery === 'Pickup' ? 'Store pickup' : 'Delivery'}
          </dt>
          <dd>
            <strong>{delivery === 'Pickup' ? 'SZKC appliance branch' : address}</strong>
            <span>{delivery === 'Pickup' ? 'We’ll confirm when your order is ready.' : 'We’ll confirm your delivery timing.'} Installation is not included.</span>
          </dd>
        </div>
        <div>
          <dt><Wallet size={18} aria-hidden="true" />Payment</dt>
          <dd><strong>{method}</strong><span>Awaiting branch confirmation</span></dd>
        </div>
      </dl>

      <section className="shop-review-products" aria-labelledby="shop-review-items-title">
        <h3 id="shop-review-items-title">Order items</h3>
        <ul className="shop-review-items">
          {cart.map(item => {
            const product = db.products.find(p => p.id === item.productId);
            return (
              <li key={item.productId}>
                {product ? <ProductImage product={product} caption={false} /> :
                  <div className="shop-product-image"><CircleAlert size={22} aria-hidden="true" /></div>}
                <div className="shop-review-item-name">
                  <strong>{product?.name ?? 'Unavailable appliance'}</strong>
                  <span>Qty {item.quantity}{product && <> · {money(product.price)} each</>}</span>
                </div>
                {product && <strong className="shop-review-item-price">{money(product.price * item.quantity)}</strong>}
              </li>
            );
          })}
        </ul>
      </section>

      {issues.length > 0 && <div className="shop-form-error" role="alert">{issues.map(i => <p key={i}>{i}</p>)}<a href="#shop/cart">Update your cart</a></div>}
      {error && <p className="shop-form-error" role="alert">{error}</p>}
      <div className="shop-order-summary shop-review-mobile-summary">
        <h3>Order summary</h3>
        {summaryTotals}
      </div>
      <p className="shop-review-note">Placing your order reserves your items. The branch prepares them after confirming payment.</p>
      <div className="shop-checkout-actions">
        <button type="button" className="shop-simple-link" onClick={() => setStep(1)} disabled={placingOrder}><ArrowLeft size={15} />Back to payment</button>
      <button className="shop-button" onClick={place} disabled={!!issues.length || placingOrder} aria-busy={placingOrder}>
        {placingOrder ? <>Placing order…<LoaderCircle className="order-action-spinner" size={16} aria-hidden="true" /></> : <>Place order<ArrowRight size={16} /></>}
      </button>
      <span className="visually-hidden" role="status">{placingOrder ? 'Placing order…' : ''}</span>      </div>
    </>}</section>
    <aside className={'shop-order-summary' + (step === 2 ? ' shop-review-sidebar' : '')}>
      <h2>Order summary</h2>
      {step !== 2 && <div className="shop-checkout-summary-items">
        {cart.map(item => {
          const product = db.products.find(p => p.id === item.productId);
          return <div key={item.productId}>
            <span>{product?.name ?? 'Unavailable appliance'}<small>Qty {item.quantity}</small></span>
            <strong>{money((product?.price ?? 0) * item.quantity)}</strong>
          </div>;
        })}
      </div>}
      {summaryTotals}
    </aside></div></div>;
}

export function Confirmation({ id }: { id: string }) {
  const { db } = useStore(); const { session } = useCustomer();
  if (!session) return <CustomerGate next="orders" />;
  const order = customerOrders(db, session).find(o => o.id === id);
  if (!order) return <div className="shop-container"><Empty title="This order isn’t in your account" detail="Check your orders to find your purchases." action={<a className="shop-button" href="#shop/orders">My orders<ArrowRight size={16} /></a>} /></div>;
  const failed = order.payment === 'Failed';
  return <div className="shop-container shop-confirmation"><span className={`shop-confirmation-icon ${failed ? 'failed' : ''}`}>{failed ? <CircleAlert size={39} strokeWidth={1.4} /> : <CheckCircle2 size={39} strokeWidth={1.4} />}</span><h1>{failed ? 'Your order is saved.' : 'Your order is placed.'}</h1><p>{failed ? 'Payment was not confirmed. Your order remains unpaid.' : order.payment === 'Paid' ? 'Your payment is recorded. The branch team can now prepare your appliances.' : 'Your order is in. Payment is pending until the staff team records it.'}</p><div className="shop-confirmation-card"><div><span>YOUR ORDER</span><strong>{order.id}</strong><small>{displayDate(order.date)}</small></div><div><span>TOTAL</span><strong>{money(orderTotal(order))}</strong><small>{order.delivery === 'Pickup' ? 'Store pickup · Free' : 'Delivery fee: ' + money(order.deliveryFee ?? 0)}</small></div><div><span>PAYMENT</span><Badge>{order.payment}</Badge><small>{order.method}</small></div></div><div className="shop-next-step"><PackageCheck size={24} /><div><strong>{failed ? 'What happens next?' : order.delivery === 'Pickup' ? 'We’ll get it ready for you.' : 'Follow its next steps.'}</strong><p>{failed ? 'Open My orders to cancel the unpaid order, or ask staff to record payment. Its stock remains reserved until cancelled or fulfilled.' : order.delivery === 'Pickup' ? 'Watch My orders for Ready for Pickup.' : 'Watch preparation and delivery progress in My orders.'}</p></div></div>{db.customers.find(c => c.id === session.customerId)?.isGuest && <p>Guest order access lasts in this browser until the session expires or you sign out.</p>}<div className="shop-confirmation-actions"><a className="shop-button" href={`#shop/orders?order=${order.id}`}>View my order<ArrowRight size={16} /></a><OrderPrint order={order} /><a className="shop-button shop-button-outline" href="#shop/catalog">Continue shopping</a></div></div>;
}
