import { access } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostedApiOptions } from './api.ts';
import { supabaseStore } from './branch-store.ts';
import { applianceServer } from './production.ts';

const env = process.env;
const hosted = hostedApiOptions(env);
const database = env.SZKC_DB_PATH || ':memory:';
if (database !== ':memory:' && !isAbsolute(database)) throw new Error('SZKC_DB_PATH must be an absolute file path when set.');
const port = Number(env.PORT || '8080');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
await access(resolve(dist, 'index.html'));
if (database !== ':memory:') await access(dirname(database));
async function connectHostedStore() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || env.SZKC_STORE !== 'relational') {
    throw new Error('Set SUPABASE_URL, SUPABASE_SECRET_KEY, and SZKC_STORE=relational.');
  }
  const cloud = { url: env.SUPABASE_URL, key: env.SUPABASE_SECRET_KEY, relational: true };
  const store = supabaseStore(cloud.url, cloud.key, () => {
    throw new Error('Hosted storage requires the existing relational store.');
  }, true);
  try {
    await store.read();
  } catch {
    throw new Error('Cannot read the Supabase relational store. Verify the project URL, server key, and appliance_read_store migration.');
  }
  return cloud;
}
const server = applianceServer({
  dist, database, hosted,
  accessPassword: env.SZKC_PREVIEW_PASSWORD || '',
  cloud: await connectHostedStore(),
});
server.listen(port, '0.0.0.0', () => console.log('ApplianceStore is listening on port ' + port));
