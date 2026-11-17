import { BRANCH, DEMO_DATE, HISTORY_START, type Database, type Product, type Category, type Item } from './types.ts';

const catalog: [string, string, string, Category, number, string][] = [
  ['LG', 'Dual Inverter Air Conditioner', 'LG-DI-15HP', 'Air Conditioners', 35900, '1.5 HP'],
  ['Samsung', 'WindFree Inverter Air Conditioner', 'SAM-WF-10HP', 'Air Conditioners', 32900, '1.0 HP'],
  ['Carrier', 'Aura Inverter Air Conditioner', 'CAR-AU-20HP', 'Air Conditioners', 41900, '2.0 HP'],
  ['Daikin', 'D-Smart King Air Conditioner', 'DAI-DSK-15HP', 'Air Conditioners', 37800, '1.5 HP'],
  ['LG', 'French Door Refrigerator', 'LG-FD-25CU', 'Refrigerators', 74500, '25 cu. ft.'],
  ['Samsung', 'Bespoke Refrigerator', 'SAM-BS-12CU', 'Refrigerators', 41900, '12 cu. ft.'],
  ['Panasonic', 'Prime Fresh Refrigerator', 'PAN-PF-11CU', 'Refrigerators', 27900, '11 cu. ft.'],
  ['Condura', 'No Frost Refrigerator', 'CON-NF-10CU', 'Refrigerators', 24500, '10 cu. ft.'],
  ['LG', 'AI Direct Drive Front Load Washer', 'LG-AI-11KG', 'Washing Machines', 35900, '11 kg'],
  ['Samsung', 'EcoBubble Front Load Washer', 'SAM-EB-12KG', 'Washing Machines', 31900, '12 kg'],
  ['Panasonic', 'StainMaster Top Load Washer', 'PAN-SM-10KG', 'Washing Machines', 21800, '10 kg'],
  ['Electrolux', 'UltimateCare Front Load Washer', 'ELX-UC-8KG', 'Washing Machines', 26900, '8 kg'],
  ['Sony', 'Bravia X80L 4K Television', 'SNY-X80L-55', 'Televisions', 39900, '55-inch 4K'],
  ['LG', 'OLED evo C3 Television', 'LG-C3-65', 'Televisions', 124900, '65-inch OLED'],
  ['Samsung', 'Crystal UHD Television', 'SAM-CU-43', 'Televisions', 22900, '43-inch 4K'],
  ['TCL', 'C645 QLED Television', 'TCL-C645-55', 'Televisions', 29900, '55-inch QLED'],
  ['Panasonic', 'Inverter Microwave', 'PAN-IM-23L', 'Small Appliances', 7200, '23 L'],
  ['Philips', 'Essential Air Fryer', 'PHI-AF-62L', 'Small Appliances', 8900, '6.2 L'],
  ['Tefal', 'Easy Fry Oven', 'TEF-EF-9L', 'Small Appliances', 10900, '9 L'],
  ['Hanabishi', 'Induction Cooker', 'HAN-IC-2000', 'Small Appliances', 2900, '2000 W'],
];
export function makeSeed(): Database {
  let state = 41723;
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
  const names = ['Alex Rivera', 'Jamie Flores', 'Sam Reyes', 'Taylor Cruz', 'Robin Santos', 'Casey Lim', 'Morgan Garcia', 'Drew Mendoza', 'Jules Tan', 'Francis Bautista', 'Charlie Aquino', 'Kai Ramos'];
  const suppliers = ['LG Electronics Philippines', 'Samsung Appliance Distribution', 'Metro Appliance Supply', 'Panasonic Philippines', 'Home Essentials Trading'].map((name, i) => ({ id: `SUP-${i + 1}`, name, email: `supplier${i + 1}@example.test`, phone: `02 8555 ${String(1000 + i)}`, leadDays: 3 + i }));
  const products: Product[] = catalog.map(([brand, name, model, category, price, capacity], i) => ({ id: `P-${String(i + 1).padStart(3, '0')}`, name: `${brand} ${name}`, brand, model, category, price, cost: Math.round(price * .69 / 100) * 100, reorder: category === 'Small Appliances' ? 10 : 5, supplierId: suppliers[i % suppliers.length].id, capacity, description: `Thoughtful design meets everyday reliability. The ${brand} ${name.toLowerCase()} brings dependable performance and a little more comfort to your home.`, active: true, warranty: 12 }));
  const customers = Array.from({ length: 96 }, (_, i) => ({ id: `C-${String(i + 1).padStart(3, '0')}`, name: i < names.length ? names[i] : `${names[i % names.length].split(' ')[0]} ${['Dela Cruz', 'Villanueva', 'Mercado', 'Pascual', 'Navarro', 'Castillo', 'Soriano', 'Valdez'][Math.floor(i / names.length) - 1]}`, email: `customer${i + 1}@example.test`, phone: `0917 555 ${String(1000 + i)}`, address: `${12 + i} Sample Street, Quezon City` }));
  const db: Database = { version: 1, products, customers, suppliers, orders: [], movements: [], purchases: [], claims: [], installments: [], audit: [] };
  const stock: Record<string, number> = {};
  const held: Record<string, number> = {};
  let move = 0;
  const movement = (productId: string, date: string, quantity: number, reason: Database['movements'][number]['reason'], reference: string) => { stock[productId] = (stock[productId] || 0) + quantity; db.movements.push({ id: `MV-${++move}`, productId, date, quantity, reason, reference }); };
  products.forEach(p => movement(p.id, HISTORY_START, 10 + Math.floor(random() * 14), 'Opening', 'Opening balance'));
  let orderNumber = 0;
  let purchaseNumber = 0;
  for (let time = Date.parse(`${HISTORY_START}T00:00:00Z`); time <= Date.parse(`${DEMO_DATE}T00:00:00Z`); time += 86400000) {
    const date = new Date(time).toISOString().slice(0, 10);
    const month = Number(date.slice(5, 7));
    const growth = (Number(date.slice(0, 4)) - 2023) * .35;
    const daily = 1 + Math.floor(random() * (3 + growth + ([3, 4, 5, 11, 12].includes(month) ? 2 : 0)));
    for (let n = 0; n < daily; n++) {
      const id = `SO-${date.slice(0, 4)}-${String(++orderNumber).padStart(5, '0')}`;
      const customer = customers[Math.floor(random() * customers.length)];
      const product = products[Math.floor(random() * products.length)];
      const quantity = random() > .92 ? 2 : 1;
      const cancelled = random() < .055;
      const current = date >= '2026-11-14' && random() < .65;
      if (stock[product.id] - (held[product.id] || 0) < quantity + 2) {
        const po = `PO-${date.slice(0, 4)}-${String(++purchaseNumber).padStart(4, '0')}`;
        const units = 12 + Math.floor(random() * 14);
        db.purchases.push({ id: po, date, expected: date, receivedDate: date, supplierId: product.supplierId, status: 'Received', items: [{ productId: product.id, quantity: units, price: product.price, cost: product.cost }] });
        movement(product.id, date, units, 'Receipt', po);
      }
      const price = Math.round(product.price * (.9 + (Number(date.slice(0, 4)) - 2023) * .025) / 100) * 100;
      const items: Item[] = [{ productId: product.id, quantity, price, cost: product.cost }];
      const method = ['Cash', 'GCash / Maya', 'Credit Card'][Math.floor(random() * 3)];
      const paid = !cancelled && (!current || random() > .4);
      db.orders.push({ id, branchId: BRANCH, customerId: customer.id, date, items, status: cancelled ? 'Cancelled' : current ? paid ? 'Processing' : 'Pending' : 'Completed', payment: cancelled ? 'Failed' : paid ? 'Paid' : 'Pending', method, fulfillment: current || cancelled ? 'Unfulfilled' : 'Fulfilled', delivery: random() < .5 ? 'Pickup' : 'Delivery', address: customer.address, contact: customer.phone, ...(paid ? { paymentDate: date, paymentRef: `DEMO-${id}` } : {}) });
      if (!cancelled && !current) movement(product.id, date, -quantity, 'Sale', id);
      if (!cancelled && current) held[product.id] = (held[product.id] || 0) + quantity;
      if (!cancelled && !current && random() < .026) {
        const claimTime = time + (2 + Math.floor(random() * 14)) * 86400000;
        if (claimTime <= Date.parse(`${DEMO_DATE}T00:00:00Z`)) db.claims.push({ id: `RW-${String(db.claims.length + 1).padStart(4, '0')}`, orderId: id, productId: product.id, quantity: 1, date: new Date(claimTime).toISOString().slice(0, 10), type: 'Warranty', reason: 'Appliance needs inspection; sample service record.', status: claimTime > Date.parse('2026-11-01') ? 'Open' : 'Resolved', ...(claimTime > Date.parse('2026-11-01') ? {} : { resolution: 'Inspected and repaired. No stock change.' }) });
      }
    }
  }
  db.orders.filter(o => o.status === 'Pending').slice(-3).forEach((o, i) => { o.method = 'Installment'; db.installments.push({ id: `INS-204${i + 1}`, orderId: o.id, months: i === 1 ? 18 : 12, status: 'Pending', date: o.date }); });
  products.slice(0, 3).forEach((p, i) => db.purchases.push({ id: `PO-2026-D0${i + 1}`, supplierId: p.supplierId, date: '2026-11-14', expected: i ? '2026-11-20' : DEMO_DATE, status: i === 2 ? 'Pending Approval' : 'Approved', items: [{ productId: p.id, quantity: 8 + i * 2, price: p.price, cost: p.cost }] }));
  return db;
}
