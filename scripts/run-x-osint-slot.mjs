#!/usr/bin/env node
// One proof-ledger slot: pick the next target, check the rate guard, observe, verify and (with --live) post.
// Zero dependencies, Node 18 or later. Built to be run by a scheduler; every line it prints is safe to log.
//
//   node scripts/run-x-osint-slot.mjs --dry-run    rotation, guard and post preview on sample data; nothing sent or saved
//   node scripts/run-x-osint-slot.mjs --preview    one real observation (uses one call); nothing posted or saved
//   node scripts/run-x-osint-slot.mjs --live       post straight to X (8 a day)
//   node scripts/run-x-osint-slot.mjs --enqueue    add one proof post a day to the Caelara Labs X queue, which publishes
//                                                  it within its own caps (the scheduled run)
//
// Guard: --live at most 8 posts in any rolling 24 hours, at least 2.5 hours apart; --enqueue at most 1 a UTC day and at least
// 20 hours apart (room for a late scheduler start without losing a day). Both are checked before any call is made.
// A lock file stops two runs from overlapping. Only routine results post on their own; anything else (a page that
// differs by visitor, or a change since the last check) is held in the state file for a person to review.
// State: ~/.caelaralabs/x-osint-state.json. Credentials: ~/.caelaralabs/x-osint.env (never printed).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_POSTS_24H = 8;
export const MIN_SPACING_MS = 2.5 * 3600 * 1000;
export const LIMITS = { live: { max: MAX_POSTS_24H, gapMs: MIN_SPACING_MS }, enqueue: { max: 1, gapMs: 20 * 3600 * 1000, windowMs: 20 * 3600 * 1000, perUtcDay: true } };
const DAY_MS = 24 * 3600 * 1000;
const LOCK_STALE_MS = 20 * 60 * 1000;
const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = join(homedir(), '.caelaralabs');
const STATE_FILE = join(DIR, 'x-osint-state.json');
const ENV_FILE = join(DIR, 'x-osint.env');
const LOCK_FILE = join(DIR, 'x-osint.lock');
const TARGETS_FILE = join(HERE, 'x-osint-targets.json');
const PUBLISHER = join(HERE, 'x-osint-publisher.mjs');
export const ENV_NAMES = ['CAELARA_KEY', 'X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_TOKEN_SECRET'];
export const QUEUE_ENV_NAMES = ['CAELARA_KEY', 'OEN_INGEST_TOKEN'];
const ALL_ENV = [...new Set([...ENV_NAMES, ...QUEUE_ENV_NAMES])];

// Rolling-window and spacing guard over the recorded post times.
export function guard(posts, now, { max = MAX_POSTS_24H, gapMs = MIN_SPACING_MS, windowMs = DAY_MS, perUtcDay = false } = {}) {
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const today = perUtcDay ? posts.filter((p) => day(Date.parse(p.ts)) === day(now)).length : 0;
  if (perUtcDay && today >= max) return { ok: false, reason: 'daily_limit', in24h: today, nextAt: new Date(Date.parse(day(now)) + DAY_MS).toISOString() };
  const recent = posts.filter((p) => now - Date.parse(p.ts) < windowMs).map((p) => Date.parse(p.ts)).sort((a, b) => a - b);
  const last = recent.length ? recent[recent.length - 1] : null;
  if (recent.length >= max) return { ok: false, reason: 'daily_limit', in24h: recent.length, nextAt: new Date(recent[0] + windowMs).toISOString() };
  if (last !== null && now - last < gapMs) return { ok: false, reason: 'spacing', in24h: recent.length, nextAt: new Date(last + gapMs).toISOString() };
  return { ok: true, reason: null, in24h: recent.length, nextAt: null };
}

// Never-checked targets first, in list order; then the one checked longest ago.
export function pick(targets, checked) {
  const fresh = targets.find((t) => !checked[t]);
  if (fresh) return fresh;
  return [...targets].sort((a, b) => Date.parse(checked[a]) - Date.parse(checked[b]))[0];
}

function loadState() {
  try {
    const s = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    return { posts: Array.isArray(s.posts) ? s.posts : [], enqueued: Array.isArray(s.enqueued) ? s.enqueued : [], checked: s.checked ?? {}, held: Array.isArray(s.held) ? s.held : [] };
  } catch {
    return { posts: [], enqueued: [], checked: {}, held: [] };
  }
}

function saveState(s) {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  s.posts = s.posts.filter((p) => Date.now() - Date.parse(p.ts) < 30 * DAY_MS);
  s.enqueued = s.enqueued.filter((p) => Date.now() - Date.parse(p.ts) < 30 * DAY_MS);
  s.held = s.held.slice(-50);
  const tmp = STATE_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, STATE_FILE);
  try { chmodSync(STATE_FILE, 0o600); } catch { /* not supported on this file system */ }
}

// KEY=VALUE lines; only the expected names are taken. Values are never printed.
function loadEnvFile() {
  const out = {};
  if (!existsSync(ENV_FILE)) return out;
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || !ALL_ENV.includes(m[1])) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (v) out[m[1]] = v;
  }
  return out;
}

function lock() {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  try {
    if (existsSync(LOCK_FILE) && Date.now() - statSync(LOCK_FILE).mtimeMs > LOCK_STALE_MS) rmSync(LOCK_FILE);
    writeFileSync(LOCK_FILE, String(process.pid), { flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}
const unlock = () => { try { rmSync(LOCK_FILE); } catch { /* already gone */ } };

const stamp = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
function logLine(fields) {
  const safe = Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${String(v).replace(/\s+/g, '_')}`);
  console.log(`${stamp()} ${safe.join(' ')}`);
}

function runPublisher(mode, target, env) {
  const args = [PUBLISHER, mode, '--target', target];
  if (mode === '--live') args.push('--routine-only');
  const r = spawnSync(process.execPath, args, { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 180000 });
  const out = r.stdout ?? '';
  const line = out.split(/\r?\n/).reverse().find((l) => l.startsWith('RESULT '));
  let res = { status: 'error', reason: r.error ? 'publisher_timeout' : 'no_result' };
  if (line) { try { res = JSON.parse(line.slice(7)); } catch { /* keep the error result */ } }
  const post = /----- post -----\r?\n([\s\S]*?)\r?\n----------------/.exec(out)?.[1] ?? null;
  const queued = /----- queue post -----\r?\n([\s\S]*?)\r?\n----------------------/.exec(out)?.[1] ?? null;
  return { res, post, queued };
}

// Simulated triggers against the guard, so the rules can be checked without posting anything.
export function simulate(triggerTimes, limits = LIMITS.live) {
  const posts = [];
  let blocked = 0;
  for (const t of triggerTimes) {
    if (guard(posts, t, limits).ok) posts.push({ ts: new Date(t).toISOString() }); else blocked += 1;
  }
  const t0 = triggerTimes[0];
  const perDay = [0, 1].map((d) => posts.filter((p) => Date.parse(p.ts) - t0 >= d * DAY_MS && Date.parse(p.ts) - t0 < (d + 1) * DAY_MS).length);
  let minGapH = Infinity;
  for (let i = 1; i < posts.length; i++) minGapH = Math.min(minGapH, (Date.parse(posts[i].ts) - Date.parse(posts[i - 1].ts)) / 3600000);
  let maxRolling = 0;
  for (const p of posts) { const t = Date.parse(p.ts); maxRolling = Math.max(maxRolling, posts.filter((q) => Date.parse(q.ts) <= t && t - Date.parse(q.ts) < DAY_MS).length); }
  return { posted: posts.length, blocked, perDay, minGapH: Number.isFinite(minGapH) ? Math.round(minGapH * 100) / 100 : null, maxRolling };
}

async function main() {
  const argv = process.argv.slice(2);
  const modes = ['--dry-run', '--preview', '--live', '--enqueue'].filter((m) => argv.includes(m));
  if (modes.length !== 1) { console.error('Usage: node scripts/run-x-osint-slot.mjs --dry-run | --preview | --live | --enqueue'); process.exit(2); }
  const mode = modes[0];
  const { targets } = JSON.parse(readFileSync(TARGETS_FILE, 'utf8'));
  const state = loadState();
  const env = loadEnvFile();
  const has = (n) => !!(env[n] || process.env[n]);
  const missing = ENV_NAMES.filter((n) => !has(n));
  const missingQueue = QUEUE_ENV_NAMES.filter((n) => !has(n));
  const now = Date.now();

  if (mode === '--dry-run') {
    console.log('Proof-ledger slot (dry run: nothing is fetched, posted or saved)');
    console.log(`  Targets: ${targets.length} in rotation; state file ${existsSync(STATE_FILE) ? 'present' : 'not created yet'}`);
    const order = [];
    const sim = { ...state.checked };
    for (let i = 0; i < 4; i++) { const t = pick(targets, sim); order.push(t); sim[t] = new Date(now + i * 1000).toISOString(); }
    console.log(`  Next targets: ${order.join(' -> ')}`);
    const g = guard(state.posts, now);
    console.log(`  Guard now: ${g.ok ? 'clear' : `blocked (${g.reason}) until ${g.nextAt}`}; ${g.in24h} of ${MAX_POSTS_24H} posts used in the last 24 hours`);
    console.log(`  Credentials file ${ENV_FILE}: ${existsSync(ENV_FILE) ? 'present' : 'missing'}; empty for --live: ${missing.length ? missing.join(', ') : 'none'}; empty for --enqueue: ${missingQueue.length ? missingQueue.join(', ') : 'none'}`);
    const gq = guard(state.enqueued, now, LIMITS.enqueue);
    console.log(`  Queue guard now: ${gq.ok ? 'clear' : `blocked (${gq.reason}) until ${gq.nextAt}`}; ${gq.in24h} of ${LIMITS.enqueue.max} queue posts in the last 20 hours`);
    const H = 3600000, start = Date.UTC(2026, 11, 6, 0, 15);
    const cases = [
      ['scheduled every 3 hours for 48 hours', Array.from({ length: 16 }, (_, i) => start + i * 3 * H)],
      ['every 3 hours, each fired twice a minute apart', Array.from({ length: 16 }, (_, i) => [start + i * 3 * H, start + i * 3 * H + 60000]).flat()],
      ['every hour for 48 hours', Array.from({ length: 48 }, (_, i) => start + i * H)],
      ['once a day, first start 40 minutes late', Array.from({ length: 2 }, (_, i) => start + i * 24 * H + (i === 0 ? 40 * 60000 : 0))],
      ['20 triggers within 10 minutes', Array.from({ length: 20 }, (_, i) => start + i * 30000)],
    ];
    console.log('  Guard simulation:');
    for (const [name, times] of cases) {
      const r = simulate(times);
      const q = simulate(times, LIMITS.enqueue);
      console.log(`    ${name}: --enqueue ${q.posted} queued, per day ${q.perDay.join('/')}, shortest gap ${q.minGapH ?? '-'} h; --live`);
      console.log(`     ${' '.repeat(name.length)} ${r.posted} posted, ${r.blocked} blocked, per day ${r.perDay.join('/')}, max in any 24 hours ${r.maxRolling}, shortest gap ${r.minGapH ?? '-'} h`);
    }
    const { res, post, queued } = runPublisher('--dry-run', order[0], {});
    console.log(`  Post preview for ${order[0]} (sample data, ${res.length}/280 as X counts it):`);
    for (const l of (post ?? '').split(/\r?\n/)) console.log(`    | ${l}`);
    console.log(`  Queue post preview for ${order[0]} (--enqueue, ${res.queue_length ?? '-'}/280 as the queue counts it):`);
    for (const l of (queued ?? '').split(/\r?\n/)) console.log(`    | ${l}`);
    return;
  }

  if (!lock()) { logLine({ slot: mode.slice(2), status: 'skipped', reason: 'another_run_in_progress' }); return; }
  try {
    if (mode === '--live' || mode === '--enqueue') {
      const slot = mode.slice(2);
      const need = mode === '--live' ? missing : missingQueue;
      if (need.length) { logLine({ slot, status: 'waiting', reason: 'missing_env', names: need.join(',') }); return; }
      const g = mode === '--live' ? guard(state.posts, now) : guard(state.enqueued, now, LIMITS.enqueue);
      if (!g.ok) { logLine({ slot, status: 'rate_limited', reason: g.reason, posts_24h: g.in24h, next: g.nextAt }); return; }
    } else if (!env.CAELARA_KEY && !process.env.CAELARA_KEY) {
      logLine({ slot: 'preview', status: 'waiting', reason: 'missing_env', names: 'CAELARA_KEY' }); return;
    }
    const target = pick(targets, state.checked);
    const { res } = runPublisher(mode, target, env);
    logLine({ slot: mode.slice(2), target, status: res.status, reason: res.reason, failures: Array.isArray(res.failures) ? res.failures.join(',') : undefined, problems: Array.isArray(res.problems) ? res.problems.join(',') : undefined, http: res.http, x_http: res.x_http, queue_http: res.queue_http, queue_id: res.queue_id, queue_status: res.queue_status, receipt_hash: res.receipt_hash, url: res.url });
    if (mode === '--live' || mode === '--enqueue') {
      if (res.receipt_hash || res.http) state.checked[target] = new Date().toISOString();
      if (res.status === 'enqueued') state.enqueued.push({ ts: new Date().toISOString(), target, queue_id: res.queue_id, queue_status: res.queue_status, receipt_hash: res.receipt_hash });
      if (res.status === 'posted') state.posts.push({ ts: new Date().toISOString(), target, url: res.url, receipt_hash: res.receipt_hash });
      if (res.status === 'held') state.held.push({ ts: new Date().toISOString(), target, reason: res.reason, cloaking: res.cloaking, mutated: res.mutated, receipt_hash: res.receipt_hash });
      saveState(state);
    }
  } finally {
    unlock();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
