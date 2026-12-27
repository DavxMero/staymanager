-- Policies for the 26 application tables. Do not remove existing site policies.
create schema if not exists stay_private;
revoke all on schema stay_private from public;
grant usage on schema stay_private to authenticated;

create or replace function stay_private.permitted(variadic required text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select from public.user_roles u join public.roles r on r.id=u.role_id
    where u.user_id=auth.uid() and (r.permissions ? '*' or r.permissions ?| required)
  )
$$;
revoke all on function stay_private.permitted(text[]) from public, anon;
grant execute on function stay_private.permitted(text[]) to authenticated;

-- Role provisioning must work even when signup requires email confirmation.
insert into public.roles(name,display_name,permissions) values('guest','Guest','["chatbot"]')
  on conflict(name) do nothing;

create or replace function stay_private.provision_guest()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.user_roles(user_id,role_id)
      select new.id,id from public.roles where name='guest'
      on conflict do nothing;
  end if;
  if new.email_confirmed_at is not null and new.email is not null then
    insert into public.guests(user_id,full_name,email)
      select new.id,coalesce(nullif(new.raw_user_meta_data->>'full_name',''),split_part(new.email,'@',1)),lower(new.email)
      where not exists (select from public.guests where user_id=new.id)
      on conflict(email) do update set user_id=excluded.user_id where public.guests.user_id is null;
  end if;
  return new;
end $$;
revoke all on function stay_private.provision_guest() from public, anon, authenticated;
create trigger stay_provision_guest after insert or update of email_confirmed_at on auth.users
  for each row execute function stay_private.provision_guest();

-- Never let a signup link a profile before confirmation via the older trigger.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users(id,email,full_name,avatar_url)
    values(new.id,new.email,new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'avatar_url')
    on conflict(id) do nothing;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
do $$
begin
  if not exists (select from pg_trigger where tgrelid='auth.users'::regclass and tgname='on_auth_user_created') then
    create trigger on_auth_user_created after insert on auth.users
      for each row execute function public.handle_new_user();
  end if;
end $$;

-- Keep writes to settlement and stock tables behind the server RPCs.
-- Use a restrictive ceiling if the installation has existing permissive policies.
do $$
declare
  t text;
  reading text;
  writing text;
  mode text;
begin
  for t, reading, writing in select * from (values
    ('Chat', 'user_id = auth.uid()', 'user_id = auth.uid()'),
    ('users', 'id = auth.uid()', 'id = auth.uid()'),
    ('user_roles', 'user_id = auth.uid() or stay_private.permitted(''settings'')', 'stay_private.permitted(''settings'')'),
    ('roles', 'true', 'stay_private.permitted(''settings'')'),
    ('hotel_settings', 'true', 'stay_private.permitted(''settings'')'),
    ('profiles', 'user_id = auth.uid() or id = auth.uid() or stay_private.permitted(''staff'',''settings'')', 'stay_private.permitted(''staff'',''settings'')'),
    ('staff_members','stay_private.permitted(''staff'',''dashboard'',''rooms'',''occupancy'')','stay_private.permitted(''staff'')'),
    ('rooms', 'true','stay_private.permitted(''rooms'',''occupancy'')'),
    ('custom_room_types','true','stay_private.permitted(''rooms'',''settings'')'),
    ('service_items','is_available or stay_private.permitted(''operations'',''staff'')','stay_private.permitted(''operations'',''staff'')'),
    ('guests','user_id = auth.uid() or stay_private.permitted(''guests'',''occupancy'',''billing'',''dashboard'')','stay_private.permitted(''guests'',''occupancy'')'),
    ('reservations','stay_private.permitted(''occupancy'',''guests'',''billing'',''dashboard'',''operations'') or guest_id in (select id from public.guests where user_id=auth.uid())',null),
    ('guest_facility_requests','stay_private.permitted(''guests'',''occupancy'',''operations'',''dashboard'') or guest_id in (select id from public.guests where user_id=auth.uid())',null),
    ('guest_facility_items','request_id in (select id from public.guest_facility_requests)',null),
    ('deposits','stay_private.permitted(''guests'',''occupancy'',''billing'')',null),
    ('payments','stay_private.permitted(''guests'',''occupancy'',''billing'')',null),
    ('invoices','stay_private.permitted(''billing'',''occupancy'')','stay_private.permitted(''billing'')'),
    ('billing_items','stay_private.permitted(''billing'',''occupancy'')','stay_private.permitted(''billing'',''occupancy'')'),
    ('expenses','stay_private.permitted(''billing'',''financial'')','stay_private.permitted(''billing'',''financial'')'),
    ('housekeeping_tasks','stay_private.permitted(''rooms'',''occupancy'',''dashboard'')','stay_private.permitted(''rooms'',''occupancy'')'),
    ('room_service_requests','stay_private.permitted(''operations'',''rooms'',''occupancy'')','stay_private.permitted(''operations'',''rooms'',''occupancy'')'),
    ('inventory_items','stay_private.permitted(''operations'')',null),
    ('inventory_purchase_order_items','stay_private.permitted(''operations'')',null),
    ('inventory_purchase_orders','stay_private.permitted(''operations'')',null),
    ('inventory_suppliers','stay_private.permitted(''operations'')',null),
    ('inventory_transactions','stay_private.permitted(''operations'')',null)
  ) as rules(tbl,can_read,can_write) loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to service_role',t);
    execute format('grant select on public.%I to authenticated',t);
    mode := case when exists (select from pg_policies where schemaname='public' and tablename=t and permissive='PERMISSIVE' and cmd in ('ALL','SELECT') and roles && array['public','authenticated']::name[]) then 'restrictive' else 'permissive' end;
    execute format('create policy stay_read on public.%I as %s for select to authenticated using (%s)',t,mode,reading);
    if writing is not null then
      execute format('grant insert,update,delete on public.%I to authenticated',t);
      execute format('create policy stay_write on public.%I for all to authenticated using (%s) with check (%s)',t,writing,writing);
      execute format('create policy stay_insert_limit on public.%I as restrictive for insert to authenticated with check (%s)',t,writing);
      execute format('create policy stay_update_limit on public.%I as restrictive for update to authenticated using (%s) with check (%s)',t,writing,writing);
      execute format('create policy stay_delete_limit on public.%I as restrictive for delete to authenticated using (%s)',t,writing);
    end if;
    if pg_get_serial_sequence(format('public.%I',t),'id') is not null then
      execute format('grant usage on sequence %s to service_role',pg_get_serial_sequence(format('public.%I',t),'id'));
      if writing is not null then
        execute format('grant usage on sequence %s to authenticated',pg_get_serial_sequence(format('public.%I',t),'id'));
      end if;
    end if;
  end loop;
end $$;
grant select (brand_name,brand_logo_url) on public.hotel_settings to anon;
create policy stay_public_branding on public.hotel_settings for select to anon using (true);
