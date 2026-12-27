/**
 * Mengumpulkan fakta lingkungan & repositori ke <EVIDENCE_DIR>/evidence.json.
 *
 * Prinsip:
 *  - HANYA menulis fakta. Tidak menyentuh berkas .docx.
 *  - Idempoten kecuali capturedAt.
 *  - Gagal keras: fakta yang tidak bisa didapat ditulis null dan dicatat
 *    alasannya pada array "gaps". Tidak pernah menebak.
 *  - Tidak pernah menulis nilai key/token/kata sandi. Diakhiri pemindaian
 *    secret yang MENGGAGALKAN proses bila ada yang bocor.
 *
 *   node scripts/capture-env.mjs
 */
import { execFileSync, execSync } from 'node:child_process';
import {
  readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync,
} from 'node:fs';

import { join, resolve, dirname, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE_DIR = process.env.EVIDENCE_DIR
  || resolve(ROOT, '..', 'staymanager-evidence');

const gaps = [];
const gap = (field, reason) => gaps.push({ field, reason });

const sh = (cmd, args) => {
  try {
    return execFileSync(cmd, args, {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch { /* di Windows pnpm adalah shim .cmd — coba lewat shell */ }
  if (process.platform === 'win32') {
    try {
      return execSync(`${cmd} ${args.join(' ')}`, {
        cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch { /* menyerah */ }
  }
  return null;
};

const readIf = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null);

/* ------------------------------ package.json ------------------------------ */
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

/* --------------------------------- node ---------------------------------- */
const nvmrcRaw = readIf(join(ROOT, '.nvmrc'));
const node = {
  version: process.version,
  enginesField: pkg.engines?.node ?? null,
  nvmrc: nvmrcRaw ? nvmrcRaw.trim() : null,
};
if (!node.enginesField) gap('node.enginesField', 'package.json tidak memiliki kolom engines');
if (!node.nvmrc) gap('node.nvmrc', 'berkas .nvmrc tidak ada di akar repositori');

/* --------------------------------- pnpm ---------------------------------- */
const lock = readIf(join(ROOT, 'pnpm-lock.yaml'));
const pnpm = {
  version: sh('pnpm', ['--version']),
  declaredPackageManager: pkg.packageManager ?? null,
  lockfileVersion: lock ? (lock.match(/^lockfileVersion:\s*'?([\d.]+)'?/m)?.[1] ?? null) : null,
};
if (!pnpm.version) gap('pnpm.version', 'perintah `pnpm --version` gagal dijalankan');
if (!pnpm.lockfileVersion) gap('pnpm.lockfileVersion', 'pnpm-lock.yaml tidak terbaca');

/* ------------------------------- playwright ------------------------------- */
const pwRaw = readIf(join(ROOT, 'playwright.config.ts'));
const playwright = { configFound: !!pwRaw, testDir: null, projects: [] };
if (pwRaw) {
  playwright.testDir = pwRaw.match(/testDir:\s*['"]([^'"]+)['"]/)?.[1] ?? null;
  playwright.projects = [...pwRaw.matchAll(/name:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  playwright.testDirExists = playwright.testDir
    ? existsSync(resolve(ROOT, playwright.testDir)) : null;
  if (playwright.testDirExists === false) {
    gap('playwright.testDir', `testDir '${playwright.testDir}' menunjuk direktori yang tidak ada`);
  }
} else {
  gap('playwright.testDir', 'playwright.config.ts tidak ditemukan');
}

/* --------------------------------- deploy --------------------------------- */
// Sengaja TIDAK memanggil `vercel` CLI: perintah itu bisa menggantung menunggu
// login interaktif. Hanya membaca artefak lokal yang sudah pasti ada.
const vercelProjectPath = join(ROOT, '.vercel', 'project.json');
const deploy = { productionUrl: null, vercelLinked: existsSync(vercelProjectPath) };
if (!deploy.vercelLinked) {
  gap('deploy.productionUrl',
    'repositori tidak tertaut ke Vercel (.vercel/project.json tidak ada) dan tidak ada vercel.json; '
    + 'URL produksi harus diisi manual');
}

/* ----------------------------------- git ---------------------------------- */
const git = {
  commit: sh('git', ['rev-parse', '--short', 'HEAD']),
  branch: sh('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
  dirty: (sh('git', ['status', '--porcelain']) || '') !== '',
};
if (!git.commit) gap('git.commit', 'perintah git gagal dijalankan');

/* ------------------------- pemindaian process.env ------------------------- */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (['.ts', '.tsx', '.js', '.jsx', '.mjs'].includes(extname(p))) out.push(p);
  }
  return out;
}
const scanRoots = ['src', 'scripts', 'tests'].map((d) => join(ROOT, d)).filter(existsSync);
const envUse = new Map();
for (const dir of scanRoots) {
  for (const file of walk(dir)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
      const key = m[1];
      if (!envUse.has(key)) envUse.set(key, new Set());
      envUse.get(key).add(relative(ROOT, file).replace(/\\/g, '/'));
    }
  }
}
// Variabel bawaan runtime / test-runner, bukan konfigurasi yang diisi pengguna.
const RUNTIME_VARS = new Set(['NODE_ENV', 'NODE_OPTIONS', 'CI', 'EVIDENCE_DIR']);
const envExampleRaw = readIf(join(ROOT, '.env.example')) || '';
const declaredInExample = new Set(
  [...envExampleRaw.matchAll(/^\s*([A-Z0-9_]+)\s*=/gm)].map((m) => m[1]),
);
const envRequired = [...envUse.entries()]
  .filter(([k]) => !RUNTIME_VARS.has(k))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, files]) => ({
    name,                                   // HANYA nama. Nilai tidak pernah ditulis.
    declaredInEnvExample: declaredInExample.has(name),
    usedIn: [...files].sort(),
  }));

/* ------------------------- artefak basis data (SQL) ----------------------- */
const constraintsSql = readIf(join(EVIDENCE_DIR, 'constraints.sql'));
const policiesSql = readIf(join(EVIDENCE_DIR, 'policies.sql'));
const migrationsDir = join(ROOT, 'supabase', 'migrations');
const db = {
  migrationFiles: existsSync(migrationsDir)
    ? readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
    : [],
  constraintsSqlCaptured: !!constraintsSql,
  policiesSqlCaptured: !!policiesSql,
  policyCount: policiesSql ? (policiesSql.match(/^create policy /gim) || []).length : null,
  rlsEnabledTableCount: policiesSql
    ? (policiesSql.match(/enable row level security/gi) || []).length : null,
  exclusionConstraints: constraintsSql
    ? [...constraintsSql.matchAll(/add constraint (\w+)\s*\n\s*EXCLUDE/gi)].map((m) => m[1])
    : [],
};

/* ------------------------- skema dasar + verifikasi ----------------------- */
const schemaPath = join(ROOT, 'supabase', 'schema.sql');
const schemaRaw = readIf(schemaPath);
const countOf = (re) => (schemaRaw ? (schemaRaw.match(re) || []).length : null);

db.schemaSql = schemaRaw ? 'supabase/schema.sql' : null;
db.schemaSqlCaptured = !!schemaRaw;
db.schemaSqlBytes = schemaRaw ? statSync(schemaPath).size : null;
db.schemaSqlMethod = schemaRaw
  ? 'rekonstruksi dari katalog sistem PostgreSQL (pg_class, pg_attribute, pg_attrdef, '
    + 'pg_constraint, pg_indexes, pg_proc, pg_trigger, pg_sequences) — bukan keluaran pg_dump'
  : null;
db.schemaSqlCounts = schemaRaw ? {
  createTable: countOf(/^create table/gim),
  createFunction: countOf(/^CREATE OR REPLACE FUNCTION/gim),
  createTrigger: countOf(/^CREATE TRIGGER/gim),
  createIndex: countOf(/^CREATE INDEX/gim),
  createSequence: countOf(/^create sequence/gim),
} : null;

if (!db.schemaSqlCaptured) {
  gap('db.schemaSql',
    'dump skema dasar belum ada. Jalankan `supabase db dump --schema public` setelah '
    + '`supabase link`, atau rekonstruksi lewat introspeksi katalog.');
}

const verifyRaw = readIf(join(EVIDENCE_DIR, 'verify', 'verify-result.json'));
db.verification = verifyRaw ? JSON.parse(verifyRaw) : null;
if (!db.verification) {
  gap('db.verification',
    'belum ada hasil uji reproduksibilitas; jalankan verify/verify_schema.py terhadap '
    + 'basis data PostgreSQL lokal yang kosong');
} else if (!db.verification.reproducible) {
  gap('db.verification',
    'uji reproduksibilitas TIDAK lolos — lihat verify/verify-result.json');
}

/* ------------------------------- akun demo -------------------------------- */
const credJsonRaw = readIf(join(EVIDENCE_DIR, 'demo-credentials.json'));
const demoAccounts = credJsonRaw
  // Kata sandi SENGAJA dibuang di sini. evidence.json hanya memuat surel & peran.
  ? JSON.parse(credJsonRaw).map((c) => ({ roleSlug: c.roleSlug, email: c.email }))
  : [];
if (!demoAccounts.length) {
  gap('demoAccounts', 'demo-credentials.json tidak ada; jalankan `pnpm seed:demo`');
}

/* ------------------------------ tangkapan layar --------------------------- */
const shotManifestRaw = readIf(join(EVIDENCE_DIR, 'screenshots-manifest.json'));
const screenshots = shotManifestRaw ? JSON.parse(shotManifestRaw) : [];
if (!screenshots.length) {
  gap('screenshots', 'screenshots-manifest.json tidak ada; jalankan `pnpm capture:shots` '
    + 'dengan aplikasi sedang berjalan');
}

/* --------------------------------- tulis ---------------------------------- */
const evidence = {
  capturedAt: new Date().toISOString(),
  repo: { name: pkg.name, version: pkg.version },
  git, node, pnpm, playwright, deploy,
  env: { required: envRequired },
  db, demoAccounts, screenshots,
  gaps,
};

mkdirSync(EVIDENCE_DIR, { recursive: true });
const outPath = join(EVIDENCE_DIR, 'evidence.json');
writeFileSync(outPath, JSON.stringify(evidence, null, 2), 'utf8');

/* ----------------------- gerbang keras: pindai secret ---------------------- */
const SECRET_PATTERNS = [
  [/AIzaSy[0-9A-Za-z_-]{20,}/, 'Google API key'],
  [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, 'JWT / kunci Supabase'],
  [/sbp_[0-9a-f]{20,}/, 'Supabase access token'],
  [/postgres(ql)?:\/\/[^\s"']*:[^\s"']+@/, 'connection string berisi kata sandi'],
];
// Berkas kredensial yang memang disengaja: berisi rahasia by design, berada di
// luar repositori, dan WAJIB tidak pernah di-commit. Dilaporkan sebagai
// peringatan agar tetap terlihat, bukan sebagai kegagalan.
const EXPECTED_SECRET_FILES = /^(demo-credentials\.|\.db\.url$|\.db-url$)/;
const expectedSecrets = [];
const leaks = [];
const scanDir = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { scanDir(p); continue; }
    if (['.png', '.jpg', '.jpeg', '.webp', '.pdf'].includes(extname(p))) continue;
    const text = readFileSync(p, 'utf8');
    for (const [re, label] of SECRET_PATTERNS) {
      if (!re.test(text)) continue;
      const rel = relative(EVIDENCE_DIR, p);
      if (EXPECTED_SECRET_FILES.test(name)) expectedSecrets.push(`${rel}: ${label}`);
      else leaks.push(`${rel}: ${label}`);
    }
  }
};
scanDir(EVIDENCE_DIR);

console.log(`evidence.json ditulis ke ${outPath}`);
console.log(`  variabel lingkungan  : ${envRequired.length}`);
console.log(`  berkas migrasi       : ${db.migrationFiles.length}`);
console.log(`  policy RLS           : ${db.policyCount ?? '—'}`);
console.log(`  akun demo            : ${demoAccounts.length}`);
console.log(`  tangkapan layar      : ${screenshots.length}`);
console.log(`  gaps                 : ${gaps.length}`);
for (const g of gaps) console.log(`    - ${g.field}: ${g.reason}`);

if (expectedSecrets.length) {
  console.log('\nBerkas kredensial yang disengaja (di luar repo, JANGAN di-commit,');
  console.log('hapus setelah tidak dipakai):');
  for (const s of expectedSecrets) console.log('  ' + s);
}
if (leaks.length) {
  console.error('\nGAGAL — secret tak terduga terdeteksi di folder evidence:');
  for (const l of leaks) console.error('  ' + l);
  process.exit(1);
}
console.log('\nPemindaian secret: BERSIH (tidak ada kebocoran tak terduga).');
