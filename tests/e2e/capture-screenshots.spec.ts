/**
 * Menangkap tangkapan layar tiap modul untuk setiap peran demo.
 *
 * Prasyarat:
 *   1. `node scripts/seed-demo-users.mjs`  — menghasilkan demo-credentials.json
 *   2. Aplikasi sudah berjalan (`pnpm dev`) di BASE_URL
 *
 * Menjalankan:
 *   pnpm exec playwright test --project=e2e
 *
 * Keluaran ditulis ke LUAR repositori: <EVIDENCE_DIR>/screenshots/
 * Bawaan EVIDENCE_DIR: ../staymanager-evidence
 *
 * Hanya memakai akun demo. Tidak pernah memotret data tamu asli.
 */
import { test, expect, type Page } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const EVIDENCE_DIR =
  process.env.EVIDENCE_DIR || resolve(process.cwd(), '..', 'staymanager-evidence');
const SHOT_DIR = join(EVIDENCE_DIR, 'screenshots');
const CRED_PATH = join(EVIDENCE_DIR, 'demo-credentials.json');

type Cred = { roleSlug: string; email: string; password: string; fullName: string };

if (!existsSync(CRED_PATH)) {
  throw new Error(
    `Kredensial demo tidak ditemukan di ${CRED_PATH}. ` +
    'Jalankan lebih dahulu: node scripts/seed-demo-users.mjs',
  );
}
const creds: Cred[] = JSON.parse(readFileSync(CRED_PATH, 'utf8'));
const credOf = (slug: string) => {
  const c = creds.find((x) => x.roleSlug === slug);
  if (!c) throw new Error(`Kredensial peran '${slug}' tidak ada di ${CRED_PATH}`);
  return c;
};

/**
 * Modul per peran, mengikuti larik permissions pada tabel public.roles.
 * Catatan: tidak ada rute halaman /housekeeping — tugas housekeeping berada
 * di dalam modul occupancy, sehingga peran housekeeping memotret rute itu.
 */
const MODULES: Record<string, Array<{ name: string; path: string }>> = {
  super_admin: [
    { name: 'dashboard', path: '/dashboard' },
    { name: 'occupancy-reservasi', path: '/occupancy' },
    { name: 'manajemen-kamar', path: '/rooms' },
    { name: 'manajemen-tamu', path: '/guests' },
    { name: 'keuangan', path: '/financial' },
    { name: 'tagihan', path: '/billing' },
    { name: 'laporan', path: '/reports' },
    { name: 'inventaris-logistik', path: '/logistics' },
    { name: 'pengeluaran', path: '/expenses' },
    { name: 'fasilitas-tamu', path: '/guest-facilities' },
    { name: 'peran-akses', path: '/roles' },
    { name: 'staf', path: '/staff' },
    { name: 'pengaturan', path: '/settings' },
    { name: 'chatbot', path: '/chatbot' },
  ],
  manager: [
    { name: 'dashboard', path: '/dashboard' },
    { name: 'occupancy-reservasi', path: '/occupancy' },
    { name: 'manajemen-kamar', path: '/rooms' },
    { name: 'manajemen-tamu', path: '/guests' },
    { name: 'tagihan', path: '/billing' },
    { name: 'laporan', path: '/reports' },
    { name: 'staf', path: '/staff' },
    { name: 'pengaturan', path: '/settings' },
  ],
  front_desk: [
    { name: 'dashboard', path: '/dashboard' },
    { name: 'occupancy-reservasi', path: '/occupancy' },
    { name: 'manajemen-kamar', path: '/rooms' },
    { name: 'manajemen-tamu', path: '/guests' },
    { name: 'tagihan', path: '/billing' },
    { name: 'chatbot', path: '/chatbot' },
  ],
  housekeeping: [
    { name: 'manajemen-kamar', path: '/rooms' },
    { name: 'occupancy-housekeeping', path: '/occupancy' },
  ],
  finance: [
    { name: 'tagihan', path: '/billing' },
    { name: 'keuangan', path: '/financial' },
    { name: 'laporan', path: '/reports' },
  ],
  guest: [
    { name: 'chatbot', path: '/chatbot' },
  ],
};

const manifest: Array<{ role: string; module: string; path: string; file: string }> = [];

test.use({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
});

/** Menonaktifkan animasi & transisi agar hasil tangkapan deterministik. */
async function stabilise(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addStyleTag({
    content: `*, *::before, *::after {
      animation-duration: 0s !important;
      animation-delay: 0s !important;
      transition-duration: 0s !important;
      transition-delay: 0s !important;
      caret-color: transparent !important;
    }`,
  });
}

async function settle(page: Page) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForLoadState('networkidle').catch(() => { /* biarkan bila polling terus */ });
  await stabilise(page);
  await page.waitForTimeout(700);
}

async function shoot(page: Page, role: string, moduleName: string, path: string) {
  mkdirSync(SHOT_DIR, { recursive: true });
  const file = `${role}__${moduleName}.png`;
  await page.screenshot({ path: join(SHOT_DIR, file), fullPage: false });
  manifest.push({ role, module: moduleName, path, file });
}

async function login(page: Page, c: Cred) {
  await page.goto('/login');
  await settle(page);
  await page.locator('#email').fill(c.email);
  await page.locator('#password').fill(c.password);
  await page.locator('button[type="submit"]').click();
  // Login mengalihkan ke /dashboard, atau ke /chatbot bila hanya berperan guest.
  await page.waitForURL(/\/(dashboard|chatbot)/, { timeout: 45_000 });
  await settle(page);
}

test.describe.configure({ mode: 'serial' });

test('halaman login dan pendaftaran (tanpa autentikasi)', async ({ page }) => {
  await page.goto('/login');
  await settle(page);
  await expect(page.locator('#email')).toBeVisible();
  await shoot(page, 'publik', 'login', '/login');

  await page.goto('/signup');
  await settle(page);
  await shoot(page, 'publik', 'pendaftaran', '/signup');
});

for (const roleSlug of Object.keys(MODULES)) {
  test(`tangkapan layar peran ${roleSlug}`, async ({ page }) => {
    const c = credOf(roleSlug);
    await login(page, c);

    for (const m of MODULES[roleSlug]) {
      await page.goto(m.path);
      await settle(page);
      await shoot(page, roleSlug, m.name, m.path);
    }
  });
}

test.afterAll(() => {
  if (!manifest.length) return;
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(
    join(EVIDENCE_DIR, 'screenshots-manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );
  console.log(`\n${manifest.length} tangkapan layar ditulis ke ${SHOT_DIR}`);
});
