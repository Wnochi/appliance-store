import { useState } from 'react';
import { ArrowDownToLine, ChartNoAxesCombined, List } from 'lucide-react';
import { Modal } from '../../shared/ui/ui';
import { exportCsv } from '../../shared/exports';
import { displayDate, money } from '../../shared/domain/domain';
import type { SalesSummary } from './sales-summary';
import { useStore } from '../../app/store';
import './sales-export.css';

export function SalesExport({ summary, detailLabel, detailDescription, exportDetails, disabled = false }: { summary: SalesSummary; detailLabel: string; detailDescription: string; exportDetails: () => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const { toast } = useStore();
  return <><button className="button secondary" disabled={disabled} onClick={() => setOpen(true)}><ArrowDownToLine size={16} />Export CSV</button>{open && <Modal title="Export sales" close={() => setOpen(false)}>
    <div className="sales-export">
    <p className="muted">Choose what to download. Your current filters apply to both options, across all pages.</p>
    <p className="sales-export-period">{displayDate(summary.start)} – {displayDate(summary.end)} <span>· PHP</span></p>
    <dl className="sales-export-totals">
      <div><dt>Units sold</dt><dd>{summary.unitsSold.toLocaleString()}</dd></div>
      <div><dt>Completed orders</dt><dd>{summary.completedOrders.toLocaleString()}</dd></div>
      <div><dt>Gross sales</dt><dd>{money(summary.grossSales)}</dd></div>
    </dl>
    <p className="form-hint">Totals count completed orders only, before refunds.{summary.completedOrders === 0 ? ' No completed sales match these filters; the summary will contain zero totals.' : ''}</p>
    <div className="sales-export-options">
      <button className="sales-export-option sales-export-summary" onClick={() => {
      exportCsv(`szkc-sales-summary-${summary.start}-${summary.end}.csv`, ['Branch', 'From', 'To', 'Currency', 'Units sold', 'Completed orders', 'Gross sales'], [[summary.branchId, summary.start, summary.end, summary.currency, summary.unitsSold, summary.completedOrders, summary.grossSales]]);
      toast('Sales summary exported.'); setOpen(false);
    }}><ChartNoAxesCombined size={22} /><span><strong>Summary totals</strong><small>One row with units sold, completed orders and gross sales. No customer or product details.</small><span className="sales-export-download">Download summary CSV <ArrowDownToLine size={14} /></span></span></button>
      <button className="sales-export-option" onClick={() => { exportDetails(); setOpen(false); }}><List size={22} /><span><strong>{detailLabel}</strong><small>{detailDescription}</small><span className="sales-export-download">Download breakdown CSV <ArrowDownToLine size={14} /></span></span></button>
    </div>
    <div className="modal-actions"><button className="button secondary" onClick={() => setOpen(false)}>Cancel</button></div>
    </div>
  </Modal>}</>;
}
