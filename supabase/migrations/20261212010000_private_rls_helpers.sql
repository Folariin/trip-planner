-- Keep the RLS helper functions out of the API.
--
-- The helpers are security definer so policies on trip_members don't recurse. In `public` they
-- were also callable over PostgREST (`/rest/v1/rpc/...`) by any signed-in user, which let an
-- outsider ask, for any trip, whether any user is in it (`is_trip_member`, `is_active_member`)
-- and which trip any item belongs to (`item_trip`).
--
-- Fix:
-- 1. Move the helpers that policies use into a `private` schema. Policies refer to functions by
--    OID, so every policy keeps working unchanged. The API roles get EXECUTE (policies run as
--    the caller) but no USAGE on the schema: a stored policy doesn't look names up, so it still
--    works, while PostgREST and GraphQL can't resolve or call anything in `private`. `private`
--    isn't in the API's exposed schemas either.
-- 2. Leave `public` wrappers with the old names for the database functions that call them by
--    name (join_trip, create_expense, ...). Only the function owner can execute the wrappers;
--    every caller is a security definer function owned by it.
-- 3. `can_manage_expense` is only called inside other database functions, so the API roles just
--    lose EXECUTE on it.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

alter function public.is_trip_member(uuid, uuid) set schema private;
alter function public.is_active_member(uuid, uuid) set schema private;
alter function public.is_trip_organizer(uuid) set schema private;
alter function public.shares_a_trip_with(uuid) set schema private;
alter function public.item_trip(uuid) set schema private;

-- Policies call these as the signed-in user.
revoke all on function private.is_trip_member(uuid, uuid) from public, anon;
revoke all on function private.is_active_member(uuid, uuid) from public, anon;
revoke all on function private.is_trip_organizer(uuid) from public, anon;
revoke all on function private.shares_a_trip_with(uuid) from public, anon;
revoke all on function private.item_trip(uuid) from public, anon;
grant execute on function private.is_trip_member(uuid, uuid) to authenticated;
grant execute on function private.is_active_member(uuid, uuid) to authenticated;
grant execute on function private.is_trip_organizer(uuid) to authenticated;
grant execute on function private.shares_a_trip_with(uuid) to authenticated;
grant execute on function private.item_trip(uuid) to authenticated;

-- Wrappers for the database functions that call the helpers by name. Not for the API.
create function public.is_trip_member(p_trip_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
set search_path = ''
as $$ select private.is_trip_member(p_trip_id, p_user_id); $$;

create function public.is_active_member(p_trip_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
set search_path = ''
as $$ select private.is_active_member(p_trip_id, p_user_id); $$;

create function public.is_trip_organizer(p_trip_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select private.is_trip_organizer(p_trip_id); $$;

revoke all on function public.is_trip_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_active_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_trip_organizer(uuid) from public, anon, authenticated;

revoke all on function public.can_manage_expense(uuid) from public, anon, authenticated;
