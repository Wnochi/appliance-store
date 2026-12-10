import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { applianceApi } from '../server/api.ts';

// This rehearsal deliberately bypasses environment-selected remote stores.
const empty = process.argv.includes('--empty');
const testPayments = process.argv.includes('--test-payments');
const port = testPayments ? 4180 : empty ? 4179 : 4178;
const api = applianceApi(':memory:', undefined, undefined, !empty);
const server = await createServer({
  configFile: false,
  mode: testPayments ? 'test' : 'production',
  plugins: [react(), { name: 'isolated-appliance-api', configureServer(server) { server.middlewares.use(api); } }],
  server: { host: '127.0.0.1', port, strictPort: true, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.sqlite*', '**/private-backups/**'] } },
});
await server.listen();
console.log(`Isolated SQLite rehearsal: http://127.0.0.1:${port} (in-memory records; no remote business backend).`);
