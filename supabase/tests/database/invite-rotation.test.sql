begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2');
insert into public.profiles (id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Organizer'),
  ('00000000-0000-0000-0000-0000000000b2', 'Member');
insert into public.trips (id, name, created_by, invite_code)
  values ('10000000-0000-0000-0000-000000000001', 'Rotation', '00000000-0000-0000-0000-0000000000a1', 'fedcba9876543210');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select public.join_trip('fedcba9876543210', p_expected_user => auth.uid(),
  p_request_id => '20000000-0000-0000-0000-000000000001');
select throws_ok($$ select public.rotate_trip_invite('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 1) $$, '42501', null, 'Ordinary members cannot rotate');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select throws_ok($$ select public.reset_invite_code('10000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'Legacy rotation is revoked for organizers too');
select is(public.rotate_trip_invite('10000000-0000-0000-0000-000000000001', auth.uid(),
  '30000000-0000-0000-0000-000000000001', 1), 2, 'Organizer rotates one revision');
select is(public.rotate_trip_invite('10000000-0000-0000-0000-000000000001', auth.uid(),
  '30000000-0000-0000-0000-000000000001', 1), 2, 'Exact retry returns the original revision only');
select throws_ok($$ select public.rotate_trip_invite('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 1) $$, 'PT409', null, 'Stale rotation does not rotate the new link');
select is((select count(*)::int from public.activity where action = 'invite.rotated' and
  actor_id = auth.uid() and summary = 'Reset the invite link' and ref_id is null and expense_split is null),
  1, 'One attributed event without credentials');

set local role anon;
select is((select count(*)::int from public.get_trip_preview('fedcba9876543210')), 0, 'Retired code cannot preview');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is(public.recover_invite_join('fedcba9876543210', auth.uid(), '20000000-0000-0000-0000-000000000001'),
  '10000000-0000-0000-0000-000000000001'::uuid, 'Original profile can recover a committed join');
select throws_ok($$ select public.join_trip('fedcba9876543210', p_expected_user => auth.uid(),
  p_request_id => gen_random_uuid()) $$, 'PT404', null, 'Revoked code cannot authorize a new request');

select * from finish();
rollback;
