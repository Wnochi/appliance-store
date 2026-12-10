import { stockSnapshot } from '../shared/domain/domain';
import { createContext, useCallback, useContext, useEffect, useRef, useState, useMemo, type ReactNode } from 'react';
import type { Command, CommandResult, Workspace } from '../shared/domain/api-types';
import type { Database, Session } from '../shared/domain/types';

type Audience = 'staff' | 'customer';
type Store = {
  db: Database;
  stock: ReturnType<typeof stockSnapshot>;
  session: Session | null;
  customerSession: Session | null;
  demoStaffAvailable: boolean;
  sampleCustomerAvailable: boolean;
  signIn: (email: string, password: string) => Promise<Audience>;
  signOutAdmin: () => Promise<void>;
  customerAuth: (path: string, data?: object) => Promise<void>;
  mutate: (command: Command, message: string, audience?: Audience) => Promise<CommandResult | null>;
  toast: (message: string, error?: boolean) => void;
  persistenceError: string;
  notice: { message: string; error: boolean } | null;
  clearNotice: () => void;
};
const Context = createContext<Store | null>(null);
const staffRefreshInterval = 60_000;
const automaticRefreshSpacing = 5_000;
const isStaffRoute = () => /^#admin(?:[/?]|$)/.test(location.hash);

class ApiError extends Error {
  readonly status: number; constructor(message: string, status: number) { super(message); this.status = status; }
}

async function api<T>(path: string, data?: object): Promise<T> {
  const response = await fetch('/api/' + path, data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : undefined);
  const result = await response.json();
  if (!response.ok) throw new ApiError(result.error || 'The store server could not complete the request.', response.status);
  return result;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [persistenceError, setPersistenceError] = useState('');
  const [staffRoute, setStaffRoute] = useState(isStaffRoute);
  const [notice, setNotice] = useState<Store['notice']>(null);
  const refreshSequence = useRef(0);
  const refreshStatus = useRef({ pending: 0, startedAt: 0 });
  const requests = useRef(new Map<string, { id: string; active: boolean }>());
  const toast = useCallback((message: string, error = false) => setNotice({ message, error }), []);
  const clearNotice = useCallback(() => setNotice(null), []);
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    const status = refreshStatus.current;
    status.pending += 1;
    status.startedAt = Date.now();
    try {
      const data = await api<Workspace>('workspace');
      if (sequence === refreshSequence.current) {
        setWorkspace(data);
        setPersistenceError('');
      }
    } catch (error) {
      if (sequence === refreshSequence.current) {
        setPersistenceError(error instanceof ApiError
          ? `Could not load the appliance store (HTTP ${error.status}). ${error.message}`
          : 'Could not load the appliance store. Please try again.');
      }
      throw error;
    } finally {
      status.pending -= 1;
    }
  }, []);

  useEffect(() => {
    const sync = () => {
      const { pending, startedAt } = refreshStatus.current;
      if (document.visibilityState === 'visible' && !pending && Date.now() - startedAt >= automaticRefreshSpacing) {
        void refresh().catch(() => {});
      }
    };
    let staff = isStaffRoute();
    const route = () => {
      const nextStaff = isStaffRoute();
      if (staff === nextStaff) return;
      staff = nextStaff;
      setStaffRoute(staff);
      if (staff) sync();
    };
    sync();
    const timer = window.setInterval(() => { if (staff) sync(); }, staffRefreshInterval);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('hashchange', route);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('hashchange', route);
    };
  }, [refresh]);

  async function auth(path: string, audience: Audience, data?: object) {
    await api(path, { ...data, audience });
    await refresh();
    clearNotice();
  }

  const mutate: Store['mutate'] = async (command, message, audience = staffRoute ? 'staff' : 'customer') => {
    const key = JSON.stringify([audience, command]);
    let request = requests.current.get(key);
    if (request?.active) return null;
    request ??= { id: crypto.randomUUID(), active: false };
    request.active = true;
    requests.current.set(key, request);
    try {
      const result = await api<CommandResult>('commands', { command, audience, requestId: request.id });
      await refresh().catch(() => {});
      requests.current.delete(key);
      toast(message);
      return result;
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) {
        requests.current.delete(key);
        void refresh().catch(() => {});
      }
      toast(error instanceof Error ? error.message : 'The action could not be completed.', true);
      return null;
    } finally {
      request.active = false;
    }
  };

  const db = workspace ? (staffRoute && workspace.staff ? workspace.staff : workspace.storefront) : null;
  const stock = useMemo(() => db ? stockSnapshot(db) : null, [db]);
  if (!workspace || !db || !stock) return <main className="shop-container"><p role="status">{persistenceError || 'Loading the appliance store…'}</p>{persistenceError && <button onClick={() => void refresh().catch(() => {})}>Retry</button>}</main>;
  return <Context.Provider value={{
    db, stock,
    session: workspace.staffSession,
    customerSession: workspace.customerSession,
    demoStaffAvailable: workspace.demoStaffAvailable,
    sampleCustomerAvailable: workspace.sampleCustomerAvailable,
    async signIn(email, password) {
      const result = await api<{ audience: Audience }>('sign-in', { email, password });
      await refresh();
      clearNotice();
      return result.audience;
    },
    async signOutAdmin() {
      try { await auth('sign-out', 'staff'); location.hash = 'shop/sign-in'; }
      catch (error) { toast((error as Error).message, true); }
    },
    customerAuth: (path, data) => auth(path, 'customer', data),
    mutate, toast, persistenceError, notice, clearNotice,
  }}>{children}</Context.Provider>;
}

export function useStore() {
  const value = useContext(Context);
  if (!value) throw new Error('Store provider is missing');
  return value;
}
