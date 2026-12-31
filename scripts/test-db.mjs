#!/usr/bin/env node
/**
 * Database test runner.
 *
 * Mode 1 (default, local): spins up a throw-away PostgreSQL cluster using the
 *   locally installed Postgres binaries, loads a small Supabase emulation shim
 *   (auth schema, API roles, default grants), applies every migration in
 *   supabase/migrations and runs every supabase/tests/NN_*.sql file.
 *   Requires PostgreSQL 15+ installed. Set PG_BIN to its bin directory if it
 *   is not auto-detected.
 *
 * Mode 2 (remote): if TEST_DATABASE_URL is set, runs the test files against
 *   that database (e.g. a local `supabase start` stack or a disposable
 *   Supabase branch) WITHOUT the shim. Migrations must already be applied.
 *   Every test file runs inside a transaction and rolls back.
 *   Never point this at production.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(root, 'supabase', 'migrations');
const testsDir = join(root, 'supabase', 'tests');
const isWin = process.platform === 'win32';
const exe = (name) => (isWin ? `${name}.exe` : name);

function findPgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const which = spawnSync(isWin ? 'where' : 'which', ['psql'], { encoding: 'utf8' });
  if (which.status === 0) return dirname(which.stdout.split(/\r?\n/)[0].trim());
  if (isWin) {
    const base = 'C:\\Program Files\\PostgreSQL';
    if (existsSync(base)) {
      const versions = readdirSync(base).sort((a, b) => Number(b) - Number(a));
      for (const v of versions) {
        const bin = join(base, v, 'bin');
        if (existsSync(join(bin, exe('psql')))) return bin;
      }
    }
  }
  throw new Error('PostgreSQL binaries not found. Install PostgreSQL 15+ or set PG_BIN.');
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (res.error) throw res.error;
  return res;
}

function psqlFile(psql, conn, file) {
  const res = run(psql, [...conn, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', file], {
    env: { ...process.env, PGOPTIONS: '--client-min-messages=notice' },
  });
  const output = `${res.stdout}${res.stderr}`;
  return { ok: res.status === 0, output };
}

function summarize(output) {
  const passes = (output.match(/PASS:/g) || []).length;
  return passes;
}

function runTestFiles(psql, conn) {
  const files = readdirSync(testsDir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();
  let total = 0;
  for (const f of files) {
    const { ok, output } = psqlFile(psql, conn, join(testsDir, f));
    const passes = summarize(output);
    total += passes;
    if (!ok) {
      console.error(`\n✗ ${f}\n`);
      console.error(
        output
          .split(/\r?\n/)
          .filter((l) => /PASS|FAIL|ERROR|CONTEXT/.test(l))
          .join('\n'),
      );
      return { ok: false, total };
    }
    console.log(`✓ ${f}  (${passes} assertions passed)`);
  }
  return { ok: true, total };
}

const pgBin = findPgBin();
const psql = join(pgBin, exe('psql'));

if (process.env.TEST_DATABASE_URL) {
  console.log('Running DB tests against TEST_DATABASE_URL (no shim)…');
  const { ok, total } = runTestFiles(psql, [process.env.TEST_DATABASE_URL]);
  console.log(ok ? `\nAll DB tests passed (${total} assertions).` : '\nDB tests FAILED.');
  process.exit(ok ? 0 : 1);
}

const port = process.env.TEST_PG_PORT || '54329';
const dataDir = join(root, '.tmp-pg', 'data');
const logFile = join(root, '.tmp-pg', 'server.log');
const conn = ['-h', 'localhost', '-p', port, '-U', 'postgres', '-d', 'postgres'];
const pgCtl = join(pgBin, exe('pg_ctl'));

rmSync(join(root, '.tmp-pg'), { recursive: true, force: true });
mkdirSync(join(root, '.tmp-pg'), { recursive: true });

console.log(`Using PostgreSQL binaries in ${pgBin}`);
let res = run(join(pgBin, exe('initdb')), ['-D', dataDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale']);
if (res.status !== 0) {
  console.error(res.stdout, res.stderr);
  process.exit(1);
}
// stdio must be ignored: on Windows the postmaster inherits pg_ctl's handles,
// so captured pipes would never close and spawnSync would hang.
res = run(pgCtl, ['-D', dataDir, '-o', `-p ${port} -c listen_addresses=localhost`, '-l', logFile, '-w', 'start'], {
  stdio: 'ignore',
});
if (res.status !== 0) {
  console.error(`Could not start temporary Postgres. See ${logFile}`);
  process.exit(1);
}

let exitCode = 0;
try {
  const shim = psqlFile(psql, conn, join(testsDir, '_local_supabase_shim.sql'));
  if (!shim.ok) throw new Error(`Shim failed:\n${shim.output}`);

  const migrations = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const m of migrations) {
    const r = psqlFile(psql, conn, join(migrationsDir, m));
    if (!r.ok) throw new Error(`Migration ${m} failed:\n${r.output}`);
    console.log(`✓ migration ${m}`);
  }

  const { ok, total } = runTestFiles(psql, conn);
  if (!ok) exitCode = 1;
  else console.log(`\nAll DB tests passed (${total} assertions).`);
} catch (err) {
  console.error(err.message);
  exitCode = 1;
} finally {
  run(pgCtl, ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
  if (!process.env.KEEP_TEST_PG) rmSync(join(root, '.tmp-pg'), { recursive: true, force: true });
}
process.exit(exitCode);
