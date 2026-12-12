-- Profiles: a signed-in user can create and rename their own profile, and nothing else.
--
-- RLS already limits rows: a user inserts and updates only the row whose id is their own, and
-- reads their own profile plus those of people they share a trip with. This narrows the columns:
-- - insert: only id and display_name (created_at and updated_at stay database-set)
-- - update: only display_name (a profile can't be moved to another id)
-- No delete for the API roles (unchanged): the profile goes when the account does.
-- join_trip() also writes profiles; it's security definer, so this doesn't affect it.

revoke insert, update on public.profiles from authenticated;
grant insert (id, display_name) on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- A name has to say something. Length was already checked (1 to 50 characters).
alter table public.profiles
  add constraint profiles_display_name_not_blank check (btrim(display_name) <> '');
