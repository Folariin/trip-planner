begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users(id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b2');
insert into public.profiles(id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Payer'), ('00000000-0000-0000-0000-0000000000b2', 'Recorder');
insert into public.trips(id, created_by, name, currency)
values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Weekend', 'CAD');
insert into public.trip_members(trip_id, user_id) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select throws_ok($$ select public.create_expense('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 'Stale', 1, auth.uid(), array[auth.uid()], p_expected_currency => 'EUR') $$,
  'PT422', null, 'An expense amount in the wrong currency is rejected');
select throws_ok($$ select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',
  gen_random_uuid(), auth.uid(), p_item => '{"title":"Hike","type":"activity","estimatedCents":0}') $$,
  'PT422', null, 'An estimate needs an expected currency, including zero');
select throws_ok($$ select public.create_expense('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 'Too large', 100000000, auth.uid(), array[auth.uid()], p_expected_currency => 'CAD') $$,
  '22023', null, 'Expense cap rejects one cent above the maximum');
select lives_ok($$ select public.create_expense('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 'Maximum', 99999999, auth.uid(), array[auth.uid()], p_expected_currency => 'CAD') $$,
  'Maximum valid expense can be recorded');
select set_config('test.cost', public.create_expense('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), 'Penny', 1, '00000000-0000-0000-0000-0000000000a1', array[auth.uid()],
  p_expected_currency => 'CAD')::text, true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ select public.write_expense_enrollment('10000000-0000-0000-0000-000000000001', auth.uid(),
  gen_random_uuid(), jsonb_build_array(jsonb_build_object('expenseId',current_setting('test.cost'),'revision',1,
  'shares','{"00000000-0000-0000-0000-0000000000a1":0,"00000000-0000-0000-0000-0000000000b2":1}'::jsonb))) $$,
  'Older member joins without taking the existing remainder');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select throws_ok($$ select public.update_expense('10000000-0000-0000-0000-000000000001', auth.uid(), gen_random_uuid(),
  current_setting('test.cost')::uuid, 2, 'Remove', 1, '00000000-0000-0000-0000-0000000000a1', array[auth.uid()]) $$,
  'PT403', null, 'Recorder cannot remove a participant through general editing');
select lives_ok($$ select public.update_expense('10000000-0000-0000-0000-000000000001', auth.uid(), gen_random_uuid(),
  current_setting('test.cost')::uuid, 2, 'Rename', 1, '00000000-0000-0000-0000-0000000000a1',
  array[auth.uid(), '00000000-0000-0000-0000-0000000000a1'::uuid]) $$, 'Recorder can rename an equal split');
select is((select share_cents from public.expense_shares where expense_id = current_setting('test.cost')::uuid
  and user_id = auth.uid()), 1::bigint, 'Metadata edit leaves the remainder with the original member');

select * from finish();
rollback;
