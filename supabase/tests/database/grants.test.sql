-- API privileges: exactly what the app needs, nothing more. Run with: npx supabase test db
--
-- Some Supabase projects grant new tables and functions to the API roles automatically and
-- some don't, so the privileges are set explicitly (migration 20261212000000) and checked here
-- against the catalog itself. Adding a table or function? Add its expected privileges below;
-- this test fails on anything missing *or* anything extra.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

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
  ('profiles',          array['SELECT', 'INSERT', 'UPDATE']),
  ('trips',             array['SELECT', 'INSERT', 'UPDATE', 'DELETE']),
  ('trip_members',      array['SELECT']),
  ('items',             array['SELECT', 'INSERT', 'UPDATE', 'DELETE']),
  ('item_participants', array['SELECT', 'INSERT', 'DELETE']),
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

-- Function privileges, including the implicit EXECUTE for PUBLIC that a function has when its
-- ACL is NULL (acldefault), which every role inherits.
create temporary view actual_function_privs as
  select coalesce(r.rolname, 'PUBLIC') as role,
         p.oid::regprocedure::text as fn
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  left join pg_roles r on r.oid = a.grantee
  where n.nspname = 'public' and a.privilege_type = 'EXECUTE'
    and (a.grantee = 0 or r.rolname in ('anon', 'authenticated'));

create temporary table expected_function_privs (role text, fn text);
insert into expected_function_privs
select 'authenticated', f from unnest(array[
  -- used inside RLS policies or column defaults, evaluated as the caller
  'is_trip_member(uuid,uuid)',
  'is_active_member(uuid,uuid)',
  'is_trip_organizer(uuid)',
  'shares_a_trip_with(uuid)',
  'item_trip(uuid)',
  'can_manage_expense(uuid)',
  'new_invite_code()',
  -- called by the app
  'get_trip_preview(text)',
  'join_trip(text,text)',
  'leave_trip(uuid)',
  'set_member_role(uuid,uuid,member_role)',
  'reset_invite_code(uuid)',
  'create_expense(uuid,text,bigint,uuid,jsonb,split_type,uuid)',
  'update_expense(uuid,text,bigint,uuid,jsonb,split_type)',
  'delete_expense(uuid)',
  'join_expense(uuid)',
  'remove_from_expense(uuid,uuid)',
  'record_settlement(uuid,uuid,bigint)',
  'confirm_settlement(uuid)',
  'cancel_settlement(uuid)'
]) f;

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
