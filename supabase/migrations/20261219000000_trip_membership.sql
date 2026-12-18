alter table public.trip_members add column revision integer not null default 1;

create function private.bump_membership_revision()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.status is distinct from old.status or new.role is distinct from old.role then
    new.revision := old.revision + 1;
  end if;
  return new;
end;
$$;
revoke all on function private.bump_membership_revision() from public, anon, authenticated, service_role;
create trigger trip_member_revision before update of status, role on public.trip_members
for each row execute function private.bump_membership_revision();

create table private.membership_requests (
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  fingerprint bytea not null,
  primary key (trip_id, actor_id, request_id)
);
create table private.invite_join_requests (
  actor_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  trip_id uuid not null references public.trips(id) on delete cascade,
  fingerprint bytea not null,
  primary key (actor_id, request_id)
);
revoke all on private.membership_requests, private.invite_join_requests from public, anon, authenticated, service_role;

create function public.write_trip_membership(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_revision integer,
  p_target_user uuid default null, p_role public.member_role default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_target uuid := coalesce(p_target_user, v_actor);
  v_member public.trip_members%rowtype;
  v_fingerprint bytea;
  v_previous bytea;
begin
  if v_actor is null or v_actor is distinct from p_actor_id
     or not private.is_trip_member(p_trip_id, v_actor) then
    raise exception 'Original trip member required' using errcode = '42501';
  end if;
  if p_request_id is null or coalesce(p_revision, 0) < 1 or (p_target_user is null) <> (p_role is null) then
    raise exception 'Invalid membership request' using errcode = '22023';
  end if;

  -- Take the exclusive trip lock first, like the settlement writer. This
  -- excludes invite, attendance, itinerary and expense writers on this trip.
  perform 1 from public.trips where id = p_trip_id for update;
  if not found then raise exception 'Trip unavailable' using errcode = '42501'; end if;
  v_fingerprint := extensions.digest(jsonb_build_array(p_target_user, p_role, p_revision)::text, 'sha256');
  select fingerprint into v_previous from private.membership_requests
    where trip_id = p_trip_id and actor_id = v_actor and request_id = p_request_id;
  if found then
    if v_previous <> v_fingerprint then
      raise exception 'Request ID already used for another change' using errcode = 'PT409';
    end if;
    return p_trip_id;
  end if;

  if not private.is_active_member(p_trip_id, v_actor) or
     (p_role is not null and not private.is_trip_organizer(p_trip_id, v_actor)) then
    raise exception 'Only eligible active members may make this change' using errcode = '42501';
  end if;
  select * into v_member from public.trip_members
    where trip_id = p_trip_id and user_id = v_target and status = 'active' for update;
  if not found then raise exception 'Active target member required' using errcode = '42501'; end if;
  if v_member.revision <> p_revision or v_member.role = p_role then
    raise exception 'Membership changed. Review the current role.' using errcode = 'PT409';
  end if;

  if v_member.role = 'organizer' and (p_role is null or p_role = 'member') and not exists (
    select 1 from public.trip_members where trip_id = p_trip_id and role = 'organizer'
      and status = 'active' and user_id <> v_target
  ) then
    raise exception 'A trip must keep at least one organizer' using errcode = 'PT412';
  end if;

  if p_role is null then
    update public.trip_members set status = 'left', left_at = now()
      where trip_id = p_trip_id and user_id = v_actor;
    delete from public.item_participants ip using public.items i
      where ip.item_id = i.id and i.trip_id = p_trip_id and ip.user_id = v_actor;
    perform public.log(p_trip_id, 'member.left', 'Left the trip', v_actor);
    insert into public.activity (trip_id, actor_id, action, summary, ref_id, expense_split)
      select p_trip_id, v_actor, 'expense.participant_left', e.title, e.id, jsonb_build_object(
        'payer', e.paid_by, 'member', v_actor, 'before', jsonb_build_object(v_actor::text, s.share_cents))
      from public.expenses e join public.expense_shares s on s.expense_id = e.id
      where e.trip_id = p_trip_id and s.user_id = v_actor and e.paid_by <> v_actor;
  else
    update public.trip_members set role = p_role where trip_id = p_trip_id and user_id = v_target;
    perform public.log(p_trip_id, 'member.role_changed', 'Role changed to ' || p_role::text, v_target);
  end if;
  insert into private.membership_requests values (p_trip_id, v_actor, p_request_id, v_fingerprint);
  return p_trip_id;
end;
$$;
revoke all on function public.write_trip_membership(uuid, uuid, uuid, integer, uuid, public.member_role)
  from public, anon, authenticated, service_role;
grant execute on function public.write_trip_membership(uuid, uuid, uuid, integer, uuid, public.member_role) to authenticated;
revoke execute on function public.leave_trip(uuid), public.set_member_role(uuid, uuid, public.member_role)
  from public, anon, authenticated, service_role;

-- Add a receipt to the existing invitation flow. The optional argument keeps
-- cached clients compatible while new browser attempts supply a stable UUID.
drop function public.join_trip(text, text, uuid);
create function public.join_trip(
  p_invite_code text,
  p_display_name text default null,
  p_expected_user uuid default null,
  p_request_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
  v_user_id uuid := auth.uid();
  v_name text;
  v_previous private.invite_join_requests%rowtype;
  v_fingerprint bytea;
begin
  if v_user_id is null then
    raise exception 'Sign in to join a trip' using errcode = '42501';
  end if;
  if p_expected_user is not null and v_user_id <> p_expected_user then
    raise exception 'Sign in with the original account' using errcode = 'PT409';
  end if;

  -- An unexpired JWT can outlive the Auth user. Lock the parent row through the
  -- writes so deletion cannot surface as an unrelated profile or membership FK error.
  perform 1 from auth.users where id = v_user_id for key share;
  if not found then
    raise exception 'The account no longer exists' using errcode = 'PT410';
  end if;

  if p_request_id is not null then
    if p_expected_user is null then raise exception 'Original profile is required' using errcode = '42501'; end if;
    v_fingerprint := extensions.digest(jsonb_build_array(p_invite_code, p_display_name)::text, 'sha256');
    select * into v_previous from private.invite_join_requests where actor_id = v_user_id and request_id = p_request_id;
    if found then
      if v_previous.fingerprint <> v_fingerprint then
        raise exception 'Invitation request already used with different details' using errcode = 'PT422';
      end if;
      return v_previous.trip_id;
    end if;
  end if;

  -- A shared lock allows parallel joins and orders them with code changes and deletion.
  select id into v_trip_id from public.trips
  where private.is_invite_code(p_invite_code) and invite_code = p_invite_code
  for share;
  if not found then
    raise exception 'Invite link is not valid' using errcode = 'PT404';
  end if;

  if p_request_id is not null then
    insert into private.invite_join_requests values (v_user_id, p_request_id, v_trip_id, v_fingerprint)
      on conflict (actor_id, request_id) do nothing;
    if not found then
      select * into strict v_previous from private.invite_join_requests where actor_id = v_user_id and request_id = p_request_id;
      if v_previous.fingerprint <> v_fingerprint then
        raise exception 'Invitation request already used with different details' using errcode = 'PT422';
      end if;
      return v_previous.trip_id;
    end if;
  end if;

  select display_name into v_name from public.profiles where id = v_user_id;
  if not found then
    if p_display_name is null then
      raise exception 'A display name is required' using errcode = 'PT412';
    end if;
    insert into public.profiles (id, display_name)
    values (v_user_id, p_display_name)
    on conflict (id) do nothing;
    select display_name into v_name from public.profiles where id = v_user_id;
  end if;

  insert into public.trip_members (trip_id, user_id, role)
    values (v_trip_id, v_user_id, 'member')
    on conflict (trip_id, user_id) do nothing;
  if found then
    perform public.log(v_trip_id, 'member.joined', v_name || ' joined the trip');
  else
    -- Only one concurrent request can reactivate a left row. An invitation grants
    -- ordinary membership. Keep joined_at and all financial and activity history.
    update public.trip_members
      set status = 'active', role = 'member', left_at = null
      where trip_id = v_trip_id and user_id = v_user_id and status = 'left';
    if found then
      perform public.log(v_trip_id, 'member.rejoined', v_name || ' rejoined the trip', v_user_id);
    end if;
  end if;
  return v_trip_id;
end;
$$;

revoke all on function public.join_trip(text, text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.join_trip(text, text, uuid, uuid) to authenticated;
