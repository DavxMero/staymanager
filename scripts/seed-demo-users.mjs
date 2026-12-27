/**
 * Membuat / memperbarui akun demo untuk peran yang belum punya akun demo.
 *
 * Idempoten: dijalankan ulang tidak membuat duplikat — akun yang sudah ada
 * hanya di-reset kata sandinya dan dipastikan pemetaan perannya benar.
 *
 * Kata sandi ditulis HANYA ke berkas kredensial di luar repositori.
 * Tidak ada kata sandi maupun kunci yang ditulis ke dalam repo.
 *
 *   node scripts/seed-demo-users.mjs
 *
 * Variabel lingkungan yang dibaca dari .env.local:
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Opsional:
 *   EVIDENCE_DIR — folder keluaran (bawaan: ../staymanager-evidence)
 */
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE_DIR = process.env.EVIDENCE_DIR
  || resolve(ROOT, '..', 'staymanager-evidence');

/* ---------- muat .env.local tanpa dependensi tambahan ---------- */
function loadEnvLocal() {
  const p = join(ROOT, '.env.local');
  if (!existsSync(p)) throw new Error('.env.local tidak ditemukan di ' + ROOT);
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim().replace(/\s+#.*$/, '');
    if ((val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!process.env[key]) process.env[key] = val;
  }
}
loadEnvLocal();

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !SERVICE_KEY) {
  console.error('GAGAL: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY kosong.');
  process.exit(1);
}

const admin = createClient(URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

/**
 * roleSlug   -> nama pada tabel public.roles (dipakai RBAC aplikasi)
 * profileRole-> nilai kolom public.profiles.role, DIBATASI CHECK constraint
 *               profiles_role_check yang hanya menerima: admin, manager,
 *               front-desk, housekeeping, maintenance, chef, waiter, cashier.
 *               Perhatikan kosakata ini BERBEDA dari slug tabel roles —
 *               'front_desk' vs 'front-desk', dan tidak ada nilai 'finance'
 *               sehingga peran finance dipetakan ke 'cashier'.
 */
const TARGETS = [
  {
    roleSlug: 'super_admin',
    email: 'demo.admin@hotel-asni.com',
    fullName: 'Admin Asni (Demo Super Admin)',
    profileRole: 'admin',
    department: 'Management',
  },
  {
    roleSlug: 'manager',
    email: 'demo.manager@hotel-asni.com',
    fullName: 'Dewi Lestari (Demo Manager)',
    profileRole: 'manager',
    department: 'Management',
  },
  {
    roleSlug: 'front_desk',
    email: 'demo.frontdesk@hotel-asni.com',
    fullName: 'Rina Pratiwi (Demo Front Desk)',
    profileRole: 'front-desk',
    department: 'Front Office',
  },
  {
    roleSlug: 'housekeeping',
    email: 'demo.housekeeping@hotel-asni.com',
    fullName: 'Sari Wulandari (Demo Housekeeping)',
    profileRole: 'housekeeping',
    department: 'Housekeeping',
  },
  {
    roleSlug: 'finance',
    email: 'demo.finance@hotel-asni.com',
    fullName: 'Budi Santoso (Demo Finance)',
    profileRole: 'cashier',
    department: 'Finance',
  },
  {
    // Tamu bukan staf, jadi tidak dibuatkan baris di tabel profiles.
    roleSlug: 'guest',
    email: 'demo.guest@hotel-asni.com',
    fullName: 'Andi Nugroho (Demo Guest)',
    profileRole: null,
    department: null,
  },
];

const newPassword = () => 'Demo!' + randomBytes(6).toString('hex');

async function findUserByEmail(email) {
  // listUsers dipaginasi; telusuri sampai ketemu agar idempoten.
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function main() {
  const { data: roles, error: roleErr } = await admin
    .from('roles').select('id, name');
  if (roleErr) throw roleErr;
  const roleId = Object.fromEntries(roles.map((r) => [r.name, r.id]));

  const results = [];

  for (const t of TARGETS) {
    if (!roleId[t.roleSlug]) {
      results.push({ ...t, status: 'GAGAL', reason: `peran '${t.roleSlug}' tidak ada di tabel roles` });
      continue;
    }

    const password = newPassword();
    let user = await findUserByEmail(t.email);
    let action;

    if (user) {
      const { data, error } = await admin.auth.admin.updateUserById(user.id, {
        password,
        email_confirm: true,
        user_metadata: { full_name: t.fullName },
      });
      if (error) throw error;
      user = data.user;
      action = 'diperbarui';
    } else {
      const { data, error } = await admin.auth.admin.createUser({
        email: t.email,
        password,
        email_confirm: true,
        user_metadata: { full_name: t.fullName },
      });
      if (error) throw error;
      user = data.user;
      action = 'dibuat';
    }

    // profil staf — dilewati untuk peran guest (tamu bukan staf)
    if (t.profileRole) {
      const { data: existingProfile } = await admin
        .from('profiles').select('id').eq('user_id', user.id).maybeSingle();

      const profilePayload = {
        user_id: user.id,
        full_name: t.fullName,
        email: t.email,
        role: t.profileRole,
        department: t.department,
        is_active: true,
      };
      const { error: profErr } = existingProfile
        ? await admin.from('profiles').update(profilePayload).eq('id', existingProfile.id)
        : await admin.from('profiles').insert(profilePayload);
      if (profErr) throw profErr;
    }

    // pemetaan peran RBAC — hapus dulu agar tidak menumpuk saat dijalankan ulang
    await admin.from('user_roles').delete().eq('user_id', user.id);
    const { error: urErr } = await admin
      .from('user_roles').insert({ user_id: user.id, role_id: roleId[t.roleSlug] });
    if (urErr) throw urErr;

    results.push({ ...t, userId: user.id, password, status: 'OK', action });
    console.log(`  ${action.padEnd(10)} ${t.email}  -> peran ${t.roleSlug}`);
  }

  /* ---------- tulis kredensial ke LUAR repositori ---------- */
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const credPath = join(EVIDENCE_DIR, 'demo-credentials.txt');
  const ok = results.filter((r) => r.status === 'OK');
  const body = [
    'KREDENSIAL AKUN DEMO — StayManager',
    'RAHASIA. Jangan commit. Jangan unggah ke repositori.',
    'Salin ke Bab 4.2 dokumen 13_Prosedur_Menjalankan_Program.docx,',
    'yang diserahkan ke portal kampus, bukan ke Git.',
    '',
    'Dibuat: ' + new Date().toISOString(),
    ''.padEnd(78, '='),
    '',
    ...ok.map((r) =>
      `Peran (slug tabel roles) : ${r.roleSlug}\n` +
      `Peran (kolom profiles)   : ${r.profileRole ?? '— (bukan staf)'}\n` +
      `Surel                    : ${r.email}\n` +
      `Kata sandi               : ${r.password}\n` +
      `Nama tampilan            : ${r.fullName}\n` +
      ''.padEnd(78, '-')),
  ].join('\n');
  writeFileSync(credPath, body, 'utf8');

  // Versi terbaca-mesin, dipakai skrip screenshot Playwright.
  writeFileSync(
    join(EVIDENCE_DIR, 'demo-credentials.json'),
    JSON.stringify(
      ok.map((r) => ({
        roleSlug: r.roleSlug, email: r.email,
        password: r.password, fullName: r.fullName,
      })), null, 2),
    'utf8');

  const failed = results.filter((r) => r.status !== 'OK');
  console.log(`\nKredensial ditulis ke: ${credPath}`);
  console.log(`Berhasil: ${ok.length}/${TARGETS.length}`);
  if (failed.length) {
    console.error('Gagal:', failed.map((f) => `${f.email} (${f.reason})`).join(', '));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('GAGAL:', e.message || e);
  process.exit(1);
});
