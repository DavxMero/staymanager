set local lock_timeout='5s';
alter table public.reservations add column late_until timestamptz, add column required_deposit integer not null default 100000 check(required_deposit>=0);
create table stay_private.desk_events(
 id bigint generated always as identity primary key, occurred_at timestamptz not null default now(),
 reservation_id uuid, actor uuid, action text not null, details jsonb not null);
create table stay_private.night_audits(
 business_date date primary key, recorded_at timestamptz not null default now(), summary jsonb not null);
revoke all on stay_private.desk_events,stay_private.night_audits from public,anon,authenticated;

create function stay_private.desk_policy() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'arrival',case when p->>'checkIn' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then p->>'checkIn' else '14:00' end,
  'departure',case when p->>'checkOut' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then p->>'checkOut' else '12:00' end,
  'grace',case when p->>'graceMinutes' ~ '^(0|[1-9][0-9]?|1[0-7][0-9]|180)$' then (p->>'graceMinutes')::int else 60 end,
  'hold',case when p->>'holdHours' ~ '^([1-9]|1[0-9]|2[0-4])$' then (p->>'holdHours')::int else 12 end,
  'security',case when p->>'securityDeposit' ~ '^[0-9]{1,8}$' then (p->>'securityDeposit')::int else 100000 end,
  'fee',case when p->>'lateFee' ~ '^[0-9]{1,8}$' then (p->>'lateFee')::int else 0 end)
 from (select (select property_info from public.hotel_settings limit 1) p) x
$$;

create function stay_private.record_desk_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status is distinct from old.status or new.check_out is distinct from old.check_out or new.late_until is distinct from old.late_until then
  insert into stay_private.desk_events(reservation_id,actor,action,details)
    values(new.id,coalesce(nullif(current_setting('stay.actor',true),'')::uuid,
      case when new.status='arrival-confirmed' then new.arrival_confirmed_by when new.status='cancelled' then new.cancelled_by end,auth.uid()),
      new.status,jsonb_build_object('from',old.status,'oldEnd',old.check_out,'end',new.check_out,'lateUntil',new.late_until));
 end if;
 if old.status='checked-in' and new.status='checked-out' then
   perform public.create_checkout_cleaning_task(new.room_id);
 end if;
 return new;
end $$;
-- AFTER triggers run alphabetically. Room status is changed by trigger_update_room_status first.
create trigger zz_desk_event after update on public.reservations for each row execute function stay_private.record_desk_event();

update public.reservations set status='no_show'
 where status='cancelled' and auto_cancelled_at is not null and actual_check_in is null and payment_status='pending';

create or replace function stay_private.cancel_missed_arrivals(as_of timestamptz default now())
returns integer language plpgsql set search_path='' as $$
declare p jsonb:=stay_private.desk_policy(); affected integer;
begin
 update public.reservations r set status='no_show',cancelled_at=as_of,auto_cancelled_at=as_of,cancelled_by=null,
 cancellation_reason='No-show: arrival deadline passed',updated_at=as_of
 where r.status='pending' and r.payment_status='pending' and r.arrival_confirmed_at is null
 and r.actual_check_in is null and r.actual_check_out is null
 and ((r.check_in+(p->>'arrival')::time) at time zone 'Asia/Makassar')+make_interval(hours=>(p->>'hold')::int)<=as_of
 and not exists(select from public.payments where reservation_id=r.id and status='completed' and amount>0)
 and not exists(select from public.deposits where reservation_id=r.id and status='collected' and amount>0);
 get diagnostics affected=row_count;
 return affected;
end $$;

create function stay_private.desk_queue(at_time timestamptz) returns table(id uuid,stage text,deadline timestamptz)
language sql stable set search_path='' as $$
 with policy as materialized (select stay_private.desk_policy() p,(at_time at time zone 'Asia/Makassar')::date today),
 due as (select r.id,r.status,r.check_in,r.check_out,today,
 case when r.status='checked-in' then coalesce(r.late_until,
   ((r.check_out+(p->>'departure')::time) at time zone 'Asia/Makassar')+make_interval(mins=>(p->>'grace')::int))
 else ((r.check_in+(p->>'arrival')::time) at time zone 'Asia/Makassar')+make_interval(hours=>(p->>'hold')::int) end cutoff
 from public.reservations r cross join policy where r.status in ('pending','confirmed','arrival-confirmed','checked-in'))
 select d.id,case when status='checked-in' then case when cutoff<=at_time then 'Overdue' when check_out=today then 'Due Out' else 'In House' end
 when cutoff<=at_time then 'No-show review' when check_in<=today then 'Arrivals' else 'Upcoming' end,cutoff from due d
$$;

create function stay_private.night_audit() returns void language plpgsql set search_path='' as $$
begin
 insert into stay_private.night_audits(business_date,summary)
 select (now() at time zone 'Asia/Makassar')::date-1,jsonb_build_object(
 'overdue',count(*) filter(where q.stage='Overdue'),'review',count(*) filter(where q.stage='No-show review'),
 'inHouse',count(*) filter(where r.status='checked-in'),'held',coalesce(sum(b.held),0),
 'outstanding',coalesce(sum(b.outstanding+b.extras) filter(where r.status='checked-in'),0),
 'noShows',(select count(*) from public.reservations where status='no_show' and (cancelled_at at time zone 'Asia/Makassar')::date=(now() at time zone 'Asia/Makassar')::date-1))
 from stay_private.desk_queue(now()) q join public.reservations r using(id) cross join lateral public.stay_balance(r.id) b
 on conflict do nothing;
end $$;

create function public.desk_overview() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('policy',stay_private.desk_policy(),
 'queue',coalesce((select jsonb_agg(to_jsonb(q)||to_jsonb(b) order by q.deadline) from stay_private.desk_queue(now()) q cross join lateral public.stay_balance(q.id) b),'[]'::jsonb),
 'audit',(select to_jsonb(a) from stay_private.night_audits a order by business_date desc limit 1))
$$;

create function public.desk_change(booking uuid,actor uuid,operation text,expected_end date,choice text,quote numeric)
returns void language plpgsql security definer set search_path='' as $$
declare r public.reservations; p jsonb:=stay_private.desk_policy(); today date:=(now() at time zone 'Asia/Makassar')::date;
 until_time timestamptz; cost numeric; new_end date; balance record; room_key uuid;
begin
 select room_id into room_key from public.reservations where id=booking;
 perform 1 from public.rooms where id=room_key for update;
 select * into strict r from public.reservations where id=booking for update;
 if r.room_id is distinct from room_key or actor is null or r.check_out is distinct from expected_end then raise exception 'Refresh this stay'; end if;
 perform set_config('stay.actor',actor::text,true);
 if operation='missed' and r.status in ('confirmed','arrival-confirmed') and r.actual_check_in is null and
   exists(select from stay_private.desk_queue(now()) q where q.id=r.id and q.stage='No-show review') then
   update public.reservations set status='no_show',cancelled_at=now(),cancelled_by=actor,
    cancellation_reason='No-show verified by reception',updated_at=now() where id=r.id;
   return;
 end if;
 if r.status<>'checked-in' or room_key is null or quote is null or choice is null then raise exception 'Stay unavailable'; end if;
 if exists(select from public.invoices where reservation_id=r.id and status in ('draft','sent','overdue')) then raise exception 'Resolve open invoice first'; end if;
 if operation='extend' then
   new_end:=choice::date;
   if new_end<=greatest(today,r.check_out) then raise exception 'Choose a later departure'; end if;
   select * into balance from public.stay_balance(r.id);
   if balance.held>coalesce((select sum(amount) from public.deposits where reservation_id=r.id and status='collected'),0)
     then raise exception 'Reconcile legacy deposit first'; end if;
   cost:=(new_end-r.check_out)*(r.room_rate+case when r.breakfast_included then r.breakfast_price*r.breakfast_pax else 0 end);
   if cost is distinct from quote or cost<=0 then raise exception 'Review extension price'; end if;
   update public.reservations set check_out=new_end,late_until=null,
    payment_status=case when balance.paid>0 then 'partial' else 'pending' end,updated_at=now() where id=r.id;
   if (select total_amount from public.reservations where id=r.id) is distinct from r.total_amount+cost then raise exception 'Review original rate'; end if;
 elsif operation='late' then
   until_time:=(today+choice::time) at time zone 'Asia/Makassar';
   cost:=(p->>'fee')::numeric;
   if r.check_out<>today or r.late_until is not null or cost<>quote or until_time<=now()
    or until_time<=((today+(p->>'departure')::time) at time zone 'Asia/Makassar')+make_interval(mins=>(p->>'grace')::int)
    or choice::time>=time '24:00' or exists(select from public.reservations where room_id=room_key and id<>r.id and status in ('pending','confirmed','arrival-confirmed','checked-in') and check_in<=today and check_out>today)
    then raise exception 'Check departure time, fee and next arrival'; end if;
   update public.reservations set late_until=until_time,updated_at=now() where id=r.id;
   if cost>0 then
    insert into public.billing_items(reservation_id,room_id,guest_id,item_name,category,unit_price,total_price)
    values(r.id,r.room_id,r.guest_id,'Late checkout','service',cost,cost);
   end if;
 else raise exception 'Unknown operation'; end if;
end $$;
revoke all on function public.desk_change(uuid,uuid,text,date,text,numeric), public.desk_overview(),
 stay_private.desk_policy(),stay_private.record_desk_event(),stay_private.desk_queue(timestamptz),stay_private.night_audit() from public,anon,authenticated;
grant execute on function public.desk_change(uuid,uuid,text,date,text,numeric),public.desk_overview() to service_role;

-- Keep guest history and require an explicit reconciliation of legacy overpayments.
create function stay_private.guard_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.reservations where guest_id=old.id) then
   raise exception 'Guest has reservation history' using errcode='23503';
 end if;
 return old;
end $$;
create trigger zz_guard_history before delete on public.guests for each row execute function stay_private.guard_history();

create function stay_private.guard_same_day() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then new.required_deposit:=(stay_private.desk_policy()->>'security')::int; end if;
 if new.status in ('confirmed','pending','arrival-confirmed') and new.check_in=(now() at time zone 'Asia/Makassar')::date
 and (tg_op='INSERT' or old.status='cancelled' or old.room_id is distinct from new.room_id or old.check_in is distinct from new.check_in) then
   perform 1 from public.rooms where id=new.room_id for update;
   if exists(select from public.reservations where room_id=new.room_id and status='checked-in'
     and (check_out<new.check_in or late_until is not null)) then
     raise exception 'Check previous departure before booking this room' using errcode='23P01';
   end if;
 end if;
 return new;
end $$;
create trigger guard_same_day before insert or update on public.reservations for each row execute function stay_private.guard_same_day();

-- Attribute check-in, checkout and deposit movements to the authenticated staff operator.
do $$
declare def text;
begin
 select pg_get_functiondef('public.settle_stay(text,uuid,uuid,numeric,text,uuid,jsonb)'::regprocedure) into def;
 if strpos(def,'select id into staff_profile')=0 then raise exception 'Review settlement signature'; end if;
 if strpos(def,'security_deposit constant numeric := 100000;')=0 or strpos(def,'if balance.held > security_deposit')=0 then raise exception 'Review deposit rules'; end if;
 def:=replace(def,'security_deposit constant numeric := 100000;','security_deposit numeric;');
 def:=replace(def,'if balance.held > security_deposit','security_deposit := stay.required_deposit; if balance.held > security_deposit');
 execute replace(def,'select id into staff_profile',
  $body$perform set_config('stay.actor',coalesce(p_actor::text,''),true);
  select id into staff_profile$body$);
end $$;

create function stay_private.deposit_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into stay_private.desk_events(reservation_id,actor,action,details)
 values(new.reservation_id,coalesce(nullif(current_setting('stay.actor',true),'')::uuid,auth.uid()),
 'deposit:'||new.status,jsonb_build_object('deposit',new.id,'amount',new.amount,'notes',new.notes));
 return new;
end $$;
create trigger deposit_event after insert or update of status on public.deposits
 for each row execute function stay_private.deposit_event();
revoke all on function stay_private.guard_history(),stay_private.guard_same_day(),stay_private.deposit_event() from public,anon,authenticated;
-- Supabase Cron uses UTC. 16:05 UTC is 00:05 WITA.
select cron.schedule('staymanager-night-audit','5 16 * * *','select stay_private.night_audit()');
