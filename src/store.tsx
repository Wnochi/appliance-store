import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { makeSeed } from './seed';
import type { Database, Session } from './types';

const KEY = 'szkc-appliance-demo-v1';
type Store = { db: Database; session: Session; mutate: (fn: (db: Database) => Database, message: string) => boolean; toast: (message: string, error?: boolean) => void; persistenceError: string; notice: { message: string; error: boolean } | null; clearNotice: () => void };
const Context = createContext<Store | null>(null);
function loadDemo() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { db: makeSeed(), warning: '', canPersist: true };
    const data = JSON.parse(raw);
    if (data.version !== 1 || !['products', 'orders', 'customers', 'suppliers', 'purchases', 'claims', 'movements', 'installments', 'audit'].every(key => Array.isArray(data[key]))) throw new Error('Invalid saved data');
    return { db: data as Database, warning: '', canPersist: true };
  } catch {
    return { db: makeSeed(), warning: 'Saved browser data could not be loaded. This temporary demo will not overwrite it. Export your current work from the branch details to keep a copy.', canPersist: false };
  }
}
export function StoreProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(loadDemo);
  const [persistenceError, setPersistenceError] = useState(initial.warning);
  const [db, setDb] = useState<Database>(initial.db);
  const session: Session = { role: 'manager', name: 'Shop Admin' };
  const [notice, setNotice] = useState<Store['notice']>(null);
  const toast = (message: string, error = false) => setNotice({ message, error });
  const clearNotice = useCallback(() => setNotice(null), []);
  // shortcut: demo state and role checks live in one browser; replace with authenticated server transactions when the central contract is supplied.
  const mutate: Store['mutate'] = (fn, message) => {
    try { const next = fn(db); if (initial.canPersist) { try { localStorage.setItem(KEY, JSON.stringify(next)); setPersistenceError(''); } catch { setPersistenceError('Browser storage is unavailable or full. Your changes last only until this page is closed. Export your branch data to keep a copy.'); } } setDb(next); toast(message); return true; }
    catch (error) { toast(error instanceof Error ? error.message : 'The action could not be completed.', true); return false; }
  };
  return <Context.Provider value={{ db, session, mutate, toast, persistenceError, notice, clearNotice }}>{children}</Context.Provider>;
}
export function useStore() { const value = useContext(Context); if (!value) throw new Error('Store provider is missing'); return value; }
