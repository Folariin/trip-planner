begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users(id) values
 ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b2'), ('00000000-0000-0000-0000-0000000000c3');
insert into public.profiles(id,display_name) values ('00000000-0000-0000-0000-0000000000a1','Organizer');
insert into public.trips(id,created_by,name) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','Weekend');
insert into public.trip_members(trip_id,user_id,status,left_at) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2','left',now()),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c3','active',null);
insert into public.items(id,trip_id,created_by,title) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2','Walk');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',true);
select is((select everyone_participates from public.itinerary_items), true, 'Former creator can read Everyone');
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
select * from finish();
rollback;
