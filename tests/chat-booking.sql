-- Local integration test. No Gemini API key or real guest data is required.
begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
  values ('10000000-0000-4000-8000-000000000003','chat@example.test',now(),'{}');
set local role service_role;
do $$
declare
  rid uuid;
  guest_user constant uuid := '10000000-0000-4000-8000-000000000003';
  stay jsonb;
  details jsonb;
  tomorrow date := (now() at time zone 'Asia/Makassar')::date + 1;
begin
  insert into public.custom_room_types(name,base_price,max_occupancy) values ('Chat Suite',300000,2);
  insert into public.rooms(number,type,floor,base_price) values ('CHAT-01','Chat Suite',1,300000) returning id into rid;
  details := jsonb_build_object('name','Chat Guest','phone','0800000000','email','chat@example.test',
    'rate',300000,'checkIn',tomorrow,'checkOut',tomorrow+2,'adults',1,'children',1,'breakfast',2);
  begin
    perform public.chat_create_booking(rid,details||'{"rate":1}'::jsonb);
    raise exception 'Stale quote accepted';
  exception when invalid_parameter_value then null;
  end;
  stay := public.chat_create_booking(rid,details)->'stay';
  assert (stay->>'total_amount')::numeric=800000, 'Wrong room or breakfast charge';
  assert stay->>'payment_status'='pending', 'No payment has been verified';
  assert (select user_id=guest_user from public.guests where id=(stay->>'guest_id')::uuid), 'Wrong guest';
  assert (select status='available' from public.rooms where id=rid), 'Future booking changed room';
  begin
    perform public.chat_create_booking(rid,details);
    raise exception 'Duplicate booking accepted';
  exception when exclusion_violation then null;
  end;
  begin
    perform public.chat_cancel_booking(stay->>'booking_reference','other@example.test',guest_user,'Test');
    raise exception 'Wrong guest cancellation accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.chat_cancel_booking(stay->>'booking_reference','chat@example.test',guest_user,'Test');
  assert (select status='cancelled' and cancelled_by=guest_user from public.reservations where id=(stay->>'id')::uuid);
  assert (select status='available' from public.rooms where id=rid);
end $$;
select 'chat booking and cancellation assertions passed' as result;
rollback;
