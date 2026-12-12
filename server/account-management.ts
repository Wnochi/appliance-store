import { randomUUID } from 'node:crypto';
import { branchDate } from '../src/shared/domain/branch-date.ts';
import type { Database, Session } from '../src/shared/domain/types.ts';

type Staff = { email: string; name: string; manageAccounts?: boolean }[];

export function profile(db: Database, kind: string, id: string) {
  return db.accountProfiles?.find(row => row.id === kind + ':' + id);
}

export function sessionKey(db: Database, kind: string, id: string) {
  const row = profile(db, kind, id);
  if (!id || row?.active === false) return null;
  return row?.generation ? id + '|' + row.generation : id;
}

export function accounts(db: Database, staff: Staff) {
  return [
    ...staff.filter(user => !user.manageAccounts).map(user => {
      const row = profile(db, 'staff', user.email);
      return { kind: 'staff', id: user.email, email: user.email, name: row?.name ?? user.name,
        phone: row?.phone ?? '', address: '', contactEmail: row?.contactEmail ?? '', active: row?.active !== false };
    }),
    ...db.customers.filter(user => !user.isGuest).map(user => ({
      ...user, kind: 'customer', contactEmail: '', active: profile(db, 'customer', user.id)?.active !== false,
    })),
  ];
}

function field(value: unknown, max: number) {
  if (typeof value !== 'string' || value.trim().length > max) throw new Error('Check the account details.');
  return value.trim();
}

export function updateAccount(db: Database, staff: Staff, actor: Session, input: Record<string, unknown>): Database {
  const account = accounts(db, staff).find(row => row.id === input.id && row.kind === input.kind);
  if (!account) throw new Error('Choose an account.');
  const id = account.kind + ':' + account.id;
  const next = { id, active: account.active, generation: '', ...profile(db, account.kind, account.id) };
  let customers = db.customers;
  let action: string;
  if (input.action === 'status' && typeof input.active === 'boolean') {
    if (input.active === account.active) return db;
    next.active = input.active;
    next.generation = randomUUID();
    action = next.active ? 'Reactivated account' : 'Deactivated account';
  } else if (input.action === 'edit') {
    const name = field(input.name, 120);
    const phone = field(input.phone, 40);
    if (!name) throw new Error('Enter a name.');
    if (account.kind === 'staff') {
      const contactEmail = field(input.contactEmail, 254);
      if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw new Error('Enter a valid contact email.');
      Object.assign(next, { name, phone, contactEmail });
    } else {
      const address = field(input.address, 300);
      customers = customers.map(row => row.id === account.id ? { ...row, name, phone, address } : row);
    }
    action = 'Edited account details';
  } else throw new Error('Choose a valid account action.');
  const now = new Date();
  return { ...db, customers, accountProfiles: [...(db.accountProfiles ?? []).filter(row => row.id !== id), next],
    audit: [{ id: randomUUID(), date: branchDate(now), timestamp: now.toISOString(), actor: actor.name,
      actorId: actor.accountId, actorRole: actor.role, action,
      recordType: account.kind === 'staff' ? 'Staff account' : 'Customer account', recordId: account.id }, ...db.audit] };
}
