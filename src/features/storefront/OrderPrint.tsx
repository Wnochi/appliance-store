import { useState } from 'react';
import { Printer, ReceiptText } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useStore } from '../../app/store';
import { displayDate, money, orderTotal } from '../../shared/domain/domain';
import type { Order } from '../../shared/domain/types';
import { Modal } from '../../shared/ui/ui';

export function OrderPrint({ order }: { order: Order }) {
  const { db } = useStore();
  const [open, setOpen] = useState(false);
  const paid = order.payment === 'Paid';
  const title = paid ? 'Payment receipt' : 'Order summary';

  const receipt = (
    <article className="shop-receipt">
      <header>
        <p>SZKC Appliance Shop</p>
        <h3>{title}</h3>
      </header>
      <dl>
        <dt>Order number</dt><dd>{order.id}</dd>
        <dt>Order date</dt><dd>{displayDate(order.date)}</dd>
        <dt>Order status</dt><dd>{order.status}</dd>
        <dt>Payment method</dt><dd>{order.method}</dd>
        <dt>Payment status</dt><dd>{order.payment}</dd>
        {paid && order.paymentDate && <><dt>Payment date</dt><dd>{displayDate(order.paymentDate)}</dd></>}
        {paid && order.paymentRef && <><dt>Payment reference</dt><dd>{order.paymentRef}</dd></>}
        {order.payment === 'Refunded' && order.refundDate && <><dt>Refund date</dt><dd>{displayDate(order.refundDate)}</dd></>}
      </dl>
      <table>
        <thead><tr><th scope="col">Item</th><th scope="col">Amount</th></tr></thead>
        <tbody>
          {order.items.map((item, index) => (
            <tr key={`${item.productId}-${index}`}>
              <td>
                {db.products.find(product => product.id === item.productId)?.name ?? item.productId}
                <span>{item.quantity} × {money(item.price)}</span>
              </td>
              <td>{money(item.price * item.quantity)}</td>
            </tr>
          ))}
          {order.delivery === 'Delivery'
            ? <tr><td>Delivery fee</td><td>{money(order.deliveryFee ?? 0)}</td></tr>
            : <tr><td>Store pickup</td><td>Free</td></tr>}
        </tbody>
        <tfoot><tr><th scope="row">{paid ? 'Total paid' : 'Order total'}</th><td>{money(orderTotal(order))}</td></tr></tfoot>
      </table>
    </article>
  );

  return (
    <>
      <button className="shop-button shop-button-outline" type="button" onClick={() => setOpen(true)}>
        <ReceiptText size={16} aria-hidden="true" />
        {paid ? 'View receipt' : 'View order summary'}
      </button>
      {open && createPortal(
        <>
          <Modal title={title} close={() => setOpen(false)}>
            {receipt}
            <div className="shop-receipt-actions">
              <button className="shop-button" type="button" onClick={() => window.print()}>
                <Printer size={16} aria-hidden="true" />
                {paid ? 'Print receipt' : 'Print order summary'}
              </button>
            </div>
          </Modal>
          <div className="shop-order-print">{receipt}</div>
        </>,
        document.body,
      )}
    </>
  );
}
