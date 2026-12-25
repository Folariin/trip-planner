-- Application write containment. The database operator manages the singleton
-- through SQL. It is outside all API-facing schemas and has no setter RPC.
create table private.emergency_write_control (
  singleton boolean primary key default true check (singleton),
  frozen boolean not null default false
);
insert into private.emergency_write_control default values;
alter table private.emergency_write_control enable row level security;
revoke all on private.emergency_write_control from public, anon, authenticated, service_role;

create function private.enforce_emergency_write_freeze()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  writes_frozen boolean;
begin
  -- Hold a shared row lock until commit. A separate operator transaction that
  -- enables the freeze waits for prior writers before reporting success.
  select frozen into writes_frozen
  from private.emergency_write_control where singleton
  for share;
  if writes_frozen is distinct from false then
    raise sqlstate 'PT503' using message = 'Trip Planner writes are temporarily paused.';
  end if;
  return null;
end;
$$;
revoke all on function private.enforce_emergency_write_freeze()
  from public, anon, authenticated, service_role;

do $$
declare
  app_table record;
begin
  for app_table in
    select schemaname, tablename
    from pg_catalog.pg_tables
    where schemaname in ('public', 'private')
      and (schemaname, tablename) <> ('private', 'emergency_write_control')
    order by schemaname, tablename
  loop
    execute format(
      'create trigger emergency_write_freeze before insert or update or delete or truncate
       on %I.%I for each statement execute function private.enforce_emergency_write_freeze()',
      app_table.schemaname, app_table.tablename
    );
  end loop;
end;
$$;

-- A cheap, public readiness probe. It returns a constant and never reads
-- trip data. Executing the RPC checks the PostgREST-to-PostgreSQL path.
create function public.check_database_health()
returns boolean
language sql
stable
set search_path = ''
as $$ select true $$;
revoke all on function public.check_database_health() from public, authenticated, service_role;
grant execute on function public.check_database_health() to anon;
