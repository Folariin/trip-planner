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

-- Names: the same rules as the app (src/lib/displayName.ts), however a name arrives (the app,
-- the API directly, or join_trip):
-- 1. Whitespace is trimmed from both ends: tabs, newlines, Unicode spaces and zero-width spaces.
--    This set matches NAME_TRIM_CHARS in src/lib/displayName.ts, character for character; the
--    integration tests check each one through the API.
-- 2. What's left must be 1 to 50 characters (the existing check counts code points) and so
--    can't be blank.
create function private.normalize_display_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.display_name := btrim(new.display_name, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF');
  return new;
end;
$$;
revoke all on function private.normalize_display_name() from public, anon, authenticated;

create trigger profiles_normalize_display_name
  before insert or update of display_name on public.profiles
  for each row execute function private.normalize_display_name();

-- Belt and braces, should the trigger ever be dropped: stored names are trimmed and not empty.
alter table public.profiles
  add constraint profiles_display_name_trimmed
  check (display_name <> '' and display_name = btrim(display_name, E'\u0009\u000A\u000B\u000C\u000D\u0020\u0085\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u200B\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF'));
