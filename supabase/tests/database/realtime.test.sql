begin;
create extension if not exists pgtap with schema extensions;
select plan(3);
select is(
  (select string_agg(tablename, ',' order by tablename) from pg_publication_tables
   where pubname = 'supabase_realtime'),
  'activity,trip_member_updates', 'The publication contains activity and viewer-scoped signals');
select ok(
  (select pubinsert and not pubupdate and not pubdelete and not pubtruncate
   from pg_publication where pubname = 'supabase_realtime'),
  'Publication emits only inserts, never raw deletes');
select ok(exists (
  select 1 from pg_policies where schemaname = 'public' and tablename = 'activity'
    and policyname = 'activity_anon_deny' and permissive = 'RESTRICTIVE'
    and roles = array['anon']::name[] and cmd = 'SELECT' and qual = 'false'
), 'Anonymous PK privilege does not expose any activity rows');
select * from finish();
rollback;
