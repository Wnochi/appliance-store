import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const out = new URL('demo-catalog/', root);
const previous = JSON.parse(await readFile(new URL('catalog.json', out), 'utf8'));
const feedUrl = 'https://www.smappliance.com/products.json?limit=250';
const response = await fetch(feedUrl);
assert(response.ok, 'Retailer catalog unavailable');
const feed = (await response.json()).products;
// Explicit product handles keep each existing inventory identity stable.
const selections = [
  ['AC', 'hsn-u09isa-lg-1hp-inv-split-ac', 'HSN/U09ISA', 'LG 1 HP Dual Inverter Split-Type Air Conditioner', '1 HP', 'Split type'],
  ['AC', 'cw-u1221vph-panasonic-1-5hp-inv-wnd-std-ac', 'CW-U1221VPH', 'Panasonic 1.5 HP Inverter Window Air Conditioner', '1.5 HP', 'Window type'],
  ['AC', 'tac-18cwi-uje2-tcl-2hp-iot-wndw-inv-ac-full-dc', 'TAC-18CWI/UJE2', 'TCL 2 HP Inverter Window Air Conditioner', '2 HP', 'Window type'],
  ['AC', 'tac-25csd-kei2-tcl-2-5hp-ai-split-inv-ac-full-dc', 'TAC-25CSD/KEI2', 'TCL 2.5 HP AI Inverter Split-Type Air Conditioner', '2.5 HP', 'Split type'],
  ['REF', 'rvt-b093mc-9-3cuft-lg-tmnf-inv-ref', 'RVT-B093MC', 'LG 9.3 cu. ft. Top-Mount Inverter Refrigerator', '9.3 cu. ft.', 'Top freezer'],
  ['REF', 'nr-xz590hgkp-18-3cuft-panasonic-french-door-inv-ref', 'NR-XZ590HGKP', 'Panasonic 18.3 cu. ft. French-Door Inverter Refrigerator', '18.3 cu. ft.', 'French door'],
  ['REF', 'rs70f65qnwtc-22-8cuft-samsung-sbs-inv-ref', 'RS70F65QNWTC', 'Samsung 22.8 cu. ft. Side-by-Side Inverter Refrigerator', '22.8 cu. ft.', 'Side by side'],
  ['REF', 'rf65db90b022tc-24cuft-samsung-bespoke-french-door', 'RF65DB90B022TC', 'Samsung 24 cu. ft. Bespoke French-Door Refrigerator', '24 cu. ft.', 'French door'],
  ['WM', 'fv1208s4w-lg-8kg-frontload-inv-ai-washer', 'FV1208S4W', 'LG 8 kg Front-Load AI Inverter Washing Machine', '8 kg', 'Front load'],
  ['WM', 't2185vbtb-lg-8-5kg-topload-smart-inv-wm', 'T2185VBTB', 'LG 8.5 kg Top-Load Smart Inverter Washing Machine', '8.5 kg', 'Top load'],
  ['WM', 'twa120-p430dw-tcl-12kg-inv-topload-wm', 'TWA120-P430DW', 'TCL 12 kg Inverter Top-Load Washing Machine', '12 kg', 'Top load'],
  ['WM', 'na-s24dw1bph-panasonic-12-7kg-combi-inv-wm', 'NA-S24DW1BPH', 'Panasonic 12/7 kg Inverter Washer Dryer', '12 kg wash / 7 kg dry', 'Washer dryer'],
  ['TV', 'ls32h5000fgxxp-samsung-32-hd-smart-tv-60hz', 'LS32H5000FGXXP', 'Samsung 32-inch HD Smart TV', '32 inch', 'Smart TV'],
  ['TV', 'led-43qf72k-skyworth-43-qled-google-tv', '43QF72K', 'Skyworth 43-inch QLED Google TV', '43 inch', 'Google TV'],
  ['TV', 'led-50q72k-skyworth-50-4k-qled-google-tv', '50Q72K', 'Skyworth 50-inch 4K QLED Google TV', '50 inch', 'Google TV'],
  ['TV', 'ua55m70hagxxp-samsung-55-miniled-4k-smart-tv', 'UA55M70HAGXXP', 'Samsung 55-inch Mini LED 4K Smart TV', '55 inch', 'Smart TV'],
  ['SA', 'sk-701g-camel-1-8l-silver-rice-cooker', 'SK-701G', 'Camel 1.8 L Rice Cooker', '1.8 L', 'Rice cooker'],
  ['SA', 'ms2595dis-lg-25l-smart-inverter-microwave-oven', 'MS2595DIS', 'LG 25 L Smart Inverter Microwave Oven', '25 L', 'Microwave oven'],
  ['SA', 'kf754-70w-acerpure-chef-5-5l-wht-2-in-1-air-fryer', 'KF754-70W', 'Acerpure Chef 5.5 L Air Fryer', '5.5 L', 'Air fryer'],
  ['SA', 'idx-3210c-imarflex-2-burner-in', 'IDX-3210C', 'Imarflex Two-Burner Induction Cooker', '2 burners', 'Induction cooker'],
];
await mkdir(new URL('public/products/catalog/', root), { recursive: true });
const products = [], sources = [], indices = {};
for (const [code, handle, model, name, capacity, type] of selections) {
  const source = feed.find(p => p.handle === handle);
  assert(source?.images?.length, 'Missing retailer model/photo: ' + model);
  const index = indices[code] = (indices[code] || 0) + 1;
  const old = previous.products.find(p => p.id === `DEMO-SZ-${code}-${String(index).padStart(3, '0')}`);
  assert(old, 'Missing original inventory identity');
  const variant = source.variants.find(v => Number(v.price) > 0);
  assert(variant, 'Missing reference price');
  const sourceUrl = 'https://www.smappliance.com/products/' + handle;
  // Locally store the exact listing image. Copyright stays with its owner.
  const imageUrl = new URL(source.images[0].src);
  imageUrl.searchParams.set('width', '900');
  const image = await fetch(imageUrl);
  assert(image.ok && image.headers.get('content-type')?.startsWith('image/'), 'Image unavailable: ' + model);
  const contentType = image.headers.get('content-type');
  const extension = contentType.includes('png') ? '.png' : contentType.includes('webp') ? '.webp' : '.jpg';
  const src = '/products/catalog/' + code.toLowerCase() + '-' + index + extension;
  await writeFile(new URL('public' + src, root), Buffer.from(await image.arrayBuffer()));
  const price = Math.round(Number(variant.price) / 10) * 10;
  const product = { ...old, name, model, brand: source.vendor, capacity, price, cost: Math.round(price * 0.76 / 10) * 10,
    description: `${source.vendor} ${model}. ${capacity} ${type.toLowerCase()}.`,
    photo: { src, alt: `${source.vendor} ${model} ${type}`, source: sourceUrl, representative: false, author: `${source.vendor} / SM Appliance`, license: 'Product image source', licenseUrl: sourceUrl, changes: 'Image from the matching product listing; copyright remains with its owner.' },
    specs: { capacity, type, ...(code === 'TV' ? { display: /QLED/.test(name) ? 'QLED' : /Mini LED/.test(name) ? 'Mini LED' : 'LED' } : {}), demo: false },
  };
  delete product.fulfillment;
  products.push(product);
  sources.push({ model, brand: source.vendor, name, source: sourceUrl, image: source.images[0].src, referencePricePHP: Number(variant.price), samplePricePHP: price, sampleCostPHP: product.cost, retrievedOn: '2026-11-22' });
}
const suppliers = previous.suppliers.map(s => ({ ...s, name: s.name.replace(/ \(Demo\)$/, '') }));
const opening = previous.opening.map(m => ({ ...m, model: products.find(p => p.id === m.productId).model }));
const catalog = { ...previous, importId: 'REAL-CATALOG-V2', products, suppliers, opening, notes: 'Real products and matching listing photos. Selling prices are rounded reference prices; unit costs, opening stock and supplier arrangements are illustrative, not actual inventory or trade relationships.' };
await writeFile(new URL('catalog.json', out), JSON.stringify(catalog, null, 2) + '\n');
await writeFile(new URL('sources.json', out), JSON.stringify(sources, null, 2) + '\n');
const csv = rows => rows.map(row => row.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',')).join('\n') + '\n';
await writeFile(new URL('products.csv', out), csv([['model','name','brand','category','supplier','pricePHP','costPHP','reorder','openingStock','photo','source'], ...products.map((p,i) => [p.model,p.name,p.brand,p.category,suppliers.find(s=>s.id===p.supplierId).name,p.price,p.cost,p.reorder,opening[i].quantity,p.photo.src,p.photo.source])]));
await writeFile(new URL('suppliers.csv', out), csv([Object.keys(suppliers[0]), ...suppliers.map(s => Object.values(s))]));
await writeFile(new URL('opening-stock.csv', out), csv([Object.keys(opening[0]), ...opening.map(o=>Object.values(o))]));
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const cards = products.map((p,i) => `<article><img src="../public${p.photo.src}" alt="${escape(p.photo.alt)}"><h2>${escape(p.name)}</h2><p><b>${escape(p.model)}</b> · ${escape(p.category)}</p><p>${escape(suppliers.find(s=>s.id===p.supplierId).name)}</p><p>Price ₱${p.price.toLocaleString('en-PH')} · Cost ₱${p.cost.toLocaleString('en-PH')}</p><p>Opening stock ${opening[i].quantity} · Reorder at ${p.reorder}</p><p class="credit"><a href="${escape(p.photo.source)}">Product and photo source</a> · ${escape(p.photo.author)}. Copyright remains with its owner.</p></article>`).join('\n');
await writeFile(new URL('review.html', out), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SZKC Product Catalog</title><style>body{font:16px system-ui;background:#faf7f2;color:#292323;max-width:1400px;margin:auto;padding:24px}h1{color:#702f42}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(285px,1fr));gap:20px}article{background:white;border:1px solid #d9d0ca;border-radius:12px;padding:18px}img{width:100%;height:230px;object-fit:contain}h2{font-size:19px}.credit{font-size:13px}a{color:#702f42}</style><h1>SZKC Product Catalog</h1><p>20 real appliance models with matching product photos. Prices, unit costs, supplier arrangements and opening quantities are sample values. References checked November 22, 2026.</p><div class="grid">${cards}</div></html>`);
await writeFile(new URL('public/products/catalog/SOURCES.md', root), '# Catalog product and photo sources\n\nImages are from the matching SM Appliance listings. Copyright remains with the respective owner; source attribution does not imply a license or supplier relationship. No Creative Commons license is claimed.\n\n' + sources.map(s => `- ${s.brand} ${s.model}: [Product and photo source](${s.source}). Checked ${s.retrievedOn}.`).join('\n') + '\n');
console.log(JSON.stringify({ products: products.length, suppliers: suppliers.length, images: sources.length, catalog: 'demo-catalog/review.html' }));
