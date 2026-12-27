-- Keep payment and arrival evidence separate. Only pre-stay states are inferred.
set local lock_timeout='5s';
alter table public.reservations drop constraint reservations_status_check,
  add constraint reservations_status_check check(status in
    ('pending','confirmed','arrival-confirmed','checked-in','checked-out','cancelled','no_show')),
  drop constraint no_overlap_active_reservations;
alter table public.reservations add constraint no_overlap_active_reservations
  exclude using gist(room_id with =, daterange(check_in,check_out,'[)') with &&)
  where(status in ('pending','confirmed','arrival-confirmed','checked-in') and room_id is not null);

-- Preserve the deployed settlement and invoice calculations. Fail if the expected
-- guards have changed instead of silently patching an unrelated function.
do $$
declare
  rule record;
  def text;
begin
  for rule in select * from (values
    ('settle_stay', $s$stay.status <> 'confirmed'$s$, $s$stay.status not in ('pending','confirmed','arrival-confirmed')$s$),
    ('process_invoice', $s$stay.status in ('confirmed','checked-in')$s$, $s$stay.status in ('pending','confirmed','arrival-confirmed','checked-in')$s$),
    ('stay_balance', $s$r.status in ('confirmed','checked-in')$s$, $s$r.status in ('pending','confirmed','arrival-confirmed','checked-in')$s$),
    ('protect_active_reservation', $s$'pending', 'confirmed', 'checked-in'$s$, $s$'pending','confirmed','arrival-confirmed','checked-in'$s$),
    ('chat_create_booking', $s$'confirmed', p_details$s$, $s$'pending', p_details$s$),
    ('chat_cancel_booking', $s$'pending', 'confirmed'$s$, $s$'pending', 'arrival-confirmed'$s$)
  ) as changes(fn,original,replacement) loop
    select pg_get_functiondef(oid) into strict def from pg_proc
      where pronamespace in ('public'::regnamespace,'stay_private'::regnamespace) and proname=rule.fn;
    if strpos(def,rule.original)=0 then raise exception 'Review function %',rule.fn; end if;
    execute replace(def,rule.original,rule.replacement);
  end loop;
end $$;

alter policy stay_read on public.payments using (
  stay_private.permitted('billing') or
  (stay_private.permitted('occupancy','guests') and exists (
    select from public.reservations r where r.id=reservation_id and r.status in ('pending','confirmed','arrival-confirmed','checked-in')
  ))
);

create function stay_private.infer_booking_status() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status in ('pending','confirmed','arrival-confirmed') then
    new.status := case
      when new.payment_status in ('paid','partial')
        or exists(select from public.payments where reservation_id=new.id and status='completed' and amount>non_room_amount)
        or exists(select from public.deposits where reservation_id=new.id and status='collected' and amount>0)
        then 'confirmed'
      when new.arrival_confirmed_at is not null then 'arrival-confirmed'
      else 'pending' end;
  end if;
  return new;
end $$;
-- Runs after reset_arrival when dates change.
create trigger sync_booking_status before insert or update on public.reservations
for each row execute function stay_private.infer_booking_status();

create function stay_private.refresh_booking_status() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.reservations set status=status
  where id in (old.reservation_id,new.reservation_id)
    and status in ('pending','confirmed','arrival-confirmed');
  return null;
end $$;
create trigger payment_booking_state after insert or update or delete on public.payments
for each row execute function stay_private.refresh_booking_status();
create trigger deposit_booking_state after insert or update or delete on public.deposits
for each row execute function stay_private.refresh_booking_status();
revoke all on function stay_private.infer_booking_status(), stay_private.refresh_booking_status() from public,anon,authenticated,service_role;
update public.reservations set status=status where status in ('pending','confirmed','arrival-confirmed');

create or replace function stay_private.cancel_missed_arrivals(as_of timestamptz default now())
returns integer language plpgsql set search_path='' as $$
declare
  clock_text text;
  arrival time := time '14:00';
  affected integer;
begin
  select h.property_info->>'checkIn' into clock_text from public.hotel_settings h limit 1;
  if clock_text ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
    arrival := clock_text::time;
  end if;
  update public.reservations r
  set status='cancelled', cancelled_at=as_of, auto_cancelled_at=as_of, cancelled_by=null,
      cancellation_reason='No-show: no check-in or arrival confirmation within 12 hours', updated_at=as_of
  where r.status='pending' and r.payment_status='pending'
    and r.actual_check_in is null and r.actual_check_out is null and r.arrival_confirmed_at is null
    and ((r.check_in + arrival) at time zone 'Asia/Makassar') + interval '12 hours' <= as_of
    and not exists(select from public.payments p where p.reservation_id=r.id and p.status='completed' and p.amount>0)
    and not exists(select from public.deposits d where d.reservation_id=r.id and d.status='collected' and d.amount>0);
  get diagnostics affected = row_count;
  return affected;
end $$;
