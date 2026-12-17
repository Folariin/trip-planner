alter table public.settlements add column cancelled_at timestamptz,
  add constraint settlements_one_final_state check (confirmed_at is null or cancelled_at is null);

create table private.settlement_requests (
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  fingerprint bytea not null,
  settlement_id uuid not null,
  primary key (trip_id, actor_id, request_id)
);
revoke all on private.settlement_requests from public, anon, authenticated, service_role;

-- Only the requested payer and recipient need a balance. Transfers use the
-- same sign convention as computeBalances: a confirmed payment credits its sender.
create function private.settlement_nets(p_trip_id uuid, p_from uuid, p_to uuid)
returns table (sender_net numeric, recipient_net numeric)
language sql stable set search_path = ''
as $$
  with amounts as (
    select paid_by as member, amount_cents::numeric as cents
      from public.expenses where trip_id = p_trip_id and paid_by in (p_from, p_to)
    union all
    select sh.user_id, -sh.share_cents::numeric
      from public.expense_shares sh join public.expenses e on e.id = sh.expense_id
      where e.trip_id = p_trip_id and sh.user_id in (p_from, p_to)
    union all
    select from_user, amount_cents::numeric from public.settlements
      where trip_id = p_trip_id and confirmed_at is not null and from_user in (p_from, p_to)
    union all
    select to_user, -amount_cents::numeric from public.settlements
      where trip_id = p_trip_id and confirmed_at is not null and to_user in (p_from, p_to)
  )
  select coalesce(sum(cents) filter (where member = p_from), 0),
         coalesce(sum(cents) filter (where member = p_to), 0)
  from amounts;
$$;
revoke all on function private.settlement_nets(uuid, uuid, uuid) from public, anon, authenticated, service_role;

create function public.write_settlement(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_operation text,
  p_settlement_id uuid default null, p_to_user uuid default null, p_amount_cents bigint default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_payment public.settlements%rowtype;
  v_receipt private.settlement_requests%rowtype;
  v_hash bytea;
  v_id uuid := coalesce(p_settlement_id, gen_random_uuid());
  v_sender_net numeric;
  v_recipient_net numeric;
  v_reserved numeric;
  v_incoming numeric;
begin
  if v_actor is null or v_actor is distinct from p_actor_id
     or not private.is_trip_member(p_trip_id, v_actor) then
    raise exception 'Original trip member is required' using errcode = '42501';
  end if;
  if p_request_id is null or p_operation is null or p_operation not in ('record', 'confirm', 'cancel')
     or (p_operation = 'record' and (p_settlement_id is not null or p_to_user is null or p_to_user = v_actor
         or p_amount_cents is null or p_amount_cents not between 1 and 99999999))
     or (p_operation <> 'record' and (p_settlement_id is null or p_to_user is not null or p_amount_cents is not null)) then
    raise exception 'Invalid payment request' using errcode = '22023';
  end if;

  -- Expense recording/corrections hold KEY SHARE on this same row before any
  -- ledger write. UPDATE also serializes settlement mutations per trip.
  perform 1 from public.trips where id = p_trip_id for update;
  if not found or not private.is_trip_member(p_trip_id, v_actor) then
    raise exception 'Trip is unavailable' using errcode = '42501';
  end if;

  v_hash := extensions.digest(jsonb_build_array(p_operation, p_settlement_id, p_to_user, p_amount_cents)::text, 'sha256');
  select * into v_receipt from private.settlement_requests
    where trip_id = p_trip_id and actor_id = v_actor and request_id = p_request_id;
  if found then
    if v_receipt.fingerprint <> v_hash then
      raise exception 'Payment request ID already used with different details' using errcode = 'PT409';
    end if;
    return v_receipt.settlement_id;
  end if;

  if p_operation = 'record' then
    if not private.is_trip_member(p_trip_id, p_to_user) then
      raise exception 'Recipient must be a current or former member of this trip' using errcode = '42501';
    end if;
    if exists (select 1 from public.settlements
      where trip_id = p_trip_id and from_user = v_actor and to_user = p_to_user and amount_cents = p_amount_cents
        and confirmed_at is null and cancelled_at is null) then
      raise exception 'An identical payment is already pending' using errcode = 'PT409';
    end if;
    select sender_net, recipient_net into v_sender_net, v_recipient_net
      from private.settlement_nets(p_trip_id, v_actor, p_to_user);
    select coalesce(sum(amount_cents) filter (where from_user = v_actor), 0),
           coalesce(sum(amount_cents) filter (where to_user = p_to_user), 0)
      into v_reserved, v_incoming from public.settlements
      where trip_id = p_trip_id and confirmed_at is null and cancelled_at is null
        and (from_user = v_actor or to_user = p_to_user);
    if p_amount_cents > least(-v_sender_net - v_reserved, v_recipient_net - v_incoming) then
      raise exception 'Payment exceeds the currently outstanding balance' using errcode = 'PT409';
    end if;
    insert into public.settlements (id, trip_id, from_user, to_user, amount_cents, created_by)
      values (v_id, p_trip_id, v_actor, p_to_user, p_amount_cents, v_actor);
    perform public.log(p_trip_id, 'settlement.recorded', 'Payment recorded', v_id);
  else
    select * into v_payment from public.settlements where id = v_id and trip_id = p_trip_id;
    if not found or (p_operation = 'confirm' and v_actor <> v_payment.to_user)
        or (p_operation = 'cancel' and v_actor not in (v_payment.from_user, v_payment.to_user)) then
      raise exception 'Only an eligible party may change this payment' using errcode = '42501';
    end if;
    if p_operation = 'confirm' then
      if v_payment.cancelled_at is not null then
        raise exception 'This payment was cancelled' using errcode = 'PT409';
      end if;
      if v_payment.confirmed_at is null then
        update public.settlements set confirmed_at = now() where id = v_id;
        perform public.log(p_trip_id, 'settlement.confirmed', 'Payment confirmed', v_id);
      end if;
    else
      if v_payment.confirmed_at is not null then
        raise exception 'This payment was confirmed' using errcode = 'PT409';
      end if;
      if v_payment.cancelled_at is null then
        update public.settlements set cancelled_at = now() where id = v_id;
        perform public.log(p_trip_id, 'settlement.cancelled', 'Payment cancelled', v_id);
      end if;
    end if;
  end if;

  insert into private.settlement_requests (trip_id, actor_id, request_id, fingerprint, settlement_id)
    values (p_trip_id, v_actor, p_request_id, v_hash, v_id);
  return v_id;
end;
$$;

revoke all on function public.write_settlement(uuid, uuid, uuid, text, uuid, uuid, bigint) from public, anon, authenticated, service_role;
grant execute on function public.write_settlement(uuid, uuid, uuid, text, uuid, uuid, bigint) to authenticated;
