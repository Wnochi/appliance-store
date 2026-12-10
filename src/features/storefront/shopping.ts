import type { Database, Product } from '../../shared/domain/types.ts';
import { validateDatabase } from '../../shared/domain/database-validation.ts';

export function homeProducts(products: Product[]): Product[] {
  const active = products.filter(p => p.active);
  const featured = active.filter(p => p.featured);
  return (featured.length ? featured : active).slice(0, 10);
}

// These are fictional teaching fixtures, never manufacturer specifications.
const samples = [
  ['LG-DI-15HP', '90 × 30 × 22 cm', 'Split type', '1.5 HP', ''],
  ['SAM-WF-10HP', '82 × 29 × 22 cm', 'Split type', '1.0 HP', ''],
  ['CAR-AU-20HP', '100 × 32 × 24 cm', 'Split type', '2.0 HP', ''],
  ['DAI-DSK-15HP', '88 × 30 × 23 cm', 'Split type', '1.5 HP', ''],
  ['LG-FD-25CU', '91 × 179 × 73 cm', 'French door', '25 cu. ft.', ''],
  ['SAM-BS-12CU', '60 × 185 × 67 cm', 'Bottom freezer', '12 cu. ft.', ''],
  ['PAN-PF-11CU', '60 × 170 × 65 cm', 'Top freezer', '11 cu. ft.', ''],
  ['CON-NF-10CU', '58 × 165 × 65 cm', 'Top freezer', '10 cu. ft.', ''],
  ['LG-AI-11KG', '60 × 85 × 62 cm', 'Front load', '11 kg', ''],
  ['SAM-EB-12KG', '60 × 85 × 65 cm', 'Front load', '12 kg', ''],
  ['PAN-SM-10KG', '60 × 100 × 64 cm', 'Top load', '10 kg', ''],
  ['ELX-UC-8KG', '60 × 85 × 58 cm', 'Front load', '8 kg', ''],
  ['SNY-X80L-55', '123 × 78 × 34 cm', 'Television', '55 inch', 'LED / 4K'],
  ['LG-C3-65', '145 × 88 × 23 cm', 'Television', '65 inch', 'OLED / 4K'],
  ['SAM-CU-43', '97 × 62 × 19 cm', 'Television', '43 inch', 'LED / 4K'],
  ['TCL-C645-55', '123 × 77 × 30 cm', 'Television', '55 inch', 'QLED / 4K'],
  ['PAN-IM-23L', '49 × 28 × 39 cm', 'Microwave', '23 L', ''],
  ['PHI-AF-62L', '30 × 33 × 40 cm', 'Air fryer', '6.2 L', ''],
  ['TEF-EF-9L', '33 × 37 × 32 cm', 'Countertop oven', '9 L', ''],
  ['HAN-IC-2000', '28 × 7 × 35 cm', 'Induction cooker', '2000 W', ''],
];
export function enrichProduct(product: Product): Product {
  const index = Number(product.id.replace('P-', '')) - 1;
  const sample = samples[index];
  if (!sample || product.model !== sample[0]) return product;
  return { ...product, specs: product.specs ?? { dimensions: sample[1], type: sample[2], capacity: sample[3], display: sample[4] || undefined, demo: true }, fulfillment: product.fulfillment ?? { pickup: 'Ready in 1–2 business days', delivery: 'Arrives in 3–5 business days', demo: true } };
}
export function parseDatabase(raw: string): Database {
  const data = JSON.parse(raw);
  if (!data || data.version !== 1 || !['products', 'orders', 'customers', 'suppliers', 'purchases', 'claims', 'movements', 'installments', 'audit'].every(key => Array.isArray(data[key]))) throw new Error('Saved records could not be read.');
  validateDatabase(data);
  for (const p of data.products) {
    if (p.specs !== undefined && (!p.specs || typeof p.specs !== 'object' || Array.isArray(p.specs) || !['dimensions', 'type', 'capacity', 'display'].every(k => p.specs[k] === undefined || typeof p.specs[k] === 'string') || (p.specs.demo !== undefined && typeof p.specs.demo !== 'boolean'))) throw new Error('Invalid product specifications.');
    if (p.fulfillment !== undefined && (!p.fulfillment || typeof p.fulfillment.pickup !== 'string' || typeof p.fulfillment.delivery !== 'string' || (p.fulfillment.demo !== undefined && typeof p.fulfillment.demo !== 'boolean'))) throw new Error('Invalid fulfillment information.');
  }
  if (data.customers.some((c: { isGuest?: unknown }) => c.isGuest !== undefined && typeof c.isGuest !== 'boolean')) throw new Error('Invalid guest record.');
  return { ...data, products: data.products.map(enrichProduct) };
}
export const specificationRows = (p: Product): [string, string][] => [
  ['Type', p.specs?.type || 'Unavailable'], ['Capacity / size', p.specs?.capacity || p.capacity],
  ['Dimensions (W × H × D)', p.specs?.dimensions || 'Unavailable'], ...(p.category === 'Televisions' ? [['Display', p.specs?.display || 'Unavailable'] as [string, string]] : []),
];
export type CatalogFilters = { category: string; brand: string; maxPrice: string; inStock: boolean; capacity: string; type: string; display: string };
export const emptyFilters: CatalogFilters = { category: '', brand: '', maxPrice: '', inStock: false, capacity: '', type: '', display: '' };
export function readCatalog(params: URLSearchParams): CatalogFilters {
  return { category: params.get('category') || '', brand: params.get('brand') || '', maxPrice: params.get('maxPrice') || '', inStock: params.get('inStock') === '1', capacity: params.get('capacity') || '', type: params.get('type') || '', display: params.get('display') || '' };
}
export function catalogHash(filters: CatalogFilters, query: string, sort: string) {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value === true ? '1' : String(value)); });
  if (sort !== 'featured') params.set('sort', sort);
  return `#shop/catalog${params.size ? `?${params}` : ''}`;
}
const synonyms: Record<string, string> = { fridge: 'refrigerator', fridges: 'refrigerator', refrigerators: 'refrigerator', aircon: 'air conditioner', aircons: 'air conditioner', ac: 'air conditioner', tv: 'television', tvs: 'television', washer: 'washing machine', washers: 'washing machine', washing: 'washing', televisions: 'television' };
function normalize(text: string) { return text.toLowerCase().replace(/[\W_]+/g, ' ').trim().split(/\s+/).map(word => synonyms[word] || word).join(' '); }
export function matchesSearch(p: Product, query: string) {
  const haystack = normalize([p.name, p.brand, p.model, p.category, p.capacity, ...Object.values(p.specs || {})].join(' '));
  return normalize(query).split(/\s+/).filter(Boolean).every(token => haystack.includes(token));
}
export function comparisonIssue(selected: Product[], product: Product) {
  if (selected.some(p => p.id === product.id)) return '';
  if (selected.length && selected[0].category !== product.category) return 'Compare appliances from the same category. Clear your selection to switch categories.';
  return selected.length >= 3 ? 'You can compare up to 3 appliances. Remove one to add another.' : '';
}

export const catalogPositions = new Map<string, number>();
