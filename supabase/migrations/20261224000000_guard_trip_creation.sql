-- Only the guarded RPC may create trips through the API.
revoke insert on public.trips from public, anon, authenticated;
revoke insert (name, destination, start_date, end_date, currency)
  on public.trips from public, anon, authenticated;
drop policy if exists trips_insert on public.trips;
