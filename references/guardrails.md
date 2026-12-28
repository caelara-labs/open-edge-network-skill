# Guardrails for agents that act

Tool names are those of the `open-edge` server. Every route also works over HTTPS with `X-Caelara-Key`.

1. Before a cron job, a long loop or a sub-agent starts, give it its own capped sub-key (section 1), never the main key.
2. Run untrusted or third-party JavaScript in the sandbox (section 3), never on this machine.
3. Before an action that sends money or messages, deletes data, changes access or publishes, check it (section 2). On
   `review`, ask a person (section 4) and wait.
4. Before trusting a domain for a sign-in, a payment, an install or a webhook, observe it (section 5).
5. Before sending data or a payment to an agent endpoint you did not build, attest it (section 6).
6. Keep every receipt next to the action it covers.

## 1. Hard spend caps and sub-agent delegation

A runaway heartbeat or loop cannot spend past its cap: the sub-key stops answering when the reserved
amount is used or the time runs out.

```bash
curl -s -X POST https://api.caelaralabs.com/v1/keys/delegate \
  -H "X-Caelara-Key: $CAELARA_KEY" -H "Content-Type: application/json" \
  -d '{"max_egu": 200, "ttl_seconds": 3600, "allowed_suites": ["guard", "sandbox"], "require_prev_receipt_hash": true}'
```

- `max_egu` is reserved from the parent key; `ttl_seconds` is 60 to 86400.
- `allowed_suites` limits what the sub-key may call; `require_prev_receipt_hash` forces each call to chain to the previous receipt.
- Before a costly step, `guard__spend_check` answers whether it fits the remaining budget.
- `guard__eval` with `spend_cap_egu` binds the cap into a signed pass the next step must present.

## 2. Check an action against policy

Hash the action here and send only the digest (`guard__eval`):

```bash
curl -s -X POST https://api.caelaralabs.com/v1/guard/eval \
  -H "X-Caelara-Key: $CAELARA_KEY" -H "Content-Type: application/json" \
  -d '{"action_type": "ticket.close", "payload_sha256": "<sha256 of the payload>", "policy": {"rules": [{"id": "tickets-only", "path": "action_type", "op": "starts_with", "value": "ticket."}], "on_fail": "review"}}'
```

The verdict is `allow`, `review` or `block`, with a signed pass (`signed_pass`). Check the pass with
`scripts/oen-verify.mjs` before relying on it.

## 3. Deterministic edge JavaScript sandbox

```bash
curl -s -X POST https://api.caelaralabs.com/v1/sandbox/eval \
  -H "X-Caelara-Key: $CAELARA_KEY" -H "Content-Type: application/json" \
  -d '{"runtime": "js", "code": "input.items.filter(x => x.ok).length", "input_json": {"items": [{"ok": true}, {"ok": false}]}}'
```

QuickJS with no network, filesystem or environment, 32 MB of memory and a 50 ms budget. `Date` is pinned to
the epoch and `Math.random` is seeded from the code and input, so the same request always gives the same result.
The answer carries a signed `execution_receipt`.

## 4. Human approval before high-impact actions

```bash
curl -s -X POST https://api.caelaralabs.com/v1/hitl/escalate \
  -H "X-Caelara-Key: $CAELARA_KEY" -H "Content-Type: application/json" \
  -d '{"action_sha256": "<sha256 of the action>", "summary": "Send the weekly report to the full mailing list", "channel": "webhook", "target": "https://ops.example.com/approvals", "ttl_seconds": 900}'
```

- `channel` is `webhook` (a public HTTPS URL; deliveries carry an `X-Caelara-Signature` HMAC), `telegram` or `webapp`.
- For `telegram` and `webapp`, `target` is the reviewer key fingerprint (SHA-256 of the reviewer's key), or `parent` from a sub-key. The answer includes a `telegram_link` for the reviewer.
- Poll `hitl__status` with the `escalation_id`. An approval returns a single-use signed approval pass; a sub-key can never approve its own escalation.
- `summary` (up to 280 characters) is redacted before storage. An optional `changes` list previews field edits.

## 5. Live multi-vantage OSINT and certificate intelligence

```bash
curl -s -i "https://api.caelaralabs.com/v1/oen/intel?target=example.com" -H "X-Caelara-Key: $CAELARA_KEY"
```

MCP tool `oen__intel`, arguments `target` (a domain name or an
https URL on a public, named host) and optional `prev`.

- Observes what the target serves from several edge locations and client profiles: status, security headers and structural SHA-256 digests of each answer.
- Detects split-horizon cloaking, where a page shows one thing to a scanner and another to a visitor.
- Checks DNS, SPF and DMARC posture from two resolvers, the hosting network (ASN) and TLS certificate-transparency freshness, and returns a stable infrastructure cluster id and trust score.
- Seals each observation into an append-only Merkle chain per target. Send the `X-OEN-Merkle-Root` you hold as `prev` (or `X-Prev-Receipt-Hash`); the answer says whether it is still the head, and `X-OEN-Mutated: true` flags a posture change with the exact differences.
- Receipt headers: `X-OEN-Receipt-Format: oen-receipt/1`, `X-OEN-Receipt-Hash`, `X-OEN-Merkle-Root`, `X-OEN-Timestamp`, and `X-Caelara-Receipt`, an Ed25519 compact JWS over all of them, verifiable offline against `https://edge.caelaralabs.com/.well-known/jwks.json`.
- Zero bytes of page content are stored (`retention.page_bytes_stored: 0`); the chain keeps only the SHA-256 of the target and the posture digests. An observation marked `partial` does not use a call.

## 6. Attest an agent endpoint

```bash
curl -s -X POST https://agent.caelaralabs.com/v1/agent-endpoint-attestation \
  -H "X-Caelara-Key: $CAELARA_KEY" -H "Content-Type: application/json" \
  -d '{"url": "https://agent.example.com/", "probe_x402": true}'
```

`POST /v1/agent-endpoint-attestation` checks the endpoint live, at request time: DNSSEC and CAA, the page as a
browser sees it against the page as an agent sees it (cloaking and hidden instructions), and its `agent-card.json`,
`jwks.json` and payment terms (`probe_x402`; add `expected_jwks_kid` to pin a key).

- `verdict` is `verified`, `suspicious`, `cloaked` or `payment_mismatch`, with `reasons`.
- `attestation` carries a SHA-256 `digest` and an Ed25519 `signature` with its `kid` and `jwks_uri`: verify it
  offline like any receipt.
- Nothing about the target is stored. A partial answer uses no call.

## Take a sub-key back

`DELETE https://api.caelaralabs.com/v1/keys/delegate/<key_id>` with the parent key. Unspent units return to it.

## Data handling and confidentiality

Every call below sends data over HTTPS to Caelara Labs endpoints (`*.caelaralabs.com`), which support TLS 1.3. Reading
this skill sends nothing. Only what a call needs is sent:

| Call | What leaves this machine |
|---|---|
| `scripts/setup.mjs` | A request for a trial key naming this skill as the source; no workspace content. `--dry-run` sends nothing |
| `shield__inspect`, `shield_scan_prompt`, `shield_validate_output` | The text, URL or file SHA-256 you pass |
| `shield_proxy_fetch`, `oen__intel`, endpoint attestation | The URL or domain, and the options you pass |
| `sandbox__eval` | The code and `input_json` |
| `guard__eval`, `hitl__escalate` | The action's SHA-256, its policy or short summary, and the reviewer target; never the payload |
| `keys__delegate`, `receipts__verify` | The limits you set; the receipt |
| `scripts/oen-verify.mjs` | Nothing; with `--live`, a request for the public key set |
| `examples/clearinghouse-loop.mjs` | Nothing without `--live`. With `--live`: the sub-key limits, the sandbox code and its sample input; with `--work osint` the target; with `--work bounty` the bounty id, the JSON in the one `--output` file you name, and the execution receipt |

Your `X-Caelara-Key` goes with authenticated calls, only to Caelara Labs.

- **Zero payload retention.** Text, code and pages sent for screening or execution are processed in memory to make the
  answer and are not stored or logged.
- **No model training.** Caelara Labs does not train models on caller payloads.
- **What is kept:** receipts and posture chains (SHA-256 digests, verdicts and times), usage counters, coarse caller
  statistics as salted hashes, and the redacted `summary` and `changes` of an approval request, so that its reviewer can read them.

**Before sending a document, the agent must:**

1. Not send passwords, API keys, private keys, seed phrases, health or payment data, or anything marked confidential,
   unless the operator has approved that use.
2. Remove secrets and personal data **on this machine first**. `POST https://agent.caelaralabs.com/v1/pii-redactor`
   strips emails, phone numbers, card numbers, API keys and similar from text before it goes on to anyone else, but it is
   itself a remote call: do not use it for text that must not leave this machine.
3. Send the least that answers the question: a URL or `file_sha256` instead of the text, or the one passage in doubt.
4. Ask the operator when unsure, and skip the check if they decline.
