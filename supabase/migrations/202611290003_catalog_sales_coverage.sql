-- Manual synthetic-data migration: export a current branch backup first.
-- Run the WHOLE file. The final ROLLBACK rehearses only; change it to COMMIT to save.
-- Adds sales only for products with no completed sales in the API's default period.
-- Historical model availability and prices are illustrative, not verified real sales.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
do $$ begin
  perform 1 from public.appliance_store_revision where branch_id='SZKC-APPLIANCE' for update;
  if not found then raise exception 'Branch not found'; end if;
  if not exists (select 1 from public.appliance_audit where id='MIGRATION-CUSTOMER-CONTACTS-1500-V3') then
    raise exception 'Commit the 1500-customer migration first';
  end if;
  if exists (select 1 from public.appliance_audit where id='MIGRATION-CATALOG-SALES-COVERAGE-V1') then
    raise exception 'Catalog sales coverage already applied';
  end if;
end $$;
create temporary table coverage_before on commit drop as
select snapshot from public.appliance_read_store('SZKC-APPLIANCE');
create temporary table coverage_customers on commit drop as
select row_number() over(order by id)::integer n, id, payload from public.appliance_customers
where id ~ '^HIST-V[12]-C-[0-9]+$';
create temporary table coverage_products on commit drop as
select p.id, p.payload, (('x'||substring(md5(p.id),1,8))::bit(32)::bigint) seed
from public.appliance_products p
where not exists (
  select 1 from public.appliance_orders o cross join lateral jsonb_array_elements(o.payload->'items') i
  where o.payload->>'status'='Completed' and o.payload->>'date' between '2023-11-01' and '2026-11-17'
    and i->>'productId'=p.id
);
do $$ begin
  if (select count(*) from coverage_customers)<>1500 then raise exception 'Expected 1500 synthetic customers'; end if;
  if not exists (select 1 from coverage_products) then raise exception 'All products already have completed sales'; end if;
end $$;

-- Each previously unsold product receives 9–18 orders at varied dates across 36 months.
-- Quantities are usually one, occasionally two. Historical prices vary below current retail.
create temporary table coverage_sales on commit drop as
with planned as (
  select p.id product_id, p.payload product, p.seed, s.slot,
    'HIST-COVER-V1-SO-'||substring(md5(p.id),1,16)||'-'||lpad(s.slot::text,2,'0') order_id,
    (date '2023-11-01' + make_interval(months=>floor((s.slot-1)*36.0/(9+p.seed%10))::integer)
      + make_interval(days=>((p.seed+s.slot*7)%23)::integer))::date sale_date,
    case when (p.seed+s.slot)%11=0 then 2 else 1 end quantity,
    round((p.payload->>'price')::numeric * (0.88+((p.seed+s.slot*13)%11)::numeric/100), 2) unit_price,
    ((p.seed+s.slot*137)%1500+1)::integer customer_n
  from coverage_products p cross join lateral generate_series(1,(9+p.seed%10)::integer) s(slot)
)
select p.*, c.id customer_id, c.payload customer,
  jsonb_build_array(jsonb_build_object('productId',p.product_id,'quantity',p.quantity,'price',p.unit_price,'cost',(p.product->>'cost')::numeric)) items
from planned p join coverage_customers c on c.n=p.customer_n;

do $$ begin
  if exists (select 1 from coverage_sales s join public.appliance_orders o on o.id=s.order_id)
    or exists (select 1 from coverage_products p join public.appliance_movements m on m.id='HIST-COVER-V1-OPEN-'||substring(md5(p.id),1,16))
    or exists (select 1 from coverage_sales s join public.appliance_movements m on m.id='HIST-COVER-V1-MV-'||substring(md5(s.order_id),1,20)) then
    raise exception 'Generated ID collision; no existing records will be replaced';
  end if;
end $$;

insert into public.appliance_orders (id,position,payload)
select s.order_id, (select coalesce(max(position),0) from public.appliance_orders)+row_number() over(order by s.sale_date,s.order_id)::integer,
  jsonb_build_object('id',s.order_id,'branchId','SZKC-APPLIANCE','customerId',s.customer_id,'date',s.sale_date::text,
    'items',s.items,'status','Completed','payment','Paid','paymentDate',s.sale_date::text,'paymentRef','PAY-'||s.order_id,
    'method',(array['Cash','GCash / Maya','Credit Card'])[((s.seed+s.slot)%3+1)::integer],
    'fulfillment','Fulfilled','delivery',case when (s.seed+s.slot)%2=0 then 'Pickup' else 'Delivery' end,
    'address',s.customer->>'address','contact',s.customer->>'phone')
from coverage_sales s;
insert into public.appliance_order_items (order_id,product_id,quantity,unit_price,unit_cost)
select order_id,product_id,quantity,unit_price,(product->>'cost')::numeric from coverage_sales;
insert into public.appliance_payments (order_id,status,method,paid_on,reference)
select s.order_id,'Paid',o.payload->>'method',s.sale_date,'PAY-'||s.order_id
from coverage_sales s join public.appliance_orders o on o.id=s.order_id;

-- Opening units exactly cover the added sales, returning each added ledger to zero.
-- No supplier receipts, costs or current stock balances are invented or overwritten.
insert into public.appliance_movements (id,position,payload)
select 'HIST-COVER-V1-OPEN-'||substring(md5(product_id),1,16),
  (select coalesce(max(position),0) from public.appliance_movements)+row_number() over(order by product_id)::integer,
  jsonb_build_object('id','HIST-COVER-V1-OPEN-'||substring(md5(product_id),1,16),'productId',product_id,
    'date','2023-11-01','quantity',sum(quantity),'reason','Opening','reference','Synthetic historical opening for catalog sales coverage')
from coverage_sales group by product_id;
insert into public.appliance_movements (id,position,payload)
select 'HIST-COVER-V1-MV-'||substring(md5(order_id),1,20),
  (select coalesce(max(position),0) from public.appliance_movements)+row_number() over(order by sale_date,order_id)::integer,
  jsonb_build_object('id','HIST-COVER-V1-MV-'||substring(md5(order_id),1,20),'productId',product_id,
    'date',sale_date::text,'quantity',-quantity,'reason','Sale','reference',order_id)
from coverage_sales;

do $$ declare before_snapshot jsonb; after_snapshot jsonb; t text; begin
  select snapshot into before_snapshot from coverage_before;
  select snapshot into after_snapshot from public.appliance_read_store('SZKC-APPLIANCE');
  foreach t in array array['products','suppliers','customers','purchases','claims','installments','audit'] loop
    if before_snapshot->'db'->t <> after_snapshot->'db'->t then raise exception 'Unrelated records changed: %',t; end if;
  end loop;
  foreach t in array array['orders','movements'] loop
    if exists (
      select 1 from jsonb_array_elements(before_snapshot->'db'->t) old_row
      where not exists (select 1 from jsonb_array_elements(after_snapshot->'db'->t) saved where saved=old_row)
    ) then raise exception 'Existing records changed: %',t; end if;
  end loop;
  if before_snapshot->'credentials'<>after_snapshot->'credentials' or before_snapshot->'receipts'<>after_snapshot->'receipts' then raise exception 'Authentication data changed'; end if;
  if jsonb_array_length(after_snapshot->'db'->'orders') <> jsonb_array_length(before_snapshot->'db'->'orders')+(select count(*) from coverage_sales) then raise exception 'Unexpected order count'; end if;
  if exists (
    select 1 from public.appliance_movements where id like 'HIST-COVER-V1-%'
    group by payload->>'productId' having sum((payload->>'quantity')::integer)<>0
  ) then raise exception 'Added movements would change current stock'; end if;
  if exists (select 1 from public.appliance_products p where not exists (
    select 1 from public.appliance_orders o cross join lateral jsonb_array_elements(o.payload->'items') i
    where o.payload->>'status'='Completed' and o.payload->>'date' between '2023-11-01' and '2026-11-17' and i->>'productId'=p.id
  )) then raise exception 'A catalog product still has no completed sales'; end if;
end $$;
insert into public.appliance_audit (id,position,payload)
select 'MIGRATION-CATALOG-SALES-COVERAGE-V1',coalesce(max(position),0)+1,jsonb_build_object(
  'id','MIGRATION-CATALOG-SALES-COVERAGE-V1','date','2026-11-17','timestamp',clock_timestamp(),'actor','User-authorized synthetic sales importer',
  'action','Added synthetic completed sales for previously unsold catalog products across Nov 2023–Oct 2026. Assumed historical model availability and illustrative discounted prices. Matched historical opening units to sales; current stock, reservations, existing records and 1500 synthetic customers preserved.')
from public.appliance_audit;
update public.appliance_store_revision set revision=revision+1 where branch_id='SZKC-APPLIANCE';
select 'Checks passed; final ROLLBACK means rehearsal only' result,
  (select count(*) from coverage_products) newly_sold_products,
  (select count(*) from coverage_sales) added_orders,
  (select sum(quantity*unit_price) from coverage_sales) added_gross_sales,
  (select count(*) from public.appliance_orders) total_orders,
  (select count(*) from public.appliance_products) products_with_sales,
  (select count(*) from coverage_customers) synthetic_customers;
rollback;
