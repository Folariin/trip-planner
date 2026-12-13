-- The app consumes activity INSERTs as invalidations, not raw row changes.
-- Postgres Changes DELETEs cannot be filtered and do not enforce row RLS in
-- the same way as INSERTs. Remove raw tables and suppress activity deletes
-- (including cascades), so arbitrary subscribers cannot receive their IDs.
alter publication supabase_realtime drop table
  public.items, public.item_participants, public.expenses,
  public.expense_shares, public.settlements, public.trip_members;
alter publication supabase_realtime set (publish = 'insert');
-- public.activity remains published. Its SELECT policy requires membership.
