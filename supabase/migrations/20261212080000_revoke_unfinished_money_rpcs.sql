-- Disable unfinished money mutations for every API role. Keep the functions,
-- financial rows, read policies, and database-owner execution in place.
revoke execute on function
  public.create_expense(uuid, text, bigint, uuid, jsonb, public.split_type, uuid),
  public.update_expense(uuid, text, bigint, uuid, jsonb, public.split_type),
  public.delete_expense(uuid),
  public.join_expense(uuid),
  public.remove_from_expense(uuid, uuid),
  public.record_settlement(uuid, uuid, bigint),
  public.confirm_settlement(uuid),
  public.cancel_settlement(uuid)
from public, anon, authenticated, service_role;
