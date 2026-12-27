-- One lock order for editing, collecting, and settling a stay. Only the server
-- supplies the validated items. The invoice is re-read before any money moves.
create or replace function public.process_invoice(p_invoice integer,p_expected numeric,p_lines jsonb,p_method text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  inv public.invoices;
  stay public.reservations;
  reservation uuid;
  extra numeric;
  room_due numeric := 0;
  line record;
  reference text := 'INV-'||gen_random_uuid()::text;
begin
  select reservation_id into reservation from public.invoices where id=p_invoice;
  if reservation is not null then
    select * into strict stay from public.reservations where id=reservation for update;
  end if;
  select * into inv from public.invoices where id=p_invoice for update;
  if not found or inv.reservation_id is distinct from reservation or inv.status not in ('draft','sent','overdue')
    or inv.status is null or inv.total_amount is distinct from p_expected then
    raise exception 'Invoice changed or closed. Refresh before continuing.';
  end if;
  if p_lines is not null then
    if jsonb_array_length(p_lines)=0 then raise exception 'Select an item'; end if;
    extra := 0;
    for line in select * from jsonb_to_recordset(p_lines)
      as l(item_name text,category text,quantity int,unit_price numeric) loop
      if coalesce(line.quantity,0)<1 or coalesce(line.unit_price,-1)<0 or nullif(trim(line.item_name),'') is null then
        raise exception 'Invalid item';
      end if;
      insert into public.billing_items(invoice_id,reservation_id,room_id,guest_id,item_name,category,quantity,unit_price,total_price)
        values(inv.id,reservation,stay.room_id,inv.guest_id,line.item_name,line.category,line.quantity,
               line.unit_price,line.quantity*line.unit_price);
      extra := extra+line.quantity*line.unit_price;
    end loop;
    update public.invoices set subtotal=subtotal+extra,total_amount=total_amount+extra where id=inv.id returning * into inv;
  else
    if inv.total_amount<=0 or coalesce(p_method,'') not in ('cash','card','transfer','qris') then
      raise exception 'Verify payment amount and method';
    end if;
    select coalesce(sum(total_price),0) into extra from public.billing_items where invoice_id=inv.id and status='pending';
    if stay.status in ('confirmed','checked-in') then
      select outstanding into room_due from public.stay_balance(reservation);
      if inv.total_amount=extra then
        room_due := 0;
      elsif inv.total_amount <> room_due + extra then
        raise exception 'Invoice does not match the outstanding stay. Review the invoice before collecting.';
      end if;
    end if;
    insert into public.payments(invoice_id,reservation_id,amount,non_room_amount,payment_method,transaction_id,notes)
      values(inv.id,reservation,inv.total_amount,inv.total_amount-room_due,p_method,reference,'Manual invoice receipt');
    update public.billing_items set status='paid',billed_at=now() where invoice_id=inv.id and status='pending';
    update public.invoices set status='paid',paid_at=now(),payment_method=p_method,payment_reference=reference
      where id=inv.id returning * into inv;
    if room_due>0 then
      update public.reservations set payment_status='paid' where id=reservation;
    end if;
  end if;
  return jsonb_build_object('invoice',to_jsonb(inv),'items',coalesce(
    (select jsonb_agg(to_jsonb(b) order by b.id) from public.billing_items b where b.invoice_id=inv.id),'[]'::jsonb));
end $$;
revoke all on function public.process_invoice(integer,numeric,jsonb,text) from public,anon,authenticated;
grant execute on function public.process_invoice(integer,numeric,jsonb,text) to service_role;
revoke insert,update,delete on public.invoices,public.billing_items from authenticated;
