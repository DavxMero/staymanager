-- Retain the existing ON DELETE SET NULL behavior for historical records.
-- Staff with room or guest access may not have permission to see all stays.
create or replace function stay_private.protect_active_reservation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select from public.reservations r
    where r.status in ('pending', 'confirmed', 'checked-in', 'overdue')
      and ((tg_table_name = 'rooms' and r.room_id = old.id)
        or (tg_table_name = 'guests' and r.guest_id = old.id))
  ) then
    raise exception 'Cancel or complete active reservations before deleting this record.'
      using errcode = '23503';
  end if;
  return old;
end;
$$;
revoke all on function stay_private.protect_active_reservation() from public, anon, authenticated;

create trigger protect_reserved_room before delete on public.rooms
  for each row execute function stay_private.protect_active_reservation();
create trigger protect_reserved_guest before delete on public.guests
  for each row execute function stay_private.protect_active_reservation();
