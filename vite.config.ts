import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin, type ViteDevServer, type PreviewServer } from 'vite';
import react from '@vitejs/plugin-react';
import { applianceApi } from './server/api.ts';

function applianceBackend(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), ['SZKC_', 'SUPABASE_', 'VITE_SUPABASE_URL']);
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SECRET_KEY;
  const relational = env.SZKC_STORE === 'relational';
  const cloud = url && key ? { url, key, relational } : undefined;
  const attach = (server: ViteDevServer | PreviewServer) => {
    if (relational && !cloud) throw new Error('The relational store needs the Supabase URL and server-only secret key.');
    if (key && !url) throw new Error('Set SUPABASE_URL to the Supabase project URL.');
    if (url && !key) console.warn('Using SQLite locally. Set server-only SUPABASE_SECRET_KEY to enable Supabase.');
    server.middlewares.use(applianceApi(resolve(env.SZKC_DB_PATH || 'appliance.sqlite'), cloud));
  };
  return { name: 'appliance-backend', configureServer: attach, configurePreviewServer: attach };
}

export default defineConfig(({ mode }) => ({ plugins: [react(), applianceBackend(mode)], server: { host: '127.0.0.1', fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.sqlite*', '**/private-backups/**'] } }, preview: { host: '127.0.0.1' } }));
