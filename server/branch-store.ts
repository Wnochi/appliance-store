import { BRANCH, type Database } from '../src/shared/domain/types.ts';

export type Credential = { salt: string; hash: string };
export type Receipt = { command: string; response: { orderId?: string } };
export type StoreTransaction = {
  db: Database;
  setDatabase(db: Database): void;
  getReceipt(browser: string, request: string): Receipt | undefined;
  saveReceipt(browser: string, request: string, receipt: Receipt): void;
  saveCredential(account: string, credential: Credential): void;
};
export type BranchStore = {
  read(): Database | Promise<Database>;
  credential(account: string): Credential | undefined | Promise<Credential | undefined>;
  change<T>(work: (transaction: StoreTransaction) => T): T | Promise<T>;
};

type Snapshot = { db: Database; credentials: Record<string, Credential>; receipts: Record<string, Receipt> };
type Row = { revision: number; snapshot: Snapshot };

export function supabaseStore(url: string, key: string, initial: () => Snapshot, relational = false): BranchStore {
  const project = URL.parse(url);
  if (project?.protocol !== 'https:' || project.origin !== url || !/^sb_secret_[\w-]+$/.test(key)) {
    throw new Error('Use the HTTPS Supabase project URL and a server-only sb_secret_ key.');
  }
  const endpoint = new URL('/rest/v1/appliance_branch_state', project);
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  const branchFilter = '?branch_id=eq.' + encodeURIComponent(BRANCH);

  async function request<T = Row[]>(query: string, options?: RequestInit, rpc?: string): Promise<T> {
    try {
      const response = await fetch(rpc ? new URL('/rest/v1/rpc/' + rpc, endpoint) : endpoint.href + query, {
        ...options, headers: { ...headers, ...options?.headers }, redirect: 'manual', signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error('Supabase returned HTTP ' + response.status);
      return await response.json() as T;
    } catch (error) {
      throw Object.assign(new Error('Supabase is unavailable. Check the project settings and database migration.', { cause: error }), { code: 'SUPABASE' });
    }
  }

  function rpc<T>(name: string, args: object) {
    return request<T>('', { method: 'POST', body: JSON.stringify(args) }, name);
  }

  async function load(): Promise<Row> {
    if (relational) {
      const [row] = await rpc<Row[]>('appliance_read_store', { p_branch: BRANCH });
      if (!row) throw Object.assign(new Error('The Supabase store migration is missing.'), { code: 'SUPABASE' });
      return row;
    }
    const query = branchFilter + '&select=revision,snapshot';
    const [existing] = await request(query);
    if (existing) return existing;
    await request('?on_conflict=branch_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ branch_id: BRANCH, revision: 0, snapshot: initial() }),
    });
    const [created] = await request(query);
    if (!created) throw Object.assign(new Error('Supabase did not save the branch data.'), { code: 'SUPABASE' });
    return created;
  }

  return {
    async read() { return (await load()).snapshot.db; },
    async credential(account) { return (await load()).snapshot.credentials[account]; },
    async change(work) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { revision, snapshot } = await load();
        let modified = false;
        const result = work({
          db: snapshot.db,
          setDatabase(db) { snapshot.db = db; modified = true; },
          getReceipt(browser, request) { return snapshot.receipts[browser + ':' + request]; },
          saveReceipt(browser, request, receipt) { snapshot.receipts[browser + ':' + request] = receipt; modified = true; },
          saveCredential(account, credential) { snapshot.credentials[account] = credential; modified = true; },
        });
        if (!modified) return result;
        if (relational) {
          if (await rpc<boolean>('appliance_write_store', { p_branch: BRANCH, p_revision: revision, p_snapshot: snapshot })) return result;
          continue;
        }
        const rows = await request(branchFilter + '&revision=eq.' + revision + '&select=revision', {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ revision: revision + 1, snapshot }),
        });
        if (rows.length === 1) return result;
      }
      throw Object.assign(new Error('The store changed concurrently. Retry the operation.'), { code: 'SUPABASE_CONFLICT' });
    },
  };
}
