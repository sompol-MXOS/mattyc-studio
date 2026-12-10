-- REVIEW ONLY: apply manually after review. This additive migration provides
-- durable, atomic throttling for the existing shared-passcode admin login.

begin;

create table if not exists public.admin_login_rate_limits (
  identifier text primary key check (identifier ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz not null default now(),
  failure_count integer not null default 0 check (failure_count >= 0),
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists admin_login_rate_limits_updated_idx
  on public.admin_login_rate_limits (updated_at);

alter table public.admin_login_rate_limits enable row level security;
revoke all on public.admin_login_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.admin_login_rate_limits to service_role;

create or replace function public.get_admin_login_rate_limit(target_identifier text)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select coalesce(
    greatest(0, ceil(extract(epoch from (blocked_until - now())))::integer),
    0
  )
  from public.admin_login_rate_limits
  where identifier = target_identifier;
$$;

create or replace function public.record_admin_login_failure(target_identifier text)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_row public.admin_login_rate_limits%rowtype;
  next_count integer;
  next_window timestamptz;
  next_blocked_until timestamptz;
begin
  if target_identifier !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid rate-limit identifier.';
  end if;

  delete from public.admin_login_rate_limits
  where updated_at < now() - interval '1 day';

  insert into public.admin_login_rate_limits (identifier, failure_count)
  values (target_identifier, 0)
  on conflict (identifier) do nothing;

  select * into current_row
  from public.admin_login_rate_limits
  where identifier = target_identifier
  for update;

  if current_row.blocked_until is not null and current_row.blocked_until > now() then
    return greatest(1, ceil(extract(epoch from (current_row.blocked_until - now())))::integer);
  end if;

  if current_row.window_started_at < now() - interval '15 minutes' then
    next_count := 1;
    next_window := now();
  else
    next_count := current_row.failure_count + 1;
    next_window := current_row.window_started_at;
  end if;

  next_blocked_until := case when next_count >= 5 then now() + interval '15 minutes' else null end;

  update public.admin_login_rate_limits
  set failure_count = next_count,
      window_started_at = next_window,
      blocked_until = next_blocked_until,
      updated_at = now()
  where identifier = target_identifier;

  return coalesce(
    greatest(0, ceil(extract(epoch from (next_blocked_until - now())))::integer),
    0
  );
end;
$$;

create or replace function public.clear_admin_login_failures(target_identifier text)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.admin_login_rate_limits where identifier = target_identifier;
$$;

revoke all on function public.get_admin_login_rate_limit(text) from public, anon, authenticated;
revoke all on function public.record_admin_login_failure(text) from public, anon, authenticated;
revoke all on function public.clear_admin_login_failures(text) from public, anon, authenticated;
grant execute on function public.get_admin_login_rate_limit(text) to service_role;
grant execute on function public.record_admin_login_failure(text) to service_role;
grant execute on function public.clear_admin_login_failures(text) to service_role;

commit;
