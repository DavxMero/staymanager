-- Atomic reservation for the authenticated chatbot; service role only.
begin;
create or replace function public.chat_create_booking(p_room uuid, p_details jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $function$
<<booking>>
declare
room public.rooms%rowtype;
guest uuid;
stay public.reservations%rowtype;
receipt text := pg_catalog.gen_random_uuid()::text;
guest_email text := pg_catalog.lower(pg_catalog.btrim(p_details->>'email'));
guest_name text := pg_catalog.btrim(p_details->>'name');
guest_phone text := pg_catalog.btrim(p_details->>'phone');
checkin date := (p_details->>'checkIn')::date;
checkout date := (p_details->>'checkOut')::date;
adults integer := (p_details->>'adults')::integer;
children integer := (p_details->>'children')::integer;
breakfast integer := coalesce((p_details->>'breakfast')::integer, 0);
nights integer;
begin
if p_room is null or coalesce(guest_email, '') = '' or coalesce(guest_name, '') = '' or coalesce(guest_phone, '') = '' or checkin is null or checkout is null or adults is null or children is null then
raise exception 'Invalid booking details' using errcode = '22023';
end if;
if checkin < (pg_catalog.now() at time zone coalesce(nullif(p_details->>'timeZone', ''), 'Asia/Makassar'))::date or checkout <= checkin or adults < 1 or children < 0 or breakfast not in (0, adults + children) then
raise exception 'Invalid booking dates or guest count' using errcode = '22023';
end if;
nights := checkout - checkin;
select * into strict room from public.rooms where id = p_room for update;
if room.status in ('maintenance', 'out_of_order') or room.base_price <= 0 or (p_details->>'rate')::numeric is distinct from room.base_price then
raise exception 'Room unavailable or rate changed' using errcode = '22023';
end if;
select g.id into guest from public.guests g where pg_catalog.lower(g.email) = guest_email limit 1;
if guest is null then
insert into public.guests(full_name, email, phone) values (guest_name, guest_email, guest_phone) returning id into guest;
end if;
insert into public.reservations(
    booking_id, booking_reference, guest_id, guest_name, guest_phone, guest_email,
    room_id, room_number, room_type, room_rate, room_total, check_in, check_out,
    adults, children, guest_count, breakfast_included, breakfast_pax, breakfast_price, breakfast_total, status, notes
) values (
    'BK' || pg_catalog.left(receipt, 16), 'BK' || pg_catalog.left(receipt, 16), guest, booking.guest_name, booking.guest_phone, booking.guest_email,
    room.id, room.number, room.type, room.base_price, room.base_price * nights, checkin, checkout,
    booking.adults, booking.children, booking.adults + booking.children, breakfast > 0, breakfast, 50000, 50000::numeric * breakfast * nights, 'confirmed', p_details->>'notes'
    ) returning * into stay;
    return pg_catalog.jsonb_build_object('stay', pg_catalog.to_jsonb(stay));
    end;
    $function$;
    revoke all on function public.chat_create_booking(uuid, jsonb) from public, anon, authenticated;
    grant execute on function public.chat_create_booking(uuid, jsonb) to service_role;
    commit;
