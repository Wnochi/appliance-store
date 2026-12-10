import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifySuperadminHandoff(token: string, secret: string, accountId: string, now: number) {
  if (Buffer.byteLength(secret) < 32 || !accountId || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  const [header, payload, signature] = parts;
  const expected = createHmac('sha256', secret).update(header + '.' + payload).digest();
  const received = Buffer.from(signature, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const { alg } = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    const { iss, aud, sub, dept, iat, exp, jti } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const seconds = Math.floor(now / 1000);
    if (alg !== 'HS256' || iss !== 'szkc-portal' || aud !== 'szkc-appliance' || sub !== accountId || dept !== 'super') return null;
    if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp) || iat > seconds + 5 ||
        exp <= seconds || exp <= iat || exp - iat > 60) return null;
    if (typeof jti !== 'string' || !/^[a-f0-9-]{36}$/.test(jti)) return null;
    return { id: jti, expires: exp * 1000 };
  } catch {
    return null;
  }
}
