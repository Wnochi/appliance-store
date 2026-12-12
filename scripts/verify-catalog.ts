import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { applianceApi } from '../server/api.ts';
import { available, onHand, total } from '../src/shared/domain/domain.ts';
import type { Database } from '../src/shared/domain/types.ts';

const root = resolve(import.meta.dirname, '..');
const env = { ...parseEnv(readFileSync(resolve(root, '.env.local'), 'utf8')), ...process.env };
assert.equal(env.SZKC_STORE, 'relational');
assert(env.SUPABASE_SECRET_KEY);
const api = applianceApi(resolve(root, 'appliance.sqlite'), { url: env.SUPABASE_URL || env.VITE_SUPABASE_URL!, key: env.SUPABASE_SECRET_KEY, relational: true });
const server = createServer((req,res) => void api(req,res,()=>{res.statusCode=404;res.end();}));
await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve));
const address = server.address();
assert(address && typeof address !== 'string');
const origin = 'http://127.0.0.1:' + address.port;
function browser() {
  const cookies = new Map<string,string>();
  return async (path: string, body?: object, expected = 200) => {
    const response = await fetch(origin + '/api/' + path, { method: body ? 'POST' : 'GET', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: [...cookies].map(([k,v])=>k+'='+v).join('; ') }, ...(body ? { body: JSON.stringify(body) } : {}) });
    for (const cookie of response.headers.getSetCookie()) { const [key,value] = cookie.split(';')[0].split('='); if(value) cookies.set(key,value); else cookies.delete(key); }
    const data = await response.json();
    assert.equal(response.status,expected,data.error);
    return data;
  };
}
const manager = browser(), customer = browser();
try {
  await manager('workspace');
  await manager('sign-in',{ audience:'staff',email:'appliance@szkc.test',password:env.SZKC_MANAGER_PASSWORD || 'Test1234!' });
  const initial: Database = (await manager('workspace')).staff;
  const product = initial.products.find(p=>p.id==='DEMO-SZ-AC-001');
  assert(product);
  const existing = initial.orders.find(o=>o.items.some(i=>i.productId===product.id) && initial.customers.some(c=>c.id===o.customerId && c.email==='catalog-check@example.test'));
  if(existing) {
    assert.equal(existing.status,'Completed');
    assert.equal(initial.movements.filter(m=>m.reference===existing.id && m.reason==='Sale').length,1);
    console.log(JSON.stringify({ status:'Previously verified order retained; no additional order created',orderId:existing.id }));
  } else {
    await customer('workspace');
    const command = { type:'checkout',cart:[{productId:product.id,quantity:1}],guest:{name:'Catalog Demo Customer',email:'catalog-check@example.test'},details:{method:'GCash / Maya',delivery:'Pickup',address:'',phone:'00000000000',outcome:'success'} };
    const requestId = crypto.randomUUID();
    const body = { audience:'customer',command,requestId };
    const { orderId } = await customer('commands',body);
    assert(orderId);
    assert.equal((await customer('commands',body)).orderId,orderId);
    const paid: Database = (await manager('workspace')).staff;
    assert.equal(paid.orders.length,initial.orders.length+1);
    const order = paid.orders.find(o=>o.id===orderId)!;
    assert.equal(order.payment,'Paid');
    assert.equal(total(order),product.price);
    assert.equal(available(paid,product.id),available(initial,product.id)-1);
    assert.equal(onHand(paid,product.id),onHand(initial,product.id));
    assert((await customer('workspace')).storefront.orders.some((o:{id:string})=>o.id===orderId));
    for (const action of ['prepare','fulfill']) await manager('commands',{audience:'staff',command:{type:'orderChange',id:orderId,action},requestId:crypto.randomUUID()});
    const final: Database = (await manager('workspace')).staff;
    assert.equal(final.orders.find(o=>o.id===orderId)?.status,'Completed');
    assert.equal(onHand(final,product.id),onHand(initial,product.id)-1);
    assert.equal(available(final,product.id),available(initial,product.id)-1);
    assert.equal(final.movements.filter(m=>m.reference===orderId && m.reason==='Sale').length,1);
    await manager('commands',{audience:'staff',command:{type:'orderChange',id:orderId,action:'fulfill'},requestId:crypto.randomUUID()},400);
    const persisted: Database = (await manager('workspace')).staff;
    assert.equal(onHand(persisted,product.id),onHand(final,product.id));
    const result = { status:'passed', storage:'Supabase relational',orderId,model:product.model,totalPHP:total(order),payment:'Paid',fulfillment:'Fulfilled',before:{onHand:onHand(initial,product.id),available:available(initial,product.id)},afterCheckout:{onHand:onHand(paid,product.id),available:available(paid,product.id)},afterFulfillment:{onHand:onHand(final,product.id),available:available(final,product.id)},duplicateCheckout:'same order; no extra reservation',duplicateFulfillment:'rejected; no extra deduction', suppliers:final.suppliers.length,products:final.products.length };
    writeFileSync(resolve(root,'demo-catalog/verification.json'),JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result));
  }
} finally { await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
