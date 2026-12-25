begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000e101');
insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-00000000e101', 'Freeze fixture');

set local role anon;
select is(public.check_database_health(), true, 'Anonymous health exposes only readiness');
select throws_ok('update private.emergency_write_control set frozen = true', '42501', null, 'Visitors cannot toggle the freeze');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000e101', true);
select is(public.create_trip('10000000-0000-0000-0000-00000000e101', 'Before freeze', 'EUR'),
  '10000000-0000-0000-0000-00000000e101'::uuid, 'Creation works before activation');
select throws_ok('update private.emergency_write_control set frozen = false', '42501', null, 'Members cannot toggle the freeze');
reset role;

update private.emergency_write_control set frozen = true where singleton;
set local role authenticated;
select is((select name from public.trips where id = '10000000-0000-0000-0000-00000000e101'),
  'Before freeze', 'Authorized reads survive activation');
select throws_ok($$update public.profiles set display_name = 'Bypass' where id = auth.uid()$$,
  'PT503', 'Trip Planner writes are temporarily paused.', 'Direct profile updates are frozen');
select throws_ok($$select public.create_trip('10000000-0000-0000-0000-00000000e102', 'Frozen write', 'EUR')$$,
  'PT503', 'Trip Planner writes are temporarily paused.', 'Security-definer creation is frozen');
select is(public.create_trip('10000000-0000-0000-0000-00000000e101', 'Before freeze', 'EUR'),
  '10000000-0000-0000-0000-00000000e101'::uuid, 'Read-only exact retries can resolve prior outcomes');
reset role;

set local role service_role;
select throws_ok('update private.emergency_write_control set frozen = false', '42501', null, 'API service role cannot toggle containment');
select throws_ok('delete from public.activity', 'PT503', 'Trip Planner writes are temporarily paused.', 'Service role cannot mutate app data during containment');
reset role;
select throws_ok('truncate private.trip_creation_requests', 'PT503', 'Trip Planner writes are temporarily paused.', 'Receipt table truncation is guarded');
select is((select count(*)::integer from private.trip_creation_requests
  where trip_id in ('10000000-0000-0000-0000-00000000e101', '10000000-0000-0000-0000-00000000e102')),
  1, 'Freeze preserves existing receipts and creates no partial receipts');

select is((select count(*)::integer
  from pg_catalog.pg_tables a
  where a.schemaname in ('public', 'private')
    and (a.schemaname, a.tablename) <> ('private', 'emergency_write_control')
    and not exists (
      select from pg_catalog.pg_trigger t
      where t.tgrelid = to_regclass(format('%I.%I', a.schemaname, a.tablename))
        and t.tgname = 'emergency_write_freeze' and t.tgenabled = 'O'
        and t.tgtype = 62
        and t.tgfoid = 'private.enforce_emergency_write_freeze()'::regprocedure
    )), 0, 'Every application table has an enabled statement guard for all four mutation types');

update private.emergency_write_control set frozen = false where singleton;
set local role authenticated;
select is(public.create_trip('10000000-0000-0000-0000-00000000e102', 'Recovered write', 'EUR'),
  '10000000-0000-0000-0000-00000000e102'::uuid, 'Creation works again after deactivation');
select is((select count(*)::integer from public.trip_members
  where trip_id = '10000000-0000-0000-0000-00000000e102' and role = 'organizer' and status = 'active'),
  1, 'Resumed write creates exactly one organizer');

select * from finish();
rollback;
