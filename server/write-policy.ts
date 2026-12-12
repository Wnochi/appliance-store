export function writePaused(method: string, pathname: string, setting: unknown) {
  return method === 'POST' && ['/api/register', '/api/commands', '/api/accounts'].includes(pathname) && setting !== 'false';
}
