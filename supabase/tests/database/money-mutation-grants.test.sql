begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

select ok(to_regprocedure('public.create_expense(uuid,text,bigint,uuid,jsonb,public.split_type,uuid)') is null, 'Legacy expense creation signature is gone');

select ok(to_regprocedure('public.update_expense(uuid,text,bigint,uuid,jsonb,public.split_type)') is null, 'Unversioned correction signature is gone');
select ok(to_regprocedure('public.delete_expense(uuid)') is null, 'Unversioned deletion signature is gone');

with mutations(signature) as (values
  ('public.join_expense(uuid)'),
  ('public.remove_from_expense(uuid,uuid)'),
  ('public.record_settlement(uuid,uuid,bigint)'),
  ('public.confirm_settlement(uuid)'),
  ('public.cancel_settlement(uuid)')
)
select is(
  has_function_privilege(role_name, signature, 'EXECUTE'),
  role_name = current_user,
  format('%s execution of %s', role_name, signature)
)
from mutations
cross join (values ('anon'), ('authenticated'), ('service_role'), (current_user::text)) roles(role_name);

with mutations(signature) as (values
  ('public.create_expense(uuid,uuid,uuid,text,bigint,uuid,uuid[],uuid,jsonb,text)'),
  ('public.update_expense(uuid,uuid,uuid,uuid,integer,text,bigint,uuid,uuid[],jsonb)'),
  ('public.delete_expense(uuid,uuid,uuid,uuid,integer,boolean)')
)
select is(
  has_function_privilege(role_name, signature, 'EXECUTE'),
  role_name in ('authenticated', current_user::text),
  format('%s execution of %s', role_name, signature)
)
from mutations
cross join (values ('anon'), ('authenticated'), ('service_role'), (current_user::text)) roles(role_name);

select ok(not has_function_privilege('authenticated',
  'private.write_expense(uuid,uuid,uuid,uuid,integer,text,text,bigint,uuid,uuid[],uuid,jsonb,boolean,text)', 'EXECUTE'),
  'Authenticated clients cannot execute the private expense writer');

select is(
  has_function_privilege(role_name, 'public.write_settlement(uuid,uuid,uuid,text,uuid,uuid,bigint)', 'EXECUTE'),
  role_name in ('authenticated', current_user::text),
  format('%s execution of the guarded payment writer', role_name)
)
from (values ('anon'), ('authenticated'), ('service_role'), (current_user::text)) roles(role_name);
select ok(not has_function_privilege('authenticated','private.settlement_nets(uuid,uuid,uuid)','EXECUTE'),
  'Authenticated callers cannot bypass the guarded ledger read');

select is(
  has_function_privilege(role_name, 'public.write_expense_enrollment(uuid,uuid,uuid,jsonb,uuid)', 'EXECUTE'),
  role_name in ('authenticated', current_user::text),
  format('%s execution of the guarded enrollment writer', role_name)
)
from (values ('anon'), ('authenticated'), ('service_role'), (current_user::text)) roles(role_name);
select ok(not has_table_privilege('authenticated', 'private.expense_enrollment_requests', 'SELECT'),
  'Authenticated callers cannot read the enrollment receipt table');

select is(
  has_function_privilege(role_name, 'public.write_trip_membership(uuid,uuid,uuid,integer,uuid,public.member_role)', 'EXECUTE'),
  role_name in ('authenticated', current_user::text),
  format('%s execution of the guarded membership writer', role_name)
)
from (values ('anon'), ('authenticated'), ('service_role'), (current_user::text)) roles(role_name);
select ok(not has_function_privilege('authenticated', 'public.leave_trip(uuid)', 'EXECUTE'), 'Legacy departure is closed');
select ok(not has_function_privilege('authenticated', 'public.set_member_role(uuid,uuid,public.member_role)', 'EXECUTE'),
  'Legacy role writes are closed');

select * from finish();
rollback;
