# StayManager

**Property Management System (PMS)** untuk hotel/penginapan dengan **asisten chatbot berbasis LLM (Google Gemini)**. Dibangun dengan Next.js 16 + Supabase, dirancang multi-tenant-ready sehingga satu basis kode dapat di-deploy ulang untuk hotel mana pun cukup dengan menyiapkan instance Supabase + konfigurasi data masing-masing properti.

---

## Fitur Utama

| Modul | Deskripsi |
|-------|-----------|
| **Dashboard** | KPI okupansi, pendapatan, tugas, dan ringkasan operasional harian |
| **Manajemen Kamar** | Kamar, tipe kamar kustom (`custom_room_types`), status & tarif |
| **Okupansi & Reservasi** | Booking, check-in/check-out, kalender okupansi, pembatalan + audit |
| **Tamu** | Data tamu, riwayat menginap, permintaan fasilitas |
| **Housekeeping** | Tugas pembersihan kamar, room service |
| **Keuangan** | Invoice, item tagihan, pembayaran, deposit, pengeluaran, laporan |
| **Inventaris / Logistik** | Stok, supplier, purchase order, transaksi inventaris |
| **Staff & Roles** | Manajemen staf + role/permission berbasis data (lihat [Roles & Akses](#roles--akses)) |
| **Chatbot** | Asisten LLM untuk cek kamar, reservasi, dan bantuan operasional |
| **Settings** | Identitas & konfigurasi properti |

## Tech Stack

- **Framework:** Next.js 16 (App Router) · React 19 · TypeScript
- **Styling:** Tailwind CSS v4 · Radix UI · Framer Motion · Recharts
- **Backend / DB / Auth:** Supabase (Postgres + Auth + RLS + Realtime)
- **LLM:** Google Gemini via `@ai-sdk/google` + Vercel AI SDK (`ai`)
- **Package manager:** pnpm 10
- **Deploy:** Vercel (rekomendasi)

---

## Prasyarat

- Node.js 20+ dan **pnpm 10** (`corepack enable` lalu `corepack prepare pnpm@10.33.0 --activate`). Versi yang dipakai saat pengembangan & pengujian: **Node.js 24.7.0** (lihat `.nvmrc`)
- Akun **Supabase** (project baru per hotel)
- **Google Gemini API key** — ambil di <https://ai.google.dev/apikey>

---

## Deploy untuk Hotel Baru

Ikuti langkah ini setiap kali menyiapkan instance untuk hotel/properti lain.

### 1. Clone & install

```bash
git clone https://github.com/DavxMero/staymanager.git
cd staymanager
pnpm install
```

### 2. Buat project Supabase baru

1. Buat project baru di <https://supabase.com/dashboard> (satu project = satu hotel).
2. Catat dari **Project Settings → API**:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` public key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key (rahasia, server-only) → `SUPABASE_SERVICE_ROLE_KEY`

### 3. Siapkan skema database

Untuk database Supabase kosong, jalankan [skema dasar](supabase/schema.sql) satu kali. Setelah itu, terapkan semua berkas di [supabase/migrations](supabase/migrations) sesuai urutan nama sebelum menjalankan versi aplikasi ini.

Untuk project lama, cadangkan database dan periksa riwayat migrasi terlebih dahulu. Lewati skema dasar dan terapkan hanya migrasi yang belum terpasang. Periksa reservasi aktif yang tumpang tindih sebelum memasang batasan tanggal. Uji kebijakan akses dan peran staf di staging karena migrasi RLS mengatur ulang hak tabel dan mempertahankan kebijakan lama yang bisa membatasi akses.

```bash
supabase link --project-ref <PROJECT_REF>
supabase migration list
supabase db push --dry-run
# Setelah daftar migrasi dan target diperiksa
supabase db push
```

### 4. Konfigurasi environment variables

Salin `.env.example` menjadi `.env.local` dan isi nilainya:

```bash
cp .env.example .env.local
```

```dotenv
# Supabase
NEXT_PUBLIC_SUPABASE_URL="https://<project-ref>.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="..."
NEXT_PUBLIC_HOTEL_TIME_ZONE="Asia/Makassar"
SUPABASE_SERVICE_ROLE_KEY="..."          # RAHASIA — jangan commit / jangan expose ke client

# Google Gemini (chatbot) — isi satu key saja
GOOGLE_GENERATIVE_AI_API_KEY="AIzaSy..."
```

### 5. Buat akun admin pertama

1. Jalankan aplikasi (langkah 6) dan daftar lewat halaman **/signup**, atau buat user di Supabase **Auth → Users**.
2. Di tabel `roles`, pastikan ada role dengan permission `*` (akses penuh).
3. Petakan user admin ke role tersebut lewat tabel `user_roles`.

Setelah login sebagai admin, sisa konfigurasi dilakukan dari UI (lihat bagian berikut).

### 6. Jalankan secara lokal

```bash
pnpm dev          # mode senyap (default, http://localhost:3000)
pnpm dev:turbo    # dengan Turbopack
pnpm build && pnpm start   # build produksi
```

---

## Konfigurasi Per-Hotel

Setelah skema & admin siap, sebagian besar penyesuaian dilakukan **lewat UI** (data, bukan kode):

- **Settings** — identitas properti (nama hotel, dll.)
- **Manajemen Kamar & Tipe Kamar** — daftar kamar nyata + tarif properti
- **Roles** — definisikan role & permission sesuai struktur staf hotel
- **Staff** — tambahkan staf dan tetapkan rolenya
- **Service Items / Fasilitas Tamu** — layanan & fasilitas yang ditawarkan
- **Inventaris** — supplier, item stok awal

Tidak perlu mengubah kode untuk hotel baru — cukup data di atas + environment variables.

---

## Deploy ke Produksi (Vercel)

1. Import repo ke Vercel.
2. Set environment variables yang sama seperti `.env.local` di **Project → Settings → Environment Variables**.
3. Build command `pnpm build`, output otomatis (Next.js).
4. Pastikan domain Supabase di-allow pada **Auth → URL Configuration** (Site URL + Redirect URLs) sesuai domain Vercel hotel tersebut.

Setiap hotel = satu project Vercel + satu project Supabase yang terpisah.

---

## Roles & Akses

Role bersifat **data-driven**, bukan hardcoded. Tabel `roles` menyimpan `name` + array `permissions`; tabel `user_roles` memetakan user ke role. Permission `*` berarti akses penuh (superadmin). Pengecekan dilakukan server-side via `src/lib/auth/server-permissions.ts` dan dilindungi RLS Supabase.

Artinya tiap hotel bebas mendefinisikan set role sendiri (mis. *Owner, Manager, Resepsionis, Housekeeping, Finance, Staff*) lewat modul **Roles** tanpa menyentuh kode.

---

## Chatbot (Gemini)

- Diatur di `src/app/api/chat/route.ts`.
- Melalui **Settings → AI**, pengelola dapat memilih Gemini 2.5 Flash (bawaan) atau Pro, mengubah gaya bahasa, dan menonaktifkan pembuatan reservasi baru melalui chat. Server membaca pengaturan dari `hotel_settings.chat_config`.
- `GOOGLE_GENERATIVE_AI_API_KEY` diisi **satu key saja**. Nilai dipakai apa adanya sebagai satu API key — key ganda dipisah koma tidak didukung dan akan menyebabkan autentikasi gagal.

---

## Struktur Proyek

```
src/
  app/            # Routes (App Router): dashboard, rooms, occupancy, guests,
                  #   financial, reports, settings, roles, staff, chatbot, api/...
  lib/
    auth/         # server-permissions.ts — role & permission checks
    supabase/     # server.ts / client Supabase (SSR)
supabase/
  migrations/     # migrasi SQL inkremental
scripts/          # util dev
```

---

## Catatan Skema Database

Tabel inti meliputi: `profiles`, `roles`, `user_roles`, `staff_members`, `rooms`, `custom_room_types`,
`reservations`, `guests`, `payments`, `invoices`, `billing_items`, `deposits`, `expenses`,
`housekeeping_tasks`, `room_service_requests`, `guest_facility_requests`, `guest_facility_items`,
`service_items`, `inventory_items`, `inventory_suppliers`, `inventory_purchase_orders`,
`inventory_purchase_order_items`, `inventory_transactions`, dan tabel chat.

Migrasi `20261227015418_role_policies.sql` mengaktifkan RLS pada tabel aplikasi dan memberi peran tamu saat pendaftaran. Periksa peran pengguna lama dan keterkaitan profil tamu dengan akun yang sudah terverifikasi. Realtime publication diaktifkan lewat migrasi `20260610105100_enable_realtime_publication.sql`.

---

## Pengujian lokal

Gunakan versi Node di `.nvmrc` untuk `pnpm test:stays`. Pengujian ini memeriksa pembayaran, pengembalian deposit, zona waktu, dan malam menginap tanpa koneksi database.

Hanya pada database uji terisolasi yang sudah dimigrasi, jalankan `tests/stays.sql`, `tests/role-access.sql`, dan `tests/chat-booking.sql` lewat psql dengan `-X -v ON_ERROR_STOP=1 -f <berkas>`. Gunakan koneksi administrator uji yang dapat beralih peran. Setiap berkas membatalkan transaksi setelah pemeriksaan selesai. Tes memakai data sintetis. Jangan jalankan skrip ini di database hotel.

## Scripts

| Perintah | Fungsi |
|----------|--------|
| `pnpm dev` | Dev server (mode senyap) |
| `pnpm dev:turbo` | Dev server dengan Turbopack |
| `pnpm build` | Build produksi |
| `pnpm start` | Jalankan hasil build |
| `pnpm lint` | ESLint |
| `pnpm test:stays` | Uji perhitungan masa inap |
| `pnpm clean` | Hapus `.next` |
