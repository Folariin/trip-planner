-- Historical members keep the ordinary trip and financial columns. Only the
-- dedicated RPC shares the current credential, and only with active members.
revoke select, insert, update on public.trips from public, anon, authenticated;
grant select (id, name, destination, start_date, end_date, currency, created_by, created_at, updated_at)
  on public.trips to authenticated;
grant insert (name, destination, start_date, end_date, currency) on public.trips to authenticated;
grant update (name, destination, start_date, end_date, currency) on public.trips to authenticated;

create extension if not exists pgcrypto with schema extensions;

-- The existing default and organizer-only reset both call this function.
-- Keep existing codes unchanged. A new or explicitly reset code has 128 random bits.
create or replace function public.new_invite_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select encode(extensions.gen_random_bytes(16), 'hex');
$$;

create function private.is_invite_code(p_code text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_code ~ '^([0-9a-f]{16}|[0-9a-f]{32})$';
$$;
revoke all on function private.is_invite_code(text) from public, anon, authenticated;

-- Validate in place. If a privileged caller ever installed a nonstandard
-- credential, stop the migration without rewriting or disabling that link.
alter table public.trips add constraint trips_invite_code_format
  check (invite_code ~ '^[0-9a-f]{16}([0-9a-f]{16})?$');

create function public.get_trip_invite_code(p_trip_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.invite_code from public.trips t
  where t.id = p_trip_id and private.is_active_member(t.id, auth.uid());
$$;
revoke all on function public.get_trip_invite_code(uuid) from public, anon, authenticated;
grant execute on function public.get_trip_invite_code(uuid) to authenticated;

-- Only look up the caller's own membership, including a historical left row.
-- The caller must already know the code to use this interface.
create function public.get_invite_membership(p_invite_code text)
returns table (trip_id uuid, status public.member_status)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, m.status
  from public.trips t
  join public.trip_members m on m.trip_id = t.id
  where private.is_invite_code(p_invite_code) and t.invite_code = p_invite_code
    and m.user_id = auth.uid();
$$;
revoke all on function public.get_invite_membership(text) from public, anon, authenticated;
grant execute on function public.get_invite_membership(text) to authenticated;

-- A link is a bearer credential. The public projection shows trip context and
-- active display names. It contains no internal IDs, contact details, or trip records.
drop function public.get_trip_preview(text);

create function public.get_trip_preview(p_invite_code text)
returns table (
  name text,
  destination text,
  start_date date,
  end_date date,
  member_names text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.name, t.destination, t.start_date, t.end_date,
         array(
           select p.display_name
           from public.trip_members m
           join public.profiles p on p.id = m.user_id
           where m.trip_id = t.id and m.status = 'active'
           order by m.joined_at, m.user_id
         )
  from public.trips t
  where private.is_invite_code(p_invite_code) and t.invite_code = p_invite_code;
$$;

revoke all on function public.get_trip_preview(text) from public, anon, authenticated;
grant execute on function public.get_trip_preview(text) to anon, authenticated;

-- Existing two-argument callers continue to work via the optional session
-- binding. The UI supplies it to prevent a switched session from using a retry.
drop function public.join_trip(text, text);

create function public.join_trip(
  p_invite_code text,
  p_display_name text default null,
  p_expected_user uuid default null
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

  -- A shared lock allows parallel joins and orders them with code changes and deletion.
  select id into v_trip_id from public.trips
  where private.is_invite_code(p_invite_code) and invite_code = p_invite_code
  for share;
  if not found then
    raise exception 'Invite link is not valid' using errcode = 'PT404';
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
      perform public.log(v_trip_id, 'member.rejoined', v_name || ' rejoined the trip');
    end if;
  end if;
  return v_trip_id;
end;
$$;

revoke all on function public.join_trip(text, text, uuid) from public, anon, authenticated;
grant execute on function public.join_trip(text, text, uuid) to authenticated;
