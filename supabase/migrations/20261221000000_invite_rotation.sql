-- Existing links keep their codes until an organizer explicitly rotates them.
alter table public.trips add column invite_revision integer not null default 1 check (invite_revision > 0);

create table private.invite_rotation_requests (
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null,
  request_id uuid not null,
  expected_revision integer not null,
  result_revision integer not null,
  primary key (trip_id, actor_id, request_id)
);
alter table private.invite_rotation_requests enable row level security;

revoke execute on function public.reset_invite_code(uuid) from public, anon, authenticated, service_role;

-- Read current sharing data together so the displayed code and confirmation revision agree.
create function public.get_trip_invite(p_trip_id uuid)
returns table (code text, revision integer)
language sql stable security definer set search_path = ''
as $$
  select t.invite_code, t.invite_revision
  from public.trips t
  where t.id = p_trip_id and private.is_active_member(t.id, auth.uid());
$$;
revoke all on function public.get_trip_invite(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_trip_invite(uuid) to authenticated;

create function public.rotate_trip_invite(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_revision integer
)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  trip public.trips%rowtype;
  receipt private.invite_rotation_requests%rowtype;
  replacement text;
begin
  if actor is null or actor is distinct from p_actor_id
      or not private.is_trip_organizer(p_trip_id) then
    raise exception 'Active organizer membership is required' using errcode = '42501';
  end if;
  if p_request_id is null or coalesce(p_revision, 0) < 1 then
    raise exception 'Invalid rotation request' using errcode = '22023';
  end if;

  -- Joining takes FOR SHARE on the same row while matching the current credential.
  select * into trip from public.trips where id = p_trip_id for update;
  if not found or not private.is_trip_organizer(p_trip_id) then
    raise exception 'Active organizer membership is required' using errcode = '42501';
  end if;

  select * into receipt from private.invite_rotation_requests
    where trip_id = p_trip_id and actor_id = actor and request_id = p_request_id;
  if found then
    if receipt.expected_revision <> p_revision then
      raise exception 'Request already used with another revision' using errcode = 'PT422';
    end if;
    -- Return a receipt, never the replacement code (which may have since been revoked).
    return receipt.result_revision;
  end if;
  if trip.invite_revision <> p_revision then
    raise exception 'Invitation changed' using errcode = 'PT409';
  end if;

  loop
    replacement := public.new_invite_code();
    exit when replacement <> trip.invite_code;
  end loop;
  perform set_config('app.resetting_invite', 'on', true);
  update public.trips set invite_code = replacement, invite_revision = trip.invite_revision + 1
    where id = p_trip_id returning invite_revision into trip.invite_revision;
  perform set_config('app.resetting_invite', 'off', true);

  insert into public.activity (trip_id, actor_id, action, summary)
    values (p_trip_id, actor, 'invite.rotated', 'Reset the invite link');
  insert into private.invite_rotation_requests
    values (p_trip_id, actor, p_request_id, p_revision, trip.invite_revision);
  return trip.invite_revision;
end;
$$;
revoke all on function public.rotate_trip_invite(uuid, uuid, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.rotate_trip_invite(uuid, uuid, uuid, integer) to authenticated;

-- An expired invitation route can check a known receipt without invoking any join path.
create function public.recover_invite_join(
  p_invite_code text, p_expected_user uuid, p_request_id uuid, p_display_name text default null
)
returns uuid language sql stable security definer set search_path = ''
as $$
  select r.trip_id
  from private.invite_join_requests r
  join public.trip_members m on m.trip_id = r.trip_id and m.user_id = r.actor_id
  where p_expected_user = auth.uid() and r.actor_id = auth.uid()
    and r.request_id = p_request_id and private.is_invite_code(p_invite_code)
    and r.fingerprint = extensions.digest(jsonb_build_array(p_invite_code, p_display_name)::text, 'sha256');
$$;
revoke all on function public.recover_invite_join(text, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.recover_invite_join(text, uuid, uuid, text) to authenticated;
