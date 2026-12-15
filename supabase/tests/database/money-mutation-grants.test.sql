begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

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

select * from finish();
rollback;
