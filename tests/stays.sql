-- Only run on an isolated test database with the application migrations installed.
begin;
set local role service_role;
do $$
declare
  rid uuid;
  booking uuid;
  future_booking uuid;
  sale jsonb;
  item int;
  invoice integer;
  po bigint;
  supplier bigint;
  other_item int;
  payload jsonb;
  service int;
  staff int;
  request bigint;
  today date := (now() at time zone 'Asia/Makassar')::date;
begin
  insert into public.custom_room_types(name,base_price) values ('Test Suite',300000);
  insert into public.rooms(number,type,floor,base_price) values ('TEST-01','Test Suite',1,300000) returning id into rid;
  payload := jsonb_build_object('name','Test Guest','email','guest@example.test','rate',300000,
    'adults',1,'children',0,'breakfast',0,'checkIn',today,'checkOut',today+1);
  insert into public.staff_members(full_name,role) values('Test Cleaner','housekeeper') returning id into staff;
  insert into public.room_service_requests(room_number,room_id,guest_name,service_type,description)
    values('TEST-01',rid,'Test Guest','cleaning','Test') returning id into request;
  update public.room_service_requests set status='completed' where id=request;
  assert (select completed_at is not null from public.room_service_requests where id=request);
  sale := public.settle_stay('reserve',rid,null,400000,'cash',null,payload);
  booking := (sale->'stay'->>'id')::uuid;
  assert (select status='available' from public.rooms where id=rid), 'Booking must not occupy room';
  begin
    delete from public.rooms where id=rid;
    raise exception 'Deleted a room with a confirmed reservation';
  exception when foreign_key_violation then
    assert sqlerrm like 'Cancel or complete active reservations%';
  end;
  begin
    delete from public.guests where id=(select guest_id from public.reservations where id=booking);
    raise exception 'Deleted a guest with a confirmed reservation';
  exception when foreign_key_violation then
    assert sqlerrm like 'Cancel or complete active reservations%';
  end;
  insert into public.payments(reservation_id,amount,status,payment_method) values(booking,200000,'failed','cash');
  assert (select paid=300000 and held=100000 from public.stay_balance(booking)), 'Deposit or failed payment counted as revenue';
  sale := public.settle_stay('checkin',rid,booking,0,'',null,'{}');
  assert (select count(*)=1 from public.payments where reservation_id=booking and status='completed'), 'Duplicate payment';
  assert (select status='occupied' from public.rooms where id=rid), 'Check-in failed';
  perform public.run_daily_housekeeping_tasks();
  update public.housekeeping_tasks set status='completed' where room_id=rid and task_type='daily';
  assert (select status='occupied' from public.rooms where id=rid), 'Daily cleaning released an occupied room';

  begin
    perform public.settle_stay('reserve',rid,null,0,'',null,payload);
    raise exception 'Overlapping booking succeeded';
  exception when exclusion_violation then null;
  end;
  sale := public.settle_stay('reserve',rid,null,0,'',null,payload||jsonb_build_object('checkIn',today+1,'checkOut',today+3));
  future_booking := (sale->'stay'->>'id')::uuid;
  update public.reservations set check_out=today+4 where id=future_booking;
  assert (select room_total=900000 and total_amount=900000 and total_price=900000 from public.reservations where id=future_booking),
    'Date change left stale totals';
  update public.reservations set status='cancelled' where id=future_booking;
  assert (select status='occupied' from public.rooms where id=rid), 'Cancellation changed occupied room';

  insert into public.service_items(name,category,price) values('Test meal','food',75000) returning id into service;
  perform public.order_service(booking,service,2,'Test food order');
  assert (select extras=150000 from public.stay_balance(booking)), 'Missing extra charges';
  begin
    perform public.settle_stay('checkout',rid,booking,0,'cash',null,'{"refund":true}');
    raise exception 'Wrong checkout amount accepted';
  exception when raise_exception then
    if sqlerrm not like 'Balance changed%' then raise; end if;
  end;
  assert (select held=100000 and extras=150000 from public.stay_balance(booking)), 'Checkout did not roll back';
  sale := public.settle_stay('checkout',rid,booking,50000,'cash',null,'{"refund":true}');
  assert (sale->>'used')::numeric=100000 and (sale->>'received')::numeric=50000;
  assert (select status='cleaning' from public.rooms where id=rid), 'No cleaning after checkout';
  assert (select sum(amount)=450000 from public.payments where reservation_id=booking and status='completed'), 'Payments incorrect';
  assert (select sum(total_amount)=450000 from public.invoices where reservation_id=booking), 'Invoices incorrect';
  assert (select not task_created from public.create_checkout_cleaning_task(rid)), 'Duplicate task';
  perform public.complete_checkout_cleaning(rid,staff);
  assert (select count(*)=1 and bool_and(staff_id=staff and assigned_to='Test Cleaner' and status='completed')
    from public.housekeeping_tasks where room_id=rid and task_type='checkout'), 'Invalid cleaning log';
  assert (select status='available' from public.rooms where id=rid);
  sale := public.settle_stay('walkin',rid,null,400000,'cash',null,payload);
  booking := (sale->'stay'->>'id')::uuid;
  sale := public.settle_stay('checkout',rid,booking,0,'',null,'{"refund":true}');
  assert (sale->>'refund')::numeric=100000, 'Full deposit refund missing';

  assert (select held=0 from public.stay_balance(booking)), 'Returned deposit still held';
  update public.housekeeping_tasks set status='completed' where room_id=rid;
  sale := public.settle_stay('reserve',rid,null,0,'',null,payload);
  booking := (sale->'stay'->>'id')::uuid;
  insert into public.payments(reservation_id,amount,payment_method,notes)
    values(booking,400000,'cash','Check-in payment - Room TEST-01');
  update public.reservations set status='checked-in' where id=booking;
  perform public.order_service(booking,service,1,'Test legacy deposit');
  sale := public.settle_stay('checkout',rid,booking,0,'',null,'{"refund":true}');
  assert (sale->>'refund')::numeric=25000, 'Wrong partial refund';
  assert (select sum(amount-deposit_component)=375000 from public.payments where reservation_id=booking),
    'Legacy deposit counted twice';
  assert (select held=0 from public.stay_balance(booking)), 'Used deposit still held';

  update public.housekeeping_tasks set status='completed' where room_id=rid;
  sale := public.settle_stay('reserve',rid,null,0,'',null,payload);
  booking := (sale->'stay'->>'id')::uuid;
  insert into public.invoices(reservation_id,subtotal,total_amount,status)
    values(booking,300000,300000,'sent') returning id into invoice;
  perform public.process_invoice(invoice,300000,'[{"category":"food","item_name":"Meal","quantity":2,"unit_price":45000}]',null);
  assert (select total_amount=390000 from public.invoices where id=invoice);
  begin
    perform public.process_invoice(invoice,300000,null,'cash');
    raise exception 'Old amount accepted';
  exception when raise_exception then
    if sqlerrm not like 'Invoice changed%' then raise; end if;
  end;
  perform public.process_invoice(invoice,390000,null,'cash');
  begin
    perform public.process_invoice(invoice,390000,null,'cash');
    raise exception 'Duplicate payment accepted';
  exception when raise_exception then
    if sqlerrm not like 'Invoice changed%' then raise; end if;
  end;
  assert (select paid=300000 and held=0 and outstanding=0 and extras=0 from public.stay_balance(booking));
  perform public.settle_stay('checkin',rid,booking,100000,'cash',null,'{}');
  assert (select count(*)=1 from public.invoices where reservation_id=booking), 'Room invoiced twice';
  assert (select sum(amount)=390000 from public.payments where reservation_id=booking);

  insert into public.inventory_items(name,category) values ('Test towel','housekeeping') returning id into item;
  insert into public.inventory_items(name,category,status) values ('Test soap','housekeeping','discontinued') returning id into other_item;
  insert into public.inventory_suppliers(name) values('Supplier test') returning id into supplier;
  payload := jsonb_build_object('po_number','TEST-PO','supplier_id',supplier,'expected_delivery_date','',
    'items',jsonb_build_array(jsonb_build_object('item_id',item::text,'quantity_ordered',5,'unit_cost',5000),
                              jsonb_build_object('item_id',other_item,'quantity_ordered',3,'unit_cost',1000)));
  po := (public.save_order(null,null,payload)).id;
  assert (select total_amount=28000 from public.inventory_purchase_orders where id=po);
  begin
    perform public.save_order(po,null,'{"notes":"uncommitted","items":[{"quantity_ordered":-1}]}');
    raise exception 'Invalid item accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid purchase order items' then raise; end if;
  end;
  assert (select notes is null from public.inventory_purchase_orders where id=po);
  assert (select count(*)=2 from public.inventory_purchase_order_items where po_id=po), 'Lost existing lines';
  begin
    perform public.receive_order(po,null);
    raise exception 'Order succeeded with discontinued item';
  exception when raise_exception then
    if sqlerrm <> 'Inventory item unavailable' then raise; end if;
  end;
  assert (select current_stock=0 from public.inventory_items where id=item), 'Partial stock change';
  assert (select status='draft' from public.inventory_purchase_orders where id=po), 'Order marked received';
  update public.inventory_items set status='in-stock' where id=other_item;
  perform public.receive_order(po,null);
  begin
    perform public.receive_order(po,null);
    raise exception 'Duplicate receipt';
  exception when raise_exception then
    if sqlerrm <> 'Order already received or cancelled' then raise; end if;
  end;
  assert (select current_stock=5 from public.inventory_items where id=item), 'Incorrect stock';
  assert (select count(*)=2 from public.inventory_transactions where reference_id='TEST-PO');
end $$;
select 'stay, deposit, service and inventory assertions passed' as result;
rollback;
