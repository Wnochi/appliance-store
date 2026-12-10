import { BRANCH, DEMO_DATE, HISTORY_START, type Database } from './domain/types';
import { csvCell } from './domain/domain';

export function download(filename: string, content: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type })); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function exportCsv(filename: string, headers: string[], rows: unknown[][]) { download(filename, '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')); }
export function exportBranch(db: Database) { download(`szkc-branch-${DEMO_DATE}.json`, JSON.stringify({ format: 'szkc-branch-demo-v1', branchId: BRANCH, demoDate: DEMO_DATE, historyStart: HISTORY_START, synthetic: true, ...db }, null, 2), 'application/json'); }
