-- Manual migration. Run the WHOLE file in Supabase SQL Editor.
-- Default is a rollback rehearsal. Change only the final ROLLBACK to COMMIT to save.
-- Synthetic data only: model introduction dates and contact ownership are not verified.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  perform 1 from public.appliance_store_revision where branch_id = 'SZKC-APPLIANCE' for update;
  if not found then raise exception 'Branch not found'; end if;
  if exists (select 1 from public.appliance_audit where id = 'MIGRATION-REALISTIC-HISTORY-V2') then
    raise exception 'Already migrated; do not run again';
  end if;
  if (select count(*) from public.appliance_products where id like 'DEMO-SZ-%') <> 20 then
    raise exception 'Expected the original 20 DEMO-SZ product IDs; review changed catalog';
  end if;
  if (select count(*) from public.appliance_customers where id ~ '^HIST-V1-C-[0-9]+$') <> 96 then
    raise exception 'Expected 96 generated customers; review changed history';
  end if;
  if (select count(*) from public.appliance_orders where id like 'HIST-V1-%') <> 2998 then
    raise exception 'Expected 2998 generated orders; review changed history';
  end if;
  if exists (select 1 from public.appliance_credentials where id like 'HIST-V1-C-%') then
    raise exception 'A generated customer has login credentials; review before changing contacts';
  end if;
end $$;

-- Retain pre-change rows for checks. No rows are deleted by this migration.
create temporary table realism_before on commit drop as
select snapshot->'db' as db from public.appliance_read_store('SZKC-APPLIANCE');
create temporary table product_rename on commit drop as
select id old_id, substring(id from 6) new_id from public.appliance_products where id like 'DEMO-SZ-%';
do $$ begin
  if exists (select 1 from product_rename m join public.appliance_products p on p.id = m.new_id) then
    raise exception 'New product ID already exists';
  end if;
end $$;

-- Defer the product foreign keys inside this transaction, then restore their settings.
create temporary table realism_fks on commit drop as
select conrelid::regclass table_name, conname, condeferrable, condeferred
from pg_constraint where contype = 'f' and confrelid = 'public.appliance_products'::regclass;
do $$ declare c record; begin
  for c in select * from realism_fks loop
    execute format('alter table %s alter constraint %I deferrable initially deferred', c.table_name, c.conname);
  end loop;
end $$;
update public.appliance_products p set id = m.new_id, payload = jsonb_set(p.payload, '{id}', to_jsonb(m.new_id))
from product_rename m where p.id = m.old_id;
update public.appliance_order_items i set product_id = m.new_id from product_rename m where i.product_id = m.old_id;

-- Replace exact JSON string values, including nested purchase/order items and audit references.
do $$ declare t text; m record; begin
  foreach t in array array['appliance_orders','appliance_purchases','appliance_movements','appliance_claims','appliance_audit','appliance_installments'] loop
    for m in select * from product_rename loop
      execute format('update public.%I set payload = replace(payload::text, $1, $2)::jsonb where position($1 in payload::text) > 0', t)
        using to_jsonb(m.old_id)::text, to_jsonb(m.new_id)::text;
    end loop;
  end loop;
end $$;
set constraints all immediate;
do $$ declare c record; begin
  for c in select * from realism_fks loop
    execute format('alter table %s alter constraint %I %s', c.table_name, c.conname,
      case when not c.condeferrable then 'not deferrable' when c.condeferred then 'deferrable initially deferred' else 'deferrable initially immediate' end);
  end loop;
end $$;

-- 1600 distinct customer profiles support a plausible mix of first and repeat purchases.
-- Existing real/guest customer records and their login IDs are preserved.
create temporary table realism_customers (n integer primary key, id text unique, payload jsonb) on commit drop;
insert into realism_customers (n, id, payload)
select substring(id from '[0-9]+$')::integer, id, payload from public.appliance_customers where id ~ '^HIST-V1-C-[0-9]+$';
insert into realism_customers (n, id, payload)
select n, 'HIST-V2-C-' || lpad(n::text, 4, '0'), jsonb_build_object(
  'id', 'HIST-V2-C-' || lpad(n::text, 4, '0'),
  'name', (array['Andrea','Angela','Anna','Beatriz','Bianca','Camille','Carla','Catherine','Christine','Diana','Elaine','Erika','Gabrielle','Isabel','Janine','Jasmine','Joanna','Julia','Katrina','Kimberly','Adrian','Angelo','Anton','Carlo','Christian','Daniel','David','Enrico','Francis','Gabriel','Ivan','Jerome','Joshua','Kevin','Luis','Marco','Miguel','Nathan','Paolo','Rafael'])[((n-1)%40)+1] || ' ' ||
  (array['Aguilar','Alcantara','Alvarez','Bautista','Cabrera','Castillo','Castro','Chua','Cruz','De Leon','Del Rosario','Dela Cruz','Diaz','Domingo','Espino','Fernandez','Flores','Garcia','Gonzales','Gutierrez','Hernandez','Lim','Lopez','Manalo','Mendoza','Mercado','Navarro','Ocampo','Pascual','Ramos','Reyes','Rivera','Salazar','Santiago','Santos','Soriano','Tan','Torres','Valdez','Villanueva'])[((n-1)/40)+1])
from generate_series(97,1600) n;
update realism_customers set payload = payload || jsonb_build_object(
  'email', regexp_replace(lower(payload->>'name'), '[^a-z0-9]+', '.', 'g') || '.' || n || '@example.test',
  'phone', (array['0917','0918','0919','0920','0927','0928','0935','0947','0956','0998'])[(n%10)+1] || lpad(((n*7919+4309827)%10000000)::text, 7, '0'),
  'address', (10+(n*37)%390)::text || ' ' || (array['Mabini Street','Rizal Avenue','Bonifacio Street','Sampaguita Street','Narra Street','Molave Street','Acacia Street','Rosal Street'])[(n%8)+1] || ', ' ||
  (array['Brgy. Bagong Pag-asa, Quezon City','Brgy. Santo Cristo, Quezon City','Brgy. Plainview, Mandaluyong','Brgy. San Isidro, Makati','Brgy. Kapitolyo, Pasig','Brgy. Marikina Heights, Marikina'])[(n%6)+1]);
do $$ begin
  if exists (select 1 from realism_customers c join public.appliance_customers p using(id) where c.n > 96) then
    raise exception 'Generated customer ID collision';
  end if;
  if (select count(distinct payload->>'email') from realism_customers) <> 1600
     or (select count(distinct payload->>'phone') from realism_customers) <> 1600 then
    raise exception 'Duplicate synthetic contacts';
  end if;
end $$;
update public.appliance_customers p set payload = c.payload from realism_customers c where p.id = c.id;
insert into public.appliance_customers (id, position, payload)
select id, (select coalesce(max(position),0) from public.appliance_customers) + n - 96, payload from realism_customers where n > 96;

with ranked as (
  select id, ((row_number() over (order by md5(id)) - 1) % 1600 + 1)::integer n
  from public.appliance_orders where id like 'HIST-V1-%'
)
update public.appliance_orders o set payload = o.payload || jsonb_build_object('customerId', c.id, 'contact', c.payload->>'phone', 'address', c.payload->>'address')
from ranked r join realism_customers c using(n) where o.id = r.id;

-- Historical receipts keep their dates/stock; purchase placement precedes supplier delivery.
update public.appliance_purchases p set payload = p.payload || jsonb_build_object(
  'date', ((p.payload->>'receivedDate')::date - greatest(1, (s.payload->>'leadDays')::integer))::text,
  'expected', p.payload->>'receivedDate')
from public.appliance_suppliers s
where p.supplier_id = s.id and p.id like 'HIST-V1-%' and p.payload->>'status' = 'Received';

-- Assert unchanged order amounts, transaction dates, payments and quantities.
do $$ declare old_db jsonb; begin
  select db into old_db from realism_before;
  if (select count(*) from public.appliance_orders) <> jsonb_array_length(old_db->'orders') then raise exception 'Order count changed'; end if;
  if (select count(*) from public.appliance_products) <> jsonb_array_length(old_db->'products') then raise exception 'Product count changed'; end if;
  if exists (
    select 1 from jsonb_array_elements(old_db->'orders') b join public.appliance_orders o on o.id=b->>'id'
    where (o.payload - 'items' - 'customerId' - 'contact' - 'address') <> (b - 'items' - 'customerId' - 'contact' - 'address')
    or (select sum((i->>'quantity')::numeric*(i->>'price')::numeric) from jsonb_array_elements(o.payload->'items') i)
       <> (select sum((i->>'quantity')::numeric*(i->>'price')::numeric) from jsonb_array_elements(b->'items') i)
  ) then raise exception 'Order financials changed'; end if;
  if exists (
    select 1 from jsonb_array_elements(old_db->'customers') c join public.appliance_customers p on p.id=c->>'id'
    where c->>'id' not like 'HIST-V1-C-%' and p.payload <> c
  ) then raise exception 'Existing real customer changed'; end if;
  if exists (
    select 1 from jsonb_array_elements(old_db->'movements') m join public.appliance_movements p on p.id=m->>'id'
    where (m - 'productId') <> (p.payload - 'productId')
  ) then raise exception 'Stock ledger changed'; end if;
  if exists (select 1 from public.appliance_order_items i join public.appliance_orders o on o.id=i.order_id
    where not exists (select 1 from jsonb_array_elements(o.payload->'items') j where j->>'productId'=i.product_id and (j->>'quantity')::integer=i.quantity and (j->>'price')::numeric=i.unit_price and (j->>'cost')::numeric=i.unit_cost)) then
    raise exception 'Order item projection mismatch';
  end if;
end $$;
insert into public.appliance_audit (id, position, payload)
select 'MIGRATION-REALISTIC-HISTORY-V2', coalesce(max(position),0)+1, jsonb_build_object(
  'id','MIGRATION-REALISTIC-HISTORY-V2','date','2026-11-17','timestamp',clock_timestamp(), 'actor','User-authorized data migration',
  'action','Renamed 20 DEMO-SZ product IDs to SZ IDs, including references. Improved synthetic history with 1600 customers, name-based example.test emails, varied fictional phone/address data and supplier lead times. Preserved sales amounts, dates, stock and real accounts. Product availability remains an assumption.')
from public.appliance_audit;
update public.appliance_store_revision set revision=revision+1 where branch_id='SZKC-APPLIANCE';

select 'Checks passed; save only by changing the final ROLLBACK to COMMIT' result,
  (select count(*) from public.appliance_products) products,
  (select count(*) from public.appliance_products where id like 'DEMO-SZ-%') old_product_ids,
  (select count(*) from public.appliance_orders) orders,
  (select count(distinct substring(payload->>'date',1,7)) from public.appliance_orders where id like 'HIST-V1-%' and payload->>'status'='Completed') historical_months,
  (select count(*) from public.appliance_customers where id like 'HIST-%') synthetic_customers;
rollback;
