begin;
create extension if not exists pgtap with schema extensions;
select plan(2);
select is(
  (select string_agg(tablename, ',' order by tablename) from pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public'),
  'activity', 'Only the activity table is published from public');
select ok(
  (select pubinsert and not pubupdate and not pubdelete and not pubtruncate
   from pg_publication where pubname = 'supabase_realtime'),
  'Publication emits only inserts, never raw deletes');
select * from finish();
rollback;
