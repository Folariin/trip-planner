-- Preserve prior allocations and receipt fingerprints while enforcing correction permissions.
create function private.write_expense(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_expense_id uuid,
  p_revision integer, p_operation text, p_title text, p_amount_cents bigint,
  p_paid_by uuid, p_member_ids uuid[], p_item_id uuid, p_custom_shares jsonb,
  p_confirm_former_balances boolean, p_expected_currency text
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
  v_organizer boolean;
  v_hash bytea;
  v_receipt private.expense_requests%rowtype;
  v_old public.expenses%rowtype;
  v_id uuid := coalesce(p_expense_id, gen_random_uuid());
  v_shares jsonb;
  v_custom jsonb;
  v_split public.split_type := case when p_custom_shares is null then 'equal' else 'custom' end;
  v_locked uuid[];
  v_recorded_members uuid[];
  v_recorded_shares jsonb;
  v_keep_shares boolean := false;
  v_currency text;
begin
  if v_actor is null or v_actor is distinct from p_actor_id
    or not private.is_active_member(p_trip_id, v_actor) then
    raise exception 'Active membership and the original profile are required' using errcode = '42501';
  end if;
  if p_request_id is null or p_operation not in ('create', 'update', 'delete')
    or (p_operation = 'create' and (p_expense_id is not null or p_revision is not null))
    or (p_operation <> 'create' and (p_expense_id is null or coalesce(p_revision, 0) <= 0)) then
    raise exception 'Invalid expense request' using errcode = '22023';
  end if;
  if p_operation <> 'delete' then
    if v_title is null or char_length(v_title) not between 1 and 120
      or p_amount_cents is null or p_amount_cents not between 1 and 99999999
      or coalesce(cardinality(p_member_ids), 0) = 0 or p_paid_by is null then
      raise exception 'Enter a valid title, amount, payer and split' using errcode = '22023';
    end if;
    select array_agg(distinct member order by member) into v_members
      from unnest(p_member_ids) member where member is not null;
    if cardinality(v_members) is distinct from cardinality(p_member_ids) then
      raise exception 'Choose each person only once' using errcode = '22023';
    end if;

    if p_custom_shares is not null then
      if jsonb_typeof(p_custom_shares) <> 'array' then
        raise exception 'Invalid custom shares' using errcode = '22023';
      end if;
      if jsonb_array_length(p_custom_shares) <> cardinality(v_members) or exists (
        select 1 from jsonb_array_elements(p_custom_shares) part
        where jsonb_typeof(part) is distinct from 'object'
          or jsonb_typeof(part->'share_cents') is distinct from 'number'
          or not coalesce((part->>'user_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false)
      ) then
        raise exception 'Invalid custom shares' using errcode = '22023';
      end if;
      if exists (select 1 from jsonb_array_elements(p_custom_shares) part
        where (part->>'share_cents')::numeric not between 0 and 99999999
           or trunc((part->>'share_cents')::numeric) <> (part->>'share_cents')::numeric)
        or (select array_agg(distinct (part->>'user_id')::uuid order by (part->>'user_id')::uuid)
              from jsonb_array_elements(p_custom_shares) part) is distinct from v_members then
        raise exception 'Each person needs one valid integer-cent share' using errcode = '22023';
      end if;
      select jsonb_agg(jsonb_build_object('user_id', user_id, 'share_cents', cents) order by user_id)
        into v_custom
      from (select (part->>'user_id')::uuid user_id, ((part->>'share_cents')::numeric)::bigint cents
            from jsonb_array_elements(p_custom_shares) part) normalized;
      if (select sum((part->>'share_cents')::bigint) from jsonb_array_elements(v_custom) part) <> p_amount_cents then
        raise exception 'Custom shares must add up to the expense amount' using errcode = '22023';
      end if;
    end if;
  end if;

  v_hash := extensions.digest((case
    when p_operation = 'create' and v_custom is null
      then jsonb_build_array(v_title, p_amount_cents, p_paid_by, v_members, p_item_id)
    else jsonb_build_array(p_operation, p_expense_id, p_revision, v_split, v_title, p_amount_cents,
                           p_paid_by, v_members, p_item_id, v_custom)
  end)::text, 'sha256');

  -- Trip, then members in UUID order, then the item on creation or the expense
  -- on correction. Corrections do not change the item link or touch settlements.
  select currency into v_currency from public.trips where id = p_trip_id for key share;
  if not found then raise exception 'Trip unavailable' using errcode = '42501'; end if;
  select array_agg(m.user_id order by m.joined_at, m.user_id) filter (where m.status = 'active'),
         coalesce(bool_or(m.user_id = v_actor and m.status = 'active' and m.role = 'organizer'), false)
    into v_active, v_organizer
  from (select user_id, joined_at, status, role from public.trip_members
        where trip_id = p_trip_id order by user_id for share) m;
  if not coalesce(v_actor = any(v_active), false) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;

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

  -- Prior receipts remain recoverable with the pre-migration payload.
  if p_operation = 'create' and v_currency is distinct from p_expected_currency then
    raise exception 'Review the current trip currency before recording a cost' using errcode = 'PT422';
  end if;

  if p_operation <> 'create' then
    select * into v_old from public.expenses where id = p_expense_id and trip_id = p_trip_id for update;
    if not found then raise exception 'Expense is no longer available in this trip' using errcode = 'PT404'; end if;
    if not (v_organizer or v_actor in (v_old.paid_by, v_old.created_by)) then
      raise exception 'Only the payer, recorder or an organizer can manage this cost' using errcode = '42501';
    end if;
    if v_old.revision <> p_revision then
      raise exception 'Expense changed since it was loaded' using errcode = 'PT409';
    end if;
    if p_operation = 'update' then
      select array_agg(user_id order by user_id),
             jsonb_agg(jsonb_build_object('user_id', user_id, 'share_cents', share_cents) order by user_id)
        into v_recorded_members, v_recorded_shares
        from public.expense_shares where expense_id = v_old.id;
      v_keep_shares := p_amount_cents = v_old.amount_cents and v_split = v_old.split_type
        and v_members = v_recorded_members and (v_custom is null or v_custom = v_recorded_shares);
      if not (v_organizer or v_actor = v_old.paid_by) and not (v_recorded_members <@ v_members) then
        raise exception 'Only the active payer or an organizer can remove a participant'
          using errcode = 'PT403';
      end if;
    end if;
  end if;
  select coalesce(array_agg(user_id), '{}') into v_locked from public.expense_shares
    where expense_id = p_expense_id and not (user_id = any(v_active));
  if p_operation = 'delete' then
    if cardinality(v_locked) > 0 or not (v_old.paid_by = any(v_active)) then
      if not v_organizer then
        raise exception 'Only an active organizer can delete a cost involving former members' using errcode = '42501';
      end if;
      if p_confirm_former_balances is not true then
        raise exception 'Confirm the impact on former members’ balances before deleting' using errcode = 'PT412';
      end if;
    end if;
    delete from public.expenses where id = v_id;
    perform public.log(p_trip_id, 'expense.deleted', v_old.title, v_id);
    return v_id;
  end if;

  if v_title collate "C" ~ U&'^[\0001-\0020\007F-\00A0\00AD\034F\061C\115F-\1160\1680\17B4-\17B5\180B-\180F\2000-\200F\2028-\202F\205F-\206F\2800\3000\3164\FE00-\FE0F\FEFF\FFA0\FFF0-\FFFB\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0000-\+0E0FFF]+$' then
    raise exception 'Enter a visible expense title' using errcode = '22023';
  end if;

  if p_operation = 'update' and p_paid_by is distinct from v_old.paid_by
    and not (v_organizer or v_actor = v_old.paid_by) then
    raise exception 'Only the active payer or an active organizer can reassign the payer' using errcode = '42501';
  end if;
  if not coalesce(p_paid_by = any(v_active), false) and p_paid_by is distinct from v_old.paid_by then
    raise exception 'Choose an active payer or keep the original payer' using errcode = '22023';
  end if;
  if not (v_members <@ (v_active || v_locked)) then
    raise exception 'New shares must be for active members of this trip' using errcode = '22023';
  end if;
  if not v_keep_shares and cardinality(v_locked) > 0 and (v_custom is null or exists (
      select 1 from public.expense_shares old_share
      where old_share.expense_id = p_expense_id and old_share.user_id = any(v_locked)
        and not exists (select 1 from jsonb_array_elements(v_custom) part
          where (part->>'user_id')::uuid = old_share.user_id
            and (part->>'share_cents')::bigint = old_share.share_cents)
    )) then
    raise exception 'Keep former members’ recorded shares unchanged in a custom split' using errcode = '22023';
  end if;

  if p_operation = 'create' and p_item_id is not null then
    perform 1 from public.items where id = p_item_id and trip_id = p_trip_id for share;
    if not found then raise exception 'That item is no longer available in this trip' using errcode = 'PT404'; end if;
  end if;
  if v_keep_shares then
    v_shares := v_recorded_shares;
  elsif v_custom is null then
    select array_agg(id order by position) into v_ordered
      from unnest(v_active) with ordinality as active(id, position) where id = any(v_members);
    select jsonb_agg(to_jsonb(s)) into v_shares from public.equal_shares(p_amount_cents, v_ordered) s;
  else
    v_shares := v_custom;
  end if;
  if p_operation = 'update' and not v_keep_shares and not (v_organizer or v_actor = v_old.paid_by)
    and exists (
      select 1 from jsonb_array_elements(v_shares) part
      join public.expense_shares old_share on old_share.expense_id = v_old.id
        and old_share.user_id = (part->>'user_id')::uuid
      where old_share.share_cents > 0 and (part->>'share_cents')::bigint = 0
    ) then
    raise exception 'Only the active payer or an organizer can reduce a recorded share to zero'
      using errcode = 'PT403';
  end if;

  if p_operation = 'create' then
    insert into public.expenses (id, trip_id, item_id, title, amount_cents, paid_by, split_type, created_by)
      values (v_id, p_trip_id, p_item_id, v_title, p_amount_cents, p_paid_by, v_split, v_actor);
  else
    update public.expenses set title = v_title, amount_cents = p_amount_cents, paid_by = p_paid_by,
      split_type = v_split, revision = revision + 1 where id = v_id;
  end if;
  if not v_keep_shares then
    perform public.write_expense_shares(v_id, p_trip_id, v_shares, v_locked);
  end if;
  perform public.log(p_trip_id, case when p_operation = 'create' then 'expense.created' else 'expense.updated' end, v_title, v_id);
  return v_id;
end;
$$;

revoke all on function private.write_expense(uuid, uuid, uuid, uuid, integer, text, text, bigint, uuid, uuid[], uuid, jsonb, boolean, text)
  from public, anon, authenticated, service_role;

drop function public.create_expense(uuid, uuid, uuid, text, bigint, uuid, uuid[], uuid, jsonb);
create function public.create_expense(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_title text, p_amount_cents bigint,
  p_paid_by uuid, p_member_ids uuid[], p_item_id uuid default null, p_custom_shares jsonb default null,
  p_expected_currency text default null
) returns uuid language sql security definer set search_path = ''
as $$ select private.write_expense(p_trip_id, p_actor_id, p_request_id, null, null, 'create',
  p_title, p_amount_cents, p_paid_by, p_member_ids, p_item_id, p_custom_shares, false, p_expected_currency); $$;

create or replace function public.update_expense(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_expense_id uuid, p_revision integer,
  p_title text, p_amount_cents bigint, p_paid_by uuid, p_member_ids uuid[], p_custom_shares jsonb default null
) returns uuid language sql security definer set search_path = ''
as $$ select private.write_expense(p_trip_id, p_actor_id, p_request_id, p_expense_id, p_revision, 'update',
  p_title, p_amount_cents, p_paid_by, p_member_ids, null, p_custom_shares, false, null); $$;

create or replace function public.delete_expense(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_expense_id uuid, p_revision integer,
  p_confirm_former_balances boolean default false
) returns uuid language sql security definer set search_path = ''
as $$ select private.write_expense(p_trip_id, p_actor_id, p_request_id, p_expense_id, p_revision, 'delete',
  null, null, null, null, null, null, p_confirm_former_balances, null); $$;

revoke all on function public.create_expense(uuid, uuid, uuid, text, bigint, uuid, uuid[], uuid, jsonb, text),
  public.update_expense(uuid, uuid, uuid, uuid, integer, text, bigint, uuid, uuid[], jsonb),
  public.delete_expense(uuid, uuid, uuid, uuid, integer, boolean) from public, anon, authenticated, service_role;
grant execute on function public.create_expense(uuid, uuid, uuid, text, bigint, uuid, uuid[], uuid, jsonb, text),
  public.update_expense(uuid, uuid, uuid, uuid, integer, text, bigint, uuid, uuid[], jsonb),
  public.delete_expense(uuid, uuid, uuid, uuid, integer, boolean) to authenticated;

drop function private.write_expense(uuid, uuid, uuid, uuid, integer, text, text, bigint, uuid, uuid[], uuid, jsonb, boolean);

-- Compare an entered estimate's denomination under the same trip lock used by metadata edits.
-- Preserve the old payload and receipt fingerprint; the private writer still verifies exact replay.
drop function public.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb);
create function public.write_itinerary_item(
  p_trip_id uuid, p_request_id uuid, p_actor_id uuid,
  p_item_id uuid default null, p_revision integer default null, p_item jsonb default null,
  p_expected_currency text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_currency text;
begin
  if auth.uid() is null or auth.uid() is distinct from p_actor_id
      or not private.is_active_member(p_trip_id, auth.uid()) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  select currency into v_currency from public.trips where id = p_trip_id for key share;
  if jsonb_typeof(p_item->'estimatedCents') = 'number' and v_currency is distinct from p_expected_currency then
    perform pg_advisory_xact_lock(hashtextextended(p_actor_id::text || ':' || p_request_id::text, 0));
    if not exists (select 1 from private.item_requests
      where actor_id = p_actor_id and request_id = p_request_id and trip_id = p_trip_id) then
      raise exception 'Review the current trip currency before saving this estimate' using errcode = 'PT422';
    end if;
  end if;
  return private.write_itinerary_item(p_trip_id, p_request_id, p_actor_id, p_item_id, p_revision, p_item);
end;
$$;
revoke all on function public.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function public.write_itinerary_item(uuid, uuid, uuid, uuid, integer, jsonb, text) to authenticated;
