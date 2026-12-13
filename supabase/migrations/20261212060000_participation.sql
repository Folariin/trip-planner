-- Everyone is the default, even as new members join. A selected list can be empty.
alter table public.items add column everyone_participates boolean not null default true;
-- Preserve timestamps and activity history while translating the legacy lists.
alter table public.items disable trigger items_activity;
alter table public.items disable trigger items_updated_at;
update public.items i set everyone_participates = false
where exists (select 1 from public.item_participants p where p.item_id = i.id);
alter table public.items enable trigger items_updated_at;
alter table public.items enable trigger items_activity;

-- Attendance mode is not an itinerary content edit. Keep the original
-- create/delete events and content-write triggers, but exclude roster-only updates.
drop trigger items_updated_at on public.items;
create trigger items_updated_at before update of type, status, title, day, start_time,
  location, url, notes, estimated_cost_cents, revision on public.items
  for each row execute function public.set_updated_at();
drop trigger items_activity on public.items;
create trigger items_activity after insert or delete on public.items
  for each row execute function public.log_item_activity();
create trigger items_content_activity after update of type, status, title, day, start_time,
  location, url, notes, estimated_cost_cents, revision on public.items
  for each row execute function public.log_item_activity();

-- Direct writes bypass the active-member check on the old DELETE policy and
-- cannot atomically turn Everyone into a selected list.
revoke insert, update, delete on public.item_participants from public, anon, authenticated;
drop policy item_participants_insert on public.item_participants;
drop policy item_participants_delete on public.item_participants;

-- Read mode and rows together. The participant array is not an embedded API
-- result and is not truncated by PostgREST's page limit.
create view public.itinerary_items with (security_invoker = true) as
select i.*, array(
  select p.user_id from public.item_participants p where p.item_id = i.id order by p.user_id
) as participant_ids
from public.items i;
revoke all on public.itinerary_items from public, anon, authenticated;
grant select on public.itinerary_items to authenticated;

create function public.set_item_participation(
  p_item_id uuid,
  p_taking_part boolean,
  p_expected_user uuid,
  p_user_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_trip_id uuid;
  v_item public.items%rowtype;
  v_members public.trip_members[];
  v_active uuid[];
  v_can_manage boolean;
begin
  if v_actor is not null and v_actor is distinct from p_expected_user then
    raise exception 'The signed-in profile changed' using errcode = 'PT409';
  end if;

  if v_actor is null then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  select trip_id into v_trip_id from public.items where id = p_item_id;
  if not found then
    raise exception 'Item is no longer available' using errcode = 'PT404';
  end if;
  if not coalesce(private.is_active_member(v_trip_id, v_actor), false) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  -- Join takes a shared trip lock before touching membership. Take a lock
  -- incompatible with that one, but compatible with the FK key-share lock
  -- used by leave_trip's activity insert. Then lock active rows and the item.
  perform 1 from public.trips where id = v_trip_id for no key update;
  if not found then
    raise exception 'Item is no longer available' using errcode = 'PT404';
  end if;
  select array_agg(member) into v_members from (
    select m as member from public.trip_members m
    where m.trip_id = v_trip_id and m.status = 'active'
    order by m.user_id for share
  ) locked;
  select array_agg(m.user_id) into v_active from unnest(v_members) m;
  if v_actor is null or not coalesce(v_actor = any(v_active), false) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;

  select * into v_item from public.items where id = p_item_id and trip_id = v_trip_id for update;
  if not found then
    raise exception 'Item is no longer available' using errcode = 'PT404';
  end if;
  v_can_manage := v_item.created_by = v_actor or exists (
    select 1 from unnest(v_members) m where m.user_id = v_actor and m.role = 'organizer'
  );
  if not v_can_manage and p_user_id is distinct from v_actor then
    raise exception 'You can only change your own participation' using errcode = '42501';
  end if;
  if p_taking_part is null or (p_user_id is null and not p_taking_part) then
    raise exception 'Invalid participation choice' using errcode = '22023';
  end if;

  if p_user_id is null then
    if not v_item.everyone_participates then
      delete from public.item_participants where item_id = p_item_id;
      update public.items set everyone_participates = true where id = p_item_id;
      perform public.log(v_trip_id, 'item.participation_changed', v_item.title, p_item_id);
    end if;
    return true;
  end if;
  if not coalesce(p_user_id = any(v_active), false) then
    raise exception 'Choose an active trip member' using errcode = '42501';
  end if;

  if v_item.everyone_participates then
    if not p_taking_part then
      insert into public.item_participants (item_id, user_id, added_by)
      select p_item_id, member, v_actor from unnest(v_active) member where member <> p_user_id;
      update public.items set everyone_participates = false where id = p_item_id;
      perform public.log(v_trip_id, 'item.participation_changed', v_item.title, p_item_id);
    end if;
  elsif p_taking_part then
    insert into public.item_participants (item_id, user_id, added_by)
    values (p_item_id, p_user_id, v_actor) on conflict (item_id, user_id) do nothing;
    if found then
      perform public.log(v_trip_id, 'item.participation_changed', v_item.title, p_item_id);
    end if;
  else
    delete from public.item_participants where item_id = p_item_id and user_id = p_user_id;
    if found then
      perform public.log(v_trip_id, 'item.participation_changed', v_item.title, p_item_id);
    end if;
  end if;
  return true;
end;
$$;

revoke all on function public.set_item_participation(uuid, boolean, uuid, uuid) from public, anon, authenticated;
grant execute on function public.set_item_participation(uuid, boolean, uuid, uuid) to authenticated;
