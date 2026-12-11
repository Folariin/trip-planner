-- Initial schema for Trip Planner.
-- Money is always stored as integer cents.
-- Every table uses Row Level Security: you can only see trips you're a member of.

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

create type public.member_role as enum ('organizer', 'member');

create table public.trip_members (
  trip_id    uuid not null references public.trips (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.member_role not null default 'member',
  joined_at  timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create index trip_members_user_idx on public.trip_members (user_id);

create type public.item_type as enum ('stay', 'activity', 'transport', 'food', 'other');

create table public.items (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips (id) on delete cascade,
  type        public.item_type not null default 'activity',
  title       text not null check (char_length(title) between 1 and 200),
  day         date,
  start_time  time,
  location    text,
  url         text,
  notes       text,
  created_by  uuid not null default auth.uid() references auth.users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index items_trip_day_idx on public.items (trip_id, day, start_time);

create type public.split_type as enum ('equal', 'custom');

create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references public.trips (id) on delete cascade,
  item_id       uuid references public.items (id) on delete cascade,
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

create table public.settlements (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references public.trips (id) on delete cascade,
  from_user     uuid not null references auth.users (id),
  to_user       uuid not null references auth.users (id),
  amount_cents  bigint not null check (amount_cents > 0),
  created_by    uuid not null default auth.uid() references auth.users (id),
  created_at    timestamptz not null default now(),
  constraint settlements_different_people check (from_user <> to_user)
);
create index settlements_trip_idx on public.settlements (trip_id);

create table public.activity (
  id          bigint generated always as identity primary key,
  trip_id     uuid not null references public.trips (id) on delete cascade,
  actor_id    uuid references auth.users (id) on delete set null,
  action      text not null,          -- e.g. 'item.created', 'member.joined'
  summary     text not null,          -- e.g. 'Dinner at Luigi''s'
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

create or replace function public.is_trip_organizer(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = p_trip_id and user_id = auth.uid() and role = 'organizer'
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
-- Functions the app calls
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
                  filter (where p.display_name is not null), '{}')
  from public.trips t
  left join public.trip_members m on m.trip_id = t.id
  left join public.profiles p on p.id = m.user_id
  where t.invite_code = p_invite_code
  group by t.id;
$$;

-- Join a trip with an invite code. Safe to call twice.
create or replace function public.join_trip(p_invite_code text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
  v_user_id uuid := auth.uid();
  v_inserted int;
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

  insert into public.trip_members (trip_id, user_id, role)
  values (v_trip_id, v_user_id, 'member')
  on conflict do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    insert into public.activity (trip_id, actor_id, action, summary)
    values (v_trip_id, v_user_id, 'member.joined', p_display_name || ' joined the trip');
  end if;

  return v_trip_id;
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

-- ---------------------------------------------------------------------------
-- Activity feed triggers
-- ---------------------------------------------------------------------------

create or replace function public.log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_kind text := lower(tg_argv[0]);  -- 'item', 'expense' or 'settlement'
  v_summary text;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;

  if v_kind = 'settlement' then
    v_summary := 'Payment of ' || (v_row.amount_cents / 100.0)::numeric(12, 2)::text;
  else
    v_summary := v_row.title;
  end if;

  insert into public.activity (trip_id, actor_id, action, summary)
  values (
    v_row.trip_id,
    auth.uid(),
    v_kind || '.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    v_summary
  );

  return null;
exception
  -- The trip itself is being deleted: nothing to log.
  when foreign_key_violation then return null;
end;
$$;

create trigger items_activity after insert or update or delete on public.items
  for each row execute function public.log_activity('item');
create trigger expenses_activity after insert or update or delete on public.expenses
  for each row execute function public.log_activity('expense');
create trigger settlements_activity after insert or delete on public.settlements
  for each row execute function public.log_activity('settlement');

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles       enable row level security;
alter table public.trips          enable row level security;
alter table public.trip_members   enable row level security;
alter table public.items          enable row level security;
alter table public.expenses       enable row level security;
alter table public.expense_shares enable row level security;
alter table public.settlements    enable row level security;
alter table public.activity       enable row level security;

-- profiles: see yourself and people you share a trip with; edit only yourself
create policy "profiles_select" on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_a_trip_with(id));
create policy "profiles_insert" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "profiles_update" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- trips
create policy "trips_select" on public.trips for select to authenticated
  using (public.is_trip_member(id) or created_by = auth.uid());
create policy "trips_insert" on public.trips for insert to authenticated
  with check (created_by = auth.uid());
create policy "trips_update" on public.trips for update to authenticated
  using (public.is_trip_member(id)) with check (public.is_trip_member(id));
create policy "trips_delete" on public.trips for delete to authenticated
  using (public.is_trip_organizer(id));

-- Members can't change who created a trip or set the invite code by hand.
-- (The invite code can only change through reset_invite_code().)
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

-- trip_members: joining happens through join_trip(); you can leave, organizer can remove
create policy "trip_members_select" on public.trip_members for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "trip_members_delete" on public.trip_members for delete to authenticated
  using (user_id = auth.uid() or public.is_trip_organizer(trip_id));

-- items
create policy "items_select" on public.items for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "items_insert" on public.items for insert to authenticated
  with check (public.is_trip_member(trip_id) and created_by = auth.uid());
create policy "items_update" on public.items for update to authenticated
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
create policy "items_delete" on public.items for delete to authenticated
  using (public.is_trip_member(trip_id));

-- expenses: payer must be in the trip
create policy "expenses_select" on public.expenses for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "expenses_insert" on public.expenses for insert to authenticated
  with check (
    public.is_trip_member(trip_id)
    and public.is_trip_member(trip_id, paid_by)
    and created_by = auth.uid()
  );
create policy "expenses_update" on public.expenses for update to authenticated
  using (public.is_trip_member(trip_id))
  with check (public.is_trip_member(trip_id) and public.is_trip_member(trip_id, paid_by));
create policy "expenses_delete" on public.expenses for delete to authenticated
  using (public.is_trip_member(trip_id));

-- expense_shares: allowed when you're in the expense's trip and so is the person sharing it
create policy "expense_shares_all" on public.expense_shares for all to authenticated
  using (exists (
    select 1 from public.expenses e
    where e.id = expense_id and public.is_trip_member(e.trip_id)
  ))
  with check (exists (
    select 1 from public.expenses e
    where e.id = expense_id
      and public.is_trip_member(e.trip_id)
      and public.is_trip_member(e.trip_id, user_id)
  ));

-- settlements
create policy "settlements_select" on public.settlements for select to authenticated
  using (public.is_trip_member(trip_id));
create policy "settlements_insert" on public.settlements for insert to authenticated
  with check (
    public.is_trip_member(trip_id)
    and public.is_trip_member(trip_id, from_user)
    and public.is_trip_member(trip_id, to_user)
    and created_by = auth.uid()
  );
create policy "settlements_delete" on public.settlements for delete to authenticated
  using (public.is_trip_member(trip_id));

-- activity: read-only for members (written by triggers and functions)
create policy "activity_select" on public.activity for select to authenticated
  using (public.is_trip_member(trip_id));

-- Functions: only signed-in users may call the app-facing ones.
revoke execute on function public.join_trip(text, text) from public, anon;
revoke execute on function public.reset_invite_code(uuid) from public, anon;
revoke execute on function public.get_trip_preview(text) from public, anon;
grant execute on function public.join_trip(text, text) to authenticated;
grant execute on function public.reset_invite_code(uuid) to authenticated;
grant execute on function public.get_trip_preview(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: stream changes to these tables to the app
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table
  public.items,
  public.expenses,
  public.expense_shares,
  public.settlements,
  public.trip_members,
  public.activity;
