begin;
do $$
declare
  room uuid;
  booking uuid;
  day date := (now() at time zone 'Asia/Makassar')::date + 2;
  deadline timestamptz := ((day+1)+time '02:00') at time zone 'Asia/Makassar';
begin
  insert into public.custom_room_types(name,base_price,max_occupancy) values ('Arrival Suite',300000,2);
  insert into public.rooms(number,type,floor,base_price) values ('ARR-01','Arrival Suite',1,300000) returning id into room;
  select (public.chat_create_booking(room,jsonb_build_object('name','Test','phone','0800000000','email','arrival@example.test',
    'rate',300000,'checkIn',day,'checkOut',day+2,'adults',1,'children',0,'breakfast',0))->'stay'->>'id')::uuid into booking;
  assert stay_private.cancel_missed_arrivals(deadline-interval '1 second')=0;
  update public.reservations set arrival_confirmed_at=now() where id=booking;
  assert stay_private.cancel_missed_arrivals(deadline)=0;
  update public.reservations set arrival_confirmed_at=null,payment_status='paid' where id=booking;
  assert stay_private.cancel_missed_arrivals(deadline)=0;
  update public.reservations set payment_status='pending' where id=booking;
  assert stay_private.cancel_missed_arrivals(deadline)=1;
  assert stay_private.cancel_missed_arrivals(deadline)=0;
  assert exists(select from public.reservations where id=booking and status='cancelled' and auto_cancelled_at=deadline);
end $$;
select 'Arrival deadline assertions passed';
rollback;
