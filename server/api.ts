import { scryptSync } from 'node:crypto';
import { openDatabase } from './database.ts';
import { supabaseStore, type BranchStore, type Credential, type Receipt } from './branch-store.ts';
import { createApi, newToken, staffAccounts, type HostedApi } from './http-api.ts';

export { hostedApiOptions, type HostedApi } from './http-api.ts';

export function applianceApi(path: string, cloud?: { url: string; key: string; relational?: boolean }, hosted?: HostedApi, seed = true) {
  const staff = staffAccounts(hosted);
  const { sql, read, write, transaction } = openDatabase(path, seed && !cloud?.relational);
  const findCredential = sql.prepare('SELECT salt, hash FROM credentials WHERE account = ?');
  const insertCredential = sql.prepare('INSERT OR IGNORE INTO credentials VALUES (?, ?, ?)');
  const lookupSession = sql.prepare('SELECT account FROM sessions WHERE token = ? AND expires > ?');
  const removeSession = sql.prepare('DELETE FROM sessions WHERE token = ?');
  const sample = !hosted && read().customers.find(c => c.id === 'C-001');
  const samples = [...staff.map(p => ({ account: p.email, password: p.password })), ...(sample ? [{ account: sample.id, password: process.env.SZKC_SAMPLE_PASSWORD || 'SampleAlex123!' }] : [])];
  transaction(() => {
    for (const entry of samples) {
      const current = findCredential.get(entry.account);
      if (current && (!hosted || scryptSync(entry.password, String(current.salt), 64).toString('hex') === current.hash)) continue;
      const salt = newToken();
      if (current) {
        sql.prepare('DELETE FROM credentials WHERE account = ?').run(entry.account);
        sql.prepare('DELETE FROM sessions WHERE account = ?').run(entry.account);
      }
      insertCredential.run(entry.account, salt, scryptSync(entry.password, salt, 64).toString('hex'));
    }
  });

  const branch: BranchStore = cloud ? supabaseStore(cloud.url, cloud.key, () => transaction(() => ({
    db: read(),
    credentials: Object.fromEntries(sql.prepare("SELECT account, salt, hash FROM credentials WHERE account NOT LIKE '%@%'").all().map(row => [row.account, { salt: row.salt, hash: row.hash }])) as Record<string, Credential>,
    receipts: Object.fromEntries(sql.prepare('SELECT browser, request, command, response FROM receipts').all().map(row => [row.browser + ':' + row.request, { command: row.command, response: JSON.parse(String(row.response)) }])) as Record<string, Receipt>,
  })), cloud.relational) : {
    read,
    credential: account => findCredential.get(account) as Credential | undefined,
    change: work => transaction(() => {
      const db = read();
      return work({
        db,
        setDatabase: next => write(db, next),
        getReceipt(browser, request) {
          const row = sql.prepare('SELECT command, response FROM receipts WHERE browser = ? AND request = ?').get(browser, request);
          return row ? { command: String(row.command), response: JSON.parse(String(row.response)) } : undefined;
        },
        saveReceipt(browser, request, receipt) {
          sql.prepare('INSERT INTO receipts VALUES (?, ?, ?, ?)').run(browser, request, receipt.command, JSON.stringify(receipt.response));
        },
        saveCredential: (account, credential) => { insertCredential.run(account, credential.salt, credential.hash); },
      });
    }),
  };

  return createApi({
    branch, hosted, staff,
    staffCredential: account => findCredential.get(account) as Credential | undefined,
    sampleCustomerId: sample && !cloud?.relational && !process.env.SZKC_SAMPLE_PASSWORD ? sample.id : undefined,
    sessions: {
      get: (token, now) => String(lookupSession.get(token, now)?.account ?? ''),
      remove: token => removeSession.run(token),
      save(token, account, now, expires) {
        sql.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
        sql.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(token, account, expires);
      },
    },
  });
}
