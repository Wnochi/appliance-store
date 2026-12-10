import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const baseline = await read('demo-catalog/catalog.json');
const feed = (await read('demo-catalog/retailer-feed.json')).products;
const out = new URL('demo-catalog/expansion/', root);
await mkdir(out, { recursive: true });
const mapping = {
  'Air Conditioner': 'Air Conditioners', Refrigerator: 'Refrigerators', Freezer: 'Refrigerators',
  'Washing Machine/Dryer': 'Washing Machines', Television: 'Televisions',
};
const category = p => mapping[p.product_type] || (/DAP|^(Fans|Water Care|Air Cleaner)$/.test(p.product_type) ? 'Small Appliances' : null);
const model = p => p.id === 7982303707343 ? 'LIFE 10S' : p.title.replace(/^LED\s+/i, '').split(/\s+/)[0].replace(/^LED-/, '');
const existing = new Set(baseline.products.map(p => p.model.toUpperCase()));
const candidates = feed.filter(p => category(p) && p.vendor !== 'SM Appliance' && p.vendor !== 'Aham' && p.images.length && Number(p.variants[0]?.price) > 0 && !existing.has(model(p).toUpperCase()));
// Round-robin brand/type groups broadens the selection without favoring feed order.
const groups = Map.groupBy(candidates, p => `${category(p)}|${p.vendor}|${p.product_type}`);
const selected = [];
for (const [name, count] of Object.entries({ 'Air Conditioners': 12, Refrigerators: 12, 'Washing Machines': 12, Televisions: 12, 'Small Appliances': 32 })) {
  const queues = [...groups].filter(([key]) => key.startsWith(name + '|')).map(([, rows]) => [...rows]);
  let remaining = count;
  while (remaining) {
    let found = false;
    for (const queue of queues) {
      const p = queue.shift();
      if (!p || existing.has(model(p).toUpperCase())) continue;
      selected.push(p); existing.add(model(p).toUpperCase()); remaining--; found = true;
      if (!remaining) break;
    }
    assert(found, 'Insufficient unique models for ' + name);
  }
}
const reused = Object.fromEntries(baseline.suppliers.map((s, i) => [['LG', 'Panasonic', 'TCL', 'Samsung', 'Skyworth'][i], s.id]));
const brands = [...new Set([...baseline.products.map(p => p.brand), ...selected.map(p => p.vendor)])].sort();
const suppliers = brands.map(name => ({ id: reused[name] || 'BRAND-SUP-' + name.toUpperCase().replace(/[^A-Z0-9]+/g, '-'), name, email: '', phone: '', leadDays: 0 }));
const supplierId = brand => suppliers.find(s => s.name === brand).id;
const types = { 'Water Care': 'Water dispenser', Fans: 'Fan', 'Air Cleaner': 'Dehumidifier', Freezer: 'Chest freezer', 'Air Conditioner': 'Air conditioner', Refrigerator: 'Refrigerator', 'Washing Machine/Dryer': 'Washer / dryer', Television: 'Television' };
const additions = selected.map(p => {
  const source = 'https://www.smappliance.com/products/' + p.handle;
  const namedTypes = [['GARMENT STEAMER', 'Garment steamer'], ['BREAD TOASTER', 'Bread toaster'], ['OVEN TOASTER', 'Oven toaster'], ['HEATPUMP', 'Heat-pump dryer'], ['FRONT LOAD DRYER', 'Dryer'], ['WASHER DRYER', 'Washer dryer'], ['COMBI', 'Washer dryer'], ['TOPLOAD', 'Top load'], ['FRONTLOAD', 'Front load'], ['SINGLE TUB', 'Single tub'], ['WALL FAN', 'Wall fan'], ['TOWER FAN', 'Tower fan'], ['STAND FAN', 'Stand fan']];
  const type = namedTypes.find(([term]) => p.title.includes(term))?.[1] || types[p.product_type] || p.product_type.replace(/^Consignor /, '').replace(/^DAP - /, '');
  const capacity = p.title.match(/\b\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?\s*(?:CUFT|HP|KG|L|CUPS)\b/i)?.[0] || p.title.match(/\b\d+\s*(?:"|``)/)?.[0].replace(/"|``/, ' inch') || 'Not recorded';
  return { id: 'CATALOG-SM-' + p.id, name: p.title, model: model(p), brand: p.vendor, category: category(p), supplierId: supplierId(p.vendor),
    capacity, price: Math.round(Number(p.variants[0].price)), cost: 0, reorder: 0, active: true, warranty: 0, featured: false,
    description: `${p.vendor} ${model(p)}. ${type}.`,
    specs: { type, ...(capacity ? { capacity } : {}), demo: false },
    photo: { src: `/products/catalog/expanded/${p.id}${new URL(p.images[0].src).pathname.match(/\.(jpg|jpeg|png|webp)$/i)?.[0] || '.jpg'}`, alt: p.title, source, author: `${p.vendor} / SM Appliance`, representative: false,
      license: 'Copyright retained by owner; no reuse license asserted', licenseUrl: source, changes: 'Matching retailer listing image; unmodified.' },
  };
});
await mkdir(new URL('public/products/catalog/expanded/', root), { recursive: true });
for (let offset = 0; offset < additions.length; offset += 4) {
  await Promise.all(additions.slice(offset, offset + 4).map(async (p, index) => {
    const path = new URL('public' + p.photo.src, root);
    try { await access(path); return; } catch { /* Download only missing public assets. */ }
    assert(process.argv.includes('--download'), 'Missing matching photo; run with --download: ' + p.model);
    const response = await fetch(selected[offset + index].images[0].src, { signal: AbortSignal.timeout(30000) });
    assert(response.ok && response.headers.get('content-type')?.startsWith('image/'), 'Matching image unavailable: ' + p.model);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert(bytes.length > 1000, 'Empty product image: ' + p.model);
    await writeFile(path, bytes);
  }));
}
const catalog = { importId: 'BRAND-CATALOG-100-V1', retrievedOn: '2026-11-25',
  notes: '80 additions have no stock movements. New costs, reorder points, warranty months and supplier lead days are unconfirmed (0); contacts are blank. Brand-named records are catalog groupings, not verified trade relationships. Existing product fields are preserved except supplierId. Retail prices are rounded retailer references, not quotations. Original opening balances are deliberately excluded.',
  originalProducts: baseline.products, originalSuppliers: baseline.suppliers, suppliers,
  products: [...baseline.products.map(p => ({ ...p, supplierId: supplierId(p.brand) })), ...additions],
};
assert.equal(catalog.products.length, 100);
assert.equal(new Set(catalog.products.map(p => p.model.toUpperCase())).size, 100);
await writeFile(new URL('catalog.json', out), JSON.stringify(catalog, null, 2) + '\n');
// Keep only the public fields needed to reproduce and review the selected entries.
await writeFile(new URL('sources.json', out), JSON.stringify(selected.map(p => ({ id: p.id, title: p.title, handle: p.handle, vendor: p.vendor, product_type: p.product_type, price: p.variants[0].price, image: p.images[0].src })), null, 2) + '\n');
await writeFile(new URL('public/products/catalog/expanded/SOURCES.md', root), '# Expanded catalog photo sources\n\nRetrieved 2026-11-25 from matching SM Appliance listings. Copyright remains with the respective owner; attribution does not establish a reuse license, official supplier relationship or warranty terms. Images are stored unmodified.\n\n' + selected.map(p => `- ${p.vendor} ${model(p)}: [Product listing](https://www.smappliance.com/products/${p.handle}); [original image](${p.images[0].src}). Local asset: ${additions.find(v => v.id === 'CATALOG-SM-' + p.id).photo.src}.`).join('\n') + '\n');
const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const cards = catalog.products.map(p => `<article><img src="${escape(p.photo.src.startsWith('/') ? '../../public' + p.photo.src : p.photo.src)}" alt="${escape(p.photo.alt)}"><h2>${escape(p.name)}</h2><p>${escape(p.model)} · ${escape(p.category)}</p><p>Brand / supplier: ${escape(p.brand)}</p><p>₱${p.price.toLocaleString('en-PH')} · ${p.id.startsWith('CATALOG-') ? 'New: zero stock; cost and warranty unconfirmed' : 'Existing: preserve stock, prices and metadata'}</p><a href="${escape(p.photo.source)}">Product and photo source</a></article>`).join('\n');
await writeFile(new URL('review.html', out), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>100-product catalog review</title><style>body{font:16px system-ui;max-width:1400px;margin:auto;padding:24px;color:#292323;background:#faf7f2}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:20px}article{background:white;padding:18px;border:1px solid #ddd;border-radius:12px}img{width:100%;height:220px;object-fit:contain}h2{font-size:18px}a{color:#702f42}</style><h1>100-product catalog review</h1><p>20 retained + 80 additions. ${suppliers.length} brand suppliers. No new opening balances. ${escape(catalog.notes)}</p><div class="grid">${cards}</div></html>`);
console.log(JSON.stringify({ products: 100, additions: additions.length, suppliers: suppliers.length, categories: Object.fromEntries(Object.keys(Object.fromEntries(catalog.products.map(p => [p.category, true]))).map(c => [c, catalog.products.filter(p => p.category === c).length])) }));
