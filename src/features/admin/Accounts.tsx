import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../../app/store';
import { isMobilePhone } from '../../shared/domain/customer-domain';
import { Modal, Pagination, SearchField } from '../../shared/ui/ui';
import './accounts.css';

type Account = { id: string; kind: 'staff' | 'customer'; name: string; email: string; phone: string; address: string; contactEmail: string; active: boolean };
const columns = { name: 'Name', kind: 'Type', email: 'Sign-in email', active: 'Status' };
type SortField = keyof typeof columns;
const pageSize = 12;

function displayName(name: string) {
  if (name !== name.toLocaleLowerCase() && name !== name.toLocaleUpperCase()) return name;
  return name.toLocaleLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, separator, letter) => separator + letter.toLocaleUpperCase());
}

async function request(update?: object): Promise<Account[]> {
  const response = await fetch('/api/accounts', update ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(update),
  } : undefined);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Account management is unavailable.');
  return data;
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return <div className="account-field">
    <label htmlFor={id}>{label}</label>
    {children}
    {error && <span id={id + '-error'} className="account-field-error">{error}</span>}
  </div>;
}

export default function Accounts() {
  const { toast } = useStore();
  const [rows, setRows] = useState<Account[]>([]);
  const [editing, setEditing] = useState<Account>();
  const [confirmation, setConfirmation] = useState<Account>();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState<{ field: SortField; descending: boolean }>({ field: 'name', descending: false });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  useEffect(() => {
    let cancelled = false;
    request().then(data => { if (!cancelled) setRows(data); })
      .catch(failure => { if (!cancelled) setError(failure.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  async function save(update: object, message: string) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      setRows(await request(update));
      setEditing(undefined);
      setConfirmation(undefined);
      toast(message);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The request failed.';
      setError(message);
      toast(message, true);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const search = query.trim().toLowerCase();
  const visible = rows.filter(row =>
    (kind === 'all' || row.kind === kind) &&
    (status === 'all' || row.active === (status === 'active')) &&
    [row.name, row.email].some(value => value.toLowerCase().includes(search))
  ).sort((first, second) => {
    const value = (row: Account) => sort.field === 'active' ? (row.active ? 'Active' : 'Inactive') : row[sort.field];
    return (sort.descending ? -1 : 1) * value(first).localeCompare(value(second), undefined, { sensitivity: 'base' });
  });
  const currentPage = Math.min(page, Math.max(1, Math.ceil(visible.length / pageSize)));
  const nameError = editing && !editing.name.trim() ? 'Enter a name.' : undefined;
  const phoneError = editing && !isMobilePhone(editing.phone) ? 'Enter a Philippine mobile number, such as 0917 123 4567.' : undefined;
  const addressError = editing?.kind === 'customer' && !editing.address.trim() ? 'Enter an address.' : undefined;
  const contactError = editing?.kind === 'staff' && editing.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editing.contactEmail.trim()) ? 'Enter a valid contact email.' : undefined;
  const invalid = Boolean(nameError || phoneError || addressError || contactError);

  return <section className="panel list-panel accounts-panel">
    <div className="accounts-toolbar">
      <SearchField value={query} placeholder="Search by name or email" onChange={value => { setQuery(value); setPage(1); }} />
      <label>Type<select value={kind} onChange={event => { setKind(event.target.value); setPage(1); }}>
        <option value="all">All types</option><option value="staff">Staff</option><option value="customer">Customer</option>
      </select></label>
      <label>Status<select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
      </select></label>
    </div>
    {loading && <p className="accounts-message" role="status">Loading accounts…</p>}
    {error && !editing && !confirmation && <p className="accounts-message" role="alert">{error}</p>}
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Accounts table"><table>
      <thead><tr>{(Object.keys(columns) as SortField[]).map(field =>
        <th key={field} scope="col" aria-sort={sort.field === field ? (sort.descending ? 'descending' : 'ascending') : undefined}>
          <button className="account-sort" onClick={() => { setSort({ field, descending: sort.field === field && !sort.descending }); setPage(1); }}>
            {columns[field]} <span aria-hidden="true">{sort.field === field ? (sort.descending ? '↓' : '↑') : '↕'}</span>
          </button>
        </th>
      )}<th scope="col">Actions</th></tr></thead>
      <tbody>{visible.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(row => <tr key={row.kind + ':' + row.id}>
        <td>{displayName(row.name)}</td><td>{row.kind === 'staff' ? 'Staff' : 'Customer'}</td><td>{row.email}</td>
        <td><span className={row.active ? 'badge badge-success' : 'badge account-inactive'}><i />{row.active ? 'Active' : 'Inactive'}</span></td>
        <td><div className="account-row-actions">
          <button className="button secondary small-button" aria-label={'Edit ' + displayName(row.name)} onClick={() => { setError(''); setEditing(row); }}>Edit</button>
          <button className={'button secondary small-button' + (row.active ? ' account-danger-outline' : '')} aria-label={(row.active ? 'Deactivate ' : 'Reactivate ') + displayName(row.name)}
            onClick={() => { setError(''); setConfirmation(row); }}>{row.active ? 'Deactivate' : 'Reactivate'}</button>
        </div></td>
      </tr>)}</tbody>
    </table></div>
    {!loading && !error && visible.length === 0 && <p className="accounts-message">No accounts found.</p>}
    {visible.length > 0 && <Pagination page={currentPage} size={pageSize} total={visible.length} onChange={setPage} />}
    {editing && <Modal title="Edit account" close={() => { if (!pending.current) { setError(''); setEditing(undefined); } }}>
      <form className="account-form" aria-busy={saving} onSubmit={event => {
        event.preventDefault();
        if (!invalid) void save({ ...editing, action: 'edit' }, 'Account updated');
      }}>
        <Field id="account-email" label="Sign-in email">
          <input id="account-email" value={editing.email} readOnly />
        </Field>
        <Field id="account-name" label="Name" error={nameError}>
          <input id="account-name" required maxLength={120} disabled={saving} aria-invalid={!!nameError} aria-describedby={nameError ? 'account-name-error' : undefined}
            value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} />
        </Field>
        <Field id="account-phone" label="Phone" error={phoneError}>
          <input id="account-phone" type="tel" required maxLength={40} disabled={saving} aria-invalid={!!phoneError} aria-describedby={phoneError ? 'account-phone-error' : undefined}
            value={editing.phone} onChange={event => setEditing({ ...editing, phone: event.target.value })} />
        </Field>
        {editing.kind === 'staff'
          ? <Field id="account-contact" label="Contact email" error={contactError}>
            <input id="account-contact" type="email" maxLength={254} disabled={saving} aria-invalid={!!contactError} aria-describedby={contactError ? 'account-contact-error' : undefined}
              value={editing.contactEmail} onChange={event => setEditing({ ...editing, contactEmail: event.target.value })} />
          </Field>
          : <Field id="account-address" label="Address" error={addressError}>
            <input id="account-address" required maxLength={300} disabled={saving} aria-invalid={!!addressError} aria-describedby={addressError ? 'account-address-error' : undefined}
              value={editing.address} onChange={event => setEditing({ ...editing, address: event.target.value })} />
          </Field>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button className="button secondary" type="button" disabled={saving} onClick={() => { setError(''); setEditing(undefined); }}>Cancel</button>
          <button className="button primary" type="submit" disabled={saving || invalid}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>}
    {confirmation && <Modal title={confirmation.active ? 'Deactivate account' : 'Reactivate account'} close={() => { if (!pending.current) { setError(''); setConfirmation(undefined); } }}>
      <div className="account-confirmation" aria-busy={saving}>
        <p><strong>{displayName(confirmation.name)}</strong> · {confirmation.kind === 'staff' ? 'Staff' : 'Customer'} · {confirmation.active ? 'Active' : 'Inactive'}</p>
        <p>{confirmation.active ? 'This ends existing sessions and blocks future sign-ins.' : 'The account holder can sign in again.'}</p>
        {confirmation.active && <p>The account can be reactivated later.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button className="button secondary" disabled={saving} onClick={() => { setError(''); setConfirmation(undefined); }}>Cancel</button>
          <button className={'button primary' + (confirmation.active ? ' account-danger' : '')} disabled={saving} onClick={() => void save(
            { id: confirmation.id, kind: confirmation.kind, action: 'status', active: !confirmation.active },
            confirmation.active ? 'Account deactivated' : 'Account reactivated',
          )}>{confirmation.active ? (saving ? 'Deactivating…' : 'Deactivate account') : (saving ? 'Reactivating…' : 'Reactivate account')}</button>
        </div>
      </div>
    </Modal>}
  </section>;
}
