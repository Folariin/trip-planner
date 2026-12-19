-- API privileges: exactly what the app needs, nothing more. Run with: npx supabase test db
--
-- Some Supabase projects grant new tables and functions to the API roles automatically and
-- some don't, so the privileges are set explicitly (migration 20261212000000) and checked here
-- against the catalog itself. Adding a table or function? Add its expected privileges below;
-- this test fails on anything missing *or* anything extra.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- Actual table privileges for the API roles, read from the ACLs (not information_schema, which
-- only shows grants involving the current role).
create temporary view actual_table_privs as
  select r.rolname as role, c.relname as tbl, a.privilege_type as priv
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
  join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f')
    and r.rolname in ('anon', 'authenticated');

create temporary table expected_table_privs (role text, tbl text, priv text);
insert into expected_table_privs
select 'authenticated', t, p
from (values
  ('profiles',          array['SELECT']),  -- writes are column grants, below
  ('trip_member_updates', array['SELECT']),
  ('trip_members',      array['SELECT']),
  ('items',             array['SELECT']),
  ('item_participants', array['SELECT']),
  ('itinerary_items',   array['SELECT']),
  ('expenses',          array['SELECT']),
  ('expense_shares',    array['SELECT']),
  ('settlements',       array['SELECT']),
  ('activity',          array['SELECT'])
) v(t, ps), unnest(ps) p;

select is(
  (select string_agg(format('%s %s %s', role, priv, tbl), ', ' order by tbl, role, priv)
   from (select * from expected_table_privs except select * from actual_table_privs) missing),
  null,
  'Every expected table privilege is granted');

select is(
  (select string_agg(format('%s %s %s', role, priv, tbl), ', ' order by tbl, role, priv)
   from (select * from actual_table_privs except select * from expected_table_privs) extra),
  null,
  'No API role has a table privilege it shouldn''t (anon has none at all)');

-- Column privileges (granted on single columns, so not in the table ACLs above).
create temporary view actual_column_privs as
  select r.rolname as role, c.relname as tbl, att.attname::text as col, a.privilege_type as priv
  from pg_attribute att
  join pg_class c on c.oid = att.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  cross join lateral aclexplode(att.attacl) a
  join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and att.attacl is not null and r.rolname in ('anon', 'authenticated');

create temporary table expected_column_privs (role text, tbl text, col text, priv text);
insert into expected_column_privs values
  ('anon', 'trip_member_updates', 'id', 'SELECT'),
  ('anon', 'activity', 'id', 'SELECT'), -- lets WAL authorization reach the deny policy
  ('authenticated', 'profiles', 'id',           'INSERT'),  -- migration 20261212020000
  ('authenticated', 'profiles', 'display_name', 'INSERT'),
  ('authenticated', 'profiles', 'display_name', 'UPDATE');

insert into expected_column_privs
select 'authenticated', 'trips', column_name, privilege
from unnest(array['id', 'name', 'destination', 'start_date', 'end_date', 'currency',
                  'created_by', 'created_at', 'updated_at', 'revision']) column_name
cross join unnest(array['SELECT']) privilege;

insert into expected_column_privs
select 'authenticated', 'trips', column_name, privilege
from unnest(array['name', 'destination', 'start_date', 'end_date', 'currency']) column_name
cross join unnest(array['INSERT']) privilege;

select is(
  (select string_agg(format('%s %s %s.%s', role, priv, tbl, col), ', ' order by tbl, col, priv)
   from (select * from expected_column_privs except select * from actual_column_privs) missing),
  null,
  'Every expected column privilege is granted');

select is(
  (select string_agg(format('%s %s %s.%s', role, priv, tbl, col), ', ' order by tbl, col, priv)
   from (select * from actual_column_privs except select * from expected_column_privs) extra),
  null,
  'No API role has a column privilege it shouldn''t');

-- Function privileges in `public` and `private`, including the implicit EXECUTE for PUBLIC that a
-- function has when its ACL is NULL (acldefault), which every role inherits. Functions in
-- `private` show as `private.name(args)`.
create temporary view actual_function_privs as
  select coalesce(r.rolname, 'PUBLIC') as role,
         p.oid::regprocedure::text as fn
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  left join pg_roles r on r.oid = a.grantee
  where n.nspname in ('public', 'private') and a.privilege_type = 'EXECUTE'
    and (a.grantee = 0 or r.rolname in ('anon', 'authenticated'));

create temporary table expected_function_privs (role text, fn text);
insert into expected_function_privs
select 'authenticated', f from unnest(array[
  -- RLS policy helpers, evaluated as the caller. In `private`, which the API can't reach
  -- (migration 20261212010000), so no one can call them over RPC.
  'private.is_trip_member(uuid,uuid)',
  'private.is_active_member(uuid,uuid)',
  'private.is_trip_organizer(uuid)',
  'private.shares_a_trip_with(uuid)',
  'private.item_trip(uuid)',
  -- the default for trips.invite_code, evaluated as the caller (returns a random code, reads nothing)
  'new_invite_code()',
  'create_trip(uuid,text,text,text,date,date,uuid)',
  'update_trip(uuid,uuid,uuid,integer,text,text,text,date,date)',
  -- called by the app
  'get_trip_preview(text)',
  'get_trip_invite_code(uuid)',
  'get_invite_membership(text)',
  'join_trip(text,text,uuid,uuid)',
  'get_former_trip(uuid,uuid)',
  'get_former_payment_names(uuid)',
  'get_trip_invite(uuid)',
  'recover_invite_join(text,uuid,uuid,text)',
  'rotate_trip_invite(uuid,uuid,uuid,integer)',
  'create_expense(uuid,uuid,uuid,text,bigint,uuid,uuid[],uuid,jsonb,text)',
  'update_expense(uuid,uuid,uuid,uuid,integer,text,bigint,uuid,uuid[],jsonb)',
  'delete_expense(uuid,uuid,uuid,uuid,integer,boolean)',
  'write_itinerary_item(uuid,uuid,uuid,uuid,integer,jsonb,text)',
  'write_settlement(uuid,uuid,uuid,text,uuid,uuid,bigint)',
  'write_trip_membership(uuid,uuid,uuid,integer,uuid,member_role)',
  'write_expense_enrollment(uuid,uuid,uuid,jsonb,uuid)',
  'set_item_participation(uuid,boolean,uuid,uuid)'
]) f;

insert into expected_function_privs values ('anon', 'get_trip_preview(text)');

select is(
  (select string_agg(format('%s → %s', role, fn), ', ' order by fn)
   from (select * from expected_function_privs except select * from actual_function_privs) missing),
  null,
  'Every expected function privilege is granted');

select is(
  (select string_agg(format('%s → %s', role, fn), ', ' order by fn)
   from (select * from actual_function_privs except select * from expected_function_privs) extra),
  null,
  'No API role or PUBLIC can execute a function it shouldn''t (triggers and internal helpers included)');

-- Schema usage
select ok(has_schema_privilege('anon', 'public', 'USAGE'), 'anon can use the public schema (to reach granted functions later)');
select ok(has_schema_privilege('authenticated', 'public', 'USAGE'), 'authenticated can use the public schema');

-- The `private` schema is unreachable through the API: no usage, so PostgREST and GraphQL can't
-- resolve anything in it. Stored policies still call its functions, because they don't look names up.
select ok(not has_schema_privilege('anon', 'private', 'USAGE'), 'anon can''t use the private schema');
select ok(not has_schema_privilege('authenticated', 'private', 'USAGE'), 'authenticated can''t use the private schema');

-- An outsider can't ask the database about other people's trips. (permissions.test.sql shows the
-- policies and the database functions that use these helpers still work.)
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f1');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.is_trip_member(gen_random_uuid(), gen_random_uuid()) $$,
  '42501', null, 'Signed-in users can''t call public.is_trip_member to probe membership');
select throws_ok(
  $$ select public.is_active_member(gen_random_uuid(), gen_random_uuid()) $$,
  '42501', null, 'Signed-in users can''t call public.is_active_member');
select throws_ok(
  $$ select public.can_manage_expense(gen_random_uuid()) $$,
  '42501', null, 'Signed-in users can''t call public.can_manage_expense');
select throws_ok(
  $$ select private.item_trip(gen_random_uuid()) $$,
  '42501', null, 'Signed-in users can''t call private.item_trip by name');
select throws_ok(
  $$ select private.is_trip_member(gen_random_uuid(), gen_random_uuid()) $$,
  '42501', null, 'Signed-in users can''t call private.is_trip_member by name');
reset role;

-- New objects start with nothing, whatever the project's automatic-grant setting.
create table public.grants_test_new_table (id int);
create function public.grants_test_new_function() returns int language sql as 'select 1';
select is(
  (select count(*)::int from actual_table_privs where tbl = 'grants_test_new_table'),
  0,
  'A new table gets no API privileges until a migration grants them');
select ok(
  exists (select 1 from actual_function_privs where fn = 'grants_test_new_function()' and role = 'PUBLIC')
  and not exists (select 1 from actual_function_privs where fn = 'grants_test_new_function()' and role in ('anon', 'authenticated')),
  'A new function gets nothing for the API roles directly; Postgres still lets PUBLIC execute it, which the check above reports until a migration revokes it');

select * from finish();
rollback;
