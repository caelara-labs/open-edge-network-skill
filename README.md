# Open Edge Network: the verifiable machine clearinghouse and trust protocol

```bash
npx skills add caelara-labs/open-edge-network-skill
```

Open Edge Network, by Caelara Labs (software that decides, never custody), clears machine-to-machine work.
It checks an action before it runs, signs what it decided, and lets anyone prove it later, offline, without
trusting the network. It never holds funds, keys or request text.

| | |
|---|---|
| **Execution Passports** | One signed record per run: every step's verdict and input and output digests, chained |
| **Offline Ed25519 and Merkle verification** | `node scripts/verify.mjs` checks receipts and passports against published keys, no account needed |
| **Multi-vantage OSINT temporal chains** | What a domain serves, seen from several places, sealed into a per-target chain |
| **Delegated sub-key spend caps** | Each job runs on its own capped, expiring key |
| **Zero-signup HTTP 402 settlement** | A call without credit answers a standard HTTP 402 with its terms instead of running |

Also in the skill: a pre-execution firewall, a deterministic JavaScript sandbox and human approval before
high-impact actions.

## Quickstart

```bash
# 1. Discover: every route and what it returns
curl -s https://api.caelaralabs.com/.well-known/open-edge.json

# 2. Execute: get a trial key (3 live calls), stored outside your workspace, and register the MCP servers
node scripts/setup.mjs

# 3. Verify: check any receipt or pass an answer carried
curl -s -X POST https://api.caelaralabs.com/v1/receipts/verify \
  -H "Content-Type: application/json" -d '{"receipt": "<compact JWS>"}'
```

Run `node scripts/setup.mjs --dry-run` first to see exactly what it will do. Nothing is requested or written.
Then `openclaw mcp doctor open-edge-network --probe` confirms the tools are reachable.

## Live multi-vantage OSINT

`GET https://api.caelaralabs.com/v1/oen/intel?target=<domain or https URL>`, or the `oen__intel` tool on
`https://api.caelaralabs.com/mcp/web-intel`, shows what a domain really serves before an agent trusts it:

- the answer from several edge locations and client profiles, with cloaking detection when they differ
- TLS certificate-transparency freshness, DNS, SPF and DMARC posture, and the hosting network
- a per-target Merkle chain that flags any posture change since the last observation

Each observation is sealed in an Ed25519 `oen-receipt/1` receipt you can check offline against
https://edge.caelaralabs.com/.well-known/jwks.json. No page content is kept.

## What is in the package

| File | Purpose |
|---|---|
| `SKILL.md` | What the agent reads: the rules and each guardrail, with request examples |
| `mcp.json` | The MCP server definitions (local stdio server, firewall server, optional remote and intelligence servers) |
| `scripts/setup.mjs` | Zero-dependency setup: key, secure storage, server registration |
| `scripts/verify.mjs` | Zero-dependency offline verifier for receipts, header receipts and Execution Passports (`--self-test` included) |
| `examples/clearinghouse-loop.mjs` | Reference loop: delegate a capped sub-key, run work, verify the receipt offline |
| `scripts/x-osint-publisher.mjs` | Turns one verified multi-vantage observation into a plain-language post (`--dry-run`, `--preview`, `--live`, `--enqueue`) |
| `scripts/run-x-osint-slot.mjs` | One scheduled proof-ledger slot: target rotation, a rate guard (`--enqueue` one a UTC day at least 20 hours apart; `--live` 8 a day at least 2.5 hours apart), and a hold for review on anything other than a routine result |
| `scripts/x-osint-format.mjs` | The queue post format: parent, pillar and named surface first, the signed record, the signature last |
| `scripts/x-osint-targets.json` | Public domains in the rotation |
| `.github/workflows/x-osint-8x.yml` | Scheduled cloud run, once a day in `--enqueue` mode; off until the repository variable `X_OSINT_ENABLED` is `true` |
| `scripts/launch-x-osint-8x.cmd` | Local launcher for a one-off run; status lines only go to `~/.caelaralabs/x-osint.log` |
| `glama.json` | Glama listing metadata |
| `registry/server.json` | MCP Registry entry for `com.caelaralabs/mcp` (npm stdio and Streamable HTTP) |
| `registry/smithery.yaml` | Smithery listing: start command and connection settings |

## Verify anything offline

```bash
node scripts/verify.mjs --self-test
node scripts/verify.mjs --receipt <compact JWS>
node scripts/verify.mjs --passport passport.json --jwks-file jwks.json
```

Download https://edge.caelaralabs.com/.well-known/jwks.json once and pass `--jwks-file` to verify with no
network at all.

## Proof-ledger schedule

```bash
node scripts/run-x-osint-slot.mjs --dry-run   # rotation, guard simulation and a post preview; nothing sent
```

`--enqueue` adds one verified observation a day to the Caelara Labs X queue, which publishes it within its own caps
after its compliance and safety checks; it needs `CAELARA_KEY` and `OEN_INGEST_TOKEN`. `--live` posts straight to X and
needs `CAELARA_KEY`, `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN` and `X_ACCESS_TOKEN_SECRET`. Locally they live in
`~/.caelaralabs/x-osint.env` (owner-only, outside the repository). A slot sends only a complete observation whose
receipt verifies offline; a page that differs by visitor, or a change since the last check, is held for a person to
review. A partial observation is skipped, and its status line names what did not answer (`failures=`).

In the cloud, `.github/workflows/x-osint-8x.yml` runs one `--enqueue` slot a day. Add `CAELARA_KEY` and
`OEN_INGEST_TOKEN` as repository secrets and set the repository variable `X_OSINT_ENABLED` to `true`; the rotation
and rate-guard state is carried between runs in the Actions cache.

## Keys and privacy

- The key lives in `~/.caelaralabs/credentials.json` with owner-only permissions. It is never printed and never written into OpenClaw's config or this folder.
- To use a key you already have, set `CAELARA_KEY` before running setup.
- Policy checks and approvals take a SHA-256 digest of the action, not the action itself. Receipts hold digests and verdicts, never request text.
- Signing keys: https://edge.caelaralabs.com/.well-known/jwks.json

## Links

- Open Edge Network: https://edge.caelaralabs.com
- Caelara Labs: https://caelaralabs.com

Powered by Caelara Labs.
