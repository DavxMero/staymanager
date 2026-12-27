-- =====================================================================
-- StayManager â€” Skema Dasar Basis Data (skema public)
--
-- Sumber          : instans Supabase penelitian (PostgreSQL 17.4)
-- Metode          : rekonstruksi dari katalog sistem PostgreSQL
--                   (pg_class, pg_attribute, pg_attrdef, pg_constraint,
--                    pg_indexes, pg_proc, pg_trigger, pg_sequences)
-- Diambil         : 2026-07-29
-- Hanya struktur  : TIDAK memuat satu baris data pun
--
-- ---------------------------------------------------------------------
-- PRASYARAT â€” WAJIB DIBACA
--
-- Berkas ini mendefinisikan skema `public` saja. Skema tersebut bergantung
-- pada lapisan platform Supabase di tiga titik, sehingga TIDAK dapat
-- diterapkan pada PostgreSQL polos tanpa prasyarat berikut:
--
--   1. Skema `auth` beserta tabel `auth.users` â€” dirujuk oleh 10 foreign key
--   2. Skema `extensions` berisi ekstensi "uuid-ossp" â€” fungsi
--      uuid_generate_v4() dipakai sebagai default kolom profiles.id
--   3. Peran `anon`, `authenticated`, `service_role` â€” dipakai kebijakan RLS
--
-- Pada proyek Supabase ketiganya sudah tersedia otomatis. Untuk pengujian
-- di PostgreSQL lokal, jalankan lebih dahulu berkas scaffolding
-- 00_supabase_shim.sql yang menyediakan tiruan minimal ketiganya.
--
-- ---------------------------------------------------------------------
-- URUTAN PENERAPAN YANG BENAR
--
--   1. supabase/schema.sql                        <-- berkas ini
--   2. supabase/migrations/*.sql                  (urut nama berkas)
--   3. policies.sql                               (65 kebijakan RLS)
--
-- ---------------------------------------------------------------------
-- RINGKASAN ISI
--   26 tabel Â· 342 kolom Â· 26 primary key Â· 15 unique Â· 39 foreign key
--   25 check constraint Â· 1 exclusion constraint Â· 56 indeks
--   14 sequence Â· 37 fungsi Â· 17 trigger Â· 0 view Â· 0 tipe enum
-- =====================================================================


-- =====================================================================
-- BAGIAN 1 â€” EKSTENSI
-- =====================================================================

-- Wajib untuk exclusion constraint no_overlap_active_reservations:
-- menggabungkan pembandingan kesamaan (=) pada kolom uuid dengan
-- pembandingan irisan rentang (&&) di dalam satu indeks GiST.
create extension if not exists btree_gist with schema public;
create extension if not exists pg_trgm with schema public;


-- =====================================================================
-- BAGIAN 2 â€” SEQUENCE
-- =====================================================================

create sequence if not exists public.billing_items_id_seq as integer start with 1 increment by 1;
create sequence if not exists public.custom_room_types_id_seq as integer start with 1 increment by 1;
create sequence if not exists public.deposits_id_seq as integer start with 1 increment by 1;
create sequence if not exists public.expenses_id_seq as integer start with 1 increment by 1;
create sequence if not exists public.housekeeping_tasks_id_seq as integer start with 1 increment by 1;
create sequence if not exists public.inventory_items_id_seq as integer start with 1 increment by 1;
create sequence if not exists public.inventory_purchase_order_items_id_seq as bigint start with 1 increment by 1;
create sequence if not exists public.inventory_purchase_orders_id_seq as bigint start with 1 increment by 1;
create sequence if not exists public.inventory_suppliers_id_seq as bigint start with 1 increment by 1;
create sequence if not exists public.inventory_transactions_id_seq as bigint start with 1 increment by 1;
create sequence if not exists public.invoices_id_seq as integer start with 1 increment by 1;
create sequence if not exists public.room_service_requests_id_seq as bigint start with 1 increment by 1;
create sequence if not exists public.service_items_id_seq as integer start with 1 increment by 1;
create sequence if not exists public.staff_members_id_seq as integer start with 1 increment by 1;


-- =====================================================================
-- BAGIAN 3 â€” TABEL (26)
-- =====================================================================

create table if not exists public."Chat" (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  messages jsonb default '[]'::jsonb not null,
  user_id uuid not null
);

create table if not exists public.billing_items (
  id integer default nextval('billing_items_id_seq'::regclass) not null,
  reservation_id uuid,
  room_id uuid,
  guest_id uuid,
  item_name character varying(255) not null,
  description text,
  category character varying(100) not null,
  quantity numeric(10,2) default 1 not null,
  unit_price numeric(10,2) default 0 not null,
  total_price numeric(10,2) default 0 not null,
  tax_rate numeric(5,2) default 0,
  tax_amount numeric(10,2) default 0,
  status character varying(50) default 'pending'::character varying not null,
  billed_at timestamp with time zone,
  service_date timestamp with time zone default now() not null,
  added_by uuid,
  notes text,
  metadata jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.custom_room_types (
  id integer default nextval('custom_room_types_id_seq'::regclass) not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  name character varying(255) not null,
  description text,
  base_price numeric(10,2) default 0 not null,
  max_occupancy integer default 2 not null,
  amenities jsonb default '[]'::jsonb,
  features jsonb default '[]'::jsonb,
  color_theme jsonb default '{}'::jsonb,
  images jsonb default '[]'::jsonb,
  is_active boolean default true,
  room_size numeric(8,2),
  bed_configuration character varying(100),
  view_type character varying(100),
  special_features text[]
);

create table if not exists public.deposits (
  id integer default nextval('deposits_id_seq'::regclass) not null,
  reservation_id uuid not null,
  amount numeric(12,2) not null,
  currency character varying(3) default 'IDR'::character varying,
  payment_method character varying(100) not null,
  payment_reference character varying(255),
  status character varying(50) default 'collected'::character varying,
  collected_at timestamp with time zone default now(),
  refunded_at timestamp with time zone,
  collected_by uuid,
  refunded_by uuid,
  notes text,
  refund_reason text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.expenses (
  id integer default nextval('expenses_id_seq'::regclass) not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  expense_date date not null,
  category character varying(50) not null,
  subcategory character varying(100),
  amount numeric(10,2) not null,
  description text not null,
  vendor character varying(255),
  payment_method character varying(20) default 'cash'::character varying,
  receipt_number character varying(100),
  status character varying(20) default 'pending'::character varying,
  approved_by uuid,
  notes text,
  recurring boolean default false,
  recurring_period character varying(20)
);

create table if not exists public.guest_facility_items (
  id uuid default gen_random_uuid() not null,
  request_id uuid,
  item_name character varying not null,
  quantity integer default 1 not null,
  unit_price numeric default 0 not null,
  total_price numeric default 0 not null,
  category character varying,
  service_item_id integer
);

create table if not exists public.guest_facility_requests (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  guest_id uuid,
  reservation_id uuid,
  room_id uuid,
  service_type character varying not null,
  description text not null,
  priority character varying default 'medium'::character varying,
  status character varying default 'pending'::character varying,
  assigned_to character varying,
  estimated_completion timestamp with time zone,
  actual_completion timestamp with time zone,
  total_cost numeric,
  notes text,
  rating integer,
  feedback text
);

create table if not exists public.guests (
  id uuid default gen_random_uuid() not null,
  full_name character varying(255) not null,
  email character varying(255),
  phone character varying(30),
  address text,
  id_number character varying(50),
  nationality character varying(100),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  user_id uuid
);

create table if not exists public.hotel_settings (
  id uuid default gen_random_uuid() not null,
  brand_name text default 'StayManager'::text,
  brand_logo_url text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.housekeeping_tasks (
  id integer default nextval('housekeeping_tasks_id_seq'::regclass) not null,
  room_id uuid not null,
  staff_id integer,
  assigned_to character varying(255),
  task_type character varying(50) default 'checkout'::character varying not null,
  title character varying(255) not null,
  description text,
  status character varying(50) default 'pending'::character varying not null,
  priority character varying(50) default 'medium'::character varying not null,
  estimated_duration integer default 30,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  started_at timestamp with time zone,
  completed_at timestamp with time zone,
  created_by character varying(100)
);

create table if not exists public.inventory_items (
  id integer default nextval('inventory_items_id_seq'::regclass) not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  name character varying(255) not null,
  description text,
  category character varying(50) not null,
  current_stock integer default 0 not null,
  min_stock integer default 0 not null,
  max_stock integer default 100 not null,
  unit character varying(50) default 'pcs'::character varying not null,
  unit_cost numeric(10,2) default 0 not null,
  supplier character varying(255),
  last_restocked timestamp with time zone,
  location character varying(255),
  status character varying(20) default 'in-stock'::character varying
);

create table if not exists public.inventory_purchase_order_items (
  id bigint generated by default as identity not null,
  po_id bigint not null,
  item_id bigint not null,
  quantity_ordered numeric not null,
  quantity_received numeric default 0,
  unit_cost numeric not null,
  total_cost numeric generated always as ((quantity_ordered * unit_cost)) stored,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.inventory_purchase_orders (
  id bigint generated by default as identity not null,
  po_number text not null,
  supplier_id bigint,
  status text default 'draft'::text not null,
  total_amount numeric default 0,
  expected_delivery_date date,
  notes text,
  created_by uuid,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now())
);

create table if not exists public.inventory_suppliers (
  id bigint generated by default as identity not null,
  name text not null,
  contact_person text,
  email text,
  phone text,
  address text,
  rating numeric(2,1),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.inventory_transactions (
  id bigint generated by default as identity not null,
  item_id bigint not null,
  transaction_type text not null,
  quantity numeric not null,
  unit_cost numeric,
  reference_type text,
  reference_id text,
  notes text,
  created_by uuid,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists public.invoices (
  id integer default nextval('invoices_id_seq'::regclass) not null,
  invoice_number character varying(50),
  subtotal numeric(12,2) default 0 not null,
  tax_amount numeric(12,2) default 0,
  service_charge numeric(12,2) default 0,
  discount_amount numeric(12,2) default 0,
  total_amount numeric(12,2) not null,
  status character varying(50) default 'draft'::character varying,
  payment_method character varying(100),
  payment_reference character varying(255),
  issue_date date default CURRENT_DATE,
  due_date date,
  paid_at timestamp with time zone,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  created_by uuid,
  reservation_id uuid,
  guest_id uuid
);

create table if not exists public.payments (
  id uuid default gen_random_uuid() not null,
  reservation_id uuid,
  amount numeric(10,2) not null,
  payment_method character varying(50) not null,
  payment_date timestamp with time zone default now(),
  status character varying(20) default 'completed'::character varying not null,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  transaction_id text
);

create table if not exists public.profiles (
  id uuid default uuid_generate_v4() not null,
  user_id uuid,
  employee_id character varying(50),
  username character varying(50),
  full_name character varying(255) not null,
  email character varying(255),
  phone character varying(50),
  avatar_url text,
  role character varying(50) not null,
  department character varying(100),
  is_active boolean default true,
  hire_date date,
  salary numeric(12,2),
  permissions jsonb default '{}'::jsonb,
  preferences jsonb default '{}'::jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.reservations (
  id uuid default gen_random_uuid() not null,
  booking_id character varying(20) not null,
  guest_id uuid,
  guest_name character varying(255) not null,
  guest_email character varying(255),
  guest_phone character varying(30),
  room_id uuid,
  room_number character varying(10),
  room_type character varying(50),
  check_in date not null,
  check_out date not null,
  adults integer default 1 not null,
  children integer default 0 not null,
  room_rate numeric(10,2) default 0 not null,
  room_total numeric(10,2) default 0 not null,
  total_amount numeric(10,2) default 0 not null,
  payment_status character varying(20) default 'pending'::character varying not null,
  status character varying(20) default 'pending'::character varying not null,
  breakfast_included boolean default false not null,
  breakfast_pax integer default 0 not null,
  breakfast_price numeric(10,2) default 0 not null,
  breakfast_total numeric(10,2) default 0 not null,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  actual_check_in timestamp with time zone,
  actual_check_out timestamp with time zone,
  total_price numeric(10,2) default 0 not null,
  guest_count integer default 1 not null,
  booking_reference character varying(20),
  cancelled_at timestamp with time zone,
  cancelled_by uuid,
  cancellation_reason text
);

create table if not exists public.roles (
  id uuid default gen_random_uuid() not null,
  name text not null,
  display_name text not null,
  description text,
  permissions jsonb default '[]'::jsonb,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.room_service_requests (
  id bigint default nextval('room_service_requests_id_seq'::regclass) not null,
  room_number text not null,
  guest_name text not null,
  guest_phone text,
  service_type text not null,
  priority text default 'medium'::text,
  status text default 'pending'::text,
  description text not null,
  notes text,
  assigned_to text,
  assigned_to_id bigint,
  requested_at timestamp with time zone default now(),
  assigned_at timestamp with time zone,
  started_at timestamp with time zone,
  completed_at timestamp with time zone,
  estimated_completion timestamp with time zone,
  updated_at timestamp with time zone default now(),
  urgency_level integer default 1,
  department text,
  location_floor integer,
  room_id uuid,
  guest_id uuid,
  staff_id integer,
  service_item_id integer,
  created_by_user_id uuid
);

create table if not exists public.rooms (
  id uuid default gen_random_uuid() not null,
  number character varying(10) not null,
  type character varying(50) not null,
  floor integer not null,
  base_price numeric(10,2) default 0 not null,
  status character varying(20) default 'available'::character varying not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  image_url text,
  images jsonb default '[]'::jsonb not null
);

create table if not exists public.service_items (
  id integer default nextval('service_items_id_seq'::regclass) not null,
  service_code character varying(50),
  name character varying(255) not null,
  description text,
  category character varying(100) not null,
  price numeric(12,2) not null,
  price_type character varying(50) default 'fixed'::character varying,
  currency character varying(3) default 'IDR'::character varying,
  is_available boolean default true,
  requires_booking boolean default false,
  advance_booking_hours integer default 0,
  estimated_duration integer,
  max_pax integer,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  is_active boolean default true
);

create table if not exists public.staff_members (
  id integer default nextval('staff_members_id_seq'::regclass) not null,
  full_name character varying(255) not null,
  employee_id character varying(50),
  role character varying(100) default 'housekeeper'::character varying not null,
  phone character varying(20),
  email character varying(255),
  is_active boolean default true not null,
  hire_date date,
  notes text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists public.user_roles (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  role_id uuid not null,
  assigned_by uuid,
  assigned_at timestamp with time zone default now()
);

create table if not exists public.users (
  id uuid not null,
  email text,
  full_name text,
  avatar_url text,
  instructions text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);


-- =====================================================================
-- BAGIAN 4 â€” KEPEMILIKAN SEQUENCE
-- Agar sequence ikut terhapus saat tabel induknya dihapus.
-- =====================================================================

alter sequence public.billing_items_id_seq owned by public.billing_items.id;
alter sequence public.custom_room_types_id_seq owned by public.custom_room_types.id;
alter sequence public.deposits_id_seq owned by public.deposits.id;
alter sequence public.expenses_id_seq owned by public.expenses.id;
alter sequence public.housekeeping_tasks_id_seq owned by public.housekeeping_tasks.id;
alter sequence public.inventory_items_id_seq owned by public.inventory_items.id;
alter sequence public.inventory_purchase_order_items_id_seq owned by public.inventory_purchase_order_items.id;
alter sequence public.inventory_purchase_orders_id_seq owned by public.inventory_purchase_orders.id;
alter sequence public.inventory_suppliers_id_seq owned by public.inventory_suppliers.id;
alter sequence public.inventory_transactions_id_seq owned by public.inventory_transactions.id;
alter sequence public.invoices_id_seq owned by public.invoices.id;
alter sequence public.room_service_requests_id_seq owned by public.room_service_requests.id;
alter sequence public.service_items_id_seq owned by public.service_items.id;
alter sequence public.staff_members_id_seq owned by public.staff_members.id;


-- =====================================================================
-- BAGIAN 5 â€” PRIMARY KEY (26)
-- =====================================================================

alter table public."Chat" add constraint chat_id_key PRIMARY KEY (id);
alter table public.billing_items add constraint billing_items_pkey PRIMARY KEY (id);
alter table public.custom_room_types add constraint custom_room_types_pkey PRIMARY KEY (id);
alter table public.deposits add constraint deposits_pkey PRIMARY KEY (id);
alter table public.expenses add constraint expenses_pkey PRIMARY KEY (id);
alter table public.guest_facility_items add constraint guest_facility_items_pkey PRIMARY KEY (id);
alter table public.guest_facility_requests add constraint guest_facility_requests_pkey PRIMARY KEY (id);
alter table public.guests add constraint guests_pkey PRIMARY KEY (id);
alter table public.hotel_settings add constraint hotel_settings_pkey PRIMARY KEY (id);
alter table public.housekeeping_tasks add constraint housekeeping_tasks_pkey PRIMARY KEY (id);
alter table public.inventory_items add constraint inventory_items_pkey PRIMARY KEY (id);
alter table public.inventory_purchase_order_items add constraint inventory_purchase_order_items_pkey PRIMARY KEY (id);
alter table public.inventory_purchase_orders add constraint inventory_purchase_orders_pkey PRIMARY KEY (id);
alter table public.inventory_suppliers add constraint inventory_suppliers_pkey PRIMARY KEY (id);
alter table public.inventory_transactions add constraint inventory_transactions_pkey PRIMARY KEY (id);
alter table public.invoices add constraint invoices_pkey PRIMARY KEY (id);
alter table public.payments add constraint payments_pkey PRIMARY KEY (id);
alter table public.profiles add constraint profiles_pkey PRIMARY KEY (id);
alter table public.reservations add constraint reservations_pkey PRIMARY KEY (id);
alter table public.roles add constraint roles_pkey PRIMARY KEY (id);
alter table public.room_service_requests add constraint room_service_requests_pkey PRIMARY KEY (id);
alter table public.rooms add constraint rooms_pkey PRIMARY KEY (id);
alter table public.service_items add constraint service_items_pkey PRIMARY KEY (id);
alter table public.staff_members add constraint staff_members_pkey PRIMARY KEY (id);
alter table public.user_roles add constraint user_roles_pkey PRIMARY KEY (id);
alter table public.users add constraint users_pkey PRIMARY KEY (id);


-- =====================================================================
-- BAGIAN 6 â€” UNIQUE CONSTRAINT (15)
--
-- Catatan: custom_room_types memiliki DUA unique constraint pada kolom
-- yang sama (name) â€” custom_room_types_name_key dan
-- custom_room_types_name_unique. Duplikasi ini memang ada pada instans
-- penelitian dan sengaja dipertahankan agar hasil reproduksi identik.
-- =====================================================================

alter table public.custom_room_types add constraint custom_room_types_name_key UNIQUE (name);
alter table public.custom_room_types add constraint custom_room_types_name_unique UNIQUE (name);
alter table public.guests add constraint guests_email_key UNIQUE (email);
alter table public.inventory_purchase_orders add constraint inventory_purchase_orders_po_number_key UNIQUE (po_number);
alter table public.invoices add constraint invoices_invoice_number_key UNIQUE (invoice_number);
alter table public.profiles add constraint profiles_email_key UNIQUE (email);
alter table public.profiles add constraint profiles_employee_id_key UNIQUE (employee_id);
alter table public.profiles add constraint profiles_username_key UNIQUE (username);
alter table public.reservations add constraint reservations_booking_id_key UNIQUE (booking_id);
alter table public.reservations add constraint reservations_booking_reference_key UNIQUE (booking_reference);
alter table public.roles add constraint roles_name_key UNIQUE (name);
alter table public.rooms add constraint rooms_number_key UNIQUE (number);
alter table public.service_items add constraint service_items_service_code_key UNIQUE (service_code);
alter table public.staff_members add constraint staff_members_employee_id_key UNIQUE (employee_id);
alter table public.user_roles add constraint user_roles_user_id_role_id_key UNIQUE (user_id, role_id);


-- =====================================================================
-- BAGIAN 7 â€” FOREIGN KEY (39)
--
-- Sepuluh di antaranya menunjuk auth.users â€” tabel milik platform
-- Supabase, bukan bagian skema public. Lihat catatan PRASYARAT di atas.
-- =====================================================================

alter table public."Chat" add constraint "Chat_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.billing_items add constraint billing_items_guest_id_fkey FOREIGN KEY (guest_id) REFERENCES guests(id) ON DELETE SET NULL;
alter table public.billing_items add constraint billing_items_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE CASCADE;
alter table public.billing_items add constraint billing_items_room_id_fkey FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL;
alter table public.deposits add constraint deposits_collected_by_fkey FOREIGN KEY (collected_by) REFERENCES profiles(id);
alter table public.deposits add constraint deposits_refunded_by_fkey FOREIGN KEY (refunded_by) REFERENCES profiles(id);
alter table public.deposits add constraint fk_deposits_reservation_id FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE SET NULL;
alter table public.expenses add constraint fk_expenses_approved_by FOREIGN KEY (approved_by) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.guest_facility_items add constraint guest_facility_items_request_id_fkey FOREIGN KEY (request_id) REFERENCES guest_facility_requests(id) ON DELETE CASCADE;
alter table public.guest_facility_items add constraint guest_facility_items_service_item_id_fkey FOREIGN KEY (service_item_id) REFERENCES service_items(id) ON DELETE SET NULL;
alter table public.guest_facility_requests add constraint guest_facility_requests_guest_id_fkey FOREIGN KEY (guest_id) REFERENCES guests(id) ON DELETE SET NULL;
alter table public.guest_facility_requests add constraint guest_facility_requests_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE SET NULL;
alter table public.guest_facility_requests add constraint guest_facility_requests_room_id_fkey FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL;
alter table public.guests add constraint guests_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.housekeeping_tasks add constraint housekeeping_tasks_room_id_fkey FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE;
alter table public.housekeeping_tasks add constraint housekeeping_tasks_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff_members(id) ON DELETE SET NULL;
alter table public.inventory_purchase_order_items add constraint inventory_purchase_order_items_item_id_fkey FOREIGN KEY (item_id) REFERENCES inventory_items(id);
alter table public.inventory_purchase_order_items add constraint inventory_purchase_order_items_po_id_fkey FOREIGN KEY (po_id) REFERENCES inventory_purchase_orders(id) ON DELETE CASCADE;
alter table public.inventory_purchase_orders add constraint inventory_purchase_orders_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.inventory_purchase_orders add constraint inventory_purchase_orders_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES inventory_suppliers(id);
alter table public.inventory_transactions add constraint inventory_transactions_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.inventory_transactions add constraint inventory_transactions_item_id_fkey FOREIGN KEY (item_id) REFERENCES inventory_items(id);
alter table public.invoices add constraint fk_invoices_guest_id FOREIGN KEY (guest_id) REFERENCES guests(id) ON DELETE SET NULL;
alter table public.invoices add constraint fk_invoices_reservation_id FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE SET NULL;
alter table public.invoices add constraint invoices_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id);
alter table public.payments add constraint payments_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.reservations add constraint reservations_guest_id_fkey FOREIGN KEY (guest_id) REFERENCES guests(id) ON DELETE SET NULL;
alter table public.reservations add constraint reservations_room_id_fkey FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL;
alter table public.room_service_requests add constraint room_service_requests_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.room_service_requests add constraint room_service_requests_guest_id_fkey FOREIGN KEY (guest_id) REFERENCES guests(id) ON DELETE SET NULL;
alter table public.room_service_requests add constraint room_service_requests_room_id_fkey FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL;
alter table public.room_service_requests add constraint room_service_requests_service_item_id_fkey FOREIGN KEY (service_item_id) REFERENCES service_items(id) ON DELETE SET NULL;
alter table public.room_service_requests add constraint room_service_requests_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff_members(id) ON DELETE SET NULL;
alter table public.rooms add constraint fk_rooms_type_custom_room_types FOREIGN KEY (type) REFERENCES custom_room_types(name) ON UPDATE CASCADE;
alter table public.user_roles add constraint user_roles_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES auth.users(id);
alter table public.user_roles add constraint user_roles_role_id_fkey FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE;
alter table public.user_roles add constraint user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.users add constraint users_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


-- =====================================================================
-- BAGIAN 8 â€” CHECK CONSTRAINT (25)
-- =====================================================================

alter table public.deposits add constraint deposits_status_check CHECK (((status)::text = ANY ((ARRAY['collected'::character varying, 'refunded'::character varying, 'applied'::character varying, 'forfeited'::character varying])::text[])));
alter table public.expenses add constraint expenses_category_check CHECK (((category)::text = ANY ((ARRAY['food'::character varying, 'maintenance'::character varying, 'utilities'::character varying, 'supplies'::character varying, 'marketing'::character varying, 'staff'::character varying, 'other'::character varying])::text[])));
alter table public.expenses add constraint expenses_payment_method_check CHECK (((payment_method)::text = ANY ((ARRAY['cash'::character varying, 'card'::character varying, 'transfer'::character varying, 'check'::character varying])::text[])));
alter table public.expenses add constraint expenses_recurring_period_check CHECK (((recurring_period)::text = ANY ((ARRAY['daily'::character varying, 'weekly'::character varying, 'monthly'::character varying, 'yearly'::character varying])::text[])));
alter table public.expenses add constraint expenses_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'paid'::character varying, 'cancelled'::character varying])::text[])));
alter table public.housekeeping_tasks add constraint housekeeping_tasks_priority_check CHECK (((priority)::text = ANY ((ARRAY['low'::character varying, 'medium'::character varying, 'high'::character varying, 'urgent'::character varying, 'critical'::character varying])::text[])));
alter table public.housekeeping_tasks add constraint housekeeping_tasks_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'assigned'::character varying, 'in-progress'::character varying, 'completed'::character varying, 'cancelled'::character varying, 'failed'::character varying])::text[])));
alter table public.housekeeping_tasks add constraint housekeeping_tasks_task_type_check CHECK (((task_type)::text = ANY ((ARRAY['daily'::character varying, 'deep'::character varying, 'checkout'::character varying, 'checkin'::character varying, 'maintenance'::character varying, 'special'::character varying, 'inspection'::character varying])::text[])));
alter table public.inventory_items add constraint inventory_items_category_check CHECK (((category)::text = ANY ((ARRAY['housekeeping'::character varying, 'maintenance'::character varying, 'food'::character varying, 'beverage'::character varying, 'amenities'::character varying, 'office'::character varying, 'other'::character varying])::text[])));
alter table public.inventory_items add constraint inventory_items_status_check CHECK (((status)::text = ANY ((ARRAY['in-stock'::character varying, 'low-stock'::character varying, 'out-of-stock'::character varying, 'discontinued'::character varying])::text[])));
alter table public.invoices add constraint invoices_status_check CHECK (((status)::text = ANY ((ARRAY['draft'::character varying, 'sent'::character varying, 'paid'::character varying, 'overdue'::character varying, 'cancelled'::character varying])::text[])));
alter table public.invoices add constraint valid_invoice_amounts CHECK ((total_amount >= (0)::numeric));
alter table public.payments add constraint payments_amount_check CHECK ((amount > (0)::numeric));
alter table public.payments add constraint payments_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'completed'::character varying, 'failed'::character varying, 'refunded'::character varying])::text[])));

-- PERHATIAN: kosakata peran di sini BERBEDA dari slug pada tabel public.roles.
--   public.roles     : super_admin, manager, front_desk, housekeeping, finance, guest
--   profiles.role    : admin, manager, front-desk, housekeeping, maintenance,
--                      chef, waiter, cashier
-- Tidak ada nilai 'finance'; peran finance dipetakan ke 'cashier'.
alter table public.profiles add constraint profiles_role_check CHECK (((role)::text = ANY ((ARRAY['admin'::character varying, 'manager'::character varying, 'front-desk'::character varying, 'housekeeping'::character varying, 'maintenance'::character varying, 'chef'::character varying, 'waiter'::character varying, 'cashier'::character varying])::text[])));

alter table public.reservations add constraint reservations_adults_check CHECK ((adults >= 0));
alter table public.reservations add constraint reservations_check_dates CHECK ((check_in < check_out));
alter table public.reservations add constraint reservations_children_check CHECK ((children >= 0));
alter table public.reservations add constraint reservations_payment_status_check CHECK (((payment_status)::text = ANY ((ARRAY['pending'::character varying, 'partial'::character varying, 'paid'::character varying, 'refunded'::character varying])::text[])));
alter table public.reservations add constraint reservations_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'confirmed'::character varying, 'checked-in'::character varying, 'checked-out'::character varying, 'cancelled'::character varying, 'no_show'::character varying])::text[])));
alter table public.room_service_requests add constraint room_service_requests_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'urgent'::text])));
alter table public.room_service_requests add constraint room_service_requests_service_type_check CHECK ((service_type = ANY (ARRAY['cleaning'::text, 'maintenance'::text, 'food_delivery'::text, 'amenities'::text, 'guest_services'::text])));
alter table public.room_service_requests add constraint room_service_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'in-progress'::text, 'completed'::text, 'cancelled'::text])));
alter table public.room_service_requests add constraint room_service_requests_urgency_level_check CHECK (((urgency_level >= 1) AND (urgency_level <= 5)));
alter table public.rooms add constraint rooms_status_check CHECK (((status)::text = ANY ((ARRAY['available'::character varying, 'occupied'::character varying, 'maintenance'::character varying, 'cleaning'::character varying, 'out_of_order'::character varying])::text[])));


-- =====================================================================
-- BAGIAN 9 â€” EXCLUSION CONSTRAINT (1)
--
-- Inti pencegahan pemesanan ganda. Menolak dua reservasi aktif pada kamar
-- sama dengan rentang tanggal beririsan; pelanggaran ditolak dengan
-- SQLSTATE 23P01 (exclusion_violation).
--
-- Rentang setengah terbuka '[)' berarti tanggal check_out TIDAK dihitung
-- sebagai malam menginap, sehingga reservasi yang berakhir tanggal 13 dan
-- reservasi lain yang dimulai tanggal 13 di kamar sama tidak bertabrakan.
--
-- Constraint yang sama juga tersedia sebagai berkas migrasi idempoten di
-- supabase/migrations/20260729000000_add_no_overlap_active_reservations.sql
-- Menjalankan keduanya aman: migrasi tersebut memeriksa keberadaan
-- constraint lebih dahulu dan melewatinya bila sudah ada.
-- =====================================================================

alter table public.reservations add constraint no_overlap_active_reservations EXCLUDE USING gist (room_id WITH =, daterange(check_in, check_out, '[)'::text) WITH &&) WHERE ((((status)::text = ANY ((ARRAY['confirmed'::character varying, 'checked-in'::character varying])::text[])) AND (room_id IS NOT NULL)));


-- =====================================================================
-- BAGIAN 10 â€” INDEKS (56)
-- Tidak termasuk indeks yang otomatis dibuat oleh constraint.
-- =====================================================================

CREATE INDEX idx_chat_created_at ON public."Chat" USING btree (created_at DESC);
CREATE INDEX idx_chat_user_id ON public."Chat" USING btree (user_id);
CREATE INDEX idx_billing_items_guest_id ON public.billing_items USING btree (guest_id);
CREATE INDEX idx_billing_items_reservation_id ON public.billing_items USING btree (reservation_id);
CREATE INDEX idx_billing_items_room_id ON public.billing_items USING btree (room_id);
CREATE INDEX idx_billing_items_status ON public.billing_items USING btree (status);
CREATE INDEX idx_expenses_category ON public.expenses USING btree (category);
CREATE INDEX idx_expenses_date ON public.expenses USING btree (expense_date);
CREATE INDEX idx_expenses_status ON public.expenses USING btree (status);
CREATE INDEX idx_guests_email ON public.guests USING btree (email);
CREATE INDEX idx_guests_name ON public.guests USING btree (full_name);
CREATE INDEX idx_guests_user_id ON public.guests USING btree (user_id);
CREATE INDEX idx_housekeeping_tasks_created_at ON public.housekeeping_tasks USING btree (created_at);
CREATE INDEX idx_housekeeping_tasks_priority ON public.housekeeping_tasks USING btree (priority);
CREATE INDEX idx_housekeeping_tasks_room_id ON public.housekeeping_tasks USING btree (room_id);
CREATE INDEX idx_housekeeping_tasks_staff_id ON public.housekeeping_tasks USING btree (staff_id);
CREATE INDEX idx_housekeeping_tasks_status ON public.housekeeping_tasks USING btree (status);
CREATE INDEX idx_inventory_category ON public.inventory_items USING btree (category);
CREATE INDEX idx_inventory_status ON public.inventory_items USING btree (status);
CREATE INDEX idx_invoices_dates ON public.invoices USING btree (issue_date, due_date);
CREATE INDEX idx_invoices_status ON public.invoices USING btree (status);
CREATE INDEX idx_payments_payment_date ON public.payments USING btree (payment_date);
CREATE INDEX idx_payments_reservation_id ON public.payments USING btree (reservation_id);
CREATE INDEX idx_payments_status ON public.payments USING btree (status);
CREATE INDEX idx_profiles_email ON public.profiles USING btree (email);
CREATE INDEX idx_profiles_role ON public.profiles USING btree (role);
CREATE INDEX idx_profiles_user_id ON public.profiles USING btree (user_id);
CREATE INDEX idx_reservations_actual_check_in ON public.reservations USING btree (actual_check_in);
CREATE INDEX idx_reservations_actual_check_out ON public.reservations USING btree (actual_check_out);
CREATE INDEX idx_reservations_booking_id ON public.reservations USING btree (booking_id);
CREATE INDEX idx_reservations_booking_reference ON public.reservations USING btree (booking_reference);
CREATE INDEX idx_reservations_check_in ON public.reservations USING btree (check_in);
CREATE INDEX idx_reservations_check_out ON public.reservations USING btree (check_out);
CREATE INDEX idx_reservations_created_at ON public.reservations USING btree (created_at);
CREATE INDEX idx_reservations_guest_count ON public.reservations USING btree (guest_count);
CREATE INDEX idx_reservations_guest_id ON public.reservations USING btree (guest_id);
CREATE INDEX idx_reservations_guest_name ON public.reservations USING btree (guest_name);
CREATE INDEX idx_reservations_payment_status ON public.reservations USING btree (payment_status);
CREATE INDEX idx_reservations_room_id ON public.reservations USING btree (room_id);
CREATE INDEX idx_reservations_status ON public.reservations USING btree (status);
CREATE INDEX idx_reservations_total_price ON public.reservations USING btree (total_price);
CREATE INDEX idx_room_service_requests_assigned_to_id ON public.room_service_requests USING btree (assigned_to_id) WHERE (assigned_to_id IS NOT NULL);
CREATE INDEX idx_room_service_requests_priority ON public.room_service_requests USING btree (priority);
CREATE INDEX idx_room_service_requests_requested_at ON public.room_service_requests USING btree (requested_at DESC);
CREATE INDEX idx_room_service_requests_room_number ON public.room_service_requests USING btree (room_number);
CREATE INDEX idx_room_service_requests_service_type ON public.room_service_requests USING btree (service_type);
CREATE INDEX idx_room_service_requests_status ON public.room_service_requests USING btree (status);
CREATE INDEX idx_room_service_requests_status_priority ON public.room_service_requests USING btree (status, priority DESC);
CREATE INDEX idx_room_service_requests_status_requested_at ON public.room_service_requests USING btree (status, requested_at DESC);
CREATE INDEX idx_rooms_number ON public.rooms USING btree (number);
CREATE INDEX idx_rooms_status ON public.rooms USING btree (status);
CREATE INDEX idx_rooms_type ON public.rooms USING btree (type);
CREATE INDEX idx_staff_members_is_active ON public.staff_members USING btree (is_active);
CREATE INDEX idx_staff_members_role ON public.staff_members USING btree (role);
CREATE INDEX idx_user_roles_role_id ON public.user_roles USING btree (role_id);
CREATE INDEX idx_user_roles_user_id ON public.user_roles USING btree (user_id);


-- =====================================================================
-- BAGIAN 11 â€” FUNGSI (37)
--
-- Seluruh fungsi buatan sendiri pada skema public. Fungsi milik ekstensi
-- (btree_gist, pg_trgm) tidak disertakan karena dibuat oleh CREATE EXTENSION.
--
-- ---------------------------------------------------------------------
-- HASIL AUDIT â€” dipertahankan apa adanya demi kesetiaan reproduksi
--
-- 14 fungsi TERPASANG pada trigger (aktif dipakai):
--   calculate_total_amount, create_housekeeping_task_on_checkout,
--   handle_new_user, log_request_changes, set_department_from_service_type,
--   sync_breakfast_total, sync_guest_count, sync_room_total,
--   sync_total_amount, update_room_status,
--   update_room_status_on_reservation_cancel,
--   update_room_status_on_reservation_delete,
--   update_room_status_on_task_complete, update_updated_at_column
--
-- 23 fungsi TIDAK terpasang pada trigger mana pun. Sebagian di antaranya
-- merujuk kolom atau tabel yang SUDAH TIDAK ADA pada skema saat ini,
-- yaitu sisa iterasi rancangan terdahulu:
--   auto_update_room_status              -> rooms.last_cleaned_at,
--                                           rooms.last_maintenance_at,
--                                           housekeeping_tasks.actual_duration
--   calculate_reservation_totals         -> reservations.check_in_date,
--                                           check_out_date, breakfast_rate,
--                                           tax_rate, service_charge_rate
--   create_checkout_cleaning_task,
--   run_daily_housekeeping_maintenance   -> housekeeping_tasks.scheduled_at,
--                                           housekeeping_tasks.due_date
--   generate_guest_code                  -> guests.guest_code, guests_id_seq
--   generate_reservation_number          -> reservations.reservation_number,
--                                           reservations_id_seq
--   get_available_staff, get_staff_by_shift,
--   get_housekeeping_statistics          -> staff_members.shift_start/shift_end/
--                                           status/department
--   get_user_reservation_count           -> tabel public."Reservation"
--   log_task_changes                     -> tabel housekeeping_task_logs
--
-- Body plpgsql tidak divalidasi saat CREATE FUNCTION, sehingga seluruh
-- fungsi ini tetap terbuat tanpa galat. Galat baru muncul bila dipanggil.
--
-- PERHATIAN â€” satu trigger AKTIF bergantung pada objek yang tidak ada:
--   log_request_changes() dipasang oleh log_request_changes_trigger pada
--   tabel room_service_requests, tetapi menulis ke tabel
--   public.room_service_request_history yang TIDAK ADA di skema, dan
--   membaca NEW.created_by / NEW.updated_by yang juga tidak ada
--   (kolom yang tersedia bernama created_by_user_id).
--   Konsekuensinya, INSERT atau UPDATE pada room_service_requests akan
--   gagal saat dijalankan. Ini kondisi nyata pada instans penelitian dan
--   sengaja tidak diubah di sini agar reproduksi tetap setia.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.auto_create_housekeeping_task()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.status = 'cleaning' AND (OLD.status IS NULL OR OLD.status != 'cleaning') THEN
        IF NOT EXISTS (
            SELECT 1 FROM housekeeping_tasks
            WHERE room_id = NEW.id
            AND status IN ('pending', 'assigned', 'in-progress')
        ) THEN
            INSERT INTO housekeeping_tasks (
                room_id, task_type, priority, title, description,
                estimated_duration, created_by
            ) VALUES (
                NEW.id,
                CASE
                    WHEN OLD.status = 'occupied' THEN 'checkout'
                    WHEN OLD.status = 'maintenance' THEN 'inspection'
                    ELSE 'daily'
                END,
                CASE
                    WHEN OLD.status = 'occupied' THEN 'high'
                    ELSE 'medium'
                END,
                'Room ' || NEW.number || ' - ' ||
                CASE
                    WHEN OLD.status = 'occupied' THEN 'Post-checkout cleaning'
                    WHEN OLD.status = 'maintenance' THEN 'Post-maintenance inspection'
                    ELSE 'Daily cleaning'
                END,
                'Auto-generated task for room ' || NEW.number || ' (status changed from ' ||
                COALESCE(OLD.status, 'unknown') || ' to cleaning)',
                CASE
                    WHEN OLD.status = 'occupied' THEN 45
                    WHEN OLD.status = 'maintenance' THEN 20
                    ELSE 30
                END,
                'system'
            );
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.auto_update_room_status()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.status = 'completed' AND OLD.status != 'completed' THEN
        UPDATE rooms
        SET
            status = CASE
                WHEN status = 'cleaning' THEN 'available'
                ELSE status
            END,
            last_cleaned_at = CASE
                WHEN NEW.task_type IN ('daily', 'deep', 'checkout') THEN NOW()
                ELSE last_cleaned_at
            END,
            last_maintenance_at = CASE
                WHEN NEW.task_type = 'maintenance' THEN NOW()
                ELSE last_maintenance_at
            END,
            updated_at = NOW()
        WHERE id = NEW.room_id;

        IF NEW.completed_at IS NULL THEN
            NEW.completed_at = NOW();
        END IF;
    END IF;

    IF NEW.status = 'completed' AND NEW.started_at IS NOT NULL AND NEW.actual_duration IS NULL THEN
        NEW.actual_duration = EXTRACT(EPOCH FROM (COALESCE(NEW.completed_at, NOW()) - NEW.started_at)) / 60;
    END IF;

    IF NEW.status = 'in-progress' AND OLD.status != 'in-progress' AND NEW.started_at IS NULL THEN
        NEW.started_at = NOW();
    END IF;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.calculate_reservation_totals()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    nights INTEGER;
    tax_amount DECIMAL(12,2);
    service_amount DECIMAL(12,2);
BEGIN
    nights := EXTRACT(days FROM (NEW.check_out_date - NEW.check_in_date));
    NEW.room_total := NEW.room_rate * nights;

    IF NEW.breakfast_included THEN
        NEW.breakfast_total := NEW.breakfast_rate * NEW.breakfast_pax * nights;
    ELSE
        NEW.breakfast_total := 0;
    END IF;

    tax_amount := (NEW.room_total + NEW.breakfast_total) * NEW.tax_rate;
    NEW.tax_amount := tax_amount;

    service_amount := (NEW.room_total + NEW.breakfast_total + tax_amount) * NEW.service_charge_rate;
    NEW.service_charge_amount := service_amount;

    NEW.total_amount := NEW.room_total + NEW.breakfast_total + tax_amount + service_amount - NEW.discount_amount;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.calculate_total_amount()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    NEW.total_amount := COALESCE(NEW.room_total, 0) + COALESCE(NEW.breakfast_total, 0);
    NEW.total_price := NEW.total_amount;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_checkout_cleaning_task(room_id_param integer)
 RETURNS TABLE(task_created boolean, message text, task_id integer)
 LANGUAGE plpgsql
AS $function$
DECLARE
    room_number TEXT;
    new_task_id INTEGER;
    room_floor TEXT;
BEGIN
    SELECT r.number, COALESCE(r.floor::text, 'N/A')
    INTO room_number, room_floor
    FROM rooms r
    WHERE r.id = room_id_param;

    IF room_number IS NULL THEN
        RETURN QUERY SELECT false::BOOLEAN, 'Room not found'::TEXT, NULL::INTEGER;
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1 FROM housekeeping_tasks ht
        WHERE ht.room_id = room_id_param
        AND ht.task_type = 'checkout'
        AND ht.status IN ('pending', 'assigned', 'in-progress')
    ) THEN
        RETURN QUERY SELECT
            false::BOOLEAN,
            'Active checkout cleaning task already exists for room ' || room_number::TEXT,
            NULL::INTEGER;
        RETURN;
    END IF;

    INSERT INTO housekeeping_tasks (
        room_id, task_type, priority, title, description,
        estimated_duration, scheduled_at, due_date, created_by, status
    ) VALUES (
        room_id_param,
        'checkout',
        'high',
        'Checkout Cleaning - Room ' || room_number,
        'Post-checkout cleaning for room ' || room_number ||
        ' (Floor ' || room_floor || '). ' ||
        'Includes: change bed linen, deep clean bathroom, vacuum, check all amenities, inspect for damage.',
        45,
        NOW(),
        NOW() + INTERVAL '2 hours',
        'checkout_system',
        'pending'
    ) RETURNING id INTO new_task_id;

    RETURN QUERY SELECT
        true::BOOLEAN,
        'Checkout cleaning task successfully created for room ' || room_number::TEXT,
        new_task_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_daily_cleaning_tasks()
 RETURNS void
 LANGUAGE plpgsql
AS $function$
BEGIN
  INSERT INTO housekeeping_tasks (room_id, task_type, priority, notes, estimated_duration)
  SELECT
    r.id, 'daily', 'low',
    'Daily cleaning for room ' || r.number || ' to prevent dust buildup (auto-generated)',
    25
  FROM rooms r
  WHERE r.status = 'available'
  AND NOT EXISTS (
    SELECT 1 FROM housekeeping_tasks ht
    WHERE ht.room_id = r.id
    AND ht.task_type = 'daily'
    AND ht.created_at::date = CURRENT_DATE
  )
  AND NOT EXISTS (
    SELECT 1 FROM housekeeping_tasks ht2
    WHERE ht2.room_id = r.id
    AND ht2.status IN ('pending', 'in-progress')
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_housekeeping_task_on_checkout()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.status = 'cleaning' AND (OLD.status IS NULL OR OLD.status != 'cleaning') THEN
    INSERT INTO housekeeping_tasks (
      room_id, task_type, title, description, status, priority,
      estimated_duration, created_by
    ) VALUES (
      NEW.id,
      'checkout',
      'Checkout Cleaning - Room ' || NEW.number,
      'Deep cleaning required after guest checkout for Room ' || NEW.number,
      'pending',
      'high',
      45,
      'system_trigger'
    );
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_housekeeping_task_on_cleaning()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.status = 'cleaning' AND (OLD.status IS NULL OR OLD.status != 'cleaning') THEN
    IF NOT EXISTS (
      SELECT 1 FROM housekeeping_tasks
      WHERE room_id = NEW.id
      AND status IN ('pending', 'in-progress')
    ) THEN
      INSERT INTO housekeeping_tasks (room_id, task_type, priority, notes, estimated_duration)
      VALUES (
        NEW.id, 'checkout', 'medium',
        'Room ' || NEW.number || ' requires cleaning (auto-generated from room status change)',
        45
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_housekeeping_tasks_on_checkout()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.status IN ('completed', 'checked-out') AND OLD.status NOT IN ('completed', 'checked-out') THEN
        INSERT INTO housekeeping_tasks (
            room_id, task_type, title, description, priority, status,
            due_date, estimated_duration, created_by
        ) VALUES (
            NEW.room_id,
            'checkout_cleaning',
            'Checkout Cleaning - Room ' || (SELECT number FROM rooms WHERE id = NEW.room_id),
            'Post-checkout deep cleaning and inspection required',
            'high',
            'pending',
            NOW() + INTERVAL '2 hours',
            90,
            NEW.updated_by
        );
    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.generate_guest_code()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.guest_code IS NULL THEN
        NEW.guest_code := 'G' || lpad(nextval('guests_id_seq')::text, 6, '0');
    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.generate_reservation_number()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.reservation_number IS NULL THEN
        NEW.reservation_number := 'RSV' || to_char(NOW(), 'YYYYMMDD') || lpad(nextval('reservations_id_seq')::text, 4, '0');
    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_available_staff(dept_name character varying DEFAULT NULL::character varying)
 RETURNS TABLE(employee_id character varying, full_name character varying, role character varying, phone character varying, shift_start time without time zone, shift_end time without time zone)
 LANGUAGE plpgsql
AS $function$
BEGIN
    RETURN QUERY
    SELECT s.employee_id, s.full_name, s.role, s.phone, s.shift_start, s.shift_end
    FROM staff_members s
    WHERE s.status = 'available'
      AND s.is_active = true
      AND (dept_name IS NULL OR s.department = dept_name)
    ORDER BY s.department, s.role, s.full_name;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_housekeeping_statistics()
 RETURNS TABLE(total_tasks bigint, pending_tasks bigint, in_progress_tasks bigint, completed_tasks bigint, overdue_tasks bigint, avg_completion_time numeric)
 LANGUAGE plpgsql
AS $function$
BEGIN
    RETURN QUERY
    SELECT
        COUNT(*)::BIGINT as total_tasks,
        COUNT(CASE WHEN status = 'pending' THEN 1 END)::BIGINT as pending_tasks,
        COUNT(CASE WHEN status = 'in-progress' THEN 1 END)::BIGINT as in_progress_tasks,
        COUNT(CASE WHEN status = 'completed' THEN 1 END)::BIGINT as completed_tasks,
        COUNT(CASE WHEN due_date < NOW() AND status NOT IN ('completed', 'cancelled') THEN 1 END)::BIGINT as overdue_tasks,
        COALESCE(AVG(actual_duration), 0)::NUMERIC as avg_completion_time
    FROM housekeeping_tasks
    WHERE created_at >= CURRENT_DATE - INTERVAL '30 days';
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_housekeeping_task_summary()
 RETURNS TABLE(total_rooms integer, available_rooms integer, rooms_with_daily_tasks_today integer, pending_daily_tasks integer, pending_checkout_tasks integer, in_progress_tasks integer, completed_tasks_today integer, overdue_tasks integer)
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_today_date DATE := CURRENT_DATE;
  v_today_2pm TIMESTAMP := (v_today_date || ' 14:00:00')::TIMESTAMP;
  v_current_time TIMESTAMP := NOW();
BEGIN
  RETURN QUERY
  SELECT
    (SELECT COUNT(*)::INTEGER FROM rooms),
    (SELECT COUNT(*)::INTEGER FROM rooms WHERE status = 'available'),
    (SELECT COUNT(DISTINCT room_id)::INTEGER
     FROM housekeeping_tasks
     WHERE task_type = 'daily'
     AND DATE(created_at) = v_today_date),
    (SELECT COUNT(*)::INTEGER
     FROM housekeeping_tasks
     WHERE task_type = 'daily'
     AND status IN ('pending', 'assigned')),
    (SELECT COUNT(*)::INTEGER
     FROM housekeeping_tasks
     WHERE task_type = 'checkout'
     AND status IN ('pending', 'assigned')),
    (SELECT COUNT(*)::INTEGER
     FROM housekeeping_tasks
     WHERE status = 'in-progress'),
    (SELECT COUNT(*)::INTEGER
     FROM housekeeping_tasks
     WHERE status = 'completed'
     AND DATE(completed_at) = v_today_date),
    (SELECT COUNT(*)::INTEGER
     FROM housekeeping_tasks
     WHERE task_type = 'daily'
     AND DATE(created_at) = v_today_date
     AND status IN ('pending', 'assigned', 'in-progress')
     AND v_current_time > v_today_2pm);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_room_statistics()
 RETURNS TABLE(total_rooms bigint, available_rooms bigint, occupied_rooms bigint, cleaning_rooms bigint, maintenance_rooms bigint, out_of_order_rooms bigint)
 LANGUAGE plpgsql
AS $function$
BEGIN
    RETURN QUERY
    SELECT
        COUNT(*)::BIGINT as total_rooms,
        COUNT(CASE WHEN status = 'available' THEN 1 END)::BIGINT as available_rooms,
        COUNT(CASE WHEN status = 'occupied' THEN 1 END)::BIGINT as occupied_rooms,
        COUNT(CASE WHEN status = 'cleaning' THEN 1 END)::BIGINT as cleaning_rooms,
        COUNT(CASE WHEN status = 'maintenance' THEN 1 END)::BIGINT as maintenance_rooms,
        COUNT(CASE WHEN status = 'out-of-order' THEN 1 END)::BIGINT as out_of_order_rooms
    FROM rooms;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_staff_by_shift(check_time time without time zone DEFAULT (now())::time without time zone)
 RETURNS TABLE(employee_id character varying, full_name character varying, role character varying, department character varying, status character varying)
 LANGUAGE plpgsql
AS $function$
BEGIN
    RETURN QUERY
    SELECT s.employee_id, s.full_name, s.role, s.department, s.status
    FROM staff_members s
    WHERE s.is_active = true
      AND (
          (s.shift_start <= s.shift_end AND check_time BETWEEN s.shift_start AND s.shift_end) OR
          (s.shift_start > s.shift_end AND (check_time >= s.shift_start OR check_time <= s.shift_end))
      )
    ORDER BY s.department, s.role, s.full_name;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_chat_count(user_uuid uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
    RETURN (SELECT COUNT(*) FROM public."Chat" WHERE user_id = user_uuid);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_reservation_count(user_uuid uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
    RETURN (SELECT COUNT(*) FROM public."Reservation" WHERE user_id = user_uuid);
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  INSERT INTO public.users (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'avatar_url'
  );

  UPDATE public.guests
  SET user_id = NEW.id
  WHERE email = NEW.email
    AND user_id IS NULL;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_request_changes()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.room_service_request_history (
            request_id, action, new_status, new_assigned_to, changed_by, notes
        ) VALUES (
            NEW.id, 'created', NEW.status, NEW.assigned_to, NEW.created_by, 'Request created'
        );
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status IS DISTINCT FROM NEW.status THEN
            INSERT INTO public.room_service_request_history (
                request_id, action, old_status, new_status, old_assigned_to, new_assigned_to, changed_by
            ) VALUES (
                NEW.id, 'status_changed', OLD.status, NEW.status, OLD.assigned_to, NEW.assigned_to, NEW.updated_by
            );
        END IF;

        IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to OR OLD.assigned_to_id IS DISTINCT FROM NEW.assigned_to_id THEN
            INSERT INTO public.room_service_request_history (
                request_id, action, old_assigned_to, new_assigned_to, changed_by
            ) VALUES (
                NEW.id, 'assignment_changed', OLD.assigned_to, NEW.assigned_to, NEW.updated_by
            );

            IF NEW.assigned_to IS NOT NULL OR NEW.assigned_to_id IS NOT NULL THEN
                NEW.assigned_at = CURRENT_TIMESTAMP;
            END IF;
        END IF;

        IF NEW.status = 'in-progress' AND OLD.status != 'in-progress' THEN
            NEW.started_at = CURRENT_TIMESTAMP;
        ELSIF NEW.status = 'completed' AND OLD.status != 'completed' THEN
            NEW.completed_at = CURRENT_TIMESTAMP;
        END IF;

        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_task_changes()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO housekeeping_task_logs (task_id, action, new_status, new_staff_id, notes, changed_by)
        VALUES (NEW.id, 'created', NEW.status, NEW.staff_id, 'Task created', COALESCE(NEW.created_by, 'system'));
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status != NEW.status THEN
            INSERT INTO housekeeping_task_logs (task_id, action, old_status, new_status, notes, changed_by)
            VALUES (NEW.id, 'status_changed', OLD.status, NEW.status, 'Status changed from ' || OLD.status || ' to ' || NEW.status, 'system');
        END IF;

        IF OLD.staff_id IS DISTINCT FROM NEW.staff_id THEN
            INSERT INTO housekeeping_task_logs (task_id, action, old_staff_id, new_staff_id, notes, changed_by)
            VALUES (NEW.id, 'staff_changed', OLD.staff_id, NEW.staff_id, 'Staff assignment changed', 'system');
        END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.run_daily_housekeeping_maintenance()
 RETURNS TABLE(tasks_created integer, message text)
 LANGUAGE plpgsql
AS $function$
DECLARE
    task_count INTEGER := 0;
BEGIN
    INSERT INTO housekeeping_tasks (
        room_id, task_type, priority, title, description,
        estimated_duration, scheduled_at, due_date, created_by
    )
    SELECT
        r.id, 'daily', 'low',
        'Daily cleaning - Room ' || r.number,
        'Daily maintenance cleaning for room ' || r.number || ' (Floor ' || COALESCE(r.floor::text, 'N/A') || ')',
        25,
        NOW() + INTERVAL '1 hour',
        NOW() + INTERVAL '8 hours',
        'daily_maintenance_system'
    FROM rooms r
    WHERE r.status = 'available'
    AND NOT EXISTS (
        SELECT 1 FROM housekeeping_tasks ht
        WHERE ht.room_id = r.id
        AND ht.task_type = 'daily'
        AND ht.created_at::date = CURRENT_DATE
    )
    AND NOT EXISTS (
        SELECT 1 FROM housekeeping_tasks ht2
        WHERE ht2.room_id = r.id
        AND ht2.status IN ('pending', 'assigned', 'in-progress')
    );

    GET DIAGNOSTICS task_count = ROW_COUNT;

    RETURN QUERY SELECT
        task_count,
        'Created ' || task_count || ' daily cleaning tasks for available rooms'::TEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.run_daily_housekeeping_tasks()
 RETURNS TABLE(tasks_created integer, message text, task_details text)
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_tasks_created INTEGER := 0;
  v_room_record RECORD;
  v_task_details TEXT := '';
  v_today_date DATE := CURRENT_DATE;
BEGIN
  FOR v_room_record IN
    SELECT r.id AS room_id, r.number AS room_number, r.type AS room_type
    FROM rooms r
    WHERE r.status IN ('occupied', 'reserved')
    AND NOT EXISTS (
      SELECT 1
      FROM housekeeping_tasks ht
      WHERE ht.room_id = r.id
      AND ht.task_type = 'daily'
      AND DATE(ht.created_at) = v_today_date
    )
  LOOP
    INSERT INTO housekeeping_tasks (
      room_id, task_type, title, description, status, priority,
      assigned_to, estimated_duration, created_by
    ) VALUES (
      v_room_record.room_id,
      'daily',
      'Daily Cleaning - Room ' || v_room_record.room_number,
      'Daily housekeeping for ' || v_room_record.room_type || ' room. Must be completed before 2 PM check-in time.',
      'pending',
      'medium',
      '',
      30,
      'system_auto'
    );

    v_tasks_created := v_tasks_created + 1;
    v_task_details := v_task_details || 'Room ' || v_room_record.room_number || ', ';
  END LOOP;

  IF v_task_details != '' THEN
    v_task_details := SUBSTRING(v_task_details, 1, LENGTH(v_task_details) - 2);
  END IF;

  RETURN QUERY SELECT
    v_tasks_created,
    CASE
      WHEN v_tasks_created = 0 THEN 'No daily tasks needed (all rooms already have tasks for today)'
      WHEN v_tasks_created = 1 THEN '1 daily task created successfully'
      ELSE v_tasks_created || ' daily tasks created successfully'
    END,
    CASE
      WHEN v_task_details = '' THEN 'All occupied/reserved rooms already have daily tasks for today'
      ELSE 'Tasks created for: ' || v_task_details
    END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_department_from_service_type()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.department = CASE
        WHEN NEW.service_type = 'cleaning' THEN 'housekeeping'
        WHEN NEW.service_type = 'maintenance' THEN 'maintenance'
        WHEN NEW.service_type = 'food_delivery' THEN 'food_service'
        WHEN NEW.service_type = 'amenities' THEN 'guest_services'
        WHEN NEW.service_type = 'guest_services' THEN 'guest_services'
        ELSE 'general'
    END;

    NEW.urgency_level = CASE
        WHEN NEW.priority = 'urgent' THEN 5
        WHEN NEW.priority = 'high' THEN 4
        WHEN NEW.priority = 'medium' THEN 3
        WHEN NEW.priority = 'low' THEN 2
        ELSE 1
    END;

    BEGIN
        NEW.location_floor = CASE
            WHEN LENGTH(NEW.room_number) >= 3 THEN
                CAST(LEFT(NEW.room_number, 1) AS INTEGER)
            ELSE 1
        END;
    EXCEPTION WHEN OTHERS THEN
        NEW.location_floor = 1;
    END;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_breakfast_total()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    IF NEW.breakfast_included = TRUE AND NEW.breakfast_pax > 0 AND NEW.breakfast_price > 0 THEN
      NEW.breakfast_total := NEW.breakfast_pax * NEW.breakfast_price * (NEW.check_out - NEW.check_in);
    ELSE
      NEW.breakfast_total := 0;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_guest_count()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.adults IS DISTINCT FROM OLD.adults OR NEW.children IS DISTINCT FROM OLD.children THEN
      NEW.guest_count := NEW.adults + NEW.children;
    ELSIF NEW.guest_count IS DISTINCT FROM OLD.guest_count THEN
      NEW.adults := GREATEST(1, NEW.guest_count);
      NEW.children := GREATEST(0, NEW.guest_count - NEW.adults);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_room_total()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    IF NEW.room_rate IS NOT NULL AND NEW.check_in IS NOT NULL AND NEW.check_out IS NOT NULL THEN
      NEW.room_total := NEW.room_rate * (NEW.check_out - NEW.check_in);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_total_amount()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.total_price IS DISTINCT FROM OLD.total_price THEN
      NEW.total_amount := NEW.total_price;
    ELSIF NEW.total_amount IS DISTINCT FROM OLD.total_amount THEN
      NEW.total_price := NEW.total_amount;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_room_service_requests_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_room_status()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    IF NEW.status = 'checked-in' THEN
      UPDATE rooms SET status = 'occupied' WHERE id = NEW.room_id;
    ELSIF NEW.status = 'checked-out' THEN
      UPDATE rooms SET status = 'available' WHERE id = NEW.room_id;
    ELSIF NEW.status = 'cancelled' AND OLD.status = 'confirmed' THEN
      UPDATE rooms SET status = 'available' WHERE id = NEW.room_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_room_status_on_housekeeping_completion()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.status = 'completed' AND OLD.status != 'completed' AND NEW.task_type LIKE '%cleaning%' THEN
        IF NOT EXISTS (
            SELECT 1 FROM housekeeping_tasks
            WHERE room_id = NEW.room_id
            AND task_type LIKE '%cleaning%'
            AND status IN ('pending', 'assigned', 'in_progress')
            AND id != NEW.id
        ) THEN
            IF EXISTS (
                SELECT 1 FROM rooms
                WHERE id = NEW.room_id
                AND status = 'cleaning'
            ) THEN
                IF NOT EXISTS (
                    SELECT 1 FROM reservations
                    WHERE room_id = NEW.room_id
                    AND status IN ('confirmed', 'checked-in')
                ) THEN
                    UPDATE rooms SET status = 'available' WHERE id = NEW.room_id;
                END IF;
            END IF;
        END IF;

        NEW.completed_at = NOW();
    END IF;

    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_room_status_on_reservation_cancel()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.status = 'cancelled' AND (OLD.status IS NULL OR OLD.status != 'cancelled') THEN
    UPDATE rooms
    SET status = 'available'
    WHERE id = NEW.room_id
      AND status IN ('reserved', 'occupied')
      AND NOT EXISTS (
        SELECT 1 FROM reservations
        WHERE room_id = NEW.room_id
          AND id != NEW.id
          AND status IN ('confirmed', 'checked-in')
      );
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_room_status_on_reservation_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
        IF NEW.status = 'checked-in' THEN
            UPDATE rooms SET status = 'occupied' WHERE id = NEW.room_id;
        ELSIF NEW.status = 'confirmed' THEN
            UPDATE rooms SET status = 'reserved'
            WHERE id = NEW.room_id AND status = 'available';
        ELSIF NEW.status IN ('completed', 'checked-out') THEN
            IF NOT EXISTS (
                SELECT 1 FROM reservations
                WHERE room_id = NEW.room_id
                AND status IN ('confirmed', 'checked-in')
                AND id != NEW.id
            ) THEN
                UPDATE rooms SET status = 'cleaning' WHERE id = NEW.room_id;
            END IF;
        ELSIF NEW.status IN ('cancelled', 'no-show') THEN
            IF NOT EXISTS (
                SELECT 1 FROM reservations
                WHERE room_id = NEW.room_id
                AND status IN ('confirmed', 'checked-in')
                AND id != NEW.id
            ) THEN
                UPDATE rooms SET status = 'available' WHERE id = NEW.room_id;
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF NOT EXISTS (
            SELECT 1 FROM reservations
            WHERE room_id = OLD.room_id
            AND status IN ('confirmed', 'checked-in')
        ) THEN
            UPDATE rooms SET status = 'available' WHERE id = OLD.room_id;
        END IF;
        RETURN OLD;
    END IF;

    RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_room_status_on_reservation_delete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE rooms
  SET status = 'available'
  WHERE id = OLD.room_id
    AND status IN ('reserved', 'occupied', 'checked-in')
    AND NOT EXISTS (
      SELECT 1 FROM reservations
      WHERE room_id = OLD.room_id
        AND id != OLD.id
        AND status IN ('confirmed', 'checked-in')
    );
  RETURN OLD;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_room_status_on_task_complete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.status = 'completed' AND OLD.status != 'completed' THEN
    CASE NEW.task_type
      WHEN 'checkout' THEN
        UPDATE rooms
        SET status = 'available'
        WHERE id = NEW.room_id;

      WHEN 'daily' THEN
        UPDATE rooms
        SET status = CASE
          WHEN status = 'cleaning' THEN 'occupied'
          ELSE status
        END
        WHERE id = NEW.room_id;

      WHEN 'deep' THEN
        UPDATE rooms
        SET status = 'available'
        WHERE id = NEW.room_id;

      ELSE
        NULL;
    END CASE;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_room_status_on_task_completion()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.status = 'completed' AND OLD.status != 'completed' AND NEW.task_type IN ('checkout', 'daily') THEN
    UPDATE rooms
    SET status = 'available', updated_at = NOW()
    WHERE id = NEW.room_id AND status = 'cleaning';
  END IF;

  IF NEW.status = 'completed' AND OLD.status != 'completed' THEN
    NEW.completed_at = NOW();
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;


-- =====================================================================
-- BAGIAN 12 â€” TRIGGER (17)
--
-- Trigger on_auth_user_created pada auth.users TIDAK disertakan di sini
-- karena berada di luar skema public. Trigger tersebut memanggil
-- public.handle_new_user() dan harus dibuat terpisah pada proyek Supabase:
--
--   create trigger on_auth_user_created
--     after insert on auth.users
--     for each row execute function public.handle_new_user();
-- =====================================================================

CREATE TRIGGER update_deposits_updated_at BEFORE UPDATE ON public.deposits FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trigger_update_room_on_task_complete AFTER UPDATE OF status ON public.housekeeping_tasks FOR EACH ROW EXECUTE FUNCTION update_room_status_on_task_complete();
CREATE TRIGGER update_invoices_updated_at BEFORE UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trigger_calculate_total_amount BEFORE INSERT OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION calculate_total_amount();
CREATE TRIGGER trigger_sync_breakfast_total BEFORE INSERT OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION sync_breakfast_total();
CREATE TRIGGER trigger_sync_guest_count BEFORE UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION sync_guest_count();
CREATE TRIGGER trigger_sync_room_total BEFORE INSERT OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION sync_room_total();
CREATE TRIGGER trigger_sync_total_amount BEFORE UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION sync_total_amount();
CREATE TRIGGER trigger_update_room_on_reservation_cancel AFTER UPDATE OF status ON public.reservations FOR EACH ROW EXECUTE FUNCTION update_room_status_on_reservation_cancel();
CREATE TRIGGER trigger_update_room_on_reservation_delete BEFORE DELETE ON public.reservations FOR EACH ROW EXECUTE FUNCTION update_room_status_on_reservation_delete();
CREATE TRIGGER trigger_update_room_status AFTER INSERT OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION update_room_status();
CREATE TRIGGER log_request_changes_trigger AFTER INSERT OR UPDATE ON public.room_service_requests FOR EACH ROW EXECUTE FUNCTION log_request_changes();
CREATE TRIGGER set_department_trigger BEFORE INSERT OR UPDATE ON public.room_service_requests FOR EACH ROW EXECUTE FUNCTION set_department_from_service_type();
CREATE TRIGGER update_room_service_requests_updated_at BEFORE UPDATE ON public.room_service_requests FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trigger_create_housekeeping_task AFTER UPDATE OF status ON public.rooms FOR EACH ROW EXECUTE FUNCTION create_housekeeping_task_on_checkout();
CREATE TRIGGER update_service_items_updated_at BEFORE UPDATE ON public.service_items FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();


-- =====================================================================
-- AKHIR BERKAS
-- =====================================================================
