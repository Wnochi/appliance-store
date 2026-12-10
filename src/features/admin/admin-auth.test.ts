import test from 'node:test';
import assert from 'node:assert/strict';
import { safeAdminReturn } from './admin-auth.ts';

test('login return destinations only allow known staff pages', () => {
  for (const value of ['admin/reports', 'admin/orders?new=1', 'admin/products?search=LG']) assert.equal(safeAdminReturn(value), value);
  for (const value of [null, '', 'shop/account', 'admin/login', 'admin/unknown', 'https://example.test', '//example.test', 'admin/orders#shop', 'admin/orders\n']) assert.equal(safeAdminReturn(value), 'admin/dashboard');
});
