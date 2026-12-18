begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-0000000000a1', 'Organizer');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select public.create_trip('10000000-0000-0000-0000-000000000001', 'Trip', 'EUR');

select throws_ok($$ update public.trips set currency = 'CAD' $$, '42501', null,
  'An organizer cannot bypass the editor to change currency');
select throws_ok($$ delete from public.trips $$, '42501', null, 'An organizer cannot delete the trip directly');
select is(public.update_trip('10000000-0000-0000-0000-000000000001', auth.uid(),
  '20000000-0000-0000-0000-000000000001', 1, 'Updated', 'CAD'), 2, 'An active organizer can edit an empty trip');
select is(public.update_trip('10000000-0000-0000-0000-000000000001', auth.uid(),
  '20000000-0000-0000-0000-000000000001', 1, 'Updated', 'CAD'), 2, 'Exact retries preserve the original result');
select throws_ok($$ select public.update_trip('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 1, 'Stale', 'CAD') $$, 'PT409', null, 'A stale edit cannot overwrite trip details');
select throws_ok($$ select public.update_trip('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 2, 'Invalid', 'CAD ') $$, '22023', null, 'Currency validation precedes char coercion');
select throws_ok($$ select public.update_trip('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 2, 'Invalid', 'CAD', null, date '2027-01-02', date '2027-01-01') $$,
  '22023', null, 'Reversed dates are rejected');
select public.write_itinerary_item('10000000-0000-0000-0000-000000000001', gen_random_uuid(), auth.uid(),
  p_expected_currency => 'EUR', p_item => '{"title":"Free hike","type":"activity","estimatedCents":0}'::jsonb);
select throws_ok($$ select public.update_trip('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 2, 'Updated', 'USD') $$, 'PT412', null, 'A recorded estimate prevents currency changes');
select is((select count(*)::int from public.activity where action='trip.updated' and actor_id=auth.uid()), 1,
  'A successful edit produces only one attributed event');

set local role anon;
select throws_ok($$ delete from public.trips $$, '42501', null, 'An anonymous caller cannot delete trips');
select throws_ok($$ select public.update_trip('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 2, 'Invalid', 'CAD') $$, '42501', null, 'An anonymous caller cannot execute the editor');

select * from finish();
rollback;
