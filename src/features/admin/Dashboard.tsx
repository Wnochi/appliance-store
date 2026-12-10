import { useState } from 'react';
import { ArrowRight, ArrowUpRight, Banknote, ChevronRight, ClipboardCheck, PackageSearch, RotateCcw, ShoppingCart, Sparkles, Truck } from 'lucide-react';
import { useStore } from '../../app/store';
import { compact, displayDate, money, monthlySales, salesIn, total } from '../../shared/domain/domain';
import { branchDate, shiftDateByMonths } from '../../shared/domain/branch-date';
import { categories } from '../../shared/domain/types';
import { chartTickIndices } from '../../shared/ui/interaction';
import { Badge, Empty, SectionHeader, TextLink } from '../../shared/ui/ui';
import { OrderDetail } from './Operations';

export function Dashboard() {
  const { db, stock } = useStore();
  const today = branchDate();
  const monthStart = `${today.slice(0, 7)}-01`;
  const weekStart = new Date(Date.parse(today) - 6 * 86400000).toISOString().slice(0, 10);
  const previousMonthEnd = new Date(Date.parse(monthStart) - 86400000).toISOString().slice(0, 10);
  const previousMonthStart = `${previousMonthEnd.slice(0, 7)}-01`;
  const previousEnd = previousMonthStart.slice(0, 8) + [today, previousMonthEnd].map(date => date.slice(8)).sort()[0];
  const [period, setPeriod] = useState('month');
  const [range, setRange] = useState({ start: monthStart, end: today });
  const [orderId, setOrderId] = useState<string | null>(null);
  const starts: Record<string, string> = {
    today, week: weekStart, month: monthStart, sixMonths: shiftDateByMonths(today, -6),
    year: shiftDateByMonths(today, -12), custom: range.start,
  };
  const start = starts[period];
  const end = period === 'custom' ? range.end : today;
  const invalid = !start || !end || start > end || start < '2023-11-01' || end > today;
  const current = invalid ? [] : salesIn(db, start, end);
  const revenue = current.reduce((n, o) => n + total(o), 0);
  const previous = salesIn(db, previousMonthStart, previousEnd);
  const prevRevenue = previous.reduce((n, o) => n + total(o), 0);
  const monthSales = salesIn(db, monthStart, today);
  const monthRevenue = monthSales.reduce((n, o) => n + total(o), 0);
  const change = prevRevenue ? (monthRevenue / prevRevenue - 1) * 100 : 0;
  const orderChange = previous.length ? (monthSales.length / previous.length - 1) * 100 : 0;
  const low = db.products.filter(stock.needsReorder).sort((a, b) => stock.available(a.id) - stock.available(b.id));
  const critical = db.products.filter(stock.isCritical).length;
  const deliveries = db.purchases.filter(p => p.status === 'Approved' && p.expected <= today);
  const claims = db.claims.filter(c => !['Resolved', 'Rejected'].includes(c.status));
  const recent = [...db.orders].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, 5);
  const days = invalid ? 0 : Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  const chart = days > 62 ? monthlySales(db, start, end).map(r => ({ label: new Date(`${r.month}-01T12:00Z`).toLocaleDateString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' }), value: r.revenue })) : Array.from({ length: days }, (_, i) => { const date = new Date(Date.parse(`${start}T00:00Z`) + i * 86400000).toISOString().slice(0, 10); return { label: new Date(`${date}T12:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }), value: current.filter(o => o.date === date).reduce((n, o) => n + total(o), 0) }; });
  const categoryValues = categories.map(category => ({ category, value: current.reduce((n, o) => n + o.items.filter(i => db.products.find(p => p.id === i.productId)?.category === category).reduce((sum, i) => sum + i.price * i.quantity, 0), 0) }));
  const methods = ['Cash', 'GCash / Maya', 'Credit Card'].map(method => ({ method, value: current.filter(o => o.method === method).reduce((n, o) => n + total(o), 0) }));
  const quantities = new Map<string, number>(); current.forEach(o => o.items.forEach(i => quantities.set(i.productId, (quantities.get(i.productId) || 0) + i.quantity)));
  const bestsellers = [...quantities].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return <>
    <section className="attention-section" aria-labelledby="attention-title"><div className="page-heading"><div><p className="date-line">{displayDate(today)}</p><h2 id="attention-title">What needs your attention today?</h2><p>Start with these, then review sales performance below.</p></div></div>
      <div className="attention-grid">{[
        { value: deliveries.length, label: 'deliveries today', detail: deliveries.length ? 'Approved deliveries ready to receive' : 'No deliveries awaiting receipt', action: 'View deliveries', href: '#admin/purchasing', icon: Truck, color: 'blue' },
        { value: claims.length, label: 'open warranty & returns', detail: `${claims.filter(c => c.status === 'Open').length} need assessment`, action: 'Review claims', href: '#admin/returns', icon: RotateCcw, color: 'rose' },
        { value: low.length, label: 'items to reorder', detail: `${critical} at critical level`, action: 'Reorder stock', href: '#admin/inventory', icon: PackageSearch, color: 'green' },
      ].map(card => <a key={card.label} href={card.href} className="attention-card"><div className="attention-content"><span className={`soft-icon ${card.color}`}><card.icon size={21} strokeWidth={1.6} /></span><div><div className="attention-value"><strong>{card.value}</strong><span>{card.label}</span></div><p>{card.detail}</p></div></div><div className="attention-bottom">{card.action}<ChevronRight size={15} /></div></a>)}</div>
    </section>
    <section className="sales-performance" aria-label="Sales performance"><div className="panel revenue-panel"><div className="revenue-top"><div><span className="eyebrow">{period === 'month' ? 'GROSS SALES THIS MONTH' : 'GROSS SALES'}</span><div className="revenue-number">{money(revenue)}{period === 'month' && <span className={`trend-text ${change < 0 ? 'negative' : ''}`}><ArrowUpRight size={14} />{change > 0 ? '+' : ''}{change.toFixed(1)}% <span>vs prior month to date</span></span>}</div></div><div className="segmented" aria-label="Chart period">{[['today', 'Today'], ['week', 'Last 7 Days'], ['month', 'This Month'], ['sixMonths', 'Last 6 Months'], ['year', 'Last Year'], ['custom', 'Custom Range']].map(([value, label]) => <button key={value} onClick={() => setPeriod(value)} className={period === value ? 'selected' : ''} aria-pressed={period === value}>{label}</button>)}</div></div>
      {period === 'custom' && <div className="date-range"><label>From<input type="date" min="2023-11-01" max={end || today} value={range.start} onChange={e => setRange({ ...range, start: e.target.value })} /></label><label>To<input type="date" min={start || '2023-11-01'} max={today} value={range.end} onChange={e => setRange({ ...range, end: e.target.value })} /></label></div>}
      {invalid ? <p role="alert" className="form-error">Choose a valid range between November 2023 and {displayDate(today)}.</p> : <SalesChart rows={chart} />}
      <div className="chart-footnote">{!invalid && `${displayDate(start)} – ${displayDate(end)}`} · completed orders</div>
    </div><div className="summary-stack"><div className="summary-card"><div><span className="eyebrow">ORDERS THIS MONTH</span><ShoppingCart size={18} /></div><strong>{monthSales.length}</strong><span className={`trend-text ${orderChange < 0 ? 'negative' : ''}`}>{orderChange > 0 ? '+' : ''}{orderChange.toFixed(1)}% <span>vs prior month to date</span></span></div><div className="summary-card"><div><span className="eyebrow">AVERAGE ORDER VALUE</span><Banknote size={18} /></div><strong>{money(monthSales.length ? monthRevenue / monthSales.length : 0)}</strong><small>Completed orders this month</small></div></div></section>
    <section className="dashboard-middle"><div className="panel recent-panel"><SectionHeader eyebrow="LATEST ACTIVITY" title="Recent sales orders" action={<TextLink href="#admin/orders">View all orders</TextLink>} /><div className="table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead><tbody>{recent.map(o => <tr key={o.id}><td><button className="record-link" onClick={() => setOrderId(o.id)}>{o.id}</button><small>{displayDate(o.date)}</small></td><td>{db.customers.find(c => c.id === o.customerId)?.name}</td><td className="amount">{money(total(o))}</td><td><Badge>{o.status}</Badge></td><td><button className="icon-button" onClick={() => setOrderId(o.id)} aria-label={`View ${o.id}`}><ChevronRight size={16} /></button></td></tr>)}</tbody></table></div></div><div className="panel low-panel"><SectionHeader eyebrow="REORDER WATCHLIST" title="Low stock" action={<a className="button secondary small-button" href="#admin/inventory">View all {low.length}</a>} />{low.length ? low.slice(0, 4).map(p => <a href={`#admin/inventory?search=${encodeURIComponent(p.model)}`} className="stock-watch" key={p.id}><div><strong>{p.name}</strong><small>Model {p.model} · reorder at {stock.reorderPoint(p)}</small></div><span className="stock-left">{Math.max(0, stock.available(p.id))} left</span><ChevronRight size={15} /></a>) : <Empty title="Stock is looking good" detail="No products currently need replenishment." />}</div></section>
    <section className="dashboard-bottom"><div className="panel secondary-panel"><SectionHeader eyebrow="REVENUE MIX" title="Sales by category" />{categoryValues.map((row, i) => <div className="category-bar-row" key={row.category}><div><span>{row.category.replace('Air Conditioners', 'Aircon')}</span><strong>{compact(row.value)}</strong></div><div className="bar-track"><span style={{ width: `${revenue ? row.value / Math.max(...categoryValues.map(r => r.value), 1) * 100 : 0}%`, background: ['#821c32', '#b88b2b', '#56826b', '#5796a6', '#c4958c'][i] }} /></div></div>)}</div>
    <div className="panel secondary-panel"><SectionHeader eyebrow="SHARE OF SALES" title="Sales by payment method" /><div className="donut-block"><div className="payment-donut" style={{ background: `conic-gradient(#821c32 0 ${revenue ? methods[0].value / revenue * 100 : 0}%, #d5b35f 0 ${revenue ? (methods[0].value + methods[1].value) / revenue * 100 : 0}%, #77a18f 0 ${revenue ? (methods[0].value + methods[1].value + methods[2].value) / revenue * 100 : 0}%, #77a5b1 0 100%)` }}><div><strong>{current.length}</strong><small>sales</small></div></div></div><div className="payment-legend">{methods.map((m, i) => <div key={m.method}><span><i className={`dot color-${i}`} />{m.method}</span><strong>{revenue ? Math.round(m.value / revenue * 100) : 0}%</strong></div>)}</div></div>
    <div className="panel secondary-panel"><SectionHeader eyebrow="UNITS REMAINING" title="Category stock" action={<a className="icon-button" href="#admin/inventory" aria-label="View inventory"><ArrowUpRight size={17} /></a>} />{categories.map((category, i) => { const units = db.products.filter(p => p.category === category).reduce((n, p) => n + stock.onHand(p.id), 0); return <div className="category-stock-row" key={category}><span className={`dot color-${i}`} /><span>{category.replace('Air Conditioners', 'Aircon')}</span><strong>{units}<small> units</small></strong></div>; })}</div>
    <div className="panel secondary-panel"><SectionHeader eyebrow="UNITS SOLD" title="Top sellers" action={<a className="icon-button" href="#admin/products" aria-label="View products"><ArrowUpRight size={17} /></a>} />{bestsellers.length ? bestsellers.map(([id, quantity], i) => { const p = db.products.find(p => p.id === id)!; return <a href={`#admin/products?search=${encodeURIComponent(p.model)}`} className="best-seller" key={id}><span className="rank">{i + 1}</span><div><strong>{p.name}</strong><small>{p.model} · {p.capacity}</small></div><span>{quantity}</span></a>; }) : <Empty title="No completed sales" detail="Try a different period." />}</div></section>
    <section className="insight-banner"><span className="insight-icon"><Sparkles size={22} strokeWidth={1.6} /></span><div><span className="eyebrow">SEASONAL PLANNING</span><h3>Prepare aircon inventory for March–May demand</h3><p>Review supplier lead times and reserve fast-moving inverter models early.</p></div><a href="#admin/suppliers" className="button secondary">Review aircon suppliers <ArrowRight size={15} /></a></section>
    {orderId && <OrderDetail id={orderId} close={() => setOrderId(null)} />}
  </>;
}

function SalesChart({ rows }: { rows: { label: string; value: number }[] }) {
  const width = 920, height = 245, left = 88, right = 48, top = 18, bottom = 211;
  const plotWidth = width - left - right;
  const max = Math.max(1000, ...rows.map(r => r.value)) * 1.15;
  const points = rows.map((r, i) => ({ x: left + i * plotWidth / Math.max(1, rows.length - 1), y: bottom - r.value / max * (bottom - top) }));
  const path = points.map((p, i) => { if (!i) return `M${p.x},${p.y}`; const prev = points[i - 1]; const mid = (p.x + prev.x) / 2; return `C${mid},${prev.y} ${mid},${p.y} ${p.x},${p.y}`; }).join(' ');
  const ticks = chartTickIndices(rows.length, plotWidth);
  return <div className="trend-chart" tabIndex={0} role="region" aria-label="Sales chart; scroll horizontally to see all dates"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Gross sales from ${rows[0]?.label || 'start'} to ${rows.at(-1)?.label || 'end'}: ${money(rows.reduce((n, r) => n + r.value, 0))}. Detailed figures are available in Reports.`}><defs><linearGradient id="revenue-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#51947c" stopOpacity=".18" /><stop offset="1" stopColor="#51947c" stopOpacity="0" /></linearGradient></defs>{[0, .25, .5, .75, 1].map(f => <g key={f}><line x1={left} x2={width - right} y1={bottom - f * (bottom - top)} y2={bottom - f * (bottom - top)} stroke="#e8ece8" strokeDasharray="3 5" /><text x={left - 12} y={bottom - f * (bottom - top) + 5} fill="#57525d" fontSize="16" textAnchor="end">{compact(max * f)}</text></g>)}{points.length > 0 && <><path d={`${path} L${points.at(-1)!.x},${bottom} L${left},${bottom} Z`} fill="url(#revenue-gradient)" /><path d={path} fill="none" stroke="#427f66" strokeWidth="2.5" strokeLinecap="round" />{points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="8" fill="transparent"><title>{rows[i].label}: {money(rows[i].value)}</title></circle>)}</>}{ticks.map(i => <text key={i} x={points[i].x} y={height - 8} textAnchor="middle" fill="#57525d" fontSize="16">{rows[i].label}</text>)}</svg></div>;
}
