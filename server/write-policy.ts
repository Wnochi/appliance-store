export function writePaused(method: string, pathname: string, setting: unknown) {
  return method === 'POST' && ['/api/register', '/api/commands'].includes(pathname) && setting !== 'false';
}
