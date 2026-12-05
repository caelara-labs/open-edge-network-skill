#!/usr/bin/env node
// Open Edge Network proof-ledger post for X: one multi-vantage observation of a domain, its signed record, and a
// plain-language post anyone can check. Zero dependencies, Node 18 or later.
//
//   node scripts/x-osint-publisher.mjs --dry-run --target example.com   sample data, nothing fetched or posted
//   node scripts/x-osint-publisher.mjs --preview --target example.com   real observation (uses one call), not posted
//   node scripts/x-osint-publisher.mjs --live --target example.com      real observation, verified, then posted
//   node scripts/x-osint-publisher.mjs --enqueue --target example.com   real observation, verified, then added to the
//                                       Caelara Labs X queue (status.caelaralabs.com), which publishes under its own caps
//   Add --routine-only to post only routine results (same page everywhere, no change); anything else is held.
//   --enqueue always holds anything but a routine result.
//
// Key: CAELARA_KEY or ~/.caelaralabs/credentials.json (scripts/setup.mjs). Posting needs X user-context credentials in
// X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN and X_ACCESS_TOKEN_SECRET; --enqueue needs OEN_INGEST_TOKEN instead.
// No key or credential is ever printed.
// A post is sent only when the observation is complete and its receipt verifies offline against the published keys.
import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { loadJwks, verifyJws, sha256Hex } from './verify.mjs';
import { composeQueuePost } from './x-osint-format.mjs';

const API = 'https://api.caelaralabs.com';
const EDGE = 'https://edge.caelaralabs.com';
const LOOKUPS = ['https://shield.caelaralabs.com/v1/shield/receipt/', 'https://caelaralabs.com/verify/'];
const X_POST_URL = 'https://api.x.com/2/tweets';
const INGEST_URL = 'https://status.caelaralabs.com/v1/oen/control/ingest';
const KEY_RE = /^ck_(trial|edge|pass|live)_[A-Za-z0-9_-]{8,}$/;
const URL_WEIGHT = 23; // X counts every link as 23 characters
const MAX_POST = 280;

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const MODE = ['--dry-run', '--preview', '--live', '--enqueue'].filter((m) => argv.includes(m));
const say = (s = '') => console.log(s);
function fail(s) { console.error(`x-osint-publisher: ${s}`); process.exit(1); }
const code = (d) => (typeof d?.error === 'string' && /^[A-Za-z_]{1,48}$/.test(d.error) ? d.error : 'unknown');
// One machine-readable line for schedulers (no keys or credentials in it). Exit 0 posted or previewed, 3 held for
// review, 4 skipped, 1 error.
const EXIT = { posted: 0, enqueued: 0, preview: 0, held: 3, skipped: 4, error: 1 };
function result(status, extra = {}) {
  console.log('RESULT ' + JSON.stringify({ status, target, ...extra }));
  process.exit(EXIT[status] ?? 1);
}
const ROUTINE_ONLY = argv.includes('--routine-only');
// What the API reports as not answering on a partial observation (vantage, dns, asn or ct), safe to log.
const failuresOf = (b) => (Array.isArray(b?.failures) ? b.failures.filter((f) => typeof f === 'string' && /^[a-z0-9:_-]{1,64}$/i.test(f)).slice(0, 12) : []);

if (MODE.length !== 1) fail('choose exactly one of --dry-run, --preview, --live or --enqueue, with --target <domain>.');
const target = String(opt('--target') ?? '').trim().toLowerCase();
if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(target)) fail('--target must be a public domain name, for example example.com.');

// Plain-language lines from the observation. Neutral wording: facts seen, never accusations.
function lines(obs) {
  const c = obs.consensus ?? {};
  const same = c.cloaking === 'none' ? 'yes' : c.cloaking === 'variant' ? 'small differences' : 'no, it differs by visitor';
  const ct = obs.ct ?? {};
  const cert = ct.ok === false ? 'not checked' : ct.fresh ? 'recently logged' : 'publicly logged';
  const spf = obs.dns?.spf?.present, dmarc = obs.dns?.dmarc?.present;
  const mail = spf && dmarc ? 'in place' : spf || dmarc ? 'partly in place' : 'not found';
  return [
    `${target}, checked from ${c.answered ?? c.vantages ?? 'several'} places at once:`,
    `Same page for everyone: ${same}`,
    `Certificate: ${cert}`,
    `Email protection: ${mail}`,
    `Changed since last check: ${obs.mutated ? 'yes' : 'no'}`,
  ];
}

export function composePost(obs, proofRoot, checkUrl) {
  const short = `${proofRoot.slice(0, 8)}…${proofRoot.slice(-4)}`;
  const full = [...lines(obs), '', `Signed record ${short}, checkable offline. No page content kept.`, checkUrl].join('\n');
  if (weightOf(full) <= MAX_POST) return { text: full, weight: weightOf(full) };
  const text = [...lines(obs), '', `Signed record ${short}, checkable offline.`, checkUrl].join('\n');
  return { text, weight: weightOf(text) };
}

export function weightOf(text) {
  return [...text.replace(/https?:\/\/\S+/g, 'x'.repeat(URL_WEIGHT))].length;
}

function caelaraKey() {
  if (process.env.CAELARA_KEY && KEY_RE.test(process.env.CAELARA_KEY)) return process.env.CAELARA_KEY;
  const f = join(homedir(), '.caelaralabs', 'credentials.json');
  if (!existsSync(f)) return null;
  try { const c = JSON.parse(readFileSync(f, 'utf8')); return KEY_RE.test(c.key) ? c.key : null; } catch { return null; }
}

async function observe(key) {
  const res = await fetch(`${API}/v1/oen/intel?target=${encodeURIComponent(target)}`, {
    headers: { 'X-Caelara-Key': key, Accept: 'application/json', 'User-Agent': 'oen-proof-ledger/1.0' },
    signal: AbortSignal.timeout(45000),
  });
  let body = {};
  try { body = await res.json(); } catch { /* non-JSON answer */ }
  if (!res.ok) result('skipped', { reason: 'observation_refused', http: res.status, error: code(body) });
  const h = (n) => res.headers.get(n);
  return {
    http: res.status,
    body,
    receiptHash: h('X-OEN-Receipt-Hash'),
    merkleRoot: h('X-OEN-Merkle-Root'),
    mutated: h('X-OEN-Mutated') === 'true',
    receipt: h('X-Caelara-Receipt') ?? body.receipt,
  };
}

// Link to a public lookup only when it actually finds this record; otherwise the network home page.
async function checkLink(o) {
  for (const id of [o.receiptHash, o.receipt ? sha256Hex(o.receipt) : null].filter(Boolean)) {
    for (const base of LOOKUPS) {
      try {
        const r = await fetch(base + id, { signal: AbortSignal.timeout(10000) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d.found === true) return base + id;
      } catch { /* try the next lookup */ }
    }
  }
  return EDGE;
}

// OAuth 1.0a user-context signature (HMAC-SHA1) for one JSON POST. The JSON body is not part of the base string.
const pct = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
function oauthHeader(method, url, creds) {
  const p = {
    oauth_consumer_key: creds.key, oauth_nonce: randomBytes(16).toString('hex'), oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: creds.token, oauth_version: '1.0',
  };
  const params = Object.keys(p).sort().map((k) => `${pct(k)}=${pct(p[k])}`).join('&');
  const base = [method, pct(url), pct(params)].join('&');
  p.oauth_signature = createHmac('sha1', `${pct(creds.secret)}&${pct(creds.tokenSecret)}`).update(base).digest('base64');
  return 'OAuth ' + Object.keys(p).sort().map((k) => `${pct(k)}="${pct(p[k])}"`).join(', ');
}

// One post into the Caelara Labs X queue. Its compliance filter decides approved, queued or rejected; the growth worker
// publishes approved rows within its own daily caps. The token is sent only to the queue and never printed.
const safeList = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string').map((x) => x.replace(/[^\w .,:'()-]/g, '').slice(0, 80)).slice(0, 8) : []);
async function enqueue(text, sourceRelease, ids) {
  const token = String(process.env.OEN_INGEST_TOKEN ?? '').trim();
  if (!token) result('error', { reason: 'no_ingest_token', ...ids });
  let res;
  try {
    res = await fetch(INGEST_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'oen-proof-ledger/1.0' },
      body: JSON.stringify({ v: 1, kind: 'x_post', text, source_release: sourceRelease }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    result('error', { reason: 'queue_unreachable', ...ids });
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d?.ok !== true) result('error', { reason: 'queue_refused', queue_http: res.status, ...ids });
  const status = typeof d.status === 'string' && /^[a-z_]{1,20}$/.test(d.status) ? d.status : 'unknown';
  const queueId = typeof d.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(d.id) ? d.id : null;
  if (status === 'rejected') result('skipped', { reason: 'rejected_by_queue', queue_http: res.status, queue_id: queueId, problems: safeList(d.problems), ...ids });
  result('enqueued', { queue_http: res.status, queue_id: queueId, queue_status: status, ...ids });
}

async function postToX(text) {
  const creds = { key: process.env.X_API_KEY, secret: process.env.X_API_SECRET, token: process.env.X_ACCESS_TOKEN, tokenSecret: process.env.X_ACCESS_TOKEN_SECRET };
  if (Object.values(creds).some((v) => !v)) fail('posting needs X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN and X_ACCESS_TOKEN_SECRET.');
  const res = await fetch(X_POST_URL, {
    method: 'POST',
    headers: { Authorization: oauthHeader('POST', X_POST_URL, creds), 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(20000),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d?.data?.id) result('error', { reason: 'x_refused', x_http: res.status });
  return d.data.id;
}

function sample() {
  const root = sha256Hex(`sample|${target}`);
  return {
    body: { consensus: { vantages: 6, answered: 6, cloaking: 'none' }, ct: { ok: true, fresh: true }, dns: { spf: { present: true }, dmarc: { present: true } }, partial: false },
    receiptHash: sha256Hex(`sample-observation|${target}`), merkleRoot: root, mutated: false, receipt: null,
  };
}

async function main() {
  const mode = MODE[0];
  say(`Open Edge Network proof-ledger post for ${target}`);
  let o, link, verified = null;
  if (mode === '--dry-run') {
    say('  SAMPLE DATA: preview only. Nothing is fetched and nothing is posted.');
    o = sample();
    link = EDGE;
  } else {
    const key = caelaraKey();
    if (!key) result('error', { reason: 'no_key' });
    o = await observe(key);
    const ids = { http: o.http, receipt_hash: o.receiptHash, merkle_root: o.merkleRoot };
    if (o.body.partial) result('skipped', { reason: 'partial_observation_not_charged', failures: failuresOf(o.body), ...ids });
    const v = verifyJws(o.receipt, await loadJwks(), { leaves: o.body?.chain?.leaves });
    verified = v.valid;
    for (const c of v.checks) say(`  ${c.ok ? 'ok  ' : 'FAIL'}  ${c.name}`);
    if (!v.valid) result('skipped', { reason: 'receipt_not_verified', ...ids });
    if (v.claims?.merkle_root !== o.merkleRoot) result('skipped', { reason: 'root_header_mismatch', ...ids });
    link = mode === '--enqueue' ? EDGE : await checkLink(o);
  }
  const obs = { ...o.body, mutated: o.mutated };
  const post = composePost(obs, o.merkleRoot, link);
  say(`  Record (X-OEN-Receipt-Hash): ${o.receiptHash}`);
  say(`  Proof  (X-OEN-Merkle-Root):  ${o.merkleRoot}`);
  say(`  Changed (X-OEN-Mutated):     ${o.mutated}`);
  if (verified !== null) say(`  Receipt (X-Caelara-Receipt): ${verified ? 'verified offline' : 'not verified'}`);
  say('');
  say('----- post -----');
  say(post.text);
  say('----------------');
  say(`  Length as X counts it: ${post.weight}/${MAX_POST}`);
  const ids = { http: o.http ?? null, receipt_hash: o.receiptHash, merkle_root: o.merkleRoot, length: post.weight };
  if (post.weight > MAX_POST) result('skipped', { reason: 'too_long', ...ids });
  // Anything other than a routine result about someone else's site waits for a person to review it.
  const routine = (obs.consensus?.cloaking ?? 'none') === 'none' && !obs.mutated;
  const queued = composeQueuePost(target, obs, o.merkleRoot);
  if (mode !== '--live') {
    say('');
    say('----- queue post -----');
    say(queued ? queued.text : '(does not fit the queue limit)');
    say('----------------------');
    if (queued) say(`  Length as the queue counts it: ${queued.length}/280`);
  }
  if (mode === '--enqueue') {
    if (!routine) result('held', { reason: 'needs_review', cloaking: obs.consensus?.cloaking ?? null, mutated: !!obs.mutated, ...ids });
    if (!queued) result('skipped', { reason: 'too_long', ...ids });
    await enqueue(queued.text, `oen-proof:${target}:${o.merkleRoot.slice(0, 12)}`, { ...ids, length: queued.length });
  }
  if (mode !== '--live') result('preview', { routine, queue_length: queued?.length ?? null, ...ids });
  if (ROUTINE_ONLY && !routine) result('held', { reason: 'needs_review', cloaking: obs.consensus?.cloaking ?? null, mutated: !!obs.mutated, ...ids });
  const id = await postToX(post.text);
  say(`Posted: https://x.com/i/web/status/${id}`);
  result('posted', { url: `https://x.com/i/web/status/${id}`, ...ids });
}

main().catch(() => result('error', { reason: 'stopped_unexpectedly' }));
