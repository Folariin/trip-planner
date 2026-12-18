begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.profiles(id, display_name) values ('00000000-0000-0000-0000-0000000000a1', 'Organizer');
insert into public.trips(id, created_by, name)
values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Weekend');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select throws_ok($$insert into public.items(trip_id,title) values ('10000000-0000-0000-0000-000000000001','Bypass')$$,
 '42501', null, 'Active organizer cannot bypass the RPC');
select throws_ok($$update public.items set created_by=auth.uid()$$, '42501', null, 'Creator cannot be edited directly');
select throws_ok($$delete from public.items$$, '42501', null, 'Direct delete is denied');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_item=>'{"title":"Unsafe","type":"food","url":"javascript:alert(1)"}')$$, '22023', null, 'Unsafe link is rejected by the database');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_item=>'{"title":"Unsafe","type":"food","url":"https://example.com@invalid.org"}')$$, '22023', null, 'User-info URL is denied');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_item=>'{"title":"   ","type":"food"}')$$, '22023', null, 'Whitespace-only title is invalid');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_expected_currency => 'USD', p_item=>'{"title":"Lunch","type":"food","estimatedCents":-1}')$$, '22023', null, 'Negative estimate is invalid');
select lives_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',auth.uid(),
 p_expected_currency => 'USD', p_item=>'{"title":"Lunch","type":"food","estimatedCents":0,"url":"https://example.com/path"}')$$, 'Safe link and zero estimate are allowed');
select is((select status::text from public.items limit 1), 'proposed', 'Omitted status defaults to proposed');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',auth.uid(),
 p_item=>'{"title":"Different","type":"food"}')$$, 'PT409', null, 'Reusing a request with changed details is refused');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_item=>'{"title":"Bad port","type":"food","url":"https://example.com:65536/"}')$$, '22023', null, 'Oversize port is invalid');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_item=>'{"title":"Bad host","type":"food","url":"https://example..com/"}')$$, '22023', null, 'Empty host labels are invalid');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_item=>'{"title":"Bad escape","type":"food","url":"https://example.com/%no"}')$$, '22023', null, 'Malformed percent escape is invalid');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_item=>'{"title":"\u00a0\u200b\u2060","type":"food"}')$$, '22023', null, 'Unicode-only whitespace is invalid');
select throws_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_expected_currency => 'USD', p_item=>'{"title":"JSON coercion","type":"food","location":{"wrong":"type"},"estimatedCents":"1"}')$$, '22023', null, 'RPC rejects mismatched JSON types');
select lives_ok($$select public.write_itinerary_item('10000000-0000-0000-0000-000000000001',gen_random_uuid(),auth.uid(),
 p_expected_currency => 'USD', p_item=>jsonb_build_object('title',repeat('🍜',200),'type','food','estimatedCents',1.0,'url','https://example.com:65535/%20?a=b'))$$,
 'Code-point limit, numeric integral JSON and largest port are accepted');
reset role;
select has_index('private', 'item_requests', 'item_requests_trip_id_idx', 'Trip deletion can find receipts by trip ID');
delete from public.trips where id = '10000000-0000-0000-0000-000000000001';
select is((select count(*) from private.item_requests where trip_id = '10000000-0000-0000-0000-000000000001'),
  0::bigint, 'Deleting the trip cascades to its request receipts');
select * from finish();
rollback;
