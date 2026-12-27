begin;
do $$
declare
 today date:=(now() at time zone 'Asia/Makassar')::date;
 who uuid:=gen_random_uuid();
 room uuid;
 stay uuid;
 details jsonb;
begin
 insert into public.custom_room_types(name,base_price) values('Desk QA',300000);
 insert into public.rooms(number,type,floor,base_price) values('DESK-A','Desk QA',1,300000) returning id into room;
 details:=jsonb_build_object('name','Desk Test','phone','0800000000','email','desk@example.test','rate',300000,'adults',1,'children',0,'breakfast',0,'checkIn',today,'checkOut',today+1);
 stay:=(public.settle_stay('walkin',room,null,400000,'cash',null,details)->'stay'->>'id')::uuid;
 assert exists(select from stay_private.desk_queue(((today+1)+time '12:59') at time zone 'Asia/Makassar') q where q.id=stay and stage='Due Out');
 assert exists(select from stay_private.desk_queue(((today+1)+time '13:00') at time zone 'Asia/Makassar') q where q.id=stay and stage='Overdue');
 assert (public.desk_overview()->'queue'->0->>'held')::numeric=100000;
 perform public.desk_change(stay,who,'extend',today+1,(today+2)::text,300000);
 assert (select outstanding=300000 and held=100000 from public.stay_balance(stay));
 perform public.chat_create_booking(room,details||jsonb_build_object('checkIn',today+2,'checkOut',today+4));
 begin
   perform public.desk_change(stay,who,'extend',today+2,(today+3)::text,300000);
   raise exception 'Overlap accepted';
 exception when exclusion_violation then null; end;
 perform public.settle_stay('checkout',room,stay,200000,'cash',null,'{"refund":true}');
 assert (select status='cleaning' from public.rooms where id=room);
 assert (select count(*)=1 from public.housekeeping_tasks where room_id=room and task_type='checkout');
 update public.hotel_settings set property_info='{"lateFee":"50000","graceMinutes":"0","checkOut":"00:01"}';
 insert into public.rooms(number,type,floor,base_price) values('DESK-B','Desk QA',1,300000) returning id into room;
 stay:=(public.settle_stay('walkin',room,null,400000,'cash',null,details)->'stay'->>'id')::uuid;
 update public.reservations set check_in=today-1,check_out=today where id=stay;
 if (now() at time zone 'Asia/Makassar')::time<time '23:59' then
   perform public.desk_change(stay,who,'late',today,'23:59',50000);
   assert (select extras=50000 from public.stay_balance(stay));
   begin
    perform public.chat_create_booking(room,details);
    raise exception 'Late checkout conflict accepted';
   exception when exclusion_violation then null; end;
 end if;
 update public.hotel_settings set property_info='{"securityDeposit":"50000"}';
 insert into public.rooms(number,type,floor,base_price) values('DESK-C','Desk QA',1,300000) returning id into room;
 stay:=(public.settle_stay('walkin',room,null,350000,'cash',null,details)->'stay'->>'id')::uuid;
 assert (select held=50000 from public.stay_balance(stay));
 update public.hotel_settings set property_info='{}';
 assert (select required_deposit=50000 from public.reservations where id=stay);
 perform stay_private.night_audit();
 perform stay_private.night_audit();
 assert (select count(*)=1 from stay_private.night_audits);
end $$;
select 'Desk operations assertions passed';
rollback;
