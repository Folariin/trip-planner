-- Trip details are versioned and deletion is unavailable through the public API.
revoke delete on public.trips from public, anon, authenticated;
revoke update (name, destination, start_date, end_date, currency) on public.trips from public, anon, authenticated;

alter table public.trips add column revision integer not null default 1 check (revision > 0);
grant select (revision) on public.trips to authenticated;

create table private.trip_edit_requests (
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null,
  request_id uuid not null,
  fingerprint bytea not null,
  result_revision integer not null,
  primary key (trip_id, actor_id, request_id)
);
alter table private.trip_edit_requests enable row level security;

-- Match ledger lock order for estimates too. Preserve the original API signature and receipts.
alter function public.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb) set schema private;
revoke all on function private.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb)
  from public, anon, authenticated;

create function public.write_itinerary_item(
  p_trip_id uuid, p_request_id uuid, p_actor_id uuid,
  p_item_id uuid default null, p_revision integer default null, p_item jsonb default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or auth.uid() is distinct from p_actor_id
      or not private.is_active_member(p_trip_id, auth.uid()) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  perform 1 from public.trips where id = p_trip_id for key share;
  return private.write_itinerary_item(p_trip_id, p_request_id, p_actor_id, p_item_id, p_revision, p_item);
end;
$$;
revoke all on function public.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb) to authenticated;

create function public.update_trip(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_revision integer,
  p_name text, p_currency text, p_destination text default null,
  p_start_date date default null, p_end_date date default null
)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  trip public.trips%rowtype;
  receipt private.trip_edit_requests%rowtype;
  fingerprint bytea;
  fields text[];
  whitespace constant text := E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF';
begin
  if actor is null or actor is distinct from p_actor_id
      or not private.is_trip_member(p_trip_id, actor) then
    raise exception 'Trip membership is required' using errcode = '42501';
  end if;
  if p_request_id is null or coalesce(p_revision, 0) < 1 then
    raise exception 'Invalid edit request' using errcode = '22023';
  end if;
  p_name := btrim(p_name, whitespace);
  p_destination := nullif(btrim(p_destination, whitespace), '');
  if p_name is null or char_length(p_name) not between 1 and 100
      or char_length(p_destination) > 120
      or p_currency is null or p_currency not in ('USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN', 'NGN')
      or p_end_date < p_start_date
      or p_start_date not between date '0001-01-01' and date '9999-12-31'
      or p_end_date not between date '0001-01-01' and date '9999-12-31' then
    raise exception 'Invalid trip details' using errcode = '22023';
  end if;
  fingerprint := extensions.digest(jsonb_build_array(p_revision, p_name, p_destination,
    p_start_date, p_end_date, p_currency)::text, 'sha256');

  -- Exclusive trip lock conflicts with the ledger and estimate writers before they touch child rows.
  select * into trip from public.trips where id = p_trip_id for update;
  if not found then raise exception 'Trip is unavailable' using errcode = '42501'; end if;
  select * into receipt from private.trip_edit_requests
    where trip_id = p_trip_id and actor_id = actor and request_id = p_request_id;
  if found then
    if receipt.fingerprint <> fingerprint then
      raise exception 'Request already used' using errcode = 'PT410';
    end if;
    return receipt.result_revision;
  end if;
  if not private.is_active_member(p_trip_id, actor) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  if trip.revision <> p_revision then
    raise exception 'Trip details changed' using errcode = 'PT409';
  end if;

  if trip.currency is distinct from p_currency then
    if exists (select 1 from public.expenses where trip_id = p_trip_id)
        or exists (select 1 from public.settlements where trip_id = p_trip_id)
        or exists (select 1 from public.items where trip_id = p_trip_id and estimated_cost_cents is not null)
        or exists (select 1 from public.activity where trip_id = p_trip_id and
          (action like 'expense.%' or action like 'settlement.%')) then
      raise exception 'Trip currency is locked by estimates or recorded money' using errcode = 'PT412';
    end if;
  end if;

  fields := array_remove(array[
    case when trip.name is distinct from p_name then 'name' end,
    case when trip.destination is distinct from p_destination then 'destination' end,
    case when trip.start_date is distinct from p_start_date or trip.end_date is distinct from p_end_date then 'dates' end,
    case when trip.currency is distinct from p_currency then 'currency' end
  ], null);
  if cardinality(fields) > 0 then
    update public.trips set name = p_name, destination = p_destination, start_date = p_start_date,
      end_date = p_end_date, currency = p_currency, revision = trip.revision + 1
      where id = p_trip_id returning revision into trip.revision;
    insert into public.activity (trip_id, actor_id, action, summary)
      values (p_trip_id, actor, 'trip.updated', 'Changed ' || array_to_string(fields, ', '));
  end if;
  insert into private.trip_edit_requests (trip_id, actor_id, request_id, fingerprint, result_revision)
    values (p_trip_id, actor, p_request_id, fingerprint, trip.revision);
  return trip.revision;
end;
$$;
revoke all on function public.update_trip(uuid, uuid, uuid, integer, text, text, text, date, date)
  from public, anon, authenticated;
grant execute on function public.update_trip(uuid, uuid, uuid, integer, text, text, text, date, date)
  to authenticated;
