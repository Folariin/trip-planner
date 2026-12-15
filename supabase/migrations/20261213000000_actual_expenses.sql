-- A receipt identifies the submitted payload even after an item is removed or
-- a payer leaves. Trip deletion removes receipts with the financial history.
create table private.expense_requests (
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null,
  request_id uuid not null,
  payload_hash bytea not null,
  expense_id uuid not null,
  primary key (trip_id, actor_id, request_id)
);
alter table private.expense_requests enable row level security;
revoke all on private.expense_requests from public, anon, authenticated;

drop function public.create_expense(uuid, text, bigint, uuid, jsonb, public.split_type, uuid);
-- These flows stay private until their app and authorization contracts ship.
revoke execute on function public.update_expense(uuid, text, bigint, uuid, jsonb, public.split_type),
  public.delete_expense(uuid), public.join_expense(uuid), public.remove_from_expense(uuid, uuid)
  from public, anon, authenticated;

-- Settlement history remains readable. PR L owns the API write contracts.
revoke execute on function public.record_settlement(uuid, uuid, bigint),
  public.confirm_settlement(uuid), public.cancel_settlement(uuid)
  from public, anon, authenticated, service_role;

create function public.create_expense(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_title text,
  p_amount_cents bigint, p_paid_by uuid, p_member_ids uuid[], p_item_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  v_title text := btrim(p_title, v_whitespace);
  v_members uuid[];
  v_active uuid[];
  v_ordered uuid[];
  v_hash bytea;
  v_receipt private.expense_requests%rowtype;
  v_id uuid := gen_random_uuid();
  v_shares jsonb;
begin
  if v_actor is null or v_actor is distinct from p_actor_id then
    raise exception 'The signed-in profile changed' using errcode = '42501';
  end if;
  if p_request_id is null or v_title is null or char_length(v_title) not between 1 and 120
      or p_amount_cents is null or p_amount_cents not between 1 and 99999999
      or coalesce(cardinality(p_member_ids), 0) = 0 or p_paid_by is null then
    raise exception 'Enter a valid title, amount, payer and at least one person' using errcode = '22023';
  end if;
  select array_agg(distinct member order by member) into v_members
  from unnest(p_member_ids) member where member is not null;
  if cardinality(v_members) is distinct from cardinality(p_member_ids) then
    raise exception 'Choose each person only once' using errcode = '22023';
  end if;

  if not private.is_active_member(p_trip_id, v_actor) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  -- Match trip deletion's lock order and protect the receipt's foreign key.
  perform 1 from public.trips where id = p_trip_id for key share;
  if not found then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;

  -- Lock membership before items, as in itinerary writes. A concurrent leave
  -- either precedes eligibility or waits for the expense to commit.
  select array_agg(m.user_id order by m.joined_at, m.user_id),
    array_agg(m.user_id order by m.joined_at, m.user_id) filter (where m.user_id = any(v_members))
    into v_active, v_ordered
  from (
    select user_id, joined_at from public.trip_members
    where trip_id = p_trip_id and status = 'active'
      and (user_id in (v_actor, p_paid_by) or user_id = any(v_members))
    order by user_id for share
  ) m;
  if not coalesce(v_actor = any(v_active), false) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;

  v_hash := extensions.digest(
    jsonb_build_array(v_title, p_amount_cents, p_paid_by, v_members, p_item_id)::text, 'sha256'
  );
  insert into private.expense_requests (trip_id, actor_id, request_id, payload_hash, expense_id)
    values (p_trip_id, v_actor, p_request_id, v_hash, v_id)
    on conflict (trip_id, actor_id, request_id) do nothing;
  if not found then
    select * into strict v_receipt from private.expense_requests
    where trip_id = p_trip_id and actor_id = v_actor and request_id = p_request_id;
    if v_receipt.payload_hash <> v_hash then
      raise exception 'Expense request already used with different details' using errcode = 'PT409';
    end if;
    return v_receipt.expense_id;
  end if;

  -- Keep the invisible-only ranges aligned with validExpenseTitle().
  if v_title collate "C" ~ U&'^[\0001-\0020\007F-\00A0\00AD\034F\061C\115F-\1160\1680\17B4-\17B5\180B-\180F\2000-\200F\2028-\202F\205F-\206F\2800\3000\3164\FE00-\FE0F\FEFF\FFA0\FFF0-\FFFB\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0000-\+0E0FFF]+$' then
    raise exception 'Enter a visible expense title' using errcode = '22023';
  end if;

  if not coalesce(p_paid_by = any(v_active), false)
      or coalesce(cardinality(v_ordered), 0) <> cardinality(v_members) then
    raise exception 'The payer and everyone in the split must be active in this trip' using errcode = '22023';
  end if;
  if p_item_id is not null then
    perform 1 from public.items where id = p_item_id and trip_id = p_trip_id for share;
    if not found then
      raise exception 'That item is no longer available in this trip' using errcode = 'PT404';
    end if;
  end if;

  insert into public.expenses (id, trip_id, item_id, title, amount_cents, paid_by, split_type, created_by)
    values (v_id, p_trip_id, p_item_id, v_title, p_amount_cents, p_paid_by, 'equal', v_actor);
  select jsonb_agg(to_jsonb(s)) into v_shares from public.equal_shares(p_amount_cents, v_ordered) s;
  perform public.write_expense_shares(v_id, p_trip_id, v_shares);
  perform public.log(p_trip_id, 'expense.created', v_title, v_id);
  return v_id;
end;
$$;

-- The combined release opens creation and corrections in the next migration.
-- Keep this intermediate receipt-based function private during deployment.
revoke all on function public.create_expense(uuid, uuid, uuid, text, bigint, uuid, uuid[], uuid)
  from public, anon, authenticated, service_role;
