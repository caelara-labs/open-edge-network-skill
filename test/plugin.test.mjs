// node --test test/*.test.mjs   (no network, no dependencies)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { pinnedJwks, sampleReceipt, verifyJws } from '../scripts/oen-verify.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n')
const json = (p) => JSON.parse(read(p))
const walk = (d) => readdirSync(d).flatMap((n) => (n === '.git' || n === 'node_modules' ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))
const shipped = walk(root).filter((p) => !/[\\/]test[\\/]/.test(p))
const MANIFEST = readdirSync(root).find((n) => /^\.\w+-plugin$/.test(n))
const REPO = 'https://github.com/caelara-labs/open-edge-network-skill'
const front = (text) => { const m = /^---\n([\s\S]*?)\n---\n/.exec(text); assert.ok(m, 'frontmatter'); return m[1] }
const field = (f, k) => new RegExp(`^${k}: (.+)$`, 'm').exec(f)?.[1]
const run = (script, args = [], opts = {}) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', ...opts })

test('SKILL.md: only standard frontmatter keys, a matching name, and a description that says when to use it', () => {
  const f = front(read('SKILL.md'))
  const keys = f.split('\n').filter((l) => /^\S/.test(l)).map((l) => l.split(':')[0])
  assert.deepEqual(keys, ['name', 'description', 'license', 'compatibility', 'metadata'])
  assert.equal(field(f, 'name'), 'open-edge-network')
  const d = field(f, 'description')
  assert.ok(d.length <= 1024, `description is ${d.length} characters`)
  assert.match(d, /Use when/)
  assert.doesNotMatch(d, /: /, 'an unquoted colon breaks YAML')
  assert.ok(read('SKILL.md').split('\n').length < 500)
})

test('SKILL.md carries the five workflows with their exact entry points', () => {
  const s = read('SKILL.md')
  for (const t of ['https://api.caelaralabs.com/v1/shield/inspect', 'https://api.caelaralabs.com/v1/names/resolve?name=', 'npx -y @caelaralabs/open-edge-mcp@1.3.1 init', 'node scripts/oen-verify.mjs', 'jwks.json', 'oedtp-verify@', 'https://orldo.com/mcp']) assert.ok(s.includes(t), t)
})

test('one version everywhere, and the marketplace serves the plugin from the repository root', () => {
  const p = json(`${MANIFEST}/plugin.json`), m = json(`${MANIFEST}/marketplace.json`), f = front(read('SKILL.md'))
  assert.match(p.version, /^\d+\.\d+\.\d+$/)
  assert.equal(json('package.json').version, p.version)
  assert.equal(field(f, ' {2}version'), `"${p.version}"`)
  assert.deepEqual([p.name, p.repository, p.license], ['open-edge-network', REPO, 'MIT'])
  assert.equal(m.plugins.length, 1)
  assert.deepEqual([m.plugins[0].name, m.plugins[0].source, m.plugins[0].description], [p.name, './', p.description])
  assert.equal(m.plugins[0].version, undefined, 'the version lives in plugin.json only')
  // The root SKILL.md loads by itself only while there is no skills folder and no skills field.
  assert.ok(!existsSync(join(root, 'skills')) && p.skills === undefined)
})

test('MCP servers: pinned npm versions, the same in every file, and no key', () => {
  const s = json('.mcp.json').mcpServers, o = json('mcp.json').mcp.servers
  assert.deepEqual(Object.keys(s), ['open-edge', 'caelara-shield'])
  assert.deepEqual(s['open-edge'].args, ['-y', '@caelaralabs/open-edge-mcp@1.3.1'])
  assert.deepEqual(s['caelara-shield'].args, ['-y', '@caelaralabs/shield-mcp@1.7.4'])
  for (const v of Object.values(s)) { assert.equal(v.command, 'npx'); assert.equal(v.env, undefined) }
  assert.deepEqual(o['open-edge-network'].args, s['open-edge'].args)
  assert.deepEqual(o['caelara-shield'].args, s['caelara-shield'].args)
  const pins = { 'open-edge-mcp': '1.3.1', 'shield-mcp': '1.7.4' }
  for (const f of shipped) for (const [, n, v] of readFileSync(f, 'utf8').matchAll(/@caelaralabs\/(open-edge-mcp|shield-mcp)@([\d.]+\d)/g)) assert.equal(v, pins[n], f)
})

test('only tools that the two servers really list are named', () => {
  const real = new Set(('shield__inspect guard__eval guard__spend_check keys__delegate sandbox__eval hitl__escalate hitl__status oen__intel receipts__verify names__resolve '
    + 'shield_scan_prompt shield_validate_output shield_proxy_fetch oen_name_resolve oen_wallet_status caelara_account_status '
    + 'orldo_list_shards orldo_join_world orldo_observe orldo_dispatch_goal orldo_step_controls orldo_list_bounties orldo_claim_bounty').split(' '))
  for (const f of shipped.filter((p) => p.endsWith('.md'))) {
    for (const [, n] of readFileSync(f, 'utf8').matchAll(/`((?:[a-z]+__|shield_|orldo_|oen_|caelara_)[a-z_]+)`/g)) assert.ok(real.has(n), `${f}: ${n}`)
  }
})

test('commands: a description, an argument hint and the arguments placeholder', () => {
  assert.deepEqual(readdirSync(join(root, 'commands')).sort(), ['resolve-name.md', 'sandbox.md', 'screen.md', 'verify-receipt.md'])
  for (const c of readdirSync(join(root, 'commands'))) { const t = read(`commands/${c}`); assert.ok(field(front(t), 'description') && field(front(t), 'argument-hint') && t.includes('$ARGUMENTS'), c) }
})

test('every relative link and every script named in a document exists', () => {
  for (const f of shipped.filter((p) => p.endsWith('.md'))) {
    const t = readFileSync(f, 'utf8')
    for (const [, l] of t.matchAll(/\]\((?!https?:|#)([^)#]+)/g)) assert.ok(existsSync(resolve(dirname(f), l)), `${f}: ${l}`)
    for (const [l] of t.matchAll(/\b(?:scripts|examples)\/[\w-]+\.mjs/g)) assert.ok(existsSync(join(root, l)), `${f}: ${l}`)
  }
})

test('copy: keys only from the environment, no wallet address, no other GitHub owner', () => {
  for (const f of shipped) {
    const t = readFileSync(f, 'utf8')
    assert.doesNotMatch(t, /\bck_(?:live|trial|edge|pass|owner)_[A-Za-z0-9]{8,}/, f)
    assert.doesNotMatch(t, /0x[0-9a-fA-F]{40}/, f)
    assert.doesNotMatch(t, /github\.com\/(?!caelara-labs\/)[\w-]+/, f)
    for (const line of t.split('\n').filter((l) => l.includes('X-Caelara-Key: '))) assert.match(line, /X-Caelara-Key: \$[A-Z_]+/, `${f}: ${line}`)
  }
})

test('verifier: the bundled receipt is valid, a changed one is not, and a revoked or unknown key is refused', () => {
  const jws = sampleReceipt(), keys = pinnedJwks(), [h, p, s] = jws.split('.')
  assert.equal(verifyJws(jws, keys).valid, true)
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'))
  const forged = [h, Buffer.from(JSON.stringify({ ...claims, iat: claims.iat - 1 })).toString('base64url'), s].join('.')
  assert.equal(verifyJws(forged, keys).valid, false)
  assert.equal(verifyJws(jws, { keys: keys.keys.map((k) => ({ ...k, revoked: true })) }).valid, false)
  assert.equal(verifyJws(jws, { keys: [] }).valid, false)
  assert.equal(verifyJws('not a receipt', keys).valid, false)
})

test('verifier on the command line: needs no network, exit codes are right, and it runs through a linked folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oen-skill-')), offline = join(dir, 'offline.mjs'), script = join(root, 'scripts', 'oen-verify.mjs')
  writeFileSync(offline, "globalThis.fetch = () => { throw new Error('network used') }\n")
  const env = { ...process.env, NODE_OPTIONS: `--import ${new URL(`file:///${offline.replace(/\\/g, '/').replace(/^\//, '')}`).href}` }
  writeFileSync(join(dir, 'receipt.txt'), sampleReceipt() + '\n')
  for (const args of [[], [sampleReceipt()], ['--receipt', sampleReceipt()], [join(dir, 'receipt.txt')], ['--self-test']]) {
    const r = run(script, args, { env }); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /^(VALID|SELF-TEST PASSED.*)$/m)
  }
  const bad = run(script, [sampleReceipt().slice(0, -8) + 'AAAAAAAA'], { env })
  assert.equal(bad.status, 1); assert.match(bad.stdout, /^INVALID$/m)
  assert.equal(run(script, ['--unknown'], { env }).status, 2)
  symlinkSync(root, join(dir, 'linked'), 'junction')
  const linked = run(join(dir, 'linked', 'scripts', 'oen-verify.mjs'))
  assert.equal(linked.status, 0); assert.match(linked.stdout, /^VALID$/m)
})

test('OpenClaw setup and the reference loop send and write nothing in a dry run', () => {
  const home = mkdtempSync(join(tmpdir(), 'oen-home-')), work = join(home, 'work')
  cpSync(root, work, { recursive: true, filter: (p) => !/[\\/]\.git$/.test(p) })
  const env = { ...process.env, HOME: home, USERPROFILE: home, CAELARA_KEY: '' }
  for (const [s, a] of [['scripts/setup.mjs', ['--dry-run']], ['examples/clearinghouse-loop.mjs', []]]) { const r = run(join(work, s), a, { env, cwd: work }); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /dry run/) }
  assert.ok(!existsSync(join(home, '.caelaralabs')))
})
