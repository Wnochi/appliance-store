import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { handleAsNodeRequest } from 'cloudflare:node';
import { supabaseStore } from './branch-store.ts';
import { createApi, digest, hostedApiOptions, newToken, sessionLifetime, staffAccounts } from './http-api.ts';
import { verifySuperadminHandoff } from './superadmin-sso.ts';
import { sessionKey } from './account-management.ts';
import { writePaused } from './write-policy.ts';

type Statement = {
  bind(...values: (string | number)[]): Statement;
  first<T>(column: string): Promise<T | null>;
  run(): Promise<unknown>;
};

type Env = Record<string, unknown> & {
  AUTH_DB: { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<unknown> };
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  SZKC_STORE?: string;
  SZKC_READ_ONLY?: string;
};

const internalPort = 8080;
const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

function workerApiOptions(env: Env) {
  return hostedApiOptions({
    SZKC_PUBLIC_ORIGIN: String(env.SZKC_PUBLIC_ORIGIN ?? ''),
    SZKC_MANAGER_PASSWORD: String(env.SZKC_MANAGER_PASSWORD ?? ''),
    SZKC_SALES_PASSWORD: String(env.SZKC_SALES_PASSWORD ?? ''),
    SZKC_WAREHOUSE_PASSWORD: String(env.SZKC_WAREHOUSE_PASSWORD ?? ''),
  });
}

function staffSessionScope(passwords: string[]) {
  return 'staff:' + digest(passwords.join(':'));
}

async function redeemSuperadminHandoff(request: Request, env: Env, url: URL) {
  const secret = String(env.APPLIANCE_SSO_SECRET ?? '');
  const accountId = String(env.APPLIANCE_SSO_SUPERADMIN_ID ?? '').trim();
  if (request.method !== 'GET' || !secret || !accountId) {
    return new Response('Not found.', { status: 404, headers: securityHeaders });
  }
  const now = Date.now();
  const handoff = verifySuperadminHandoff(url.searchParams.get('token') ?? '', secret, accountId, now);
  if (!handoff) {
    return new Response('Sign-in link is invalid or expired. Sign in again at the central portal.', { status: 403, headers: securityHeaders });
  }
  const hosted = workerApiOptions(env);
  const manager = staffAccounts(hosted).find(account => account.role === 'manager')!;
  const managerKey = sessionKey(await productionBranch(env).read(), 'staff', manager.email);
  if (!managerKey) return new Response('Account unavailable.', { status: 403, headers: securityHeaders });
  const session = newToken();
  const auth = env.AUTH_DB;
  const replayKey = digest('superadmin-sso:' + handoff.id);
  // The unique handoff key and staff session commit in the same D1 transaction.
  try {
    await auth.batch([
      auth.prepare('DELETE FROM auth_sessions WHERE expires <= ?').bind(now),
      auth.prepare('INSERT INTO auth_sessions (token, account, scope, expires) VALUES (?, CASE WHEN ? > unixepoch() * 1000 THEN ? END, ?, ?)')
        .bind(replayKey, handoff.expires, accountId, 'superadmin-sso', handoff.expires),
      auth.prepare('INSERT INTO auth_sessions (token, account, scope, expires) VALUES (?, ?, ?, ?)')
        .bind(digest(session), managerKey, staffSessionScope(hosted.passwords), now + sessionLifetime * 1000),
    ]);
  } catch (error) {
    const used = await auth.prepare('SELECT token FROM auth_sessions WHERE token = ? AND scope = ?')
      .bind(replayKey, 'superadmin-sso').first<string>('token');
    if (!used && Date.now() < handoff.expires) throw error;
    return new Response('Sign-in link has already been used. Sign in again at the central portal.', { status: 403, headers: securityHeaders });
  }
  return new Response(null, { status: 303, headers: {
    ...securityHeaders,
    Location: '/#admin/dashboard',
    'Set-Cookie': 'szkc_staff=' + session + '; HttpOnly; SameSite=Strict; Secure; Path=/api',
  } });
}

function start(env: Env) {
  if (!env.AUTH_DB) throw new Error('Configure the AUTH_DB binding.');
  const hosted = workerApiOptions(env);
  const branch = productionBranch(env);
  const staff = staffAccounts(hosted);
  const passwordHashes = new Map(staff.map(user => [user.email, Buffer.from(digest(user.password), 'hex')]));
  const staffScope = staffSessionScope(hosted.passwords);
  const customerScope = 'customer';
  const auth = env.AUTH_DB;
  const api = createApi({
    hosted, branch, staff,
    staffCredential: () => undefined,
    verifyStaff(account, password) {
      const hash = account ? passwordHashes.get(account) : undefined;
      return timingSafeEqual(Buffer.from(digest(password), 'hex'), hash ?? Buffer.alloc(32)) && !!hash;
    },
    sessions: {
      async get(token, now, staffSession) {
        return await auth.prepare('SELECT account FROM auth_sessions WHERE token = ? AND expires > ? AND scope = ?')
          .bind(token, now, staffSession ? staffScope : customerScope).first<string>('account') ?? '';
      },
      remove: token => auth.prepare('DELETE FROM auth_sessions WHERE token = ?').bind(token).run(),
      save(token, account, now, expires, staffSession) {
        return auth.batch([
          auth.prepare('DELETE FROM auth_sessions WHERE expires <= ?').bind(now),
          auth.prepare('INSERT INTO auth_sessions (token, account, scope, expires) VALUES (?, ?, ?, ?)')
            .bind(token, account, staffSession ? staffScope : customerScope, expires),
        ]);
      },
    },
  });
  const server = createServer((req, res) => {
    for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
    void api(req, res, () => { res.writeHead(404).end(); }).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  server.listen(internalPort);
}

function productionBranch(env: Env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || env.SZKC_STORE !== 'relational') {
    throw new Error('Configure the Supabase relational store.');
  }
  return supabaseStore(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, () => {
    throw new Error('Only relational storage is supported on Workers.');
  }, true);
}

let started = false;
export default {
  async fetch(request: Request, env: Env) {
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      if (path === '/api/sso') return await redeemSuperadminHandoff(request, env, url);
      if (!started) {
        start(env);
        started = true;
      }
      // Bindings can change while Cloudflare reuses the Node server's isolate.
      if (writePaused(request.method, path, env.SZKC_READ_ONLY)) {
        return Response.json({ error: 'Changes are currently paused. Please try again later.' }, { status: 403, headers: securityHeaders });
      }
      if (path === '/healthz' && (request.method === 'GET' || request.method === 'HEAD')) {
        return new Response(request.method === 'HEAD' ? null : 'ok', { headers: securityHeaders });
      }
      if (!path.startsWith('/api/')) return new Response('Not found.', { status: 404, headers: securityHeaders });
      return await handleAsNodeRequest(internalPort, request);
    } catch {
      return Response.json({ error: 'Worker configuration or runtime error.' }, { status: 503, headers: securityHeaders });
    }
  },
};
