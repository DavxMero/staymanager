-- Run only in an isolated test database after migrations.
begin;
insert into public.roles(name,display_name,permissions) values
 ('super_admin','Admin','["*"]'),('manager','Manager','["rooms","settings","billing"]'),
 ('housekeeping','Housekeeping','["housekeeping"]'),('front_desk','Desk','["occupancy","dashboard","guests"]'),
 ('finance','Finance','["billing","reports"]') on conflict(name) do nothing;

insert into public.guests(full_name,email) values('Existing','Guest1@example.test');
insert into auth.users(id,email,raw_user_meta_data)
select ('20000000-0000-4000-8000-00000000000'||n)::uuid,'guest'||n||'@example.test','{}'
  from generate_series(1,6) n;
do $$ begin
  assert not exists(select from public.guests where user_id is not null), 'Linked before verification';
end $$;
update auth.users set email_confirmed_at=now() where email like 'guest%@example.test';
update auth.users set email_confirmed_at=now() where email='guest1@example.test';
do $$ begin
  assert (select count(*)=6 from public.guests where user_id is not null), 'Duplicate guest on confirmation';
  assert exists(select from public.guests where full_name='Existing' and user_id is not null), 'Existing profile lost';
end $$;
insert into public.user_roles(user_id,role_id)
select ('20000000-0000-4000-8000-00000000000'||n)::uuid,r.id from
 (values(2,'housekeeping'),(3,'manager'),(4,'front_desk'),(5,'finance'),(6,'super_admin')) a(n,role_name)
join public.roles r on r.name=role_name;
insert into public.custom_room_types(name) values('QA');
insert into public.rooms(type,number,floor,base_price) values('QA','QA-00',0,150000);
set local role authenticated;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
do $$ begin
  assert (select count(*)=1 from public.guests);
  assert not exists(select from public.hotel_settings);
  assert not exists(select from public.rooms);
  assert not exists(select from public.user_roles where user_id<>auth.uid());
  assert (select count(*)=1 from public.roles);
  assert not has_column_privilege('authenticated','public.guests','user_id','update');
end $$;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000002';
do $$ begin
  assert stay_private.permitted('housekeeping') and not stay_private.permitted('occupancy','rooms','billing','guests');
  assert not exists(select from public.guests where user_id<>auth.uid());
  assert not exists(select from public.rooms);
  update public.rooms set status='maintenance';
  assert not found;
end $$;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000003';
do $$ begin
  assert stay_private.permitted('settings') and not stay_private.permitted('*');
  assert exists(select from public.hotel_settings);
  update public.roles set display_name='test';
  assert not found, 'Manager edited roles';
  delete from public.user_roles where user_id=auth.uid();
  assert not found, 'Manager removed membership';
  begin
    insert into public.user_roles(user_id,role_id) select auth.uid(),id from public.roles where name='manager';
    raise exception 'Role assignment was not blocked';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000004';
do $$ begin
  assert stay_private.permitted('occupancy') and not stay_private.permitted('billing','rooms','reports','financial');
  assert exists(select from public.rooms);
  update public.rooms set base_price=1;
  assert not found, 'Front desk changed rate';
end $$;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000005';
do $$ begin
  assert stay_private.permitted('billing') and not stay_private.permitted('settings','occupancy','rooms');
end $$;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000006';
do $$ begin
  assert stay_private.permitted('*') and (select count(*)>=6 from public.roles);
  update public.roles set display_name='Test Housekeeping' where name='housekeeping';
  assert found;
end $$;
select 'RBAC and guest confirmation assertions passed' as result;
rollback;
