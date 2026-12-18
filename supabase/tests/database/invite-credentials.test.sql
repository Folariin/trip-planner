begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2'),
  ('00000000-0000-0000-0000-0000000000c3');
insert into public.profiles (id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'Organizer'),
  ('00000000-0000-0000-0000-0000000000b2', 'Former'),
  ('00000000-0000-0000-0000-0000000000c3', 'Stranger');
insert into public.trips (id, created_by, name, invite_code)
  values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Legacy link', '0123456789abcdef');
insert into public.trip_members (trip_id, user_id, status, left_at)
  values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2', 'left', now());

set local role anon;
select throws_ok($$select public.get_trip_invite_code('10000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'The visitor cannot ask for the current credential');
select throws_ok($$select * from public.get_invite_membership('0123456789abcdef')$$,
  '42501', null, 'The visitor cannot ask for membership or a trip ID');
select is((select name from public.get_trip_preview('0123456789abcdef')), 'Legacy link', 'An existing 16-character link still previews');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select name from public.trips where id = '10000000-0000-0000-0000-000000000001'),
  'Legacy link', 'A former member retains historical trip reads');
select throws_ok($$select invite_code from public.trips$$, '42501', null, 'A former member cannot read the credential column');
select throws_ok($$select id from public.trips where invite_code = '0123456789abcdef'$$,
  '42501', null, 'A former member cannot filter by the credential column');
select is(public.get_trip_invite_code('10000000-0000-0000-0000-000000000001'), null,
  'A former member cannot discover an invitation through the dedicated RPC');
select is((select status::text from public.get_invite_membership('0123456789abcdef')), 'left',
  'A former member with the link can resolve their own membership');
select throws_ok($$select public.rotate_trip_invite('10000000-0000-0000-0000-000000000001', auth.uid(), gen_random_uuid(), 1)$$,
  '42501', null, 'A former member cannot rotate the credential');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select is(public.get_trip_invite_code('10000000-0000-0000-0000-000000000001'), null, 'An outsider cannot discover a credential');
select is((select count(*)::int from public.get_invite_membership('0123456789abcdef')), 0, 'An outsider cannot resolve a trip ID from a code');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select throws_ok($$select invite_code from public.trips$$, '42501', null, 'Even an organizer uses the scoped RPC for the credential');
select throws_ok($$insert into public.trips (name, invite_code) values ('Injected', '0123456789abcdee')$$,
  '42501', null, 'API callers cannot supply an invite code on insert');
select throws_ok($$update public.trips set invite_code = '0123456789abcdee'$$,
  '42501', null, 'API callers cannot set an invite code on update');
select ok((
  select count(distinct code) = 16 and bool_and(code ~ '^[0-9a-f]{32}$')
  from (select public.new_invite_code() as code from generate_series(1, 16)) generated
), 'The generator produces separate 16-byte hexadecimal codes');

with new_trip as (insert into public.trips (name) values ('Database-generated code') returning id)
select set_config('test.new_trip', id::text, true) from new_trip;
select matches(public.get_trip_invite_code(current_setting('test.new_trip')::uuid),
  '^[0-9a-f]{32}$', 'Ordinary inserts use the new database default');
select public.rotate_trip_invite('10000000-0000-0000-0000-000000000001', auth.uid(), gen_random_uuid(), 1);
select set_config('test.new_code', public.get_trip_invite_code('10000000-0000-0000-0000-000000000001'), true);
select matches(current_setting('test.new_code'), '^[0-9a-f]{32}$', 'Explicit organizer rotation upgrades the legacy code');
select is((select count(*)::int from public.get_trip_preview('0123456789abcdef')), 0, 'Only explicit rotation makes the legacy link stop previewing');
select is((select name from public.get_trip_preview(current_setting('test.new_code'))), 'Legacy link', 'The replacement previews the same trip');
select is((select status::text from public.get_invite_membership(current_setting('test.new_code'))), 'active',
  'Rotation preserves the organizer membership');

select * from finish();
rollback;
