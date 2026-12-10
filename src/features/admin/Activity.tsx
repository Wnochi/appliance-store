import { useState } from 'react';
import { useStore } from '../../app/store';
import { displayDate } from '../../shared/domain/domain';
import { Empty, Pagination, SearchField } from '../../shared/ui/ui';

export function Activity() {
  const { db, session } = useStore();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  if (session?.role !== 'manager') return <Empty title="Manager access required" />;
  const rows = db.audit.filter(a => [a.actor, a.actorId, a.action, a.recordId, a.recordType].join(' ').toLowerCase().includes(search.toLowerCase()));
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / 12)));
  return <><div className="page-heading"><div><h2>Activity history</h2><p>Business changes, their records, and the people who made them.</p></div></div><section className="panel list-panel"><div className="list-toolbar"><SearchField value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder="Search actor, action, or reference…" /></div>{rows.length ? <div className="table-wrap"><table><thead><tr><th>Recorded / business date</th><th>Actor</th><th>Action</th><th>Record</th><th>Changes</th></tr></thead><tbody>{rows.slice((safePage - 1) * 12, safePage * 12).map(a => <tr key={a.id}><td>{a.timestamp ? new Date(a.timestamp).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) + ' (PHT)' : 'Earlier record'}<small>{displayDate(a.date)}</small></td><td>{a.actor}<small>{a.actorId || 'Identity unavailable'} · {a.actorRole || 'Earlier record'}</small></td><td>{a.action}</td><td>{a.recordType}<small>{a.recordId || 'Reference unavailable'}</small></td><td>{a.changes && Object.keys(a.changes).length ? <details><summary>View changes</summary><pre style={{ maxWidth: 320, maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(a.changes, null, 2)}</pre></details> : 'Earlier details unavailable'}</td></tr>)}</tbody></table></div> : <Empty title="No activity found" detail="Try another search or make a permitted business change." />}<Pagination page={safePage} total={rows.length} onChange={setPage} /></section></>;
}
