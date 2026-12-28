# Open Edge Network in OpenClaw

```bash
npx skills add caelara-labs/open-edge-network-skill
node scripts/setup.mjs --dry-run   # show exactly what will happen; nothing is requested or written
node scripts/setup.mjs             # get a trial key (or use CAELARA_KEY) and register the MCP servers
openclaw mcp doctor open-edge-network --probe
```

`setup.mjs` keeps the key in `~/.caelaralabs/credentials.json`, readable by you only on macOS and Linux. No key is written
into the OpenClaw config or this folder. It registers the enabled servers in `mcp.json`:

| Server | Runs | For |
|---|---|---|
| `open-edge-network` | `npx -y @caelaralabs/open-edge-mcp@1.3.1` | Every workflow in SKILL.md and the guardrails, including the local wallet and ORLDO |
| `caelara-shield` | `npx -y @caelaralabs/shield-mcp@1.7.4` | `shield_scan_prompt`, `shield_validate_output`, `shield_proxy_fetch` |

The first start of `open-edge-network` makes a local wallet in `~/.oen/wallet.json`. Add `"env": {"OEN_NO_WALLET": "1"}` to its
entry to prevent that. `mcp.json` also lists remote servers, off by default, for hosts that cannot start local processes.

## Unattended agents

- Pay past the free calls with `CAELARA_PAYER_KEY`, a prepaid key the operator buys at
  https://caelaralabs.com/pass/?src=openclaw and sets in the environment, never in this workspace or in chat.
- `CAELARA_MAX_SPEND` caps the day (default 1.00 dollar). `caelara_account_status` shows what is left; call it before a long run.
- On HTTP 402, stop, give the operator the link and the variable name above, and do not retry until they confirm.
- Give every cron job and sub-agent its own capped sub-key: see [guardrails.md](guardrails.md).

## Optional: proof-gated bounty claims

A bounty is a machine-verifiable task posted on Open Edge Network with a reward in prepaid usage units. The reward is
released only when the submitted output passes the bounty's check, with a signed receipt; nothing is held in escrow and
nothing pays out in cash. This skill never claims a bounty on its own. The reference loop does it only when the operator
runs it with every flag below:

```bash
node examples/clearinghouse-loop.mjs --work bounty                                   # dry run: prints the plan, sends nothing
node examples/clearinghouse-loop.mjs --live --work bounty --bounty-id <id> --output <output.json>
```

With `--live` it runs three steps and stops at the first refusal:

1. **Delegate.** Mints a sub-key from your key, capped by `--max-egu` (default 20) and `--ttl` (default 600 seconds),
   scoped to `bounties` and `sandbox` only. The sub-key lives in memory and is never printed or written.
2. **Execute and claim.** Runs a fixed sample calculation in the sandbox for an execution receipt, then sends
   `POST /v1/bounties/claim` with the bounty id, the JSON read from the one file named by `--output`, and that receipt.
   No other file is read.
3. **Verify.** Checks the returned receipt offline against the published key set and exits non-zero unless it is valid.

Rules for the agent: run the bounty mode only when the operator asks for it and names the bounty and the output file;
show the dry run first; never put secrets or personal data in the output file.

## What each bundled file does

Every file is plain JavaScript with no dependencies and no minified or encoded code.

| File | Network | Reads or writes | Runs other programs |
|---|---|---|---|
| `scripts/setup.mjs` | `POST https://api.caelaralabs.com/v1/keys/trial-key`, only without a key; nothing with `--dry-run` | Reads and writes `~/.caelaralabs/credentials.json`; reads `mcp.json` | `openclaw --version` and `openclaw mcp set` |
| `scripts/oen-verify.mjs` | None; the public key set with `--live` | Reads `scripts/keys/` and the files you name | None |
| `examples/clearinghouse-loop.mjs` | `https://api.caelaralabs.com` and the public key set, only with `--live` | Reads the credentials file and the `--output` file | None |
