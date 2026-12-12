-- Profiles: who can read, create and change a display name. Run with: npx supabase test db
-- Everything runs in one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

-- Ana and Ben are strangers until Ben joins Ana's trip. Neither has a profile yet.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000a0a0'),
  ('00000000-0000-0000-0000-00000000b0b0');

create function public.profiles_test_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user::text, true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- ---------------------------------------------------------------- privileges
select ok(not has_table_privilege('authenticated', 'public.profiles', 'INSERT'), 'No table-wide insert on profiles');
select ok(not has_table_privilege('authenticated', 'public.profiles', 'UPDATE'), 'No table-wide update on profiles');
select ok(not has_table_privilege('authenticated', 'public.profiles', 'DELETE'), 'Nobody can delete a profile through the API');
select ok(
  has_column_privilege('authenticated', 'public.profiles', 'id', 'INSERT')
  and has_column_privilege('authenticated', 'public.profiles', 'display_name', 'INSERT')
  and not has_column_privilege('authenticated', 'public.profiles', 'created_at', 'INSERT')
  and not has_column_privilege('authenticated', 'public.profiles', 'updated_at', 'INSERT'),
  'A new profile sets only its id and display name');
select ok(
  has_column_privilege('authenticated', 'public.profiles', 'display_name', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.profiles', 'id', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.profiles', 'created_at', 'UPDATE'),
  'Only the display name can change');

-- ---------------------------------------------------------------- creating a profile
set local role authenticated;
select public.profiles_test_as('00000000-0000-0000-0000-00000000a0a0');
select lives_ok($$ insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000a0a0', 'Ana') $$,
  'A user creates their own profile');
select throws_ok($$ insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000b0b0', 'Not Ben') $$,
  '42501'::char(5), null::text, 'A user cannot create a profile for someone else');
select throws_ok($$ insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000a0a0', 'Ana again') $$,
  '23505'::char(5), null::text, 'A second profile for the same user is refused (one profile per account)');
select throws_ok($$ update public.profiles set display_name = '   ' where id = '00000000-0000-0000-0000-00000000a0a0' $$,
  '23514'::char(5), null::text, 'A blank name is refused');
select throws_ok($$ update public.profiles set display_name = repeat('x', 51) where id = '00000000-0000-0000-0000-00000000a0a0' $$,
  '23514'::char(5), null::text, 'A name over 50 characters is refused');
select throws_ok($$ update public.profiles set display_name = E'\t\n\r' where id = '00000000-0000-0000-0000-00000000a0a0' $$,
  '23514'::char(5), null::text, 'A name of only tabs and newlines is refused');
select throws_ok($$ update public.profiles set display_name = E'\u3000\u00A0\u2003' where id = '00000000-0000-0000-0000-00000000a0a0' $$,
  '23514'::char(5), null::text, 'A name of only Unicode spaces is refused');
select throws_ok($$ update public.profiles set display_name = E'\u200B\u2060\uFEFF' where id = '00000000-0000-0000-0000-00000000a0a0' $$,
  '23514'::char(5), null::text, 'A name of only zero-width characters is refused');
update public.profiles set display_name = E' \t\u3000Ana\u200B\n' where id = '00000000-0000-0000-0000-00000000a0a0';
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000a0a0'), 'Ana',
  'Whitespace at either end is trimmed before saving');
select lives_ok($$ update public.profiles set display_name = E'  ' || repeat('é', 50) || E'\t' where id = '00000000-0000-0000-0000-00000000a0a0' $$,
  'A 50-character name with padding is accepted (counted after trimming)');
update public.profiles set display_name = 'Ana' where id = '00000000-0000-0000-0000-00000000a0a0';

select public.profiles_test_as('00000000-0000-0000-0000-00000000b0b0');
insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000b0b0', 'Ben');

-- ---------------------------------------------------------------- strangers
select is((select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-00000000a0a0'), 0,
  'A stranger cannot read your profile');
update public.profiles set display_name = 'Hijacked' where id = '00000000-0000-0000-0000-00000000a0a0';
select throws_ok($$ update public.profiles set id = '00000000-0000-0000-0000-00000000a0a0' where id = '00000000-0000-0000-0000-00000000b0b0' $$,
  '42501'::char(5), null::text, 'A user cannot move their profile to another id');
select throws_ok($$ update public.profiles set created_at = now() - interval '1 year' where id = '00000000-0000-0000-0000-00000000b0b0' $$,
  '42501'::char(5), null::text, 'A user cannot change when their profile was created');
select throws_ok($$ delete from public.profiles where id = '00000000-0000-0000-0000-00000000b0b0' $$,
  '42501'::char(5), null::text, 'A user cannot delete their profile through the API');

select public.profiles_test_as('00000000-0000-0000-0000-00000000a0a0');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000a0a0'), 'Ana',
  'A stranger''s update changed nothing');
select lives_ok($$ update public.profiles set display_name = 'Ana B' where id = '00000000-0000-0000-0000-00000000a0a0' $$,
  'A user renames themselves');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000a0a0'), 'Ana B',
  'The new name is saved');

-- ---------------------------------------------------------------- tripmates
with t as (insert into public.trips (name) values ('Porto') returning id)
select set_config('test.trip', id::text, true) from t;
select set_config('test.code', public.get_trip_invite_code(current_setting('test.trip')::uuid), true);
select public.profiles_test_as('00000000-0000-0000-0000-00000000b0b0');
select public.join_trip(current_setting('test.code'), E'\tBen\u3000');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000a0a0'), 'Ana B',
  'Once you share a trip, you can read each other''s profile');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000b0b0'), 'Ben',
  'A name set by join_trip() is trimmed the same way');
update public.profiles set display_name = 'Hijacked' where id = '00000000-0000-0000-0000-00000000a0a0';
select public.profiles_test_as('00000000-0000-0000-0000-00000000a0a0');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000a0a0'), 'Ana B',
  'A tripmate still cannot change your profile');

-- ---------------------------------------------------------------- visitors
reset role;
set local role anon;
select throws_ok($$ select * from public.profiles $$, '42501'::char(5), null::text, 'A visitor with no session cannot read profiles');

select * from finish();
rollback;
