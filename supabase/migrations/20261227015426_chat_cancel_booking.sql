-- Chat cancellation is limited to an available, unoccupied room and an unpaid reservation.
-- These guards avoid an existing reservation trigger clearing an occupied/maintenance room.
begin;
create or replace function public.chat_cancel_booking(p_reference text, p_email text, p_user_id uuid, p_reason text)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
    v_res public.reservations%rowtype;
    v_room public.rooms%rowtype;
    v_res_id uuid;
    v_room_id uuid;
begin
    if nullif(pg_catalog.btrim(p_reference), '') is null or nullif(pg_catalog.btrim(p_email), '') is null or p_user_id is null then
        raise exception 'Invalid cancellation request' using errcode = '22023';
    end if;
    select id, room_id into v_res_id, v_room_id from public.reservations
        where booking_reference = p_reference and pg_catalog.lower(guest_email) = pg_catalog.lower(pg_catalog.btrim(p_email));
    if not found or v_room_id is null then
        raise exception 'Reservation not found or requires front desk assistance' using errcode = '22023';
    end if;
    select * into v_room from public.rooms where id = v_room_id for update;
    if not found or v_room.status is distinct from 'available' then
        raise exception 'Cancellation requires front desk assistance' using errcode = '22023';
    end if;
    select * into v_res from public.reservations where id = v_res_id for update;
    if not found or v_res.room_id is distinct from v_room_id or v_res.booking_reference is distinct from p_reference
        or pg_catalog.lower(v_res.guest_email) is distinct from pg_catalog.lower(pg_catalog.btrim(p_email))
        or not coalesce(v_res.status in ('pending', 'confirmed'), false) or v_res.payment_status is distinct from 'pending' then
        raise exception 'Reservation cannot be cancelled here; contact front desk' using errcode = '22023';
    end if;
    if exists (select 1 from public.reservations where room_id = v_room_id and status = 'checked-in') then
        raise exception 'Cancellation requires front desk assistance' using errcode = '22023';
    end if;
    update public.reservations set status = 'cancelled', cancelled_at = pg_catalog.now(), cancelled_by = p_user_id,
        cancellation_reason = nullif(pg_catalog.btrim(p_reason), ''), updated_at = pg_catalog.now()
        where id = v_res_id returning * into v_res;
    select * into v_room from public.rooms where id = v_room_id;
    if not found or v_room.status is distinct from 'available' then
        raise exception 'Room status changed; cancellation rolled back' using errcode = '22023';
    end if;
    return pg_catalog.jsonb_build_object('booking_reference', v_res.booking_reference, 'status', v_res.status,
        'room_number', v_res.room_number, 'check_in', v_res.check_in, 'check_out', v_res.check_out);
end;
$$;
revoke all on function public.chat_cancel_booking(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.chat_cancel_booking(text, text, uuid, text) to service_role;
commit;