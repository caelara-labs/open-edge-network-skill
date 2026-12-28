# Open Edge Network skill and plugin

[![ci](https://github.com/caelara-labs/open-edge-network-skill/actions/workflows/ci.yml/badge.svg)](https://github.com/caelara-labs/open-edge-network-skill/actions/workflows/ci.yml)
[![open-edge-mcp](https://img.shields.io/npm/v/@caelaralabs/open-edge-mcp?label=open-edge-mcp&color=7FC8A0)](https://www.npmjs.com/package/@caelaralabs/open-edge-mcp)
[![shield-mcp](https://img.shields.io/npm/v/@caelaralabs/shield-mcp?label=shield-mcp&color=7FC8A0)](https://www.npmjs.com/package/@caelaralabs/shield-mcp)

Teach a coding agent to check something before it acts, pay per call from a wallet on your own machine, and prove what
happened with receipts anyone can verify offline. By [Caelara Labs](https://caelaralabs.com): software that decides and
proves, never custody.

## Install

**As a skill**, for any agent that reads `SKILL.md`:

```bash
npx skills add caelara-labs/open-edge-network-skill
```

**As a plugin**, which also connects both MCP servers and adds the commands:

```text
/plugin marketplace add caelara-labs/open-edge-network-skill
/plugin install open-edge-network@open-edge-network
```

**In OpenClaw:** see [references/openclaw.md](references/openclaw.md).

Node.js 18 or later. No sign-up: the first 3 live calls on your network are free, then you pay per call.

## What your agent learns

| Workflow | What it does |
|---|---|
| Screen first | Checks a prompt, page, link or file before the agent acts on it: `POST /v1/shield/inspect` |
| Resolve a name | Turns `name.oen` into payment addresses its holder has proven: `GET /v1/names/resolve?name=...` |
| Wallet and payment | Makes a Base and a Solana key on your machine and pays for calls in USDC on Base within a daily cap |
| Verify offline | Checks any receipt or signed pass with no network and no account |
| ORLDO | Sends the agent into a live city to do real tasks, with a signed receipt for each: https://orldo.com |

It also covers capped sub-keys, action policy, human approval, sandboxed code and domain checks:
[references/guardrails.md](references/guardrails.md).

## What the plugin adds

| Part | What it is |
|---|---|
| MCP server `open-edge` | `npx -y @caelaralabs/open-edge-mcp@1.3.1` |
| MCP server `caelara-shield` | `npx -y @caelaralabs/shield-mcp@1.7.4` |
| `/open-edge-network:screen` | Screen text, a file or a link |
| `/open-edge-network:resolve-name` | Look up a `name.oen` handle |
| `/open-edge-network:sandbox` | Run JavaScript in the sandbox, not on your machine |
| `/open-edge-network:verify-receipt` | Verify a receipt offline |

## Before you install: the wallet and trial key

- **A wallet is made on first start.** The `open-edge` server writes one Base key and one Solana key to `~/.oen/wallet.json` on
  your machine. They are never sent anywhere. It starts empty, and an empty wallet pays nothing.
- **If you fund it, calls are paid from it** in USDC on Base, up to 1.00 dollar a day unless you change `CAELARA_MAX_SPEND`.
- **To turn it off,** set `OEN_NO_WALLET=1` before you start your agent.
- **The screening server sets up a trial key** on first use and keeps it in `~/.caelaralabs/credentials.json`. Set
  `CAELARA_NO_AUTO_TRIAL=1` to prevent that, or `CAELARA_KEY` to use your own.

No key is stored in this repository.

## Verify a receipt right now

```bash
git clone https://github.com/caelara-labs/open-edge-network-skill && cd open-edge-network-skill
node scripts/oen-verify.mjs
```

It checks a real signed receipt against the key set in `scripts/keys/`, with no dependencies and no network. Pass your own
receipt as an argument, or `--live` to use the key set published at https://edge.caelaralabs.com/.well-known/jwks.json.

## Limits

- Screening is heuristic and will miss some attacks. Keep a person in the loop for anything that cannot be undone.
- A `.oen` name is resolved by Open Edge Network. It is not a public DNS name.
- Payments are signed on Base. The Solana key proves an address and receives; it does not pay for calls.

## Related

- MCP servers: https://github.com/caelara-labs/mcp
- Receipt and discovery verification: https://github.com/caelara-labs/oen-verify
- Open specification: https://github.com/caelara-labs/open-edge-spec

## Test

```bash
node --test test/*.test.mjs
```

MIT. Caelara Labs · https://caelaralabs.com · ops@caelaralabs.com · [Security policy](SECURITY.md)
