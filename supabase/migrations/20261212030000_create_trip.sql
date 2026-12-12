-- Keep the trip-name and destination edge whitespace in sync with the frontend.
-- The original name length and date ordering checks already apply to all rows.
alter table public.trips
  add constraint trips_name_trimmed check (
    name <> '' and name = btrim(name, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF')
  ) not valid,
  add constraint trips_supported_currency check (
    currency in ('USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN', 'NGN')
  ) not valid,
  add constraint trips_destination_valid check (
    destination is null or (
      char_length(destination) between 1 and 120 and
      destination = btrim(destination, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF')
    )
  ) not valid;

-- Audit each check separately. Verification also reports unvalidated constraints after deploy.
do $$
declare
  constraint_name text;
begin
  foreach constraint_name in array array['trips_name_trimmed', 'trips_supported_currency', 'trips_destination_valid']
  loop
    begin
      execute format('alter table public.trips validate constraint %I', constraint_name);
    exception when check_violation then
      raise warning 'Legacy trip rows prevent validating %. Existing rows were preserved.', constraint_name;
    end;
  end loop;
end;
$$;

-- Private even to members who can select every field of their trip.
create table private.trip_creation_requests (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  fingerprint bytea not null
);
alter table private.trip_creation_requests enable row level security;
revoke all on private.trip_creation_requests from public, anon, authenticated;

create function private.prepare_trip_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and not exists (select 1 from public.profiles where id = new.created_by) then
    raise exception 'A profile is required to create a trip' using errcode = 'PT412';
  end if;
  new.destination := nullif(btrim(new.destination, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF'), '');
  return new;
end;
$$;
revoke all on function private.prepare_trip_write() from public, anon, authenticated;

create trigger trips_prepare_write
  before insert or update of destination on public.trips
  for each row execute function private.prepare_trip_write();

create function private.trip_request_fingerprint(text, text, date, date, text)
returns bytea
language sql
stable
set search_path = ''
as $$
  select sha256(convert_to(jsonb_build_array($1, $2, $3, $4, $5)::text, 'UTF8'));
$$;
revoke all on function private.trip_request_fingerprint(text, text, date, date, text) from public, anon, authenticated;

create function private.remember_trip_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.trip_creation_requests (trip_id, fingerprint)
    values (new.id, private.trip_request_fingerprint(
      new.name, new.destination, new.start_date, new.end_date, new.currency::text));
  return new;
end;
$$;
revoke all on function private.remember_trip_request() from public, anon, authenticated;

create trigger trips_remember_request
  after insert on public.trips
  for each row execute function private.remember_trip_request();

-- The function needs privileged access only to create as the caller and compare the
-- private fingerprint. Keep the public table's RLS and grants unchanged. The caller
-- cannot choose created_by or recover a trip belonging to any other user.
create function public.create_trip(
  p_trip_id uuid,
  p_name text,
  p_currency text,
  p_destination text default null,
  p_start_date date default null,
  p_end_date date default null,
  p_expected_creator uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  request_hash bytea;
  original_hash bytea;
begin
  if caller_id is null or (p_expected_creator is not null and caller_id <> p_expected_creator) then
    raise exception 'Sign in to create a trip' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = caller_id) then
    raise exception 'A profile is required to create a trip' using errcode = 'PT412';
  end if;
  -- Check the text before writing to char(3), which can discard padding.
  if p_currency is null or p_currency not in ('USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN', 'NGN') then
    raise exception 'Unsupported trip currency' using errcode = '23514';
  end if;
  p_destination := nullif(btrim(p_destination, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF'), '');
  request_hash := private.trip_request_fingerprint(p_name, p_destination, p_start_date, p_end_date, p_currency);

  if not exists (select 1 from public.trips where id = p_trip_id and created_by = caller_id) then
    insert into public.trips (id, name, destination, start_date, end_date, currency, created_by)
      values (p_trip_id, p_name, p_destination, p_start_date, p_end_date, p_currency, caller_id)
      on conflict (id) do nothing;
  end if;

  select request.fingerprint into original_hash
    from public.trips trip
    left join private.trip_creation_requests request on request.trip_id = trip.id
    where trip.id = p_trip_id and trip.created_by = caller_id;
  if not found then
    raise exception 'Trip creation refused' using errcode = '42501';
  end if;
  if original_hash is distinct from request_hash then
    raise exception 'This trip request ID belongs to a different draft' using errcode = 'PT409';
  end if;
  return p_trip_id;
end;
$$;

revoke all on function public.create_trip(uuid, text, text, text, date, date, uuid) from public, anon, authenticated;
grant execute on function public.create_trip(uuid, text, text, text, date, date, uuid) to authenticated;
