-- One calculation per write. Totals exclude the refundable security deposit.
drop trigger if exists trigger_sync_breakfast_total on public.reservations;
drop trigger if exists trigger_sync_room_total on public.reservations;
drop trigger if exists trigger_sync_total_amount on public.reservations;

create or replace function public.calculate_total_amount()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.room_total := new.room_rate * (new.check_out - new.check_in);
  new.breakfast_total := case when new.breakfast_included
    then new.breakfast_price * new.breakfast_pax * (new.check_out - new.check_in) else 0 end;
  new.total_amount := new.room_total + new.breakfast_total;
  new.total_price := new.total_amount;
  return new;
end $$;

alter function public.create_housekeeping_task_on_checkout() set search_path = pg_catalog, public;

-- A confirmed booking owns a date range, not the current physical room status.
drop trigger if exists trigger_update_room_on_reservation_cancel on public.reservations;
drop trigger if exists trigger_update_room_on_reservation_delete on public.reservations;
create or replace function public.update_room_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = new.status and old.room_id is not distinct from new.room_id then
    return new;
  end if;
  if tg_op <> 'INSERT' and old.status = 'checked-in' then
    update public.rooms set status = 'cleaning'
      where id = old.room_id and status = 'occupied'
        and not exists (select from public.reservations where room_id = old.room_id and status = 'checked-in');
  end if;
  if tg_op <> 'DELETE' and new.status = 'checked-in' then
    update public.rooms set status = 'occupied' where id = new.room_id and status = 'available';
    if not found then raise exception 'Room is not ready for check-in'; end if;
  end if;
  return null;
end $$;
drop trigger if exists trigger_update_room_status on public.reservations;
create trigger trigger_update_room_status after insert or update or delete on public.reservations
  for each row execute function public.update_room_status();

create or replace function public.update_room_status_on_task_complete()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'completed' and old.status <> 'completed' then
    update public.rooms r set status = case when exists (
      select from public.reservations where room_id = r.id and status = 'checked-in'
    ) then 'occupied' else 'available' end
    where r.id = new.room_id and r.status = 'cleaning' and new.task_type in ('checkout','deep','daily');
  end if;
  return new;
end $$;

alter table public.hotel_settings add column if not exists property_info jsonb not null default '{}';
alter table public.hotel_settings add column if not exists chat_config jsonb not null default '{}';
insert into public.hotel_settings(brand_name) select 'StayManager' where not exists (select from public.hotel_settings);

-- These RPCs are only called by permission-checked server code.
-- Saving and receiving take the same header lock. Replace items and totals together.
create or replace function public.save_order(p_order bigint,p_actor uuid,p_data jsonb)
returns public.inventory_purchase_orders language plpgsql security invoker set search_path = '' as $$
declare
  po public.inventory_purchase_orders;
begin
  if p_order is not null then
    select * into po from public.inventory_purchase_orders where id=p_order for update;
    if not found or po.status='received' then raise exception 'Order unavailable or already received'; end if;
  end if;
  po.po_number := coalesce(trim(p_data->>'po_number'),po.po_number);
  po.supplier_id := coalesce((p_data->>'supplier_id')::bigint,po.supplier_id);
  po.status := coalesce(p_data->>'status',po.status,'draft');
  if coalesce(po.po_number,'')='' or po.supplier_id is null or po.status='received' then
    raise exception 'Invalid purchase order';
  end if;
  if p_data ? 'notes' then po.notes := p_data->>'notes'; end if;
  if p_data ? 'expected_delivery_date' then
    po.expected_delivery_date := nullif(p_data->>'expected_delivery_date','')::date;
  end if;
  if p_order is null then
    insert into public.inventory_purchase_orders(po_number,supplier_id,status,notes,expected_delivery_date,created_by)
      values(po.po_number,po.supplier_id,po.status,po.notes,po.expected_delivery_date,p_actor) returning id into p_order;
  else
    update public.inventory_purchase_orders set po_number=po.po_number,supplier_id=po.supplier_id,
      status=po.status,notes=po.notes,expected_delivery_date=po.expected_delivery_date where id=p_order;
  end if;
  if p_data ? 'items' then
    if jsonb_typeof(p_data->'items') <> 'array' then raise exception 'Invalid purchase order items'; end if;
    delete from public.inventory_purchase_order_items where po_id=p_order;
    insert into public.inventory_purchase_order_items(po_id,item_id,quantity_ordered,unit_cost)
      select p_order,item_id,quantity_ordered,unit_cost
      from jsonb_to_recordset(p_data->'items') as x(item_id bigint,quantity_ordered numeric,unit_cost numeric)
      where quantity_ordered>0 and trunc(quantity_ordered)=quantity_ordered and unit_cost>=0;
    if (select count(*) from public.inventory_purchase_order_items where po_id=p_order) <> jsonb_array_length(p_data->'items') then
      raise exception 'Invalid purchase order items';
    end if;
  end if;
  update public.inventory_purchase_orders
    set total_amount=(select coalesce(sum(total_cost),0) from public.inventory_purchase_order_items where po_id=p_order),
        updated_at=now() where id=p_order returning * into po;
  return po;
end $$;
revoke all on function public.save_order(bigint,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.save_order(bigint,uuid,jsonb) to service_role;

create or replace function public.receive_order(p_order bigint, p_actor uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  po public.inventory_purchase_orders;
  line public.inventory_purchase_order_items;
begin
  select * into strict po from public.inventory_purchase_orders where id = p_order for update;
  if po.status in ('received','cancelled') then raise exception 'Order already received or cancelled'; end if;
  for line in select * from public.inventory_purchase_order_items where po_id = p_order order by item_id for update loop
    if line.quantity_ordered <= 0 or trunc(line.quantity_ordered) <> line.quantity_ordered
       or coalesce(line.quantity_received,0) <> 0 then raise exception 'Invalid order quantity'; end if;
    update public.inventory_items set current_stock = current_stock + line.quantity_ordered,
      status = case when current_stock + line.quantity_ordered <= min_stock then 'low-stock' else 'in-stock' end,
      last_restocked = now(), updated_at = now()
      where id = line.item_id and status is distinct from 'discontinued';
    if not found then raise exception 'Inventory item unavailable'; end if;
    insert into public.inventory_transactions(item_id, transaction_type, quantity, unit_cost, reference_type, reference_id, created_by)
      values(line.item_id, 'in', line.quantity_ordered, line.unit_cost, 'purchase_order', po.po_number, p_actor);
    update public.inventory_purchase_order_items set quantity_received = line.quantity_ordered where id = line.id;
  end loop;
  if not found then raise exception 'No items to receive'; end if;
  update public.inventory_purchase_orders set status = 'received', updated_at = now() where id = p_order;
end $$;
revoke all on function public.receive_order(bigint,uuid) from public, anon, authenticated;
grant execute on function public.receive_order(bigint,uuid) to service_role;

-- Preserve the original amount on legacy receipts when separating a deposit.
alter table public.payments add column if not exists deposit_component numeric(10,2)
  not null default 0 check (deposit_component >= 0 and deposit_component <= amount);

alter table public.billing_items add column if not exists invoice_id integer references public.invoices(id);
alter table public.payments add column if not exists invoice_id integer references public.invoices(id);
alter table public.payments add column if not exists non_room_amount numeric(10,2)
  not null default 0 check (non_room_amount >= 0 and non_room_amount <= amount);
create index if not exists billing_items_invoice_idx on public.billing_items(invoice_id);
create unique index if not exists manual_invoice_receipt_idx on public.payments(invoice_id)
  where invoice_id is not null and status='completed';

-- Run under the same reservation lock when settling. Older receipts may include
-- a deposit inside the room payment. Do not assume one was paid without evidence.
create or replace function public.stay_balance(p_id uuid)
returns table(paid numeric, held numeric, outstanding numeric, extras numeric)
language sql stable security invoker set search_path = '' as $$
  select least(p.total, r.total_amount),
    case when r.status in ('confirmed','checked-in') then d.total + greatest(0, p.total - r.total_amount) else 0 end,
    greatest(0,r.total_amount - p.total), b.total
  from public.reservations r
  cross join lateral (select coalesce(sum(amount - deposit_component - non_room_amount),0) total from public.payments
    where reservation_id=r.id and status='completed') p
  cross join lateral (select coalesce(sum(amount),0) total from public.deposits
    where reservation_id=r.id and status='collected') d
  cross join lateral (select coalesce(sum(total_price),0) total from public.billing_items
    where reservation_id=r.id and status='pending') b
  where r.id=p_id
$$;
revoke all on function public.stay_balance(uuid) from public, anon, authenticated;
grant execute on function public.stay_balance(uuid) to service_role;

create or replace function public.settle_stay(
  p_action text, p_room uuid, p_reservation uuid, p_amount numeric, p_method text, p_actor uuid, p_details jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  room public.rooms;
  stay public.reservations;
  inv public.invoices;
  balance record;
  guest uuid;
  staff_profile uuid;
  legacy_receipt public.payments;
  legacy_deposit numeric;
  deposit_due numeric := 0;
  deposit_used numeric := 0;
  refund numeric := 0;
  forfeited numeric := 0;
  charge numeric := 0;
  cash_due numeric := 0;
  security_deposit constant numeric := 100000;
  receipt text := gen_random_uuid()::text;
  arriving boolean := p_action in ('walkin','checkin');
  today date := (now() at time zone coalesce(nullif(p_details->>'timeZone',''),'Asia/Makassar'))::date;
  bills jsonb;
begin
  if p_action not in ('reserve','walkin','checkin','checkout') or p_action is null or p_amount is null or p_amount < 0 then
    raise exception 'Invalid settlement';
  end if;
  select id into staff_profile from public.profiles where user_id=p_actor or id=p_actor order by (user_id=p_actor) desc nulls last limit 1;
  select * into strict room from public.rooms where id=p_room for update;
  if p_action in ('reserve','walkin') then
    if room.status in ('maintenance','out_of_order') or room.base_price <= 0 then raise exception 'Room unavailable'; end if;
    if (p_details->>'checkIn')::date < today or (p_details->>'rate')::numeric is distinct from room.base_price then
      raise exception 'Dates or room rate changed. Refresh and retry.';
    end if;
    if coalesce(p_details->>'email','') <> '' then
      select id into guest from public.guests where email=lower(p_details->>'email');
    elsif coalesce(p_details->>'phone','') <> '' then
      select id into guest from public.guests where phone=p_details->>'phone' and full_name=p_details->>'name' limit 1;
    end if;
    if guest is null then
      insert into public.guests(full_name,email,phone)
        values(p_details->>'name',nullif(lower(p_details->>'email'),''),p_details->>'phone') returning id into guest;
    end if;
    insert into public.reservations(booking_id, booking_reference, guest_id, guest_name, guest_phone, guest_email,
      room_id, room_number, room_type, room_rate, check_in, check_out, adults, children, guest_count,
      breakfast_included,breakfast_pax,breakfast_price,status,notes)
    values('BK'||left(receipt,16),'BK'||left(receipt,16),guest,p_details->>'name',p_details->>'phone',nullif(lower(p_details->>'email'),''),
      room.id,room.number,room.type,room.base_price,(p_details->>'checkIn')::date,(p_details->>'checkOut')::date,
      (p_details->>'adults')::int,(p_details->>'children')::int,(p_details->>'adults')::int+(p_details->>'children')::int,
      (p_details->>'breakfast')::int>0,(p_details->>'breakfast')::int,50000,'confirmed',p_details->>'notes')
    returning * into stay;
  else
    select * into strict stay from public.reservations where id=p_reservation and room_id=p_room for update;
  end if;

  if exists (select from public.invoices where reservation_id=stay.id and status in ('draft','sent','overdue')) then
    raise exception 'Settle the open invoice in Billing first';
  end if;
  perform 1 from public.billing_items where reservation_id=stay.id and status='pending' for update;
  select * into strict balance from public.stay_balance(stay.id);
  if balance.held > security_deposit then raise exception 'Review excess payments before continuing'; end if;
  if p_action in ('checkin','checkout') and balance.held > 0 then
    select balance.held - coalesce(sum(amount),0) into legacy_deposit from public.deposits
      where reservation_id=stay.id and status='collected';
    if legacy_deposit > 0 then
      -- Only classify a full, identifiable old check-in deposit automatically.
      select * into legacy_receipt from public.payments where reservation_id=stay.id
        and status='completed' and notes like 'Check-in payment - Room %' and amount >= legacy_deposit
        and deposit_component=0 order by payment_date desc limit 1 for update;
      if not found or legacy_deposit <> security_deposit then
        raise exception 'Review excess payments before continuing';
      end if;
      update public.payments set deposit_component=legacy_deposit where id=legacy_receipt.id;
      insert into public.deposits(reservation_id,amount,payment_method,payment_reference,collected_at,notes)
        values(stay.id,legacy_deposit,legacy_receipt.payment_method,legacy_receipt.transaction_id,
          legacy_receipt.payment_date,'Deposit from legacy check-in receipt '||legacy_receipt.id);
    end if;
  end if;
  if p_action='reserve' then
    if p_amount > stay.total_amount + security_deposit then raise exception 'Payment exceeds booking balance'; end if;
    deposit_due := greatest(0, p_amount - stay.total_amount);
    cash_due := p_amount - deposit_due;
  elsif arriving then
    if stay.status <> 'confirmed' or today < stay.check_in or today >= stay.check_out then
      raise exception 'Check-in requires a confirmed reservation for today';
    end if;
    deposit_due := security_deposit - balance.held;
    cash_due := balance.outstanding;
    charge := stay.total_amount;
  else
    if stay.status <> 'checked-in' then raise exception 'Guest is not checked in'; end if;
    select coalesce(jsonb_agg(to_jsonb(b)),'[]') into bills from public.billing_items b
      where reservation_id=stay.id and status='pending';
    charge := balance.outstanding + balance.extras + coalesce((p_details->>'penalty')::numeric,0);
    if coalesce((p_details->>'refund')::boolean,true) then
      deposit_used := least(charge,balance.held);
      refund := balance.held - deposit_used;
    else
      forfeited := balance.held;
    end if;
    cash_due := charge - deposit_used;
    update public.deposits set status=case when forfeited>0 then 'forfeited' when refund>0 then 'refunded' else 'applied' end,
      refunded_at=case when refund>0 then now() end, refunded_by=case when refund>0 then staff_profile end,
      notes=concat_ws(' ',notes,'Applied '||deposit_used,'Refunded '||refund,'Forfeited '||forfeited)
      where reservation_id=stay.id and status='collected';
    update public.billing_items set status='paid', billed_at=now() where reservation_id=stay.id and status='pending';
  end if;

  if cash_due + deposit_due <> p_amount then raise exception 'Balance changed. Refresh and verify amount.'; end if;
  if p_amount>0 and coalesce(p_method,'') not in ('cash','transfer','card','credit-card','qris','ewallet') then
    raise exception 'Payment method required';
  end if;
  if deposit_due>0 then
    insert into public.deposits(reservation_id, amount, payment_method, payment_reference, collected_by)
      values(stay.id,deposit_due,p_method,receipt,staff_profile);
  end if;
  if cash_due>0 then
    insert into public.payments(reservation_id, amount, payment_method, transaction_id, notes)
      values(stay.id,cash_due,p_method,receipt,p_action);
  end if;
  if deposit_used + forfeited > 0 then
    insert into public.payments(reservation_id,amount,payment_method,transaction_id,notes)
      values(stay.id,deposit_used + forfeited,'deposit','DEP-'||receipt,'Deposit applied or forfeited');
  end if;
  update public.reservations set
    status=case when arriving then 'checked-in' when p_action='checkout' then 'checked-out' else 'confirmed' end,
    actual_check_in=case when arriving then now() else actual_check_in end,
    actual_check_out=case when p_action='checkout' then now() else actual_check_out end,
    payment_status=case when p_action<>'reserve' or cash_due>=stay.total_amount then 'paid'
      when cash_due>0 then 'partial' else 'pending' end,
    updated_at=now()
    where id=stay.id returning * into stay;
  -- Reuse an existing manually settled room invoice at arrival.
  if arriving and balance.outstanding=0 then
    select i.* into inv from public.invoices i join public.payments p on p.invoice_id=i.id
      where i.reservation_id=stay.id and i.status='paid' and p.status='completed'
        and p.amount>p.non_room_amount limit 1;
  end if;
  if p_action <> 'reserve' and inv.id is null then
    insert into public.invoices(invoice_number,reservation_id,guest_id,subtotal,total_amount,status,
      payment_method,payment_reference,paid_at,issue_date,due_date,created_by,notes)
    values('INV-'||receipt,stay.id,stay.guest_id,charge+forfeited,charge+forfeited,'paid',
      case when p_amount>0 then p_method when deposit_used+forfeited>0 then 'deposit' else 'prepaid' end,
      receipt,now(),today,today,staff_profile,p_action||' room '||room.number)
    returning * into inv;
    if p_action='checkout' then
      update public.billing_items set invoice_id=inv.id
        where reservation_id=stay.id and id in (select (e->>'id')::integer from jsonb_array_elements(bills) e);
    end if;
  end if;
  return jsonb_build_object('invoice',to_jsonb(inv),'stay',to_jsonb(stay),'bills',bills,
    'received',p_amount,'held',balance.held+deposit_due,'used',deposit_used,'refund',refund,'forfeited',forfeited);
end $$;
revoke all on function public.settle_stay(text,uuid,uuid,numeric,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.settle_stay(text,uuid,uuid,numeric,text,uuid,jsonb) to service_role;

-- A guest's service request and its bill are one operation.
create or replace function public.order_service(p_reservation uuid,p_service integer,p_quantity integer,p_notes text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  stay public.reservations;
  item public.service_items;
  request_id uuid;
begin
  select * into strict stay from public.reservations where id=p_reservation and status='checked-in' for update;
  select * into strict item from public.service_items where id=p_service and is_available and is_active;
  if p_quantity not between 1 and 100 or item.price < 0 then raise exception 'Invalid order'; end if;
  insert into public.guest_facility_requests(guest_id,reservation_id,room_id,service_type,description,notes,total_cost)
    values(stay.guest_id,stay.id,stay.room_id,item.category,item.name||' (Qty: '||p_quantity||')',p_notes,item.price*p_quantity)
    returning id into request_id;
  insert into public.billing_items(reservation_id,guest_id,room_id,item_name,category,quantity,unit_price,total_price,notes)
    values(stay.id,stay.guest_id,stay.room_id,item.name,item.category,p_quantity,item.price,item.price*p_quantity,'Ref Request #'||request_id);
  return request_id;
end $$;
revoke all on function public.order_service(uuid,integer,integer,text) from public, anon, authenticated;
grant execute on function public.order_service(uuid,integer,integer,text) to service_role;
