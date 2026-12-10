import { parseDatabase } from '../../features/storefront/shopping.ts';
import type { Database } from './types.ts';

export const DATABASE_KEY = 'szkc-appliance-demo-v1';
export type WorkingDatabase = { db: Database; unsaved: boolean };

export function saveDemoChange(current: WorkingDatabase, storage: Pick<Storage, 'getItem' | 'setItem'> | null, change: (db: Database) => Database): WorkingDatabase {
  let baseline = current.db;
  if (storage && !current.unsaved) {
    let raw: string | null = null;
    try { raw = storage.getItem(DATABASE_KEY); } catch { /* Keep working from the current records. */ }
    if (raw) baseline = parseDatabase(raw);
  }
  const db = change(baseline);
  if (storage) {
    try { storage.setItem(DATABASE_KEY, JSON.stringify(db)); return { db, unsaved: false }; }
    catch { /* Retain all unsaved changes as the baseline for the next action. */ }
  }
  return { db, unsaved: true };
}
