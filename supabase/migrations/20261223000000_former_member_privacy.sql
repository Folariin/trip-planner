-- Membership continues to govern settlement writes. Private trip reads require active membership.
alter policy trips_select on public.trips using (
  private.is_active_member(id) or (created_by = auth.uid() and not private.is_trip_member(id))
);
alter policy trip_members_select on public.trip_members using (user_id = auth.uid() or private.is_active_member(trip_id));
alter policy items_select on public.items using (private.is_active_member(trip_id));
alter policy item_participants_select on public.item_participants using (private.is_active_member(private.item_trip(item_id)));
alter policy expenses_select on public.expenses using (private.is_active_member(trip_id));
alter policy expense_shares_select on public.expense_shares using (
  exists (select 1 from public.expenses e where e.id = expense_id and private.is_active_member(e.trip_id))
);
alter policy settlements_select on public.settlements using (
  private.is_active_member(trip_id) or auth.uid() in (from_user, to_user)
);
alter policy activity_select on public.activity using (private.is_active_member(trip_id));

create or replace function private.shares_a_trip_with(p_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members me
    join public.trip_members them on them.trip_id = me.trip_id
    where me.user_id = auth.uid() and me.status = 'active' and them.user_id = p_user_id
  );
$$;

-- Retain departure generations through rejoin. Legacy departures get no reconstructed title.
create table private.trip_departures (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null,
  membership_revision integer not null,
  departed_at timestamptz,
  departure_name text,
  departure_currency text,
  primary key (trip_id, user_id, membership_revision)
);
alter table private.trip_departures enable row level security;
insert into private.trip_departures (trip_id, user_id, membership_revision, departed_at)
  select trip_id, user_id, revision, left_at from public.trip_members where status = 'left';

-- Insert-only, addressed to one viewer. No titles, money, counterparties or raw activity payloads.
create table public.trip_member_updates (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null,
  kind text not null check (kind in ('access', 'expense', 'payment')),
  created_at timestamptz not null default clock_timestamp()
);
create index trip_member_updates_viewer_idx on public.trip_member_updates (user_id, trip_id, id desc);
create index trip_member_updates_trip_idx on public.trip_member_updates (trip_id);
alter table public.trip_member_updates enable row level security;
revoke all on public.trip_member_updates from public, anon, authenticated, service_role;
grant select on public.trip_member_updates to authenticated;
create policy trip_member_updates_own on public.trip_member_updates for select to authenticated using (user_id = auth.uid());
grant select (id) on public.trip_member_updates to anon;
create policy trip_member_updates_anon_deny on public.trip_member_updates as restrictive for select to anon using (false);
alter publication supabase_realtime add table public.trip_member_updates;

create function private.track_trip_access() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'left' then
    insert into private.trip_departures (trip_id, user_id, membership_revision, departed_at, departure_name, departure_currency)
      select new.trip_id, new.user_id, new.revision, new.left_at, name, currency
      from public.trips where id = new.trip_id;
  end if;
  insert into public.trip_member_updates (trip_id, user_id, kind) values (new.trip_id, new.user_id, 'access');
  return new;
end;
$$;
revoke all on function private.track_trip_access() from public, anon, authenticated, service_role;
create trigger record_trip_access after update on public.trip_members
for each row when (old.status is distinct from new.status) execute function private.track_trip_access();

create table private.former_cost_changes (
  update_id bigint primary key references public.trip_member_updates(id) on delete cascade,
  title text not null,
  payer_name text not null,
  paid_cents bigint,
  share_cents bigint,
  removed boolean not null
);
alter table private.former_cost_changes enable row level security;

create function private.notify_departed_expense() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.trips where id = old.trip_id) then
    return old;
  end if;
  if tg_op = 'DELETE' or old.title is distinct from new.title or old.amount_cents is distinct from new.amount_cents
     or old.paid_by is distinct from new.paid_by or old.split_type is distinct from new.split_type then
    with affected as (
      insert into public.trip_member_updates (trip_id, user_id, kind)
        select old.trip_id, m.user_id, 'expense'
        from public.trip_members m
        where m.trip_id = old.trip_id and m.status = 'left'
          and (m.user_id = old.paid_by or exists (
            select 1 from public.expense_shares s where s.expense_id = old.id and s.user_id = m.user_id
          ))
        returning id, user_id
    )
    insert into private.former_cost_changes (update_id, title, payer_name, paid_cents, share_cents, removed)
      select a.id, old.title, coalesce(p.display_name, 'Trip member'),
        case when old.paid_by = a.user_id then old.amount_cents end, s.share_cents, tg_op = 'DELETE'
      from affected a
      left join public.profiles p on p.id = old.paid_by
      left join public.expense_shares s on s.expense_id = old.id and s.user_id = a.user_id;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.notify_departed_expense() from public, anon, authenticated, service_role;
create trigger notify_departed_expense before update or delete on public.expenses
for each row execute function private.notify_departed_expense();

create function private.notify_departed_payment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.trip_member_updates (trip_id, user_id, kind)
    select new.trip_id, m.user_id, 'payment'
    from public.trip_members m
    where m.trip_id = new.trip_id and m.status = 'left' and m.user_id in (new.from_user, new.to_user);
  return new;
end;
$$;
revoke all on function private.notify_departed_payment() from public, anon, authenticated, service_role;
create trigger notify_departed_payment after insert or update on public.settlements
for each row execute function private.notify_departed_payment();

-- Disclose only one currently payable recipient and cap, never the roster or other net balances.
create function private.former_payment_offer(p_trip_id uuid, p_actor uuid)
returns table (recipient_id uuid, max_cents numeric)
language sql stable set search_path = ''
as $$
  with reserved as (
    select coalesce(sum(amount_cents), 0) as outgoing
    from public.settlements where trip_id = p_trip_id and from_user = p_actor
      and confirmed_at is null and cancelled_at is null
  )
  select m.user_id, lim.amount
  from public.trip_members m cross join reserved
    cross join lateral private.settlement_nets(p_trip_id, p_actor, m.user_id) nets
    cross join lateral (select least(99999999, -nets.sender_net - reserved.outgoing, nets.recipient_net -
      coalesce((select sum(s.amount_cents) from public.settlements s where s.trip_id = p_trip_id
        and s.to_user = m.user_id and s.confirmed_at is null and s.cancelled_at is null), 0)) as amount) lim
  where m.trip_id = p_trip_id and m.user_id <> p_actor and lim.amount > 0
  order by lim.amount desc, m.user_id
  limit 1;
$$;
revoke all on function private.former_payment_offer(uuid, uuid) from public, anon, authenticated, service_role;

-- Keep the existing settlement contract and ledger checks. The wrapper prevents arbitrary recipient
-- probing by former members while preserving already committed requests.
alter function public.write_settlement(uuid, uuid, uuid, text, uuid, uuid, bigint) set schema private;
revoke all on function private.write_settlement(uuid, uuid, uuid, text, uuid, uuid, bigint)
  from public, anon, authenticated, service_role;
create function public.write_settlement(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_operation text,
  p_settlement_id uuid default null, p_to_user uuid default null, p_amount_cents bigint default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or auth.uid() is distinct from p_actor_id
      or not private.is_trip_member(p_trip_id, p_actor_id) then
    raise exception 'Original trip member is required' using errcode = '42501';
  end if;
  perform 1 from public.trips where id = p_trip_id for update;
  if p_operation = 'record' and p_to_user is not null and p_to_user <> p_actor_id
    and p_settlement_id is null and p_request_id is not null and p_amount_cents between 1 and 99999999
    and not private.is_active_member(p_trip_id, p_actor_id)
    and not exists (select 1 from private.settlement_requests where trip_id = p_trip_id
      and actor_id = p_actor_id and request_id = p_request_id)
    and not exists (select 1 from private.former_payment_offer(p_trip_id, p_actor_id) where recipient_id = p_to_user) then
    raise exception 'Review the current payment option' using errcode = 'PT409';
  end if;
  return private.write_settlement(p_trip_id, p_actor_id, p_request_id, p_operation,
    p_settlement_id, p_to_user, p_amount_cents);
end;
$$;
revoke all on function public.write_settlement(uuid, uuid, uuid, text, uuid, uuid, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.write_settlement(uuid, uuid, uuid, text, uuid, uuid, bigint) to authenticated;

-- A single statement snapshot for a viewer-scoped former-member page.
create function public.get_former_trip(p_trip_id uuid, p_before_expense uuid default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with viewer as (
    select m.user_id, m.trip_id, m.revision, t.currency, d.departure_currency, d.departure_name, coalesce(d.departed_at, m.left_at) as departed_at
    from public.trip_members m join public.trips t on t.id = m.trip_id
    left join private.trip_departures d on d.trip_id = m.trip_id and d.user_id = m.user_id
      and d.membership_revision = m.revision
    where m.trip_id = p_trip_id and m.user_id = auth.uid() and m.status = 'left'
  ),
  costs as (
    select e.id, e.title, coalesce(p.display_name, 'Trip member') as "payerName",
      case when e.paid_by = v.user_id then e.amount_cents end as "paidCents",
      sh.share_cents as "shareCents"
    from viewer v join public.expenses e on e.trip_id = v.trip_id
    left join public.expense_shares sh on sh.expense_id = e.id and sh.user_id = v.user_id
    left join public.profiles p on p.id = e.paid_by
    where e.paid_by = v.user_id or sh.user_id is not null
  )
  select jsonb_build_object(
    'id', v.trip_id, 'name', coalesce(v.departure_name, 'Former trip'), 'departedAt', v.departed_at,
    'currency', coalesce(v.departure_currency,
      case when exists (select 1 from costs) or exists (select 1 from public.settlements s where s.trip_id = v.trip_id
        and v.user_id in (s.from_user, s.to_user)) then v.currency::text end, 'USD'), 'membershipRevision', v.revision, 'netCents', nets.sender_net,
    'paidCents', coalesce((select sum(c."paidCents") from costs c), 0),
    'shareCents', coalesce((select sum(c."shareCents") from costs c), 0),
    'costs', coalesce((select jsonb_agg(to_jsonb(c) order by c.id desc)
      from (select * from costs where p_before_expense is null or id < p_before_expense order by id desc limit 21) c), '[]'::jsonb),
    'changes', coalesce((select jsonb_agg(to_jsonb(c) order by c.id desc)
      from (select u.id, u.created_at as "createdAt", f.title, f.payer_name as "payerName", f.removed,
        f.paid_cents as "paidCents", f.share_cents as "shareCents"
        from public.trip_member_updates u join private.former_cost_changes f on f.update_id = u.id
        where u.trip_id = v.trip_id and u.user_id = v.user_id order by u.id desc limit 10) c), '[]'::jsonb),
    'offer', (select jsonb_build_object('to', o.recipient_id, 'amountCents', o.max_cents,
      'name', coalesce(p.display_name, 'Trip member'))
      from private.former_payment_offer(v.trip_id, v.user_id) o
      left join public.profiles p on p.id = o.recipient_id)
  )
  from viewer v cross join lateral private.settlement_nets(v.trip_id, v.user_id, v.user_id) nets;
$$;
revoke all on function public.get_former_trip(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_former_trip(uuid, uuid) to authenticated;

-- Counterparty display names are scoped to actual settlement rows, without exposing profiles.
create function public.get_former_payment_names(p_trip_id uuid)
returns table (user_id uuid, display_name text)
language sql stable security definer set search_path = ''
as $$
  select distinct p.id, p.display_name
  from public.trip_members m
  join public.settlements s on s.trip_id = m.trip_id and m.user_id in (s.from_user, s.to_user)
  join public.profiles p on p.id = case when s.from_user = m.user_id then s.to_user else s.from_user end
  where m.trip_id = p_trip_id and m.user_id = auth.uid() and m.status = 'left';
$$;
revoke all on function public.get_former_payment_names(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_former_payment_names(uuid) to authenticated;

-- Do not distinguish absent items from items in a trip the caller cannot read.
create or replace function public.set_item_participation(
  p_item_id uuid,
  p_taking_part boolean,
  p_expected_user uuid,
  p_user_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_trip_id uuid;
  v_item public.items%rowtype;
  v_members public.trip_members[];
  v_active uuid[];
  v_can_manage boolean;
begin
  if v_actor is not null and v_actor is distinct from p_expected_user then
    raise exception 'The signed-in profile changed' using errcode = 'PT409';
  end if;

  if v_actor is null then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  select trip_id into v_trip_id from public.items where id = p_item_id
    and private.is_active_member(trip_id, v_actor);
  if not found then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;
  -- Join takes a shared trip lock before touching membership. Take a lock
  -- incompatible with that one, but compatible with the FK key-share lock
  -- used by leave_trip's activity insert. Then lock active rows and the item.
  perform 1 from public.trips where id = v_trip_id for no key update;
  if not found then
    raise exception 'Item is no longer available' using errcode = 'PT404';
  end if;
  select array_agg(member) into v_members from (
    select m as member from public.trip_members m
    where m.trip_id = v_trip_id and m.status = 'active'
    order by m.user_id for share
  ) locked;
  select array_agg(m.user_id) into v_active from unnest(v_members) m;
  if v_actor is null or not coalesce(v_actor = any(v_active), false) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;

  select * into v_item from public.items where id = p_item_id and trip_id = v_trip_id for update;
  if not found then
    raise exception 'Item is no longer available' using errcode = 'PT404';
  end if;
  v_can_manage := v_item.created_by = v_actor or exists (
    select 1 from unnest(v_members) m where m.user_id = v_actor and m.role = 'organizer'
  );
  if not v_can_manage and p_user_id is distinct from v_actor then
    raise exception 'You can only change your own participation' using errcode = '42501';
  end if;
  if p_taking_part is null or (p_user_id is null and not p_taking_part) then
    raise exception 'Invalid participation choice' using errcode = '22023';
  end if;

  if p_user_id is null then
    if not v_item.everyone_participates then
      delete from public.item_participants where item_id = p_item_id;
      update public.items set everyone_participates = true where id = p_item_id;
      perform public.log(v_trip_id, 'item.participation_changed', v_item.title, p_item_id);
    end if;
    return true;
  end if;
  if not coalesce(p_user_id = any(v_active), false) then
    raise exception 'Choose an active trip member' using errcode = '42501';
  end if;

  if v_item.everyone_participates then
    if not p_taking_part then
      insert into public.item_participants (item_id, user_id, added_by)
      select p_item_id, member, v_actor from unnest(v_active) member where member <> p_user_id;
      update public.items set everyone_participates = false where id = p_item_id;
      perform public.log(v_trip_id, 'item.participation_changed', v_item.title, p_item_id);
    end if;
  elsif p_taking_part then
    insert into public.item_participants (item_id, user_id, added_by)
    values (p_item_id, p_user_id, v_actor) on conflict (item_id, user_id) do nothing;
    if found then
      perform public.log(v_trip_id, 'item.participation_changed', v_item.title, p_item_id);
    end if;
  else
    delete from public.item_participants where item_id = p_item_id and user_id = p_user_id;
    if found then
      perform public.log(v_trip_id, 'item.participation_changed', v_item.title, p_item_id);
    end if;
  end if;
  return true;
end;
$$;
