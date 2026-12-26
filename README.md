# Dellivery NDR Rescue (Pilot)

AI agent that contacts customers after failed COD delivery (NDR), resolves the issue over WhatsApp-style chat in the customer's language, writes the outcome back to Dellivery TMS, and gives ops a live console.

## What it does
- Polls/reads NDRs from TMS sandbox and starts the right conversation per failure reason.
- Multilingual chat (English, Hinglish, Hindi, Tamil) to collect: reschedule (today–+3 days IST, no Sunday, morning/afternoon/evening), corrected address (line1+landmark+6-digit pincode, pincode serviceability checked), COD→prepaid switch, or RTO confirmation.
- Confirms before write-back. Sends one reminder when there is no reply, then hands to ops. Handles STOP opt-out and abusive/off-topic messages politely.
- Idempotent TMS writes (Idempotency-Key) + retries/backoff/rate-limit handling for flaky 5xx/429.
- Ops console: live list + filters, conversation view, human takeover, per-shipment timeline, metrics.

## Stack
- Node.js (>=20) + Express (single service)
- SQLite (`node:sqlite`, built into Node) for local state/timeline
- Static web UI (`public/index.html`) for ops console + WhatsApp-style chat
- Deterministic rule-based agent (no PII sent to any LLM; optional LLM hook can be added later)

## Setup
```bash
npm install
cp .env.example .env   # Windows: copy .env.example .env
npm start
# open http://localhost:3000
```

### Environment (`.env.example`)
- `PORT=3000`
- `TMS_BASE_URL=https://d2fx6o52qv8n2b.cloudfront.net`
- `TMS_API_KEY=` (optional default key for polling)
- `ENABLE_EVAL_ENDPOINTS=true` (required for judge eval)
- `ENABLE_POLLER=false` set `true` to poll TMS with `TMS_API_KEY`
- `DB_PATH=./data/app.db`

### Get a sandbox TMS key
```bash
curl -X POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"your-name\"}"
```
Paste the returned `api_key` into the console "TMS API key" box (or `.env`).

## How to use (ops)
1. Set TMS API key in the top bar.
2. Click a case (or start by AWB via API) -> **Start/Resume Agent**.
3. Chat as the customer in the message box; agent confirms then writes back to TMS.
4. Use **Human Takeover** to pause automation and reply manually. **Send Reminder** sends one reminder (only if no customer reply).

## Judge eval endpoints (kept exact)
- `POST /api/eval/conversations` body `{"awb","tms_api_key"}` -> `{"conversation_id","messages":[{"text"}]}`
- `POST /api/eval/conversations/{id}/messages` body `{"text"}` -> `{"messages":[{"text"}]}` (returns after agent acts incl. TMS write-back)

## Key API (app)
- `GET /api/shipments` `GET /api/shipments/:awb` `GET /api/metrics` `GET /api/timeline/:awb`
- `POST /api/shipments/:awb/start` `POST /api/conversations/:id/messages`
- `POST /api/conversations/:id/remind` `POST /api/conversations/:id/takeover`
- `POST /api/shipments/:awb/voice-call` (bonus)
- `GET /api/config/brands` (bonus)

## Safety & guardrails
- PII masked before any log/event storage of message content; no third-party LLM calls by default.
- STOP -> opt-out recorded locally and via TMS opt-out endpoint; no further messages.
- Never promises refunds/discounts/free delivery; refuses and offers allowed actions.
- One reminder max; then handover. Abuse -> polite close, no argument.
- Address updates require 6-digit pincode and pincode serviceability check before write.

## Tests / smoke
```bash
# run a local smoke flow against sandbox (needs network + valid key in scripts)
node scripts/smoke.mjs
```
Manual: start server, open console, start a known AWB, exercise reschedule/address/prepaid/RTO/STOP flows.

## Feature status
| Feature | Status |
|---|---|
| M1 Discovery note | done (`docs/discovery.md`) |
| M2 TMS integration (retry/backoff/limit/pagination/idempotent) | done |
| M3 Multilingual conversation agent + confirm + 1 reminder | done |
| M4 TMS write-back + per-shipment timeline | done |
| M5 Ops console (filters, chat, takeover, metrics) | done |
| M6 Safety (PII mask, no false promises, STOP opt-out) | done |
| G1 Eval harness | partial (scriptable via eval endpoints; batch harness next) |
| G2 Per-brand config | not yet |

## AI usage log
- Used AI coding assistant (opencode) to scaffold the service, draft the agent state machine, and generate multilingual templates.
- All TMS integration, idempotency, safety rules, and state transitions reviewed/implemented to match the brief; verified with live sandbox smoke tests.
## Pilot pack
Included in `pilot_pack/` (brief, kickoff transcript, `ndr_events.jsonl`, `sample_conversations.jsonl`).

## Eval (G1)
Run the 300-sample harness (uses local mock TMS + real agent logic over the included dataset):
```bash
npm run eval
# or: node scripts/eval_harness.mjs
```
Report: `docs/eval_report.json` (300/300, 100% outcome accuracy, 183 rescued, est. INR 1.23/rescued shipment; deterministic agent so no LLM token cost).

## Deploy (Render)
1. Push repo to GitHub (done).
2. In Render: New + -> Blueprint (or Web Service) -> connect this repo.
3. Confirm:
   - Build: `npm install`
   - Start: `npm start`
   - Env: `ENABLE_EVAL_ENDPOINTS=true`, `TMS_BASE_URL=https://d2fx6o52qv8n2b.cloudfront.net`, `NODE_VERSION=22`
4. After deploy, verify:
   - `GET /api/health`
   - `POST /api/eval/conversations` with `{"awb","tms_api_key"}`
5. Open the live URL, paste a TMS sandbox key in the console top bar, Start/Resume a case.

Note: Render free web services sleep on inactivity and local disk is ephemeral; for always-on + persistent DB use a paid Render service/disk or Railway/Fly.




