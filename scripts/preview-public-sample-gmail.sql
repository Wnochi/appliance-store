-- Preview the Gmail-style customer aliases returned by GET /api/sales-summary.
-- These aliases are for display. The query leaves stored contacts untouched.
with sample_customers as (
  select id, position, payload->>'name' as customer_name,
    coalesce(nullif(trim(both '.' from regexp_replace(
      lower(regexp_replace(normalize(payload->>'name', NFD), U&'[\0300-\036F]', '', 'g')),
      '[^a-z]+', '.', 'g'
    )), ''), 'customer') as username
  from public.appliance_customers
  where id ~ '^HIST-(V1-C-[0-9]{3}|V2-C-[0-9]{4})$'
), ranked as (
  select *, row_number() over (partition by replace(username, '.', '') order by position, id) as mailbox_number
  from sample_customers
)
select customer_name,
  username || case when mailbox_number > 1 then mailbox_number::text else '' end || '@gmail.com' as email
from ranked
order by position, id;

select 'szkc.appliance.staff@gmail.com' as activity_user;
