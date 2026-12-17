-- The app consumes activity INSERTs as invalidations, not raw row changes.
-- Postgres Changes DELETEs cannot be filtered and do not enforce row RLS in
-- the same way as INSERTs. Remove raw tables and suppress activity deletes
-- (including cascades), so arbitrary subscribers cannot receive their IDs.
alter publication supabase_realtime drop table
  public.items, public.item_participants, public.expenses,
  public.expense_shares, public.settlements, public.trip_members;
-- Publication actions affect every table in it. Fail rather than changing
-- the behavior of an independently configured publication consumer.
do $$
begin
  if exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime'
    and (schemaname, tablename) <> ('public', 'activity')
  ) then
    raise exception 'Unexpected tables in supabase_realtime publication';
  end if;
end
$$;
alter publication supabase_realtime set (publish = 'insert');
-- public.activity remains published. Its SELECT policy requires membership.

-- Without PK SELECT, the Realtime WAL reader sends anon subscribers an
-- empty 401 envelope per insert before evaluating RLS. Let it evaluate RLS
-- by PK while explicitly denying every anonymous row, including by ID.
grant select (id) on public.activity to anon;
create policy activity_anon_deny on public.activity as restrictive
  for select to anon using (false);
