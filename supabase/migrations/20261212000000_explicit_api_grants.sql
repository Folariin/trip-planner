-- Explicit API privileges.
--
-- Supabase projects differ in whether new tables and functions are automatically exposed to the
-- API roles (anon, authenticated): our development project has automatic grants turned off,
-- older projects grant everything by default. So that every environment ends up identical, this
-- migration removes whatever the API roles were given implicitly and grants exactly what the app
-- needs. Row Level Security still decides which rows each user can see; these grants decide
-- whether the role can touch the table at all.
--
-- Rules from here on (see docs/ARCHITECTURE.md#api-privileges):
--   * every migration that creates a table or function grants its privileges explicitly
--   * anon gets nothing unless a migration says otherwise
--   * supabase/tests/database/grants.test.sql lists every expected privilege, and fails on any
--     missing or extra one

-- ---------------------------------------------------------------------------
-- Start from nothing
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- Future tables, sequences and functions created by migrations (which run as postgres) also get
-- nothing for the API roles, whatever the project's automatic-grant setting.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
-- Postgres also lets PUBLIC (every role) execute any new function, and that can only be turned
-- off globally, not per schema. A global change would break extensions added later, so instead
-- every migration that creates a function must `revoke execute ... from public` itself;
-- grants.test.sql fails on any function PUBLIC can still execute.

grant usage on schema public to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tables: what a signed-in user may attempt. RLS policies narrow it to their own trips.
-- Money tables and membership are read-only: they change only through the functions below.
-- ---------------------------------------------------------------------------

grant select, insert, update         on public.profiles          to authenticated;
grant select, insert, update, delete on public.trips             to authenticated;
grant select                         on public.trip_members      to authenticated;
grant select, insert, update, delete on public.items             to authenticated;
grant select, insert, delete         on public.item_participants to authenticated;
grant select                         on public.expenses          to authenticated;
grant select                         on public.expense_shares    to authenticated;
grant select                         on public.settlements       to authenticated;
grant select                         on public.activity          to authenticated;

-- ---------------------------------------------------------------------------
-- Functions evaluated as the calling user: helpers used inside RLS policies, and the
-- invite-code column default on trips.
-- ---------------------------------------------------------------------------

grant execute on function public.is_trip_member(uuid, uuid)  to authenticated;
grant execute on function public.is_active_member(uuid, uuid) to authenticated;
grant execute on function public.is_trip_organizer(uuid)      to authenticated;
grant execute on function public.shares_a_trip_with(uuid)     to authenticated;
grant execute on function public.item_trip(uuid)              to authenticated;
grant execute on function public.can_manage_expense(uuid)     to authenticated;
grant execute on function public.new_invite_code()            to authenticated;

-- ---------------------------------------------------------------------------
-- Functions the app calls (security definer; they check membership themselves)
-- ---------------------------------------------------------------------------

grant execute on function public.get_trip_preview(text)                                              to authenticated;
grant execute on function public.join_trip(text, text)                                               to authenticated;
grant execute on function public.leave_trip(uuid)                                                    to authenticated;
grant execute on function public.set_member_role(uuid, uuid, public.member_role)                     to authenticated;
grant execute on function public.reset_invite_code(uuid)                                             to authenticated;
grant execute on function public.create_expense(uuid, text, bigint, uuid, jsonb, public.split_type, uuid) to authenticated;
grant execute on function public.update_expense(uuid, text, bigint, uuid, jsonb, public.split_type)  to authenticated;
grant execute on function public.delete_expense(uuid)                                                to authenticated;
grant execute on function public.join_expense(uuid)                                                  to authenticated;
grant execute on function public.remove_from_expense(uuid, uuid)                                     to authenticated;
grant execute on function public.record_settlement(uuid, uuid, bigint)                               to authenticated;
grant execute on function public.confirm_settlement(uuid)                                           to authenticated;
grant execute on function public.cancel_settlement(uuid)                                            to authenticated;

-- Everything else (triggers, log(), write_expense_shares(), equal_shares(), check_expense_shares(),
-- guard_trip_fields(), set_updated_at(), add_trip_creator_as_organizer(), log_item_activity())
-- runs only from triggers or inside security definer functions, as the owner, so no API role
-- needs to call it.
