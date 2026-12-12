begin;

create table public.appliance_account_profiles (
  branch_id text primary key,
  profiles jsonb not null check (jsonb_typeof(profiles) = 'array')
);
alter table public.appliance_account_profiles enable row level security;
revoke all on public.appliance_account_profiles from public, anon, authenticated;

alter function public.appliance_read_store(text) rename to appliance_read_store_before_account_profiles;
alter function public.appliance_write_store(text, bigint, jsonb) rename to appliance_write_store_before_account_profiles;
revoke execute on function public.appliance_read_store_before_account_profiles(text) from service_role;
revoke execute on function public.appliance_write_store_before_account_profiles(text, bigint, jsonb) from service_role;

create function public.appliance_read_store(p_branch text)
returns table (revision bigint, snapshot jsonb)
language sql security definer set search_path = ''
as $$
  select store.revision, jsonb_set(store.snapshot, '{db,accountProfiles}', coalesce(accounts.profiles, '[]'::jsonb))
  from public.appliance_read_store_before_account_profiles(p_branch) store
  left join public.appliance_account_profiles accounts on accounts.branch_id = p_branch;
$$;

create function public.appliance_write_store(p_branch text, p_revision bigint, p_snapshot jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.appliance_write_store_before_account_profiles(p_branch, p_revision, p_snapshot) then
    return false;
  end if;
  if p_snapshot->'db' ? 'accountProfiles' then
    insert into public.appliance_account_profiles(branch_id, profiles)
    values (p_branch, p_snapshot->'db'->'accountProfiles')
    on conflict (branch_id) do update set profiles = excluded.profiles;
  end if;
  return true;
end;
$$;

revoke all on function public.appliance_read_store(text) from public, anon, authenticated;
revoke all on function public.appliance_write_store(text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.appliance_read_store(text) to service_role;
grant execute on function public.appliance_write_store(text, bigint, jsonb) to service_role;

commit;
