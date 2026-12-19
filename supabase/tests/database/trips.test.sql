begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2');
insert into public.profiles (id, display_name)
  values ('00000000-0000-0000-0000-0000000000a1', 'Organizer');

set local role anon;
select throws_ok(
  $$select public.create_trip('10000000-0000-0000-0000-000000000001', 'Porto', 'EUR')$$,
  '42501', null, 'Visitors cannot execute create_trip');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select throws_ok(
  $$select public.create_trip('10000000-0000-0000-0000-000000000001', 'Porto', 'EUR')$$,
  'PT412', null, 'Trip creation requires a profile');
select throws_ok(
  $$insert into public.trips (name) values ('Porto')$$,
  '42501', null, 'Authenticated callers without profiles cannot insert directly');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select throws_ok(
  $$insert into public.trips (name, currency) values ('Porto', 'EUR')$$,
  '42501', null, 'Even an authenticated user with a profile must use create_trip');
select ok(not has_any_column_privilege('authenticated', 'public.trips', 'INSERT'),
  'No direct trip INSERT column remains granted to authenticated');
select throws_ok(
  $$select public.create_trip(gen_random_uuid(), E'\u200B\t\u2060', 'EUR')$$,
  '23514', null, 'Invisible names are rejected');
select throws_ok(
  $$select public.create_trip(gen_random_uuid(), repeat('🚆', 101), 'EUR')$$,
  '23514', null, 'Trip names have a 100-code-point limit');
select throws_ok(
  $$select public.create_trip(gen_random_uuid(), 'Porto', 'JPY')$$,
  '23514', null, 'Only supported currencies can be stored');
select throws_ok(
  $$select public.create_trip('10000000-0000-0000-0000-000000000001', 'Porto', 'EUR ')$$,
  '23514', null, 'RPC rejects padded currency codes before coercion');
select throws_ok(
  $$select public.create_trip(gen_random_uuid(), 'Porto', 'EUR', p_start_date => '2027-02-02', p_end_date => '2027-02-01')$$,
  '23514', null, 'Date ordering is enforced by the database');

select throws_ok(
  $$select public.create_trip('10000000-0000-0000-0000-000000000002', 'Porto', 'EUR',
    p_expected_creator => '00000000-0000-0000-0000-0000000000b2')$$,
  '42501', null, 'A session switched after preflight cannot create for the original account');
select is(
  public.create_trip('10000000-0000-0000-0000-000000000001', repeat('🚆', 100), 'EUR'),
  '10000000-0000-0000-0000-000000000001'::uuid, 'Creates the requested trip with optional dates');
select throws_ok(
  $$select public.create_trip('10000000-0000-0000-0000-000000000001', 'Changed', 'USD')$$,
  'PT409', null, 'A different payload conflicts with the original request');
select public.update_trip('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 1, 'Edited later', 'EUR');
select is(
  public.create_trip('10000000-0000-0000-0000-000000000001', repeat('🚆', 100), 'EUR'),
  '10000000-0000-0000-0000-000000000001'::uuid, 'The exact original request still replays after an edit');
select is(
  (select name from public.trips where id = '10000000-0000-0000-0000-000000000001'),
  'Edited later', 'Replay does not overwrite newer details');
select throws_ok(
  $$select fingerprint from private.trip_creation_requests$$,
  '42501', null, 'Even the organizer cannot read the private fingerprint');
select throws_ok(
  $$update private.trip_creation_requests set fingerprint = '\x00'$$,
  '42501', null, 'Members cannot rewrite the private fingerprint');
select throws_ok(
  $$select public.create_trip(gen_random_uuid(), 'Porto', 'EUR', repeat('🚆', 121))$$,
  '23514', null, 'Destination length uses Unicode code points and is enforced through the create RPC');
select public.create_trip('10000000-0000-0000-0000-000000000003', 'Porto', 'EUR', E'\u200B\tPorto\u2060');
select is((select destination from public.trips where id = '10000000-0000-0000-0000-000000000003'),
  'Porto', 'The database trims destination edge whitespace');
select public.create_trip('10000000-0000-0000-0000-000000000004', 'Porto', 'EUR', E'\u200B\t\u2060');
select is((select destination from public.trips where id = '10000000-0000-0000-0000-000000000004'),
  null, 'Blank destinations are stored as null');
select is(
  (select count(*)::integer from pg_catalog.pg_constraint
   where conrelid = 'public.trips'::regclass and convalidated
     and conname in ('trips_name_trimmed', 'trips_supported_currency', 'trips_destination_valid')),
  3, 'The migration validates all three constraints on a clean database');
select is(
  (select count(*)::integer from public.trip_members
   where trip_id = '10000000-0000-0000-0000-000000000001' and role = 'organizer' and status = 'active'),
  1, 'Replay leaves exactly one active organizer');

select * from finish();
rollback;
