import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { applianceApi, type HostedApi } from './api.ts';

type Options = {
  dist: string;
  database: string;
  cloud?: Parameters<typeof applianceApi>[1];
  hosted: HostedApi;
  accessPassword: string;
};
const mediaTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
};
const digest = (value: string) => createHash('sha256').update(value).digest();

export function applianceServer(options: Options) {
  if (options.accessPassword && (options.accessPassword.length < 24 || options.accessPassword.length > 256 || options.hosted.passwords.includes(options.accessPassword))) {
    throw new Error('Set SZKC_PREVIEW_PASSWORD to a unique access password between 24 and 256 characters.');
  }
  const expected = options.accessPassword ? digest('Basic ' + Buffer.from('preview:' + options.accessPassword).toString('base64')) : null;
  const root = resolve(options.dist);
  const api = applianceApi(options.database, options.cloud, options.hosted);
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (expected) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (req.url === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(req.method === 'HEAD' ? undefined : 'ok');
    }
    if (expected && !timingSafeEqual(expected, digest(req.headers.authorization ?? ''))) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="ApplianceStore Preview", charset="UTF-8"' });
      return res.end('Preview credentials required.');
    }
    try {
      const pathname = decodeURIComponent((req.url || '/').split('?')[0]);
      if (pathname.startsWith('/api/')) {
        // The API matches the raw URL. Accept canonical API paths only.
        if (pathname !== req.url?.split('?')[0]) { res.writeHead(404); return res.end(); }
        return await api(req, res, () => { res.writeHead(404); res.end(); });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
      const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!pathname.startsWith('/') || !file.startsWith(root + sep) || !mediaTypes[extname(file)]) {
        res.writeHead(404); return res.end();
      }
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': mediaTypes[extname(file)], 'Content-Length': info.size });
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(file);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
}
