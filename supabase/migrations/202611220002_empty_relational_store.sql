-- Run the entire file as a single SQL Editor query.
begin;
create table if not exists public.appliance_store_revision (
  branch_id text primary key,
  revision bigint not null default 0
);
insert into public.appliance_store_revision (branch_id) values ('SZKC-APPLIANCE') on conflict (branch_id) do nothing;

create table if not exists public.appliance_suppliers (
  id text primary key,
  position integer not null,
  payload jsonb not null
);

create table if not exists public.appliance_customers (
  id text primary key,
  position integer not null,
  payload jsonb not null
);

create table if not exists public.appliance_products (
  id text primary key,
  position integer not null,
  payload jsonb not null,
  supplier_id text generated always as (payload->>'supplierId') stored not null references public.appliance_suppliers(id)
);

create table if not exists public.appliance_orders (
  id text primary key,
  position integer not null,
  payload jsonb not null,
  customer_id text generated always as (payload->>'customerId') stored not null references public.appliance_customers(id)
);

create table if not exists public.appliance_purchases (
  id text primary key,
  position integer not null,
  payload jsonb not null,
  supplier_id text generated always as (payload->>'supplierId') stored not null references public.appliance_suppliers(id)
);

create table if not exists public.appliance_movements (
  id text primary key,
  position integer not null,
  payload jsonb not null,
  product_id text generated always as (payload->>'productId') stored not null references public.appliance_products(id)
);

create table if not exists public.appliance_claims (
  id text primary key,
  position integer not null,
  payload jsonb not null,
  order_id text generated always as (payload->>'orderId') stored not null references public.appliance_orders(id),
  product_id text generated always as (payload->>'productId') stored not null references public.appliance_products(id)
);

create table if not exists public.appliance_installments (
  id text primary key,
  position integer not null,
  payload jsonb not null,
  order_id text generated always as (payload->>'orderId') stored not null references public.appliance_orders(id)
);

create table if not exists public.appliance_audit (
  id text primary key,
  position integer not null,
  payload jsonb not null
);

create table if not exists public.appliance_credentials (
  id text primary key,
  position integer not null,
  payload jsonb not null
);

create table if not exists public.appliance_receipts (
  id text primary key,
  position integer not null,
  payload jsonb not null
);

create table if not exists public.appliance_order_items (
  order_id text not null references public.appliance_orders(id),
  product_id text not null references public.appliance_products(id),
  quantity integer not null check (quantity > 0),
  unit_price numeric not null check (unit_price >= 0),
  unit_cost numeric not null check (unit_cost >= 0),
  primary key (order_id, product_id)
);

create table if not exists public.appliance_payments (
  order_id text primary key references public.appliance_orders(id),
  status text not null check (status in ('Pending','Paid','Failed','Refunded')),
  method text not null,
  paid_on date,
  reference text
);

alter table public.appliance_store_revision enable row level security;
revoke all on table public.appliance_store_revision from public, anon, authenticated;
alter table public.appliance_suppliers enable row level security;
revoke all on table public.appliance_suppliers from public, anon, authenticated;
alter table public.appliance_customers enable row level security;
revoke all on table public.appliance_customers from public, anon, authenticated;
alter table public.appliance_products enable row level security;
revoke all on table public.appliance_products from public, anon, authenticated;
alter table public.appliance_orders enable row level security;
revoke all on table public.appliance_orders from public, anon, authenticated;
alter table public.appliance_purchases enable row level security;
revoke all on table public.appliance_purchases from public, anon, authenticated;
alter table public.appliance_movements enable row level security;
revoke all on table public.appliance_movements from public, anon, authenticated;
alter table public.appliance_claims enable row level security;
revoke all on table public.appliance_claims from public, anon, authenticated;
alter table public.appliance_installments enable row level security;
revoke all on table public.appliance_installments from public, anon, authenticated;
alter table public.appliance_audit enable row level security;
revoke all on table public.appliance_audit from public, anon, authenticated;
alter table public.appliance_credentials enable row level security;
revoke all on table public.appliance_credentials from public, anon, authenticated;
alter table public.appliance_receipts enable row level security;
revoke all on table public.appliance_receipts from public, anon, authenticated;
alter table public.appliance_order_items enable row level security;
revoke all on table public.appliance_order_items from public, anon, authenticated;
alter table public.appliance_payments enable row level security;
revoke all on table public.appliance_payments from public, anon, authenticated;

create or replace function public.appliance_read_store(p_branch text)
returns table (revision bigint, snapshot jsonb)
language sql stable security definer set search_path = ''
as $$
  select r.revision, jsonb_build_object(
    'db', jsonb_build_object('version', 1,
      'suppliers', coalesce((select jsonb_agg(payload order by position) from public.appliance_suppliers), '[]'::jsonb),
      'customers', coalesce((select jsonb_agg(payload order by position) from public.appliance_customers), '[]'::jsonb),
      'products', coalesce((select jsonb_agg(payload order by position) from public.appliance_products), '[]'::jsonb),
      'orders', coalesce((select jsonb_agg(payload order by position) from public.appliance_orders), '[]'::jsonb),
      'purchases', coalesce((select jsonb_agg(payload order by position) from public.appliance_purchases), '[]'::jsonb),
      'movements', coalesce((select jsonb_agg(payload order by position) from public.appliance_movements), '[]'::jsonb),
      'claims', coalesce((select jsonb_agg(payload order by position) from public.appliance_claims), '[]'::jsonb),
      'installments', coalesce((select jsonb_agg(payload order by position) from public.appliance_installments), '[]'::jsonb),
      'audit', coalesce((select jsonb_agg(payload order by position) from public.appliance_audit), '[]'::jsonb)
    ),
    'credentials', coalesce((select jsonb_object_agg(id, payload) from public.appliance_credentials), '{}'::jsonb),
    'receipts', coalesce((select jsonb_object_agg(id, payload) from public.appliance_receipts), '{}'::jsonb)
  )
  from public.appliance_store_revision r where r.branch_id = p_branch;
$$;

create or replace function public.appliance_write_store(p_branch text, p_revision bigint, p_snapshot jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update public.appliance_store_revision
  set revision = revision + 1
  where branch_id = p_branch and revision = p_revision;
  if not found then return false; end if;

  insert into public.appliance_suppliers as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'suppliers') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_customers as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'customers') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_products as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'products') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_orders as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'orders') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_purchases as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'purchases') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_movements as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'movements') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_claims as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'claims') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_installments as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'installments') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_audit as current_rows (id, position, payload)
  select value->>'id', ordinality::integer, value
  from jsonb_array_elements(p_snapshot->'db'->'audit') with ordinality
  on conflict (id) do update set position = excluded.position, payload = excluded.payload
  where (current_rows.position, current_rows.payload) is distinct from (excluded.position, excluded.payload);

  insert into public.appliance_order_items (order_id, product_id, quantity, unit_price, unit_cost)
  select o.id, item->>'productId', (item->>'quantity')::integer, (item->>'price')::numeric, (item->>'cost')::numeric
  from public.appliance_orders o cross join lateral jsonb_array_elements(o.payload->'items') item
  on conflict (order_id, product_id) do nothing;

  insert into public.appliance_payments as payments (order_id, status, method, paid_on, reference)
  select id, payload->>'payment', payload->>'method', (payload->>'paymentDate')::date, payload->>'paymentRef'
  from public.appliance_orders
  on conflict (order_id) do update set status = excluded.status, method = excluded.method, paid_on = excluded.paid_on, reference = excluded.reference
  where (payments.status, payments.method, payments.paid_on, payments.reference) is distinct from (excluded.status, excluded.method, excluded.paid_on, excluded.reference);

  insert into public.appliance_credentials (id, position, payload)
  select key, 0, value from jsonb_each(p_snapshot->'credentials')
  on conflict (id) do nothing;

  insert into public.appliance_receipts (id, position, payload)
  select key, 0, value from jsonb_each(p_snapshot->'receipts')
  on conflict (id) do nothing;

  delete from public.appliance_audit a
  where not exists (select 1 from jsonb_array_elements(p_snapshot->'db'->'audit') entry where entry->>'id' = a.id);
  return true;
end;
$$;

revoke all on function public.appliance_read_store(text) from public, anon, authenticated;
revoke all on function public.appliance_write_store(text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.appliance_read_store(text) to service_role;
grant execute on function public.appliance_write_store(text, bigint, jsonb) to service_role;
commit;

