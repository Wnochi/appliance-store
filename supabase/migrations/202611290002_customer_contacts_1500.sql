-- Run the WHOLE file in Supabase SQL Editor after exporting a current branch backup.
-- This follows MIGRATION-REALISTIC-HISTORY-V2; do not rerun the earlier migration.
-- Default: rehearsal only. Change the FINAL rollback to commit to save.
-- Gmail addresses and Philippine-format contacts are synthetic, not verified accounts.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  perform 1 from public.appliance_store_revision where branch_id = 'SZKC-APPLIANCE' for update;
  if not found then raise exception 'Branch not found'; end if;
  if not exists (select 1 from public.appliance_audit where id = 'MIGRATION-REALISTIC-HISTORY-V2') then
    raise exception 'The previous realistic-history migration must be committed first';
  end if;
  if exists (select 1 from public.appliance_audit where id = 'MIGRATION-CUSTOMER-CONTACTS-1500-V3') then
    raise exception 'Customer contact migration already applied';
  end if;
end $$;

create temporary table contacts_before on commit drop as
select snapshot from public.appliance_read_store('SZKC-APPLIANCE');
create temporary table contact_profiles (n integer primary key, id text unique not null, payload jsonb not null) on commit drop;
insert into contact_profiles
select substring(id from '[0-9]+$')::integer, id, payload from public.appliance_customers
where id ~ '^HIST-V1-C-[0-9]{3}$' or id ~ '^HIST-V2-C-[0-9]{4}$';

do $$ begin
  if (select count(*) from contact_profiles) <> 1600
     or (select min(n) from contact_profiles) <> 1
     or (select max(n) from contact_profiles) <> 1600 then
    raise exception 'Expected the existing 1600 synthetic profiles numbered 1 through 1600';
  end if;
  if exists (select 1 from public.appliance_credentials c join contact_profiles p on c.id = p.id) then
    raise exception 'Synthetic profile has login credentials; review before changing contacts';
  end if;
  if exists (select 1 from public.appliance_orders o join contact_profiles p on o.customer_id = p.id
    where p.n > 1500 and o.id not like 'HIST-V1-%') then
    raise exception 'A profile to remove has a nonhistorical order; review manually';
  end if;
end $$;

-- Gmail ignores dots, capitalization and +tags; googlemail.com shares Gmail mailboxes.
create temporary table reserved_gmail (mailbox text primary key) on commit drop;
insert into reserved_gmail
select distinct replace(split_part(split_part(lower(c.payload->>'email'), '@', 1), '+', 1), '.', '')
from public.appliance_customers c where not exists (select 1 from contact_profiles p where p.id = c.id)
and split_part(lower(c.payload->>'email'), '@', 2) in ('gmail.com','googlemail.com');

-- Keep existing names unless a Gmail collision requires a plausible middle name.
do $$
declare
  p record;
  candidate_name text;
  candidate_email text;
  candidate_mailbox text;
  attempt integer;
  middle_names text[] := array['Miguel','Isabel','Gabriel','Andrea','Rafael','Camille','Daniel','Louise','Antonio','Beatriz','Paolo','Celine','Luis','Sofia','Manuel','Elena','Jose','Marie','Angelo','Patricia','Carlos','Therese','David','Angela','Enrique','Cristina','Joaquin','Diana','Lorenzo','Gabrielle','Marco','Alicia','Adrian','Monica','Francisco','Teresa','Emilio','Catherine','Nicolas','Victoria'];
begin
  for p in select * from contact_profiles where n <= 1500 order by n loop
    attempt := 0;
    loop
      candidate_name := trim(p.payload->>'name');
      if attempt > 0 then
        -- Insert before the surname, retaining the existing first and last names.
        candidate_name := regexp_replace(candidate_name, ' ([^ ]+)$', ' ' || middle_names[attempt] || ' \1');
      end if;
      candidate_email := trim(both '.' from regexp_replace(lower(translate(candidate_name, 'ÁÉÍÓÚÑáéíóúñ', 'AEIOUNaeioun')), '[^a-z]+', '.', 'g')) || '@gmail.com';
      candidate_mailbox := replace(split_part(candidate_email, '@', 1), '.', '');
      exit when candidate_mailbox <> '' and not exists (select 1 from reserved_gmail r where r.mailbox = candidate_mailbox);
      attempt := attempt + 1;
      if attempt > array_length(middle_names, 1) then raise exception 'Unable to assign a unique name-based Gmail address'; end if;
    end loop;
    insert into reserved_gmail values(candidate_mailbox);
    update contact_profiles set payload = payload || jsonb_build_object('name', candidate_name, 'email', candidate_email) where id = p.id;
  end loop;
end $$;

-- Build the complete mapping before touching orders or removing any customer.
create temporary table contact_reassignment on commit drop as
select p.id old_id, target.id new_id from contact_profiles p
join contact_profiles target on target.n = case when p.n <= 1500 then p.n
  else ((('x' || substring(md5(p.id),1,8))::bit(32)::bigint % 1500) + 1)::integer end;

update public.appliance_customers c set payload = p.payload from contact_profiles p where c.id = p.id and p.n <= 1500;
update public.appliance_orders o set payload = o.payload || jsonb_build_object(
  'customerId', p.id, 'contact', p.payload->>'phone', 'address', p.payload->>'address')
from contact_reassignment m join contact_profiles p on p.id = m.new_id
where o.customer_id = m.old_id and o.id like 'HIST-V1-%';
delete from public.appliance_customers c using contact_profiles p where c.id = p.id and p.n > 1500;

-- Fail and roll back the whole transaction if any preservation check fails.
do $$ declare before_db jsonb; current_snapshot jsonb; current_db jsonb; t text; begin
  select snapshot->'db' into before_db from contacts_before;
  select snapshot into current_snapshot from public.appliance_read_store('SZKC-APPLIANCE');
  current_db := current_snapshot->'db';
  if (select count(*) from public.appliance_customers c join contact_profiles p using(id)) <> 1500 then raise exception 'Wrong synthetic customer count'; end if;
  if jsonb_array_length(current_db->'customers') <> jsonb_array_length(before_db->'customers') - 100 then raise exception 'Wrong total customer count'; end if;
  if exists (select 1 from public.appliance_orders o left join public.appliance_customers c on c.id=o.customer_id where c.id is null) then raise exception 'Orphaned order'; end if;
  if exists (select 1 from contact_profiles p join public.appliance_customers c using(id)
    where c.payload->>'email' !~ '^[a-z]+(\.[a-z]+)*@gmail\.com$') then raise exception 'Invalid or numbered email'; end if;
  if (select count(distinct replace(split_part(c.payload->>'email','@',1),'.','')) from contact_profiles p join public.appliance_customers c using(id)) <> 1500 then raise exception 'Duplicate Gmail mailbox'; end if;
  if exists (select 1 from contact_profiles p join public.appliance_customers c using(id)
    where c.payload->>'phone' !~ '^09[0-9]{9}$' or coalesce(c.payload->>'address','')='') then raise exception 'Invalid synthetic phone or address'; end if;
  if exists (select 1 from jsonb_array_elements(before_db->'customers') b
    left join public.appliance_customers c on c.id=b->>'id'
    where not exists (select 1 from contact_profiles p where p.id=b->>'id')
    and (c.id is null or c.payload <> b)) then raise exception 'Real or guest account changed'; end if;
  if jsonb_array_length(current_db->'orders') <> jsonb_array_length(before_db->'orders') then raise exception 'Order count changed'; end if;
  if exists (select 1 from jsonb_array_elements(before_db->'orders') b
    left join public.appliance_orders o on o.id=b->>'id'
    where o.id is null or (o.payload - 'customerId' - 'contact' - 'address') <> (b - 'customerId' - 'contact' - 'address')
    or ((b->>'id' not like 'HIST-V1-%') and o.payload <> b)) then raise exception 'Order financials or nonhistorical orders changed'; end if;
  foreach t in array array['products','suppliers','movements','purchases','claims','installments','audit'] loop
    if current_db->t <> before_db->t then raise exception 'Unrelated table changed: %', t; end if;
  end loop;
  if current_snapshot->'credentials' <> (select snapshot->'credentials' from contacts_before)
    or current_snapshot->'receipts' <> (select snapshot->'receipts' from contacts_before) then raise exception 'Credentials or request receipts changed'; end if;
end $$;

insert into public.appliance_audit (id, position, payload)
select 'MIGRATION-CUSTOMER-CONTACTS-1500-V3', coalesce(max(position),0)+1, jsonb_build_object(
  'id','MIGRATION-CUSTOMER-CONTACTS-1500-V3','date','2026-11-17','timestamp',clock_timestamp(),
  'actor','User-authorized contact migration',
  'action','Reduced synthetic customer pool from 1600 to 1500 after reassigning historical orders. Created name-based Gmail addresses without digits; added middle names where needed to avoid mailbox collisions. Contacts are fictional and Gmail ownership is unverified. Preserved real accounts, transaction financials, dates and stock.')
from public.appliance_audit;
update public.appliance_store_revision set revision=revision+1 where branch_id='SZKC-APPLIANCE';

select 'Checks passed. Rehearsal only unless the final ROLLBACK is changed to COMMIT.' result,
  (select count(*) from public.appliance_customers c join contact_profiles p using(id)) synthetic_customers,
  (select count(*) from public.appliance_customers) total_customers,
  (select count(*) from public.appliance_orders) orders,
  (select count(*) from public.appliance_products) products,
  (select count(*) from contact_profiles where n>1500) removed_synthetic_profiles;
rollback;
