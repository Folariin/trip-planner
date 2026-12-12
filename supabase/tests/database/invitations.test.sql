begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2'),
  ('00000000-0000-0000-0000-0000000000c3');
insert into public.profiles (id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Organizer'),
  ('00000000-0000-0000-0000-0000000000b2', 'Former member');
insert into public.trips (id, created_by, name, destination, invite_code)
  values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Porto weekend', 'Porto', '0123456789abcdef');
insert into public.trip_members (trip_id, user_id, role, status, joined_at, left_at)
  values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2', 'organizer', 'left', '2026-01-01T00:00:00Z', now());

set local role anon;
select is(
  (select to_jsonb(p) from public.get_trip_preview('0123456789abcdef') p),
  '{"name":"Porto weekend","destination":"Porto","start_date":null,"end_date":null,"member_names":["Organizer"]}'::jsonb,
  'An invite holder only sees trip context and active display names');
select is((select count(*)::int from public.get_trip_preview('0123456789abcdee')), 0, 'An unknown code reveals nothing');
select is((select count(*)::int from public.get_trip_preview('10000000-0000-0000-0000-000000000001')), 0, 'A trip ID does not act as an invite');
select throws_ok($$select * from public.trip_members$$, '42501', null, 'The visitor cannot query membership directly');
select throws_ok($$select public.join_trip('0123456789abcdef', 'Visitor')$$, '42501', null, 'The visitor cannot join without a session');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select throws_ok($$select public.join_trip('0123456789abcdee', 'New member')$$, 'PT404', null, 'Wrong code is refused before profile creation');
select is((select count(*)::int from public.profiles where id = auth.uid()), 0, 'No profile was written for the wrong code');
select throws_ok($$select public.join_trip('0123456789abcdef')$$, 'PT412', null, 'First-time join requires a name');
select throws_ok(
  $$select public.join_trip('0123456789abcdef', 'New member', '00000000-0000-0000-0000-0000000000b2')$$,
  'PT409', null, 'The session binding prevents a different account from using the request');
select lives_ok($$select public.join_trip('0123456789abcdef', E'\tNew member\u200B')$$, 'A valid join creates the profile');
select lives_ok($$select public.join_trip('0123456789abcdef', 'Different name')$$, 'A repeat join succeeds');
select is((select display_name from public.profiles where id = auth.uid()), 'New member', 'The repeat cannot rename the profile');
select is(
  (select array_agg(role::text) from public.trip_members where user_id = auth.uid()),
  array['member']::text[], 'Only one ordinary membership is created');
select is(
  (select count(*)::int from public.activity where actor_id = auth.uid() and action = 'member.joined'),
  1, 'Repeating a join does not repeat activity');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select public.join_trip('0123456789abcdef');
select is(
  (select row(status::text, role::text, joined_at, left_at)::text from public.trip_members where user_id = auth.uid()),
  row('active', 'member', '2026-01-01T00:00:00Z'::timestamptz, null::timestamptz)::text,
  'A former organizer rejoins as an ordinary member with the original join time');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$select public.join_trip('0123456789abcdef')$$, 'The active organizer can present the invite again');
select lives_ok($$select public.join_trip('0123456789abcdef')$$, 'The active organizer can repeat the request');
select is(
  (select role::text from public.trip_members where user_id = auth.uid()),
  'organizer', 'Repeated joins preserve an active organizer’s role');
select is(
  (select count(*)::int from public.activity where actor_id = auth.uid() and action in ('member.joined', 'member.rejoined')),
  0, 'An active organizer’s repeated joins do not log membership changes');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d4', true);
select throws_ok(
  $$select public.join_trip('0123456789abcdef', 'Missing user', '00000000-0000-0000-0000-0000000000d4')$$,
  'PT410', null, 'A JWT subject missing from Auth produces a targeted account recovery error');
reset role;
select is(
  (select count(*)::int from public.trip_members where user_id = '00000000-0000-0000-0000-0000000000d4'),
  0, 'The missing account cannot leave a membership');

select * from finish();
rollback;
