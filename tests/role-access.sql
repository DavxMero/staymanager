-- Run only in an isolated, migrated test database with the Supabase roles.
begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
('10000000-0000-4000-8000-000000000001','a@example.test',now(),'{}'),
('10000000-0000-4000-8000-000000000002','b@example.test',now(),'{}');
insert into public.roles(name,display_name,permissions) values('desk','Test desk','["guests","settings"]');
insert into public.user_roles(user_id,role_id) select '10000000-0000-4000-8000-000000000002',id from public.roles where name='desk';
set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
insert into public."Chat"(user_id,messages) values(auth.uid(),'[]');
update public."Chat" set messages='[{"role":"user","content":"Hello"}]';
do $$ begin
assert (select count(*)=1 and bool_and(updated_at is not null) from public."Chat");
assert row_security_active('public.guests'), 'Run with RLS enabled';
assert (select count(*)=1 and bool_and(email='a@example.test') from public.guests), 'Guest visibility';
assert (select count(*)=1 from public.user_roles);
assert not has_function_privilege('authenticated','public.settle_stay(text,uuid,uuid,numeric,text,uuid,jsonb)','execute');
assert not has_function_privilege('authenticated','public.chat_create_booking(uuid,jsonb)','execute');
assert not has_function_privilege('authenticated','public.chat_cancel_booking(text,text,uuid,text)','execute');
assert not has_table_privilege('anon','public.guests','select');
assert not has_column_privilege('anon','public.hotel_settings','chat_config','select');
update public.hotel_settings set chat_config='{"enableBooking":false}';
assert not found, 'Guest updated AI settings';
end $$;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
do $$ begin
assert not exists(select from public."Chat"), 'Private conversation visible to unrelated staff';
update public.hotel_settings set chat_config='{"enableBooking":false}';
assert found and (select bool_and(chat_config->>'enableBooking'='false') from public.hotel_settings), 'Cannot save AI configuration';
assert (select count(*)=2 from public.guests where email in ('a@example.test','b@example.test')), 'Staff visibility'; end $$;
select 'role assertions passed' as result;
rollback;
