begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users(id) values
 ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b2'),
 ('00000000-0000-0000-0000-0000000000c3');
insert into public.profiles(id, display_name) values
 ('00000000-0000-0000-0000-0000000000a1','Organizer'),
 ('00000000-0000-0000-0000-0000000000b2','Former'),
 ('00000000-0000-0000-0000-0000000000c3','Later');
insert into public.trips(id, created_by, name)
values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','Departure label');
insert into public.trip_members(trip_id, user_id) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',true);
select public.write_trip_membership('10000000-0000-0000-0000-000000000001', auth.uid(), gen_random_uuid(), 1);
select is((select count(*)::int from public.trips), 0, 'Former role cannot read raw trip metadata');
select is((select count(*)::int from public.trip_members), 1, 'Former role sees only its own membership');
select is((select count(*)::int from public.activity), 0, 'Former role cannot read raw activity');
select is((select count(*)::int from public.profiles), 1, 'Former trip does not authorize profile reads');
select is(public.get_former_trip('10000000-0000-0000-0000-000000000001')->>'name',
 'Departure label', 'Departure label is captured in the transition');
select is(public.get_former_trip('10000000-0000-0000-0000-000000000001')->>'netCents', '0',
 'Debt-free departure has a zero balance');
select is((select count(*)::int from public.trip_member_updates where kind='access'), 1,
 'One authorized signal invalidates existing tabs');
select throws_ok($$ insert into public.trip_member_updates(trip_id,user_id,kind)
 values ('10000000-0000-0000-0000-000000000001',auth.uid(),'access') $$,
 '42501', null, 'API clients cannot forge private signals');

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c3',true);
select is(public.get_former_trip('10000000-0000-0000-0000-000000000001'), null::jsonb,
 'Outsider cannot call the scoped summary for someone else');
select is((select count(*)::int from public.trip_member_updates), 0, 'Unrelated viewer receives no signal');
set local role anon;
select is((select count(id)::int from public.trip_member_updates), 0, 'No anonymous signal payload');

select * from finish();
rollback;
