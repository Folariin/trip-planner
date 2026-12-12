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
  where p_invite_code ~ '^[0-9a-f]{16}$' and t.invite_code = p_invite_code;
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
  if v_user_id is null or (p_expected_user is not null and v_user_id <> p_expected_user) then
    raise exception 'Sign in with the original account' using errcode = '42501';
  end if;

  -- A shared lock allows parallel joins and orders them with code changes and deletion.
  select id into v_trip_id from public.trips
  where p_invite_code ~ '^[0-9a-f]{16}$' and invite_code = p_invite_code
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
    -- Only one concurrent request can reactivate a left row. Preserve its role,
    -- joined_at, and all associated expenses, shares, settlements, and history.
    update public.trip_members
      set status = 'active', left_at = null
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
