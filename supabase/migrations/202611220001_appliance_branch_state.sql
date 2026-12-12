create table if not exists public.appliance_branch_state (
  branch_id text primary key,
  revision bigint not null default 0 check (revision >= 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object')
);

alter table public.appliance_branch_state enable row level security;
revoke all on table public.appliance_branch_state from public, anon, authenticated;
grant select, insert, update on table public.appliance_branch_state to service_role;
