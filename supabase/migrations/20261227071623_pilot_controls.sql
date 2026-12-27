-- One property, one reception till. Security deposits are kept separately.
set local lock_timeout='5s';
create table stay_private.till_shifts (
 id bigint generated always as identity primary key,
 opened_at timestamptz not null default clock_timestamp(), opened_by uuid not null,
 opening numeric(14,2) not null check(opening>=0),
 closed_at timestamptz, closed_by uuid, counted numeric(14,2), expected numeric(14,2), explanation text
);
create unique index one_open_till on stay_private.till_shifts ((true)) where closed_at is null;
create table stay_private.till_entries (
 id bigint generated always as identity primary key, shift_id bigint not null references stay_private.till_shifts,
 occurred_at timestamptz not null default clock_timestamp(), actor uuid,
 amount numeric(14,2) not null, source text not null, reference text not null
);
create index till_entries_shift on stay_private.till_entries(shift_id);
revoke all on stay_private.till_entries,stay_private.till_shifts from public,anon,authenticated;

create function stay_private.track_till_receipt() returns trigger language plpgsql security definer set search_path='' as $$
declare before_cash numeric:=0; after_cash numeric:=0; shift bigint;
begin
 if tg_op<>'INSERT' and old.status='completed' and old.payment_method='cash' then
    before_cash:=old.amount-old.deposit_component;
 end if;
 if tg_op<>'DELETE' and new.status='completed' and new.payment_method='cash' then
    after_cash:=new.amount-new.deposit_component;
 end if;
 -- Classifying an old receipt's security component never moves cash today.
 if tg_op='UPDATE' and old.amount=new.amount and old.payment_method=new.payment_method and old.status=new.status then return null; end if;
 if before_cash=after_cash then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended('stay.till',0));
 select id into shift from stay_private.till_shifts where closed_at is null for update;
 if found then
   insert into stay_private.till_entries(shift_id,actor,amount,source,reference)
   values(shift,coalesce(auth.uid(),nullif(current_setting('stay.actor',true),'')::uuid),after_cash-before_cash,'payment',coalesce(new.id,old.id)::text);
 end if;
 return null;
end $$;
create trigger till_receipt after insert or update or delete on public.payments
 for each row execute function stay_private.track_till_receipt();

create function public.till(action text default 'view',shift bigint default null,amount numeric default null,reason text default null,seen bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 drawer stay_private.till_shifts; operator_id uuid:=auth.uid(); net numeric; revision bigint;
begin
 if operator_id is null or not stay_private.permitted('billing','occupancy') then raise insufficient_privilege; end if;
 if action is null or action not in ('view','open','close','in','out') then raise exception 'Invalid action'; end if;
 if action<>'view' and (amount is null or amount<0 or amount>999999999999 or amount<>trunc(amount)) then raise exception 'Enter whole rupiah'; end if;
 if length(reason)>240 then raise exception 'Note too long'; end if;
 perform pg_advisory_xact_lock(hashtextextended('stay.till',0));
 select * into drawer from stay_private.till_shifts where closed_at is null for update;
 if action='open' then
   if drawer.id is not null then raise exception 'A shift is already open'; end if;
   insert into stay_private.till_shifts(opened_by,opening) values(operator_id,amount) returning * into drawer;
 end if;
 select coalesce(sum(e.amount),0),coalesce(max(e.id),0) into net,revision from stay_private.till_entries e where e.shift_id=drawer.id;
 if action in ('close','in','out') then
   if drawer.id is null or drawer.id is distinct from shift or revision is distinct from seen then raise exception 'Till changed. Refresh and recount.'; end if;
   if (action<>'close' or amount<>drawer.opening+net) and nullif(btrim(reason),'') is null then raise exception 'Please explain this difference or movement'; end if;
   if action='close' then
     update stay_private.till_shifts set counted=amount,expected=drawer.opening+net,closed_by=operator_id,
        closed_at=clock_timestamp(),explanation=nullif(btrim(reason),'') where id=drawer.id;
     drawer.id:=null;
   else
     if amount=0 or (action='out' and amount>drawer.opening+net) then raise exception 'Check movement amount'; end if;
     insert into stay_private.till_entries(shift_id,actor,amount,source,reference)
       values(drawer.id,operator_id,case when action='out' then -amount else amount end,action,btrim(reason)) returning id into revision;
     net:=net+case when action='out' then -amount else amount end;
   end if;
 end if;
 return jsonb_build_object('shift',drawer.id,'revision',revision,'opened',drawer.opened_at,'opening',drawer.opening,
   'expected',drawer.opening+net,
   'entries',coalesce((select jsonb_agg(to_jsonb(m) order by m.id desc) from stay_private.till_entries m where m.shift_id=drawer.id),'[]'::jsonb),
   'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from (select * from stay_private.till_shifts where closed_at is not null order by id desc limit 30) h),'[]'::jsonb));
end $$;
revoke all on function public.till(text,bigint,numeric,text,bigint),stay_private.track_till_receipt() from public,anon,authenticated;
grant execute on function public.till(text,bigint,numeric,text,bigint) to authenticated;

-- Physical occupation must match a checked-in stay even on direct room edits.
create function stay_private.guard_occupation() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (new.status='occupied') is distinct from exists(select from public.reservations where room_id=new.id and status='checked-in') then
    raise exception 'Use check-in or checkout to change occupancy' using errcode='23514';
 end if;
 if tg_op='UPDATE' and old.status='cleaning' and new.status='available' and exists(
   select from public.housekeeping_tasks where room_id=new.id and task_type='checkout' and status in ('pending','assigned','in-progress')
 ) then raise exception 'Complete checkout cleaning first' using errcode='23514'; end if;
 return new;
end $$;
create trigger guard_occupation before insert or update of status on public.rooms for each row execute function stay_private.guard_occupation();

create function stay_private.audit_membership() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'INSERT' and old.user_id=auth.uid() and exists(select from public.roles where id=old.role_id and name='super_admin') then
   raise exception 'Another administrator must change your admin membership' using errcode='23514';
 end if;
 insert into stay_private.desk_events(actor,action,details)
   values(auth.uid(),'membership:'||tg_op,jsonb_build_object('user',coalesce(new.user_id,old.user_id),'previous',old.role_id,'role',new.role_id));
 return null;
end $$;
create trigger audit_membership after insert or update or delete on public.user_roles for each row execute function stay_private.audit_membership();
revoke all on function stay_private.guard_occupation(),stay_private.audit_membership() from public,anon,authenticated;

create function stay_private.lock_posted_expense() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status='paid' or (tg_op='DELETE' and old.status='approved') then
  raise exception 'Posted expense is locked. Reconcile with finance.' using errcode='23514';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger lock_posted_expense before update or delete on public.expenses
 for each row execute function stay_private.lock_posted_expense();
revoke all on function stay_private.lock_posted_expense() from public,anon,authenticated;
