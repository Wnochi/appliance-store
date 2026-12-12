const pages = new Set(['dashboard', 'products', 'inventory', 'orders', 'customers', 'payments', 'purchasing', 'suppliers', 'returns', 'reports', 'activity', 'accounts']);

export function safeAdminReturn(value: string | null): string {
  if (!value) return 'admin/dashboard';
  const path = value.split('?')[0];
  return /^admin\/[a-z]+$/.test(path) && pages.has(path.slice(6)) && !/[\r\n#]/.test(value) ? value : 'admin/dashboard';
}
