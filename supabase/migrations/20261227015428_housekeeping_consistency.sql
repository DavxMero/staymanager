-- Housekeeping must never check a guest out or reopen a room under maintenance.
-- Replace the obsolete integer overload, which also referenced missing columns.
drop function if exists public.create_checkout_cleaning_task(integer);
create or replace function public.create_checkout_cleaning_task(room_id_param uuid)
returns table(task_created boolean, message text, task_id integer)
language plpgsql security invoker set search_path = '' as $$
declare
  room public.rooms;
  task integer;
begin
  select * into room from public.rooms where id=room_id_param for update;
  if not found or room.status <> 'cleaning' then
    return query select false,'Room is not awaiting cleaning'::text,null::integer;
    return;
  end if;
  select id into task from public.housekeeping_tasks where room_id=room.id and task_type='checkout'
    and status in ('pending','assigned','in-progress') order by created_at desc limit 1;
  if found then
    return query select false,'Cleaning task already exists'::text,task;
    return;
  end if;
  insert into public.housekeeping_tasks(room_id,task_type,title,status,priority,estimated_duration,created_by)
    values(room.id,'checkout','Checkout Cleaning - Room '||room.number,'pending','high',45,'system')
    returning id into task;
  return query select true,'Cleaning task created'::text,task;
end $$;
revoke all on function public.create_checkout_cleaning_task(uuid) from public,anon,authenticated;
grant execute on function public.create_checkout_cleaning_task(uuid) to service_role;

create or replace function public.update_room_status_on_task_complete()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status='completed' and old.status is distinct from 'completed'
    and new.task_type in ('checkout','deep') then
    update public.rooms r set status='available'
      where r.id=new.room_id and r.status='cleaning'
        and not exists (select from public.housekeeping_tasks t where t.room_id=r.id
          and t.task_type='checkout' and t.status in ('pending','assigned','in-progress'))
        and not exists (select from public.reservations b where b.room_id=r.id and b.status='checked-in');
  end if;
  return new;
end $$;

create or replace function public.complete_checkout_cleaning(p_room uuid,p_staff integer)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  staff_name text;
begin
  perform 1 from public.rooms where id=p_room and status='cleaning' for update;
  if not found or exists(select from public.reservations where room_id=p_room and status='checked-in') then
    raise exception 'Room is not awaiting cleaning';
  end if;
  if p_staff is not null then
    select full_name into staff_name from public.staff_members where id=p_staff and is_active and role like '%housekeep%';
    if not found then raise exception 'Choose active housekeeping staff'; end if;
  end if;
  perform public.create_checkout_cleaning_task(p_room);
  update public.housekeeping_tasks
    set status='completed',completed_at=now(),updated_at=now(),
        staff_id=coalesce(p_staff,staff_id),assigned_to=coalesce(staff_name,assigned_to)
    where room_id=p_room and task_type='checkout' and status in ('pending','assigned','in-progress');
  if not found or not exists (select from public.rooms where id=p_room and status='available') then
    raise exception 'Could not complete checkout cleaning';
  end if;
end $$;
revoke all on function public.complete_checkout_cleaning(uuid,integer) from public,anon,authenticated;
grant execute on function public.complete_checkout_cleaning(uuid,integer) to service_role;

-- A site with its own request history keeps that integration. The base schema
-- references a missing log table, so only run timestamp maintenance there.
do $$
begin
  if to_regclass('public.room_service_request_history') is null then
    drop trigger if exists log_request_changes_trigger on public.room_service_requests;
  end if;
end $$;
create or replace function stay_private.task_timestamps()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status='in-progress' and (tg_op='INSERT' or old.status is distinct from new.status) then
    new.started_at := coalesce(new.started_at,now());
  end if;
  if new.status='completed' then
    new.completed_at := coalesce(new.completed_at,now());
  elsif tg_op='UPDATE' and old.status='completed' then
    new.completed_at := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger housekeeping_timestamps before insert or update on public.housekeeping_tasks
  for each row execute function stay_private.task_timestamps();
create trigger room_service_timestamps before insert or update on public.room_service_requests
  for each row execute function stay_private.task_timestamps();

-- No application callers remain for these superseded trigger helpers.
-- No CASCADE. Keep any function that a custom installation still references.
do $$
declare
  fn text;
begin
  foreach fn in array array['sync_breakfast_total','sync_room_total','sync_total_amount',
    'update_room_status_on_reservation_cancel','update_room_status_on_reservation_delete'] loop
    if not exists (select from pg_trigger where tgfoid=to_regprocedure(format('public.%I()',fn))) then
      execute format('drop function if exists public.%I()',fn);
    end if;
  end loop;
end $$;
revoke execute on function public.get_user_chat_count(uuid),public.get_user_reservation_count(uuid),
  public.run_daily_housekeeping_tasks(),public.get_housekeeping_task_summary() from public,anon,authenticated;
grant execute on function public.run_daily_housekeeping_tasks(),public.get_housekeeping_task_summary() to service_role;

-- Staff details are only available to staff managers. The rooms screen and
-- dashboard use permission-checked server queries for limited projections.
alter table public.staff_members
  add column if not exists department text,
  add column if not exists shift_start time not null default '08:00',
  add column if not exists shift_end time not null default '16:00',
  add column if not exists status text not null default 'available',
  add column if not exists hourly_rate numeric(12,2),
  add column if not exists address text,
  add column if not exists emergency_contact_name text,
  add column if not exists emergency_contact_phone text;
create policy stay_staff_details on public.staff_members as restrictive for select to authenticated
  using (stay_private.permitted('staff'));

-- Both history views show the last message time, including older conversations.
alter table public."Chat" add column if not exists updated_at timestamptz;
update public."Chat" set updated_at=created_at where updated_at is null;
alter table public."Chat" alter column updated_at set default now();
create trigger stay_chat_modified before update of messages on public."Chat"
  for each row execute function public.update_updated_at_column();
