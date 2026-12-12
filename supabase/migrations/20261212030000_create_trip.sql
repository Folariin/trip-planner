-- Keep existing rows readable even if they predate the app's input rules.
-- The original name length and date ordering checks already apply to all rows.
alter table public.trips
  add constraint trips_name_trimmed check (
    name <> '' and name = btrim(name, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF')
  ) not valid,
  add constraint trips_supported_currency check (
    currency in ('USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN', 'NGN')
  ) not valid;

create function private.require_trip_creator_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = new.created_by) then
    raise exception 'A profile is required to create a trip' using errcode = 'PT412';
  end if;
  return new;
end;
$$;
revoke all on function private.require_trip_creator_profile() from public, anon, authenticated;

create trigger trips_require_creator_profile
  before insert on public.trips
  for each row execute function private.require_trip_creator_profile();

-- The draft UUID is also the trip's primary key. Only one insert and organizer trigger can
-- succeed, even when requests overlap. A replay can recover only the caller's own trip.
-- The function runs with the caller's existing grants and RLS policies.
create function public.create_trip(
  p_trip_id uuid,
  p_name text,
  p_currency text,
  p_destination text default null,
  p_start_date date default null,
  p_end_date date default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to create a trip' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.trips where id = p_trip_id and created_by = auth.uid()
  ) then
    return p_trip_id;
  end if;

  -- Validate the text before writing to char(3), which can discard padding.
  if p_currency is null or p_currency not in ('USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN', 'NGN') then
    raise exception 'Unsupported trip currency' using errcode = '23514';
  end if;

  insert into public.trips (id, name, destination, start_date, end_date, currency)
    values (p_trip_id, p_name, p_destination, p_start_date, p_end_date, p_currency)
    on conflict (id) do nothing;

  if not exists (
    select 1 from public.trips where id = p_trip_id and created_by = auth.uid()
  ) then
    raise exception 'Trip creation refused' using errcode = '42501';
  end if;
  return p_trip_id;
end;
$$;

revoke all on function public.create_trip(uuid, text, text, text, date, date) from public, anon, authenticated;
grant execute on function public.create_trip(uuid, text, text, text, date, date) to authenticated;
