# Open Edge Network skill for OpenClaw

Guardrails for OpenClaw agents that run on their own: hard spend caps for cron jobs and sub-agents,
a pre-execution firewall for pages and skills you did not write, a deterministic JavaScript sandbox,
human approval before high-impact actions, live multi-vantage OSINT with certificate intelligence, and
receipts anyone can verify offline.

Open Edge Network is the non-custodial edge operating layer and verifiable machine clearinghouse
of Caelara Labs. It decides and signs; it never holds funds, keys or request text.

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
| `registry/server.json` | MCP Registry entry for `com.caelaralabs/mcp` (npm stdio and Streamable HTTP) |
| `registry/smithery.yaml` | Smithery listing: start command and connection settings |

## Keys and privacy

- The key lives in `~/.caelaralabs/credentials.json` with owner-only permissions. It is never printed and never written into OpenClaw's config or this folder.
- To use a key you already have, set `CAELARA_KEY` before running setup.
- Policy checks and approvals take a SHA-256 digest of the action, not the action itself. Receipts hold digests and verdicts, never request text.
- Signing keys: https://edge.caelaralabs.com/.well-known/jwks.json

## Links

- Open Edge Network: https://edge.caelaralabs.com
- Caelara Labs: https://caelaralabs.com

Powered by Caelara Labs.
