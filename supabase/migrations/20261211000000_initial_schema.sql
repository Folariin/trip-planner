-- Initial schema for Trip Planner.
--
-- Rules this schema enforces:
--   * Money is always integer cents.
--   * Row Level Security on every table: you only see trips you're a member of.
--   * Itinerary items and expenses have separate lifecycles: deleting an item
--     never deletes money that was actually paid.
--   * Expenses and their shares are only written through functions, in one
--     transaction, and shares must always add up to the expense amount.
--   * Members who leave a trip are marked as left, never deleted, so their
--     payments and shares stay in the balances.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.new_invite_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
$$;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.member_role   as enum ('organizer', 'member');
create type public.member_status as enum ('active', 'left');
create type public.item_type     as enum ('stay', 'activity', 'transport', 'food', 'other');
create type public.item_status   as enum ('proposed', 'planned', 'booked');
create type public.split_type    as enum ('equal', 'custom');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 50),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.trips (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 100),
  destination   text,
  start_date    date,
  end_date      date,
  currency      char(3) not null default 'USD',
  invite_code   text not null unique default public.new_invite_code(),
  created_by    uuid not null default auth.uid() references auth.users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint trips_dates_valid check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.trip_members (
  trip_id    uuid not null references public.trips (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.member_role not null default 'member',
  status     public.member_status not null default 'active',
  joined_at  timestamptz not null default now(),
  left_at    timestamptz,
  primary key (trip_id, user_id),
  constraint trip_members_left_at check ((status = 'left') = (left_at is not null))
);
create index trip_members_user_idx on public.trip_members (user_id);

-- Itinerary items: what the group is considering, has planned or has booked.
create table public.items (
  id                    uuid primary key default gen_random_uuid(),
  trip_id               uuid not null references public.trips (id) on delete cascade,
  type                  public.item_type not null default 'activity',
  status                public.item_status not null default 'proposed',
  title                 text not null check (char_length(title) between 1 and 200),
  day                   date,
  start_time            time,
  location              text,
  url                   text,
  notes                 text,
  -- What we expect it to cost in total, before anyone has paid.
  estimated_cost_cents  bigint check (estimated_cost_cents >= 0),
  created_by            uuid not null default auth.uid() references auth.users (id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index items_trip_day_idx on public.items (trip_id, day, start_time);

-- Who is taking part in an item. Separate from who pays for it.
-- An item with no participants is for everyone in the trip.
create table public.item_participants (
  item_id    uuid not null references public.items (id) on delete cascade,
  user_id    uuid not null references auth.users (id),
  added_by   uuid not null default auth.uid() references auth.users (id),
  added_at   timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index item_participants_user_idx on public.item_participants (user_id);

-- Actual money paid. item_id is optional; deleting the item keeps the expense.
create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references public.trips (id) on delete cascade,
  item_id       uuid references public.items (id) on delete set null,
  title         text not null check (char_length(title) between 1 and 200),
  amount_cents  bigint not null check (amount_cents > 0),
  paid_by       uuid not null references auth.users (id),
  split_type    public.split_type not null default 'equal',
  created_by    uuid not null default auth.uid() references auth.users (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index expenses_trip_idx on public.expenses (trip_id);
create index expenses_item_idx on public.expenses (item_id);

create table public.expense_shares (
  expense_id   uuid not null references public.expenses (id) on delete cascade,
  user_id      uuid not null references auth.users (id),
  share_cents  bigint not null check (share_cents >= 0),
  primary key (expense_id, user_id)
);
create index expense_shares_user_idx on public.expense_shares (user_id);

-- Payments between members. The person receiving the money confirms it.
create table public.settlements (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references public.trips (id) on delete cascade,
  from_user     uuid not null references auth.users (id),
  to_user       uuid not null references auth.users (id),
  amount_cents  bigint not null check (amount_cents > 0),
  created_by    uuid not null default auth.uid() references auth.users (id),
  created_at    timestamptz not null default now(),
  confirmed_at  timestamptz,
  constraint settlements_different_people check (from_user <> to_user)
);
create index settlements_trip_idx on public.settlements (trip_id);

create table public.activity (
  id          bigint generated always as identity primary key,
  trip_id     uuid not null references public.trips (id) on delete cascade,
  actor_id    uuid references auth.users (id) on delete set null,
  action      text not null,          -- e.g. 'item.created', 'expense.joined'
  summary     text not null,          -- e.g. 'Dinner at Luigi''s'
  ref_id      uuid,                   -- the item, expense or settlement it is about
  created_at  timestamptz not null default now()
);
create index activity_trip_idx on public.activity (trip_id, created_at desc);

-- updated_at triggers
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger trips_updated_at before update on public.trips
  for each row execute function public.set_updated_at();
create trigger items_updated_at before update on public.items
  for each row execute function public.set_updated_at();
create trigger expenses_updated_at before update on public.expenses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Membership checks (security definer so policies don't recurse)
-- ---------------------------------------------------------------------------

-- Anyone who is or was in the trip: can read it and settle up.
create or replace function public.is_trip_member(p_trip_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = p_user_id
  );
$$;

-- Still in the trip: can plan, and can be added to new costs.
create or replace function public.is_active_member(p_trip_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = p_user_id and status = 'active'
  );
$$;

create or replace function public.is_trip_organizer(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = auth.uid() and role = 'organizer' and status = 'active'
  );
$$;

create or replace function public.shares_a_trip_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trip_members me
    join public.trip_members them on them.trip_id = me.trip_id
    where me.user_id = auth.uid() and them.user_id = p_user_id
  );
$$;

-- The creator of a trip becomes its organizer automatically.
create or replace function public.add_trip_creator_as_organizer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.trip_members (trip_id, user_id, role)
  values (new.id, new.created_by, 'organizer');
  return new;
end;
$$;

create trigger trips_add_organizer after insert on public.trips
  for each row execute function public.add_trip_creator_as_organizer();

-- ---------------------------------------------------------------------------
-- Money consistency: shares must add up to the expense amount.
-- Checked at commit, so an expense and its shares are always saved together.
-- ---------------------------------------------------------------------------

create or replace function public.check_expense_shares()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_expense_id uuid;
  v_amount bigint;
  v_sum bigint;
begin
  if tg_table_name = 'expenses' then
    v_expense_id := new.id;
  elsif tg_op = 'DELETE' then
    v_expense_id := old.expense_id;
  else
    v_expense_id := new.expense_id;
  end if;

  select amount_cents into v_amount from public.expenses where id = v_expense_id;
  if v_amount is null then
    return null;  -- the expense itself was deleted
  end if;

  select coalesce(sum(share_cents), 0) into v_sum
  from public.expense_shares where expense_id = v_expense_id;

  if v_sum <> v_amount then
    raise exception 'Shares add up to % but the expense is % (expense %)', v_sum, v_amount, v_expense_id
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create constraint trigger expenses_shares_add_up
  after insert or update of amount_cents on public.expenses
  deferrable initially deferred
  for each row execute function public.check_expense_shares();

create constraint trigger expense_shares_add_up
  after insert or update or delete on public.expense_shares
  deferrable initially deferred
  for each row execute function public.check_expense_shares();

-- ---------------------------------------------------------------------------
-- Activity feed
-- ---------------------------------------------------------------------------

create or replace function public.log(p_trip_id uuid, p_action text, p_summary text, p_ref uuid default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activity (trip_id, actor_id, action, summary, ref_id)
  values (p_trip_id, auth.uid(), p_action, p_summary, p_ref);
$$;
revoke execute on function public.log(uuid, text, text, uuid) from public, anon, authenticated;

create or replace function public.log_item_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  perform public.log(
    v_row.trip_id,
    'item.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    v_row.title,
    v_row.id
  );
  return null;
exception
  -- The trip itself is being deleted: nothing to log.
  when foreign_key_violation then return null;
end;
$$;

create trigger items_activity after insert or update or delete on public.items
  for each row execute function public.log_item_activity();

-- ---------------------------------------------------------------------------
-- Trips and membership
-- ---------------------------------------------------------------------------

-- What someone sees when they open an invite link, before joining.
create or replace function public.get_trip_preview(p_invite_code text)
returns table (
  trip_id uuid,
  name text,
  destination text,
  start_date date,
  end_date date,
  member_names text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.name, t.destination, t.start_date, t.end_date,
         coalesce(array_agg(p.display_name order by m.joined_at)
                  filter (where p.display_name is not null and m.status = 'active'), '{}')
  from public.trips t
  left join public.trip_members m on m.trip_id = t.id
  left join public.profiles p on p.id = m.user_id
  where t.invite_code = p_invite_code
  group by t.id;
$$;

-- Join a trip with an invite code. Safe to call twice; rejoining after leaving works.
create or replace function public.join_trip(p_invite_code text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
  v_user_id uuid := auth.uid();
  v_status public.member_status;
begin
  if v_user_id is null then
    raise exception 'Not signed in';
  end if;

  select id into v_trip_id from public.trips where invite_code = p_invite_code;
  if v_trip_id is null then
    raise exception 'Invite link is not valid';
  end if;

  insert into public.profiles (id, display_name)
  values (v_user_id, p_display_name)
  on conflict (id) do update set display_name = excluded.display_name;

  select status into v_status from public.trip_members
  where trip_id = v_trip_id and user_id = v_user_id;

  if v_status is null then
    insert into public.trip_members (trip_id, user_id) values (v_trip_id, v_user_id);
    perform public.log(v_trip_id, 'member.joined', p_display_name || ' joined the trip');
  elsif v_status = 'left' then
    update public.trip_members set status = 'active', left_at = null
    where trip_id = v_trip_id and user_id = v_user_id;
    perform public.log(v_trip_id, 'member.rejoined', p_display_name || ' rejoined the trip');
  end if;

  return v_trip_id;
end;
$$;

-- Leave a trip. Your payments and shares stay, so balances still add up.
-- You're taken off items you were taking part in, but not off costs: who
-- covers a share you leave behind is up to the payer (see update_expense).
create or replace function public.leave_trip(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if not public.is_active_member(p_trip_id, v_user_id) then
    raise exception 'You are not in this trip';
  end if;
  if public.is_trip_organizer(p_trip_id) and not exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and role = 'organizer' and status = 'active' and user_id <> v_user_id
  ) then
    raise exception 'Make someone else organizer before you leave';
  end if;

  update public.trip_members set status = 'left', left_at = now()
  where trip_id = p_trip_id and user_id = v_user_id;

  delete from public.item_participants ip
  using public.items i
  where ip.item_id = i.id and i.trip_id = p_trip_id and ip.user_id = v_user_id;

  perform public.log(p_trip_id, 'member.left',
    coalesce((select display_name from public.profiles where id = v_user_id), 'Someone') || ' left the trip');
end;
$$;

-- Organizer-only: make another active member an organizer, or step down
-- (as long as at least one organizer is left).
create or replace function public.set_member_role(p_trip_id uuid, p_user_id uuid, p_role public.member_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_trip_organizer(p_trip_id) then
    raise exception 'Only an organizer can change roles';
  end if;
  if not public.is_active_member(p_trip_id, p_user_id) then
    raise exception 'That person is not in this trip';
  end if;
  update public.trip_members set role = p_role where trip_id = p_trip_id and user_id = p_user_id;
  if not exists (
    select 1 from public.trip_members where trip_id = p_trip_id and role = 'organizer' and status = 'active'
  ) then
    raise exception 'A trip needs at least one organizer';
  end if;
end;
$$;

-- Organizer-only: make old invite links stop working.
create or replace function public.reset_invite_code(p_trip_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := public.new_invite_code();
begin
  if not public.is_trip_organizer(p_trip_id) then
    raise exception 'Only the organizer can reset the invite link';
  end if;
  perform set_config('app.resetting_invite', 'on', true);
  update public.trips set invite_code = v_code where id = p_trip_id;
  perform set_config('app.resetting_invite', 'off', true);
  return v_code;
end;
$$;

-- Members can't change who created a trip or set the invite code by hand.
create or replace function public.guard_trip_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_by is distinct from old.created_by then
    raise exception 'created_by cannot be changed';
  end if;
  if new.invite_code is distinct from old.invite_code
     and coalesce(current_setting('app.resetting_invite', true), '') <> 'on' then
    raise exception 'Use reset_invite_code() to change the invite link';
  end if;
  return new;
end;
$$;

create trigger trips_guard_fields before update on public.trips
  for each row execute function public.guard_trip_fields();

-- ---------------------------------------------------------------------------
-- Expenses: the only way to write expenses and shares
-- ---------------------------------------------------------------------------

-- Split an amount equally between users. Leftover cents go one each to the
-- first users in the order given, matching splitEvenly() in src/lib/balances.ts.
create or replace function public.equal_shares(p_amount_cents bigint, p_users uuid[])
returns table (user_id uuid, share_cents bigint)
language sql
immutable
set search_path = ''
as $$
  select u, (p_amount_cents / n) + case when i <= (p_amount_cents % n) then 1 else 0 end
  from unnest(p_users) with ordinality as t(u, i),
       lateral (select cardinality(p_users)::bigint as n) c;
$$;

-- Validate and write the shares for an expense, replacing any it had.
-- p_shares: [{"user_id": "...", "share_cents": 1234}, ...]
create or replace function public.write_expense_shares(
  p_expense_id uuid, p_trip_id uuid, p_shares jsonb, p_allow_left uuid[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share record;
  v_amount bigint;
  v_sum bigint;
begin
  if p_shares is null or jsonb_array_length(p_shares) = 0 then
    raise exception 'An expense needs at least one person to split it';
  end if;

  delete from public.expense_shares where expense_id = p_expense_id;

  for v_share in
    select (s ->> 'user_id')::uuid as user_id, (s ->> 'share_cents')::bigint as share_cents
    from jsonb_array_elements(p_shares) s
  loop
    -- New shares go to active members. Someone who left can keep a share they already had.
    if not public.is_active_member(p_trip_id, v_share.user_id)
       and not (v_share.user_id = any (p_allow_left)) then
      raise exception 'Everyone in the split must be in the trip';
    end if;
    insert into public.expense_shares (expense_id, user_id, share_cents)
    values (p_expense_id, v_share.user_id, v_share.share_cents);
  end loop;

  select e.amount_cents, coalesce(sum(s.share_cents), 0) into v_amount, v_sum
  from public.expenses e left join public.expense_shares s on s.expense_id = e.id
  where e.id = p_expense_id group by e.amount_cents;
  if v_sum <> v_amount then
    raise exception 'Shares add up to % but the cost is %', v_sum, v_amount;
  end if;
end;
$$;
revoke execute on function public.write_expense_shares(uuid, uuid, jsonb, uuid[]) from public, anon, authenticated;

-- Record money that was actually paid, with its split, in one transaction.
create or replace function public.create_expense(
  p_trip_id uuid,
  p_title text,
  p_amount_cents bigint,
  p_paid_by uuid,
  p_shares jsonb,
  p_split_type public.split_type default 'equal',
  p_item_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_active_member(p_trip_id) then
    raise exception 'You are not in this trip';
  end if;
  if not public.is_active_member(p_trip_id, p_paid_by) then
    raise exception 'The payer must be in the trip';
  end if;
  if p_item_id is not null and not exists (
    select 1 from public.items where id = p_item_id and trip_id = p_trip_id
  ) then
    raise exception 'That item is not in this trip';
  end if;

  insert into public.expenses (trip_id, item_id, title, amount_cents, paid_by, split_type, created_by)
  values (p_trip_id, p_item_id, p_title, p_amount_cents, p_paid_by, p_split_type, auth.uid())
  returning id into v_id;

  perform public.write_expense_shares(v_id, p_trip_id, p_shares);
  perform public.log(p_trip_id, 'expense.created', p_title, v_id);
  return v_id;
end;
$$;

-- Who may correct or delete an expense: the payer, whoever recorded it, or the organizer.
create or replace function public.can_manage_expense(p_expense_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.expenses e
    where e.id = p_expense_id
      and public.is_trip_member(e.trip_id)
      and (e.paid_by = auth.uid() or e.created_by = auth.uid() or public.is_trip_organizer(e.trip_id))
  );
$$;

-- Correct an expense: amount, payer, title or who it's split between.
create or replace function public.update_expense(
  p_expense_id uuid,
  p_title text,
  p_amount_cents bigint,
  p_paid_by uuid,
  p_shares jsonb,
  p_split_type public.split_type
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
  v_old_payer uuid;
  v_old_users uuid[];
begin
  if not public.can_manage_expense(p_expense_id) then
    raise exception 'Only the payer, whoever added it or the organizer can change this cost';
  end if;

  select trip_id, paid_by into v_trip_id, v_old_payer from public.expenses where id = p_expense_id;
  select coalesce(array_agg(user_id), '{}') into v_old_users
  from public.expense_shares where expense_id = p_expense_id;

  if p_paid_by <> v_old_payer and not public.is_active_member(v_trip_id, p_paid_by) then
    raise exception 'The payer must be in the trip';
  end if;

  update public.expenses
  set title = p_title, amount_cents = p_amount_cents, paid_by = p_paid_by, split_type = p_split_type
  where id = p_expense_id;

  perform public.write_expense_shares(p_expense_id, v_trip_id, p_shares, v_old_users);
  perform public.log(v_trip_id, 'expense.updated', p_title, p_expense_id);
end;
$$;

create or replace function public.delete_expense(p_expense_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
  v_title text;
begin
  if not public.can_manage_expense(p_expense_id) then
    raise exception 'Only the payer, whoever added it or the organizer can delete this cost';
  end if;
  delete from public.expenses where id = p_expense_id returning trip_id, title into v_trip_id, v_title;
  perform public.log(v_trip_id, 'expense.deleted', v_title, p_expense_id);
end;
$$;

-- Late joiners: add yourself to an existing equal split. This only ever
-- lowers everyone else's share, so no approval is needed; the payer is told
-- through the activity feed and can undo it with remove_from_expense().
create or replace function public.join_expense(p_expense_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e record;
  v_users uuid[];
begin
  select * into v_e from public.expenses where id = p_expense_id;
  if v_e is null or not public.is_active_member(v_e.trip_id) then
    raise exception 'You are not in this trip';
  end if;
  if v_e.split_type <> 'equal' then
    raise exception 'This cost has a custom split. Ask % to add you.',
      coalesce((select display_name from public.profiles where id = v_e.paid_by), 'the payer');
  end if;
  if exists (select 1 from public.expense_shares where expense_id = p_expense_id and user_id = auth.uid()) then
    return;
  end if;

  select array_agg(user_id order by user_id) || auth.uid() into v_users
  from public.expense_shares where expense_id = p_expense_id;

  delete from public.expense_shares where expense_id = p_expense_id;
  insert into public.expense_shares (expense_id, user_id, share_cents)
  select p_expense_id, s.user_id, s.share_cents from public.equal_shares(v_e.amount_cents, v_users) s;

  perform public.log(v_e.trip_id, 'expense.joined',
    coalesce((select display_name from public.profiles where id = auth.uid()), 'Someone')
      || ' joined ' || v_e.title, p_expense_id);
end;
$$;

-- Take someone out of an equal split (e.g. undo a late joiner). Removing a
-- person raises everyone else's share, so only the payer or organizer may.
create or replace function public.remove_from_expense(p_expense_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_e record;
  v_users uuid[];
begin
  select * into v_e from public.expenses where id = p_expense_id;
  if v_e is null or not (v_e.paid_by = auth.uid() or public.is_trip_organizer(v_e.trip_id)) then
    raise exception 'Only the payer or the organizer can remove someone from a cost';
  end if;
  if v_e.split_type <> 'equal' then
    raise exception 'Use update_expense() to change a custom split';
  end if;

  select array_agg(user_id order by user_id) into v_users
  from public.expense_shares where expense_id = p_expense_id and user_id <> p_user_id;
  if v_users is null then
    raise exception 'A cost needs at least one person to split it';
  end if;

  delete from public.expense_shares where expense_id = p_expense_id;
  insert into public.expense_shares (expense_id, user_id, share_cents)
  select p_expense_id, s.user_id, s.share_cents from public.equal_shares(v_e.amount_cents, v_users) s;

  perform public.log(v_e.trip_id, 'expense.member_removed', v_e.title, p_expense_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Settlements: the payer records it, the receiver confirms it
-- ---------------------------------------------------------------------------

create or replace function public.record_settlement(p_trip_id uuid, p_to_user uuid, p_amount_cents bigint)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_trip_member(p_trip_id) or not public.is_trip_member(p_trip_id, p_to_user) then
    raise exception 'Both people must be in the trip';
  end if;
  insert into public.settlements (trip_id, from_user, to_user, amount_cents, created_by)
  values (p_trip_id, auth.uid(), p_to_user, p_amount_cents, auth.uid())
  returning id into v_id;
  perform public.log(p_trip_id, 'settlement.recorded',
    'Payment of ' || (p_amount_cents / 100.0)::numeric(12, 2)::text, v_id);
  return v_id;
end;
$$;

create or replace function public.confirm_settlement(p_settlement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s record;
begin
  select * into v_s from public.settlements where id = p_settlement_id;
  if v_s is null or v_s.to_user <> auth.uid() then
    raise exception 'Only the person who received the payment can confirm it';
  end if;
  update public.settlements set confirmed_at = now() where id = p_settlement_id and confirmed_at is null;
  perform public.log(v_s.trip_id, 'settlement.confirmed',
    'Payment of ' || (v_s.amount_cents / 100.0)::numeric(12, 2)::text, p_settlement_id);
end;
$$;

-- Either person can cancel a payment that hasn't been confirmed yet.
create or replace function public.cancel_settlement(p_settlement_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.settlements
  where id = p_settlement_id and confirmed_at is null
    and auth.uid() in (from_user, to_user);
  if not found then
    raise exception 'Only an unconfirmed payment between you and someone else can be cancelled';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles          enable row level security;
alter table public.trips             enable row level security;
alter table public.trip_members      enable row level security;
alter table public.items             enable row level security;
alter table public.item_participants enable row level security;
alter table public.expenses          enable row level security;
alter table public.expense_shares    enable row level security;
alter table public.settlements       enable row level security;
alter table public.activity          enable row level security;

-- profiles: see yourself and people you share a trip with; edit only yourself
create policy "profiles_select" on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_a_trip_with(id));
create policy "profiles_insert" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "profiles_update" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- trips: members read; active members edit details; organizer deletes
create policy "trips_select" on public.trips for select to authenticated
  using (public.is_trip_member(id) or created_by = auth.uid());
create policy "trips_insert" on public.trips for insert to authenticated
  with check (created_by = auth.uid());
create policy "trips_update" on public.trips for update to authenticated
  using (public.is_active_member(id)) with check (public.is_active_member(id));
create policy "trips_delete" on public.trips for delete to authenticated
  using (public.is_trip_organizer(id));

-- trip_members: read only. Joining and leaving go through join_trip() and leave_trip().
create policy "trip_members_select" on public.trip_members for select to authenticated
  using (public.is_trip_member(trip_id));

-- items: active members plan together
create policy "items_select" on public.items for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "items_insert" on public.items for insert to authenticated
  with check (public.is_active_member(trip_id) and created_by = auth.uid());
create policy "items_update" on public.items for update to authenticated
  using (public.is_active_member(trip_id)) with check (public.is_active_member(trip_id));
create policy "items_delete" on public.items for delete to authenticated
  using (public.is_active_member(trip_id));

-- item_participants: add or remove yourself; the item's creator or the organizer can manage anyone
create or replace function public.item_trip(p_item_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select trip_id from public.items where id = p_item_id;
$$;

create policy "item_participants_select" on public.item_participants for select to authenticated
  using (public.is_trip_member(public.item_trip(item_id)));
create policy "item_participants_insert" on public.item_participants for insert to authenticated
  with check (
    public.is_active_member(public.item_trip(item_id))
    and public.is_active_member(public.item_trip(item_id), user_id)
    and added_by = auth.uid()
    and (
      user_id = auth.uid()
      or public.is_trip_organizer(public.item_trip(item_id))
      or exists (select 1 from public.items i where i.id = item_id and i.created_by = auth.uid())
    )
  );
create policy "item_participants_delete" on public.item_participants for delete to authenticated
  using (
    user_id = auth.uid()
    or public.is_trip_organizer(public.item_trip(item_id))
    or exists (select 1 from public.items i where i.id = item_id and i.created_by = auth.uid())
  );

-- expenses, shares and settlements: read for members, write only through the functions above
create policy "expenses_select" on public.expenses for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "expense_shares_select" on public.expense_shares for select to authenticated
  using (exists (
    select 1 from public.expenses e
    where e.id = expense_id and public.is_trip_member(e.trip_id)
  ));
create policy "settlements_select" on public.settlements for select to authenticated
  using (public.is_trip_member(trip_id));

-- activity: read-only for members
create policy "activity_select" on public.activity for select to authenticated
  using (public.is_trip_member(trip_id));

-- Belt and braces: no direct writes to money tables, even if a policy is added by mistake.
revoke insert, update, delete on public.expenses, public.expense_shares, public.settlements, public.activity
  from anon, authenticated;
revoke insert, update, delete on public.trip_members from anon, authenticated;

-- App-facing functions: signed-in users only.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.get_trip_preview(text)',
    'public.join_trip(text, text)',
    'public.leave_trip(uuid)',
    'public.set_member_role(uuid, uuid, public.member_role)',
    'public.reset_invite_code(uuid)',
    'public.create_expense(uuid, text, bigint, uuid, jsonb, public.split_type, uuid)',
    'public.update_expense(uuid, text, bigint, uuid, jsonb, public.split_type)',
    'public.delete_expense(uuid)',
    'public.join_expense(uuid)',
    'public.remove_from_expense(uuid, uuid)',
    'public.record_settlement(uuid, uuid, bigint)',
    'public.confirm_settlement(uuid)',
    'public.cancel_settlement(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Realtime: stream changes to these tables to the app
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table
  public.items,
  public.item_participants,
  public.expenses,
  public.expense_shares,
  public.settlements,
  public.trip_members,
  public.activity;
