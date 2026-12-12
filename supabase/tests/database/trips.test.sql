begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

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
  'PT412', null, 'Direct inserts require a profile too');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select throws_ok(
  $$insert into public.trips (name) values (E'\u200B\t\u2060')$$,
  '23514', null, 'Invisible names are rejected');
select throws_ok(
  $$insert into public.trips (name) values (repeat('🚆', 101))$$,
  '23514', null, 'Trip names have a 100-code-point limit');
select throws_ok(
  $$insert into public.trips (name, currency) values ('Porto', 'JPY')$$,
  '23514', null, 'Only supported currencies can be stored');
select throws_ok(
  $$select public.create_trip('10000000-0000-0000-0000-000000000001', 'Porto', 'EUR ')$$,
  '23514', null, 'RPC rejects padded currency codes before coercion');
select throws_ok(
  $$insert into public.trips (name, start_date, end_date) values ('Porto', '2027-02-02', '2027-02-01')$$,
  '23514', null, 'Date ordering is enforced by the database');

select is(
  public.create_trip('10000000-0000-0000-0000-000000000001', repeat('🚆', 100), 'EUR'),
  '10000000-0000-0000-0000-000000000001'::uuid, 'Creates the requested trip with optional dates');
select is(
  public.create_trip('10000000-0000-0000-0000-000000000001', 'Changed', 'USD'),
  '10000000-0000-0000-0000-000000000001'::uuid, 'Replay returns the original ID without updating the trip');
select is(
  (select count(*)::integer from public.trip_members
   where trip_id = '10000000-0000-0000-0000-000000000001' and role = 'organizer' and status = 'active'),
  1, 'Replay leaves exactly one active organizer');

select * from finish();
rollback;
