import { loadEnv } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
const env=loadEnv('development',process.cwd(),['SUPABASE_','VITE_SUPABASE_URL']);
const r=await fetch(new URL('/rest/v1/rpc/appliance_read_store',env.SUPABASE_URL||env.VITE_SUPABASE_URL),{method:'POST',headers:{apikey:env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'},body:JSON.stringify({p_branch:'SZKC-APPLIANCE'})});
if(!r.ok)throw Error(`HTTP ${r.status}`);
const [row]=await r.json();mkdirSync('private-backups',{recursive:true});writeFileSync('private-backups/before-realistic-history.json',JSON.stringify(row),{flag:'wx'});
const db=row.snapshot.db; console.log(JSON.stringify({revision:row.revision,products:db.products.length,demoProductIds:db.products.filter(p=>p.id.startsWith('DEMO-')).length,otherProductIds:db.products.filter(p=>!p.id.startsWith('DEMO-')).map(p=>p.id).slice(0,4),orders:db.orders.length,customers:db.customers.length,historyCustomers:db.customers.filter(c=>c.id.startsWith('HIST-')).length,historyProducts:new Set(db.orders.filter(o=>o.id.startsWith('HIST-')).flatMap(o=>o.items.map(i=>i.productId))).size}));
