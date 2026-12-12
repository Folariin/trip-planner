-- The original name length and date ordering checks already apply to all rows.
alter table public.trips
  add constraint trips_name_trimmed check (
    name <> '' and name = btrim(name, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF')
  ) not valid,
  add constraint trips_supported_currency check (
    currency in ('USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN', 'NGN')
  ) not valid,
  add column creation_request_hash bytea;

-- Audit existing rows using the constraints themselves. Validate each clean constraint.
-- If legacy rows violate a check, preserve them and report the constraint for manual review.
do $$
declare
  constraint_name text;
begin
  foreach constraint_name in array array['trips_name_trimmed', 'trips_supported_currency']
  loop
    begin
      execute format('alter table public.trips validate constraint %I', constraint_name);
    exception when check_violation then
      raise warning 'Legacy trip rows prevent validating %. Existing rows were preserved.', constraint_name;
    end;
  end loop;
end;
$$;

-- Stamp the original payload for new trips, independently of future edits. A direct API
-- insert cannot supply a different hash. Existing trips have no creation request.
create function private.guard_trip_creation_request()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.creation_request_hash is distinct from old.creation_request_hash then
      raise exception 'The trip creation request cannot be changed' using errcode = '23514';
    end if;
    return new;
  end if;
  if not exists (select 1 from public.profiles where id = new.created_by) then
    raise exception 'A profile is required to create a trip' using errcode = 'PT412';
  end if;
  new.creation_request_hash := sha256(convert_to(
    jsonb_build_array(new.name, new.destination, new.start_date, new.end_date, new.currency::text)::text, 'UTF8'));
  return new;
end;
$$;
revoke all on function private.guard_trip_creation_request() from public, anon, authenticated;

create trigger trips_guard_creation_request
  before insert or update of creation_request_hash on public.trips
  for each row execute function private.guard_trip_creation_request();

-- The draft UUID is also the trip's primary key. Only one concurrent insert can
-- win. An exact replay recovers the caller's trip even after its details change.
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
declare
  request_hash bytea;
  original_hash bytea;
begin
  if auth.uid() is null then
    raise exception 'Sign in to create a trip' using errcode = '42501';
  end if;

  -- Validate the text before writing to char(3), which can discard padding.
  if p_currency is null or p_currency not in ('USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN', 'NGN') then
    raise exception 'Unsupported trip currency' using errcode = '23514';
  end if;
  request_hash := sha256(convert_to(
    jsonb_build_array(p_name, p_destination, p_start_date, p_end_date, p_currency)::text, 'UTF8'));

  if not exists (
    select 1 from public.trips where id = p_trip_id and created_by = auth.uid()
  ) then
    insert into public.trips (id, name, destination, start_date, end_date, currency)
      values (p_trip_id, p_name, p_destination, p_start_date, p_end_date, p_currency)
      on conflict (id) do nothing;
  end if;

  select creation_request_hash into original_hash
    from public.trips where id = p_trip_id and created_by = auth.uid();
  if not found then
    raise exception 'Trip creation refused' using errcode = '42501';
  end if;
  if original_hash is distinct from request_hash then
    raise exception 'This trip request ID belongs to a different draft' using errcode = 'PT409';
  end if;
  return p_trip_id;
end;
$$;

revoke all on function public.create_trip(uuid, text, text, text, date, date) from public, anon, authenticated;
grant execute on function public.create_trip(uuid, text, text, text, date, date) to authenticated;
