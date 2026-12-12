-- Keep historical reads and put all itinerary mutations through one transaction.
revoke insert, update, delete on public.items from public, anon, authenticated;

alter table public.items add column revision integer not null default 1;

-- Keep an operation receipt even if the item is deleted. A timed-out create can
-- be replayed without resurrecting it, and an edit/delete can be confirmed.
create table private.item_requests (
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null,
  request_id uuid not null,
  payload_hash bytea not null,
  item_id uuid not null,
  primary key (actor_id, request_id)
);
create index item_requests_trip_id_idx on private.item_requests (trip_id);
alter table private.item_requests enable row level security;

create function public.write_itinerary_item(
  p_trip_id uuid,
  p_request_id uuid,
  p_actor_id uuid,
  p_item_id uuid default null,
  p_revision integer default null,
  p_item jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_payload_hash bytea := extensions.digest(jsonb_build_array(p_trip_id, p_item_id, p_revision, p_item)::text, 'sha256');
  v_previous private.item_requests%rowtype;
  v_old public.items%rowtype;
  v_new public.items%rowtype;
  v_whitespace constant text := E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF';
  v_url_parts text[];
  v_estimate numeric;
begin
  if v_actor is null or v_actor is distinct from p_actor_id then
    raise exception 'The signed-in profile changed' using errcode = '42501';
  end if;

  -- Order membership changes with the item write.
  perform 1 from public.trip_members
    where trip_id = p_trip_id and user_id = v_actor and status = 'active'
    for share;
  if not found then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  if p_request_id is null or (p_item_id is null) <> (p_revision is null)
     or (p_item_id is null and p_item is null) then
    raise exception 'Invalid item request' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_previous from private.item_requests
    where actor_id = v_actor and request_id = p_request_id;
  if found then
    if v_previous.payload_hash <> v_payload_hash then
      raise exception 'Request already used' using errcode = 'PT409';
    end if;
    return v_previous.item_id;
  end if;

  if p_item_id is not null then
    select * into v_old from public.items where id = p_item_id and trip_id = p_trip_id for update;
    if not found or v_old.revision <> p_revision then
      raise exception 'Item changed since it was loaded' using errcode = 'PT409';
    end if;
  end if;

  if p_item is null then
    delete from public.items where id = v_old.id;
    v_new.id := v_old.id;
  else
    if jsonb_typeof(p_item) <> 'object' or jsonb_typeof(p_item->'title') is distinct from 'string'
       or exists (
         select 1 from jsonb_each(p_item) as field(key, value)
         where case
           when key = 'estimatedCents' then jsonb_typeof(value) not in ('number', 'null')
           when key in ('title', 'type', 'status', 'day', 'startTime', 'location', 'url', 'notes')
             then jsonb_typeof(value) not in ('string', 'null')
           else true
         end
       ) then
      raise exception 'Invalid item details' using errcode = '22023';
    end if;
    v_new.title := btrim(p_item->>'title', v_whitespace);
    v_new.type := (p_item->>'type')::public.item_type;
    v_new.status := coalesce((p_item->>'status')::public.item_status, 'proposed');
    v_new.day := nullif(p_item->>'day', '')::date;
    v_new.start_time := nullif(p_item->>'startTime', '')::time;
    v_new.location := nullif(btrim(p_item->>'location', v_whitespace), '');
    v_new.url := nullif(btrim(p_item->>'url', v_whitespace), '');
    v_new.notes := nullif(btrim(p_item->>'notes', v_whitespace), '');
    v_estimate := (p_item->>'estimatedCents')::numeric;
    -- Deliberately use a portable URL subset in both JavaScript and Postgres.
    v_url_parts := regexp_match(v_new.url collate "C",
      '^https?://([a-z0-9.-]+)(?::([0-9]{1,5}))?((?:[/?#](?:[-a-z0-9._~!$&''()*+,;=:@/?#]|%[0-9a-f]{2})*)?)$', 'i');
    if v_new.title = '' or char_length(v_new.title) > 200
       or v_new.type is null or char_length(v_new.location) > 300 or char_length(v_new.notes) > 4000
       or v_estimate <> trunc(v_estimate) or v_estimate not between 0 and 999999999999
       or (v_new.day is not null and (p_item->>'day' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or not isfinite(v_new.day)))
       or (v_new.start_time is not null and p_item->>'startTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
       or (v_new.url is not null and (
         char_length(v_new.url) > 2048 or v_url_parts is null
         or char_length(v_url_parts[1]) > 253
         or v_url_parts[1] collate "C" !~* '(^|[.])[a-z][a-z0-9-]*$'
         or v_url_parts[1] collate "C" ~* '(^|[.])xn--'
         or exists (select 1 from unnest(string_to_array(v_url_parts[1], '.')) label
                    where label collate "C" !~* '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$')
         or v_url_parts[2]::integer > 65535
       )) then
      raise exception 'Invalid item details' using errcode = '22023';
    end if;

    v_new.estimated_cost_cents := v_estimate::bigint;
    if p_item_id is null then
      insert into public.items (trip_id, created_by, type, status, title, day, start_time, location, url, notes, estimated_cost_cents)
      values (p_trip_id, v_actor, v_new.type, v_new.status, v_new.title, v_new.day, v_new.start_time,
              v_new.location, v_new.url, v_new.notes, v_new.estimated_cost_cents)
      returning id into v_new.id;
    else
      update public.items
      set type = v_new.type, status = v_new.status, title = v_new.title, day = v_new.day, start_time = v_new.start_time,
          location = v_new.location, url = v_new.url, notes = v_new.notes,
          estimated_cost_cents = v_new.estimated_cost_cents, revision = v_old.revision + 1
      where id = v_old.id;
      v_new.id := v_old.id;
      if v_old.status <> v_new.status then
        perform public.log(p_trip_id, 'item.status_changed', v_new.title || ' marked ' || v_new.status::text, v_new.id);
      end if;
    end if;
  end if;
  insert into private.item_requests (trip_id, actor_id, request_id, payload_hash, item_id)
  values (p_trip_id, v_actor, p_request_id, v_payload_hash, v_new.id);
  return v_new.id;
end;
$$;

revoke all on function public.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb) to authenticated;
