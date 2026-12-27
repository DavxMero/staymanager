begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
select ('30000000-0000-4000-8000-00000000000'||n)::uuid,'till'||n||'@example.test',now(),'{}' from generate_series(1,6)n;
insert into public.user_roles(user_id,role_id)
select ('30000000-0000-4000-8000-00000000000'||n)::uuid,r.id from
 (values(2,'housekeeping'),(3,'manager'),(4,'front_desk'),(5,'finance'),(6,'super_admin')) a(n,role_name)
join public.roles r on r.name=role_name;
set local role authenticated;
do $$
declare result jsonb;
begin
 for i in 1..6 loop
  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-00000000000'||i,true);
  begin
   result:=public.till();
   assert i>2, 'Guest or cleaner got access';
  exception when insufficient_privilege then assert i<=2,'Operator blocked'; end;
 end loop;
 begin
  delete from public.user_roles where user_id=auth.uid() and role_id in (select id from public.roles where name='super_admin');
  raise exception 'Self removal allowed';
 exception when check_violation then null; end;
 perform public.till('open',null,50000);
 begin
  perform public.till('open',null,50000);
  raise exception 'Duplicate open';
 exception when raise_exception then assert sqlerrm='A shift is already open'; end;
end $$;
reset role;
do $$
declare expense integer;
begin
 insert into public.expenses(expense_date,category,amount,description,status) values(current_date,'other',10000,'QA','paid') returning id into expense;
 begin
  delete from public.expenses where id=expense;
  raise exception 'Paid expense removed';
 exception when check_violation then null; end;
end $$;
do $$
declare room uuid; today date:=(now() at time zone 'Asia/Makassar')::date;
begin
 insert into public.custom_room_types(name,base_price) values('Till QA',300000);
 insert into public.rooms(number,type,floor,base_price) values('TILL-A','Till QA',1,300000) returning id into room;
 perform public.settle_stay('walkin',room,null,400000,'cash',null,jsonb_build_object('name','Till Test','phone','0800000000','email','till@example.test','rate',300000,'adults',1,'children',0,'breakfast',0,'checkIn',today,'checkOut',today+1));
 begin
  update public.rooms set status='available' where id=room;
  raise exception 'Occupied room released';
 exception when check_violation then null; end;
end $$;
set local role authenticated;
set local request.jwt.claim.sub='30000000-0000-4000-8000-000000000004';
do $$
declare result jsonb:=public.till(); drawer bigint:=(result->>'shift')::bigint;
begin
 assert (result->>'expected')::numeric=350000,'Deposit counted as revenue';
 begin
  perform public.till('close',drawer,350000,null,0);
  raise exception 'Stale close';
 exception when raise_exception then assert sqlerrm='Till changed. Refresh and recount.'; end;
 result:=public.till('out',drawer,10000,'Transfer to safe',(result->>'revision')::bigint);
 assert (result->>'expected')::numeric=340000;
 begin
  perform public.till('close',drawer,339000,null,(result->>'revision')::bigint);
  raise exception 'Unexplained difference';
 exception when raise_exception then assert sqlerrm='Please explain this difference or movement'; end;
 result:=public.till('close',drawer,339000,'Short by 1000',(result->>'revision')::bigint);
 assert result->>'shift' is null and (result->'history'->0->>'counted')::numeric=339000;
end $$;
select 'Six operator roles, room guard and cash reconciliation passed';
rollback;
