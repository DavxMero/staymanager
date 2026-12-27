-- Mencegah dua reservasi aktif menempati kamar yang sama pada rentang tanggal
-- yang beririsan. Ditegakkan di lapisan basis data, bukan hanya di antarmuka.
--
-- Rentang bersifat setengah terbuka '[)': tanggal check_out tidak dihitung sebagai
-- malam menginap, sehingga reservasi yang berakhir tanggal 13 dan reservasi lain
-- yang dimulai tanggal 13 di kamar yang sama tidak dianggap bertabrakan.
--
-- Pelanggaran ditolak dengan SQLSTATE 23P01 (exclusion_violation), ditangani di
-- src/app/api/chat/route.ts dan src/app/api/bookings/[id]/restore/route.ts.

-- Wajib: menggabungkan pembandingan kesamaan (=) pada room_id dengan pembandingan
-- irisan rentang (&&) di dalam satu indeks GiST.
create extension if not exists btree_gist;

-- Postgres tidak mendukung ADD CONSTRAINT IF NOT EXISTS, jadi dijaga manual agar
-- migrasi aman dijalankan ulang pada basis data yang sudah memilikinya.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'no_overlap_active_reservations'
      and conrelid = 'public.reservations'::regclass
  ) then
    alter table public.reservations
      add constraint no_overlap_active_reservations
      exclude using gist (
        room_id with =,
        daterange(check_in, check_out, '[)') with &&
      )
      where (
        status in ('confirmed', 'checked-in')
        and room_id is not null
      );
  end if;
end
$$;
