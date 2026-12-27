-- Narrow existing built-in roles. Preserve custom roles and unrelated permissions.
set local lock_timeout='5s';

update public.roles set permissions = '["housekeeping"]'::jsonb where name='housekeeping';
update public.roles set permissions = permissions - 'billing' - 'financial' - 'rooms' - 'reports'
  where name='front_desk';

-- Existing permissive policies may grant ALL. Restrict every write path.
do $$
declare t text; allowed text;
begin
  for t,allowed in select * from (values
    ('roles', 'stay_private.permitted(''*'')'),
    ('user_roles', 'stay_private.permitted(''*'')'),
    ('rooms', 'stay_private.permitted(''rooms'')'),
    ('billing_items', 'stay_private.permitted(''billing'')')
  ) as permissions(tbl, predicate) loop
    execute format('alter policy stay_write on public.%I using (%s) with check (%s)',t,allowed,allowed);
    execute format('alter policy stay_insert_limit on public.%I with check (%s)',t,allowed);
    execute format('alter policy stay_update_limit on public.%I using (%s) with check (%s)',t,allowed,allowed);
    execute format('alter policy stay_delete_limit on public.%I using (%s)',t,allowed);
  end loop;
end $$;

alter policy stay_read on public.user_roles using (user_id=(select auth.uid()) or stay_private.permitted('*'));
alter policy stay_read on public.roles using (stay_private.permitted('*') or id in (
  select role_id from public.user_roles where user_id=(select auth.uid())
));
alter policy stay_read on public.rooms using (stay_private.permitted('rooms','occupancy','billing','guests','dashboard'));
alter policy stay_read on public.custom_room_types using (stay_private.permitted('rooms','occupancy','guests','settings'));
alter policy stay_read on public.hotel_settings using (stay_private.permitted('settings'));
alter policy stay_read on public.invoices using (stay_private.permitted('billing'));
alter policy stay_read on public.billing_items using (stay_private.permitted('billing'));
alter policy stay_read on public.deposits using (stay_private.permitted('billing'));
alter policy stay_read on public.payments using (
  stay_private.permitted('billing') or
  (stay_private.permitted('occupancy','guests') and exists (
    select from public.reservations r where r.id=reservation_id and r.status in ('confirmed','checked-in')
  ))
);
-- Guest links are assigned by the verified account trigger, never a client form.
revoke insert,update on public.guests from authenticated;
grant insert(full_name,email,phone,address,nationality,id_number,created_at,updated_at),
  update(full_name,email,phone,address,nationality,id_number,updated_at) on public.guests to authenticated;

-- Shared image buckets retain public reads. Chat attachments keep their owner checks.
do $$
declare allowed text := $rule$
  (bucket_id <> 'branding' or stay_private.permitted('settings')) and
  (bucket_id <> 'room-images' or stay_private.permitted('rooms'))
$rule$;
begin
  if to_regclass('storage.objects') is not null then
    execute format('create policy stay_asset_insert on storage.objects as restrictive for insert to authenticated with check (%s)',allowed);
    execute format('create policy stay_asset_update on storage.objects as restrictive for update to authenticated using (%s) with check (%s)',allowed,allowed);
    execute format('create policy stay_asset_delete on storage.objects as restrictive for delete to authenticated using (%s)',allowed);
  end if;
end $$;

-- A profile-only edit must not recalculate a legacy receipt.
create or replace function public.calculate_total_amount()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op='UPDATE' and (new.room_rate,new.check_in,new.check_out,new.breakfast_included,new.breakfast_price,new.breakfast_pax,
      new.room_total,new.breakfast_total,new.total_amount,new.total_price)
    is not distinct from (old.room_rate,old.check_in,old.check_out,old.breakfast_included,old.breakfast_price,old.breakfast_pax,
      old.room_total,old.breakfast_total,old.total_amount,old.total_price) then
    return new;
  end if;
  new.room_total := new.room_rate * (new.check_out - new.check_in);
  new.breakfast_total := case when new.breakfast_included
    then new.breakfast_price * new.breakfast_pax * (new.check_out - new.check_in) else 0 end;
  new.total_amount := new.room_total + new.breakfast_total;
  new.total_price := new.total_amount;
  return new;
end $$;

create function stay_private.link_verified_guest(account uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_email text;
  display_name text;
  linked_guest uuid;
begin
  select lower(btrim(u.email)), coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),split_part(u.email,'@',1))
    into v_email,display_name from auth.users u where u.id=account and u.email_confirmed_at is not null;
  if nullif(v_email,'') is null or not exists (
    select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id
    where ur.user_id=account group by ur.user_id having bool_and(r.name='guest')
  ) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_email,0));
  if (select count(*) from auth.users u where lower(btrim(u.email))=v_email)<>1
    or (select count(*) from public.guests g where lower(btrim(g.email))=v_email)>1
    or exists(select from public.guests g where g.user_id=account and lower(btrim(g.email)) is distinct from v_email)
  then return; end if;
  select g.id into linked_guest from public.guests g where lower(btrim(g.email))=v_email for update;
  if found then
    update public.guests set user_id=account where id=linked_guest and (user_id is null or user_id=account);
    if not found then return; end if;
  else
    insert into public.guests(user_id,full_name,email) values(account,left(display_name,100),v_email)
      on conflict(email) do nothing returning id into linked_guest;
    if linked_guest is null then return; end if;
  end if;
  update public.reservations set guest_id=linked_guest
    where guest_id is null and lower(btrim(guest_email))=v_email;
end $$;
revoke all on function stay_private.link_verified_guest(uuid) from public,anon,authenticated,service_role;

create or replace function stay_private.provision_guest()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    insert into public.user_roles(user_id,role_id)
      select new.id,id from public.roles where name='guest' on conflict do nothing;
  end if;
  if new.email_confirmed_at is not null then
    perform stay_private.link_verified_guest(new.id);
  end if;
  return new;
end $$;

do $$
declare account uuid;
begin
  for account in select ur.user_id from public.user_roles ur join public.roles r on r.id=ur.role_id
    group by ur.user_id having bool_and(r.name='guest')
  loop
    perform stay_private.link_verified_guest(account);
  end loop;
end $$;

-- Deleting a linked guest or replacing its email would detach the account or
-- redirect future bookings. Perform account changes via Auth instead.
create function stay_private.keep_guest_link() returns trigger language plpgsql
  set search_path='' as $$
begin
  if old.user_id is not null and (tg_op='DELETE' or
     lower(btrim(new.email)) is distinct from lower(btrim(old.email))) then
    raise exception 'Linked guest: manage the account before changing its email or deleting this profile.' using errcode='23514';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function stay_private.keep_guest_link() from public,anon,authenticated;
create trigger keep_verified_guest_link before delete or update of email on public.guests
  for each row execute function stay_private.keep_guest_link();
