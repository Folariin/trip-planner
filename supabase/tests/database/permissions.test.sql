-- Permission and money-rule tests. Run with: npx supabase test db
-- Everything runs in one transaction and is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

-- People: Alex (organizer), Bea (member), Cal (outsider), Dee (late joiner)
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2'),
  ('00000000-0000-0000-0000-0000000000c3'),
  ('00000000-0000-0000-0000-0000000000d4');
insert into public.profiles (id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Alex'),
  ('00000000-0000-0000-0000-0000000000c3', 'Cal');

create function public.test_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user::text, true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create function public.test_get(p_key text) returns uuid language sql as $$
  select current_setting('test.' || p_key)::uuid;
$$;

set local role authenticated;

-- ---------------------------------------------------------------- trips and joining
select public.test_as('00000000-0000-0000-0000-0000000000a1');
with t as (insert into public.trips (name) values ('Lisbon') returning id)
select set_config('test.trip', id::text, true) from t;
select is(
  (select role::text from public.trip_members where trip_id = test_get('trip')),
  'organizer', 'The creator becomes the organizer');
select set_config('test.item', public.write_itinerary_item(test_get('trip'), gen_random_uuid(), auth.uid(),
  p_expected_currency => 'USD', p_item => '{"title":"Alfama apartment","type":"stay","status":"booked","estimatedCents":100000}')::text, true);
select set_config('test.code', public.get_trip_invite_code(test_get('trip')), true);

select public.test_as('00000000-0000-0000-0000-0000000000b2');
select lives_ok($$ select public.join_trip(current_setting('test.code'), 'Bea') $$, 'Bea joins with the invite code');
select is((select count(*)::int from public.items), 1, 'A member can see the trip''s items');

select public.test_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*)::int from public.trips), 0, 'An outsider cannot see the trip');
select is((select count(*)::int from public.items), 0, 'An outsider cannot see items');
select is((select count(*)::int from public.activity), 0, 'An outsider cannot see activity');
select throws_like($$ select public.join_trip('not-a-real-code', 'Cal') $$, '%not valid%',
  'A wrong invite code is refused');
select throws_ok($$ insert into public.trip_members (trip_id, user_id)
  values (test_get('trip'), '00000000-0000-0000-0000-0000000000c3') $$, '42501'::char(5), null::text,
  'Nobody can add themselves to a trip directly');
-- The trip-management suite tests the revoked direct UPDATE and the guarded editor.

select public.test_as('00000000-0000-0000-0000-0000000000b2');
select public.test_as('00000000-0000-0000-0000-0000000000a1');
select is((select name from public.trips where id = test_get('trip')), 'Lisbon', 'An outsider cannot edit the trip');

select public.test_as('00000000-0000-0000-0000-0000000000b2');
select throws_ok($$ select public.reset_invite_code(test_get('trip')) $$, '42501', null,
  'A member cannot reset the invite link');
select throws_ok($$ update public.trips set invite_code = 'mine' where id = test_get('trip') $$, '42501', null,
  'Nobody can set the invite code by hand');

-- ---------------------------------------------------------------- expenses
select public.test_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$ insert into public.expenses (trip_id, title, amount_cents, paid_by)
  values (test_get('trip'), 'Sneaky', 100, auth.uid()) $$, '42501'::char(5), null::text,
  'Expenses cannot be written directly');
select lives_ok($$ select set_config('test.expense', public.create_expense(
    test_get('trip'), auth.uid(), gen_random_uuid(), 'Apartment', 100000, auth.uid(),
    array[auth.uid(), '00000000-0000-0000-0000-0000000000b2'::uuid], test_get('item'), p_expected_currency => 'USD')::text, true) $$,
  'An expense and its shares are saved together');
select throws_like($$ select public.create_expense(test_get('trip'), auth.uid(), gen_random_uuid(),
    'Zero', 0, auth.uid(), array[auth.uid()]) $$, '%valid title, amount%', 'Zero is refused');
select throws_like($$ select public.create_expense(test_get('trip'), auth.uid(), gen_random_uuid(),
    'Outsider', 1000, auth.uid(), array['00000000-0000-0000-0000-0000000000c3'::uuid], p_expected_currency => 'USD') $$,
  '%must be for active members of this trip%', 'An outsider cannot be put in a split');

select public.test_as('00000000-0000-0000-0000-0000000000c3');
select throws_like($$ select public.create_expense(test_get('trip'), auth.uid(), gen_random_uuid(),
    'Outside', 1000, auth.uid(), array[auth.uid()]) $$, '%Active membership and the original profile%', 'An outsider cannot add costs');
select public.test_as('00000000-0000-0000-0000-0000000000a1');
select throws_like($$ select public.join_expense(test_get('expense')) $$, '%permission denied%', 'Catch-up is gated');
select throws_like($$ select public.remove_from_expense(test_get('expense'), auth.uid()) $$, '%permission denied%', 'Share removal is gated');
select throws_ok($$ select public.delete_expense(test_get('trip'), gen_random_uuid(), gen_random_uuid(), test_get('expense'), 1) $$,
  '42501'::char(5), null::text, 'Deletion requires the signed-in actor');
select throws_ok($$ select public.update_expense(test_get('trip'), gen_random_uuid(), gen_random_uuid(), test_get('expense'), 1,
    'Changed', 1, auth.uid(), array[auth.uid()]) $$, '42501'::char(5), null::text, 'Correction requires the signed-in actor');
select is((select sum(share_cents)::bigint from public.expense_shares where expense_id = test_get('expense')), 100000::bigint,
  'Shares still add up to the amount');

-- ---------------------------------------------------------------- items vs money
select lives_ok($$ select public.write_itinerary_item(test_get('trip'), gen_random_uuid(), auth.uid(), test_get('item'), 1) $$, 'A member can delete an item');
select is((select item_id from public.expenses where id = test_get('expense')), null::uuid,
  'Deleting an item keeps its expense, unlinked');

-- ---------------------------------------------------------------- participants
select set_config('test.hike', public.write_itinerary_item(test_get('trip'), gen_random_uuid(), auth.uid(),
  p_item => '{"title":"Free hike","type":"activity"}')::text, true);
select public.test_as('00000000-0000-0000-0000-0000000000d4');
select public.join_trip(current_setting('test.code'), 'Dee');
select lives_ok($$ select public.set_item_participation(test_get('hike'), true, auth.uid(), auth.uid()) $$, 'A member can say they''re in');
select throws_ok($$ select public.set_item_participation(test_get('hike'), true, auth.uid(), '00000000-0000-0000-0000-0000000000b2') $$, '42501'::char(5), null::text,
  'A member cannot sign someone else up');

-- ---------------------------------------------------------------- leaving
select public.test_as('00000000-0000-0000-0000-0000000000b2');
select public.write_trip_membership(test_get('trip'), auth.uid(), gen_random_uuid(), 1);
select is((select count(*)::int from public.expense_shares where user_id = auth.uid()), 1,
  'Someone who left keeps their share, so balances still add up');

select public.test_as('00000000-0000-0000-0000-0000000000a1');
select throws_like($$ select public.write_trip_membership(test_get('trip'), auth.uid(), gen_random_uuid(), 1) $$, '%at least one organizer%',
  'The only organizer cannot leave');
select throws_like($$ select public.write_trip_membership(test_get('trip'), auth.uid(), gen_random_uuid(), 1, auth.uid(), 'member') $$, '%at least one organizer%',
  'A trip always keeps an organizer');

select public.test_as('00000000-0000-0000-0000-0000000000d4');
select throws_like($$ select public.write_trip_membership(test_get('trip'), auth.uid(), gen_random_uuid(), 1, auth.uid(), 'organizer') $$, '%eligible active members%',
  'A member cannot make themselves organizer');

-- ---------------------------------------------------------------- settlements
select throws_ok($$ select public.record_settlement(test_get('trip'), auth.uid(), 20) $$,
  '42501'::char(5), null::text, 'API callers cannot record a settlement');
select throws_ok($$ select public.confirm_settlement(gen_random_uuid()) $$,
  '42501'::char(5), null::text, 'API callers cannot confirm a settlement');
select throws_ok($$ select public.cancel_settlement(gen_random_uuid()) $$,
  '42501'::char(5), null::text, 'API callers cannot cancel a settlement');
select ok(not (
  has_function_privilege('service_role', 'public.record_settlement(uuid,uuid,bigint)', 'EXECUTE')
  or has_function_privilege('service_role', 'public.confirm_settlement(uuid)', 'EXECUTE')
  or has_function_privilege('service_role', 'public.cancel_settlement(uuid)', 'EXECUTE')
), 'Settlement RPCs are also private to database code for privileged API clients');
-- Keep coverage of the internal functions using the owner and fixture JWT claims.
reset role;
select public.test_as('00000000-0000-0000-0000-0000000000b2');
select set_config('test.payment', public.record_settlement(test_get('trip'),
  '00000000-0000-0000-0000-0000000000a1', 50000)::text, true);
select throws_like($$ select public.confirm_settlement(test_get('payment')) $$, '%who received%',
  'The payer cannot confirm their own payment');
select public.test_as('00000000-0000-0000-0000-0000000000a1');
select public.confirm_settlement(test_get('payment'));
set local role authenticated;
select ok((select confirmed_at is not null from public.settlements where id = test_get('payment')),
  'The receiver confirms the payment');

-- ---------------------------------------------------------------- safety net
-- Even a direct write by the database owner can't leave shares that don't add up.
-- (The check normally runs at commit; tests roll back, so run it right away here.)
reset role;
set constraints all immediate;
select throws_like($$ update public.expense_shares set share_cents = share_cents + 1
  where expense_id = test_get('expense') $$, '%add up%',
  'The database refuses shares that don''t add up, whoever writes them');

select * from finish();
rollback;
