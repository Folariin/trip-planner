begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

insert into auth.users(id) values
 ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b2'), ('00000000-0000-0000-0000-0000000000c3');
insert into public.profiles(id,display_name) values ('00000000-0000-0000-0000-0000000000a1','Organizer');
insert into public.trips(id,created_by,name) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','Weekend');
insert into public.trip_members(trip_id,user_id,status,left_at) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2','left',now()),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c3','active',null);
insert into public.items(id,trip_id,created_by,title,updated_at) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2','Walk','2000-01-01T00:00:00Z');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',true);
select is((select everyone_participates from public.itinerary_items), null, 'Former creator cannot read current attendance');
select throws_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',false,auth.uid(),'00000000-0000-0000-0000-0000000000c3')$$,
 '42501',null,'Former creator cannot change another member');
select throws_ok($$delete from public.item_participants$$,'42501',null,'Former creator cannot bypass the RPC');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c3',true);
select throws_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',true,auth.uid())$$,
 '42501',null,'An ordinary member cannot reset Everyone');
select lives_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',false,auth.uid(),auth.uid())$$,
 'Member can opt out of Everyone');
select is((select participant_ids from public.itinerary_items),array['00000000-0000-0000-0000-0000000000a1'::uuid],
 'Former creator is excluded from the selected list');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',true);
select lives_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',false,auth.uid(),auth.uid())$$,
 'Last participant can opt out');
select is((select everyone_participates from public.itinerary_items),false,'Nobody does not fall back to Everyone');
select is((select participant_ids from public.itinerary_items),'{}'::uuid[],'Nobody uses an empty selected list');
select lives_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',true,auth.uid())$$,
 'Active organizer can restore Everyone');
select throws_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',false,
 '00000000-0000-0000-0000-0000000000c3',auth.uid())$$,'PT409',null,'Active organizer cannot act through a different expected profile');
select is((select everyone_participates from public.itinerary_items),true,'The switched profile cannot change the roster');
select is((select updated_at from public.items), '2000-01-01T00:00:00Z'::timestamptz, 'Participation does not change the content timestamp');
select is((select count(*) from public.activity where action = 'item.updated'), 0::bigint, 'Participation is not an itinerary edit');
select is((select count(*) from public.activity where action = 'item.participation_changed'), 3::bigint, 'Each meaningful roster change logs once');
select lives_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',true,auth.uid())$$,
 'Repeating Everyone is a no-op');
select is((select count(*) from public.activity where action = 'item.participation_changed'), 3::bigint, 'No-op does not log activity');
select throws_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',false,auth.uid())$$,
 '22023',null,'Invalid organizer request is rejected');
select lives_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',
 '30000000-0000-0000-0000-000000000001',auth.uid(),'20000000-0000-0000-0000-000000000001',1,
 '{"title":"Long walk","type":"activity","status":"planned"}'::jsonb)$$,'Normal itinerary edit succeeds');
select is((select count(*) from public.activity where action = 'item.updated'), 1::bigint, 'Normal edit still logs item.updated');
select ok((select updated_at > '2000-01-01T00:00:00Z'::timestamptz from public.items), 'Normal edit updates content timestamp');
select lives_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',
 '30000000-0000-0000-0000-000000000002',auth.uid(),'20000000-0000-0000-0000-000000000001',2,null)$$,'Normal deletion succeeds');
select throws_ok($$select public.set_item_participation('20000000-0000-0000-0000-000000000001',true,auth.uid(),auth.uid())$$,
 '42501',null,'Missing items are indistinguishable from private items');
select * from finish();
rollback;
