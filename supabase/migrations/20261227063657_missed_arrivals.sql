alter table public.reservations
  add column arrival_confirmed_at timestamptz,
  add column arrival_confirmed_by uuid,
  add column auto_cancelled_at timestamptz;

-- Confirmation belongs to one arrival date. A manual restore overrides a no-show.
create function stay_private.reset_arrival() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.check_in is distinct from old.check_in then
    new.arrival_confirmed_at := null;
    new.arrival_confirmed_by := null;
  end if;
  if old.status='cancelled' and new.status in ('confirmed','pending') then
    new.auto_cancelled_at := null;
  end if;
  return new;
end $$;
create trigger reset_arrival before update of check_in,status on public.reservations
for each row execute function stay_private.reset_arrival();

create function stay_private.cancel_missed_arrivals(as_of timestamptz default now())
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
  where r.status in ('pending','confirmed') and r.payment_status='pending'
    and r.actual_check_in is null and r.actual_check_out is null and r.arrival_confirmed_at is null
    and ((r.check_in + arrival) at time zone 'Asia/Makassar') + interval '12 hours' <= as_of
    and not exists(select from public.payments p where p.reservation_id=r.id)
    and not exists(select from public.deposits d where d.reservation_id=r.id);
  get diagnostics affected = row_count;
  return affected;
end $$;
revoke all on function stay_private.cancel_missed_arrivals(timestamptz) from public,anon,authenticated,service_role;
revoke all on function stay_private.reset_arrival() from public,anon,authenticated,service_role;
create extension if not exists pg_cron;
select cron.schedule('staymanager-missed-arrivals','* * * * *',
  'select stay_private.cancel_missed_arrivals()');
select stay_private.cancel_missed_arrivals();
