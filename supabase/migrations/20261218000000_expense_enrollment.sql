alter table public.activity add column expense_split jsonb;

create table private.expense_enrollment_requests (
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  fingerprint bytea not null,
  primary key (trip_id, actor_id, request_id)
);
revoke all on private.expense_enrollment_requests from public, anon, authenticated, service_role;

create function public.write_expense_enrollment(
  p_trip_id uuid, p_actor_id uuid, p_request_id uuid, p_changes jsonb,
  p_remove_user uuid default null
)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_active uuid[];
  v_organizer boolean;
  v_fingerprint bytea;
  v_count integer;
  v_change record;
  v_expense public.expenses%rowtype;
  v_users uuid[];
  v_before jsonb;
  v_after jsonb;
  v_rows jsonb;
  v_target uuid := coalesce(p_remove_user, v_actor);
begin
  if v_actor is null or v_actor is distinct from p_actor_id
     or not private.is_trip_member(p_trip_id, v_actor) then
    raise exception 'Original trip member required' using errcode = '42501';
  end if;
  if p_request_id is null or jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Invalid expense changes' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_changes);
  if v_count not between 1 and 20 or (p_remove_user is not null and v_count <> 1) or
     (select count(distinct entry->>'expenseId') from jsonb_array_elements(p_changes) entry) <> v_count then
    raise exception 'Select one to twenty distinct expenses, or one removal' using errcode = '22023';
  end if;

  -- Match the expense writer's lock order. The trip lock excludes settlement
  -- writes. Lock all roster rows before expense rows, which are ordered by UUID.
  perform 1 from public.trips where id = p_trip_id for key share;
  if not found then raise exception 'Trip unavailable' using errcode = '42501'; end if;
  v_fingerprint := extensions.digest(jsonb_build_array(p_remove_user, p_changes)::text, 'sha256');
  if exists (select 1 from private.expense_enrollment_requests
      where trip_id = p_trip_id and actor_id = v_actor and request_id = p_request_id and fingerprint = v_fingerprint) then
    return v_count;
  end if;

  select array_agg(user_id) filter (where status = 'active'),
         coalesce(bool_or(user_id = v_actor and status = 'active' and role = 'organizer'), false)
    into v_active, v_organizer
  from (select user_id, status, role from public.trip_members
        where trip_id = p_trip_id order by user_id for share) roster;
  if not coalesce(v_actor = any(v_active), false) or not coalesce(v_target = any(v_active), false) then
    raise exception 'Active trip membership is required' using errcode = '42501';
  end if;

  insert into private.expense_enrollment_requests values (p_trip_id, v_actor, p_request_id, v_fingerprint)
    on conflict (trip_id, actor_id, request_id) do nothing;
  if not found then
    if not exists (select 1 from private.expense_enrollment_requests
        where trip_id = p_trip_id and actor_id = v_actor and request_id = p_request_id and fingerprint = v_fingerprint) then
      raise exception 'Request already used for different shares' using errcode = 'PT409';
    end if;
    return v_count;
  end if;

  for v_change in select * from jsonb_to_recordset(p_changes)
    as c("expenseId" uuid, revision integer, shares jsonb) order by "expenseId"
  loop
    select * into v_expense from public.expenses where id = v_change."expenseId" and trip_id = p_trip_id for update;
    if not found or (p_remove_user is not null and not v_organizer and v_expense.paid_by <> v_actor) then
      raise exception 'This expense change is unavailable to this member' using errcode = '42501';
    end if;
    if v_expense.revision is distinct from v_change.revision then
      raise exception 'Expense changed. Review the new preview.' using errcode = 'PT409';
    end if;
    if v_expense.split_type <> 'equal' then
      raise exception 'Custom shares require expense management' using errcode = 'PT409';
    end if;
    select array_agg(user_id order by share_cents desc, user_id),
           jsonb_object_agg(user_id::text, share_cents)
      into v_users, v_before from public.expense_shares where expense_id = v_expense.id;
    if v_users is null or not (v_users <@ v_active) then
      raise exception 'Former member shares must stay fixed' using errcode = 'PT409';
    end if;

    if p_remove_user is null then
      if v_actor = any(v_users) then
        raise exception 'You already have a share of this expense' using errcode = 'PT409';
      end if;
      v_users := array_append(v_users, v_actor);
    else
      if cardinality(v_users) < 2 or not (v_target = any(v_users)) then
        raise exception 'Keep at least one participant and review the current split' using errcode = 'PT409';
      end if;
      v_users := array_remove(v_users, v_target);
    end if;

    select jsonb_object_agg(user_id::text, share_cents), jsonb_agg(to_jsonb(shares))
      into v_after, v_rows from public.equal_shares(v_expense.amount_cents, v_users) shares;
    if v_after is distinct from v_change.shares or (p_remove_user is null and exists (
      select 1 from jsonb_each_text(v_before) old where (v_after->>old.key)::bigint > old.value::bigint
    )) then
      raise exception 'The authoritative split differs from this preview' using errcode = 'PT409';
    end if;
    perform public.write_expense_shares(v_expense.id, p_trip_id, v_rows, '{}'::uuid[]);
    update public.expenses set revision = revision + 1 where id = v_expense.id;
    insert into public.activity (trip_id, actor_id, action, summary, ref_id, expense_split)
      values (p_trip_id, v_actor, case when p_remove_user is null then 'expense.enrolled' else 'expense.unenrolled' end,
        v_expense.title, v_expense.id, jsonb_build_object(
          'payer', v_expense.paid_by, 'member', v_target, 'revision', v_expense.revision + 1,
          'before', v_before, 'after', v_after));
  end loop;
  return v_count;
end;
$$;

revoke all on function public.write_expense_enrollment(uuid, uuid, uuid, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.write_expense_enrollment(uuid, uuid, uuid, jsonb, uuid) to authenticated;
