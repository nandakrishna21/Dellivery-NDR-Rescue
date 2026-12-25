# Architecture

## Overview
Single Node/Express service serves (1) judge eval API, (2) ops/app API, (3) static ops console. A deterministic conversation agent reads NDR/shipment context from the TMS sandbox and writes outcomes back idempotently.

```mermaid
flowchart LR
  TMS[TMS Sandbox API] <-->|poll NDRs / shipment read / idempotent writes| INT[TMS Client\nretry+backoff+rate limit]
  INT <--> AG[Agent Orchestrator\nstate machine + policy]
  AG <--> DB[(SQLite\nshipments/conversations/messages/events)]
  AG <--> API[Express API\n/api/eval/* + /api/*]
  UI[Ops Console / WhatsApp-style chat\npublic/index.html] <--> API
  C[Customer (chat)] <--> UI
  O[Ops user] <--> UI
```

## Components
- `src/tms.js` - TMS client. Bearer auth, ~30 rpm limiter, retries on 429/5xx/timeout with backoff, pagination iterator for NDR feed. Idempotency-Key generated deterministically per (action, awb, payload); on write error verifies via shipment read (handles "lost 200" case).
- `src/agent.js` - Conversation/state machine. Loads NDR+shipment, opens reason-specific conversation, detects intent (reschedule/address/prepaid/RTO/STOP/abuse/off-topic/refund-ask), collects structured fields, confirms, executes TMS write, records resolution. One-reminder rule.
- `src/db.js` - SQLite schema (`shipments`, `conversations`, `messages`, `events`) = source of truth for timeline/metrics.
- `src/routes.js` - Eval endpoints (exact contract) + ops endpoints.
- `src/poller.js` - Optional NDR ingestion poller (paged).
- `public/index.html` - Ops console: metrics, filters, case list, chat, human takeover, manual reply, timeline.

## Data model
- `shipments`: awb (pk), tms ids, reason, customer (masked in logs), address, local_status, opted_out, timestamps.
- `conversations`: id, awb, state, turn_count, reminder_sent, context_json (pending action/collected fields/lang).
- `messages`: conversation_id, role(agent/customer/system), text, timestamp.
- `events`: awb, kind (ndr_ingested/outbound/inbound/reminder/tms_write/tms_write_error/tms_write_verified/opt_out/handover/resolved/...), detail JSON.

## Key flows
1. **Start (eval/ops):** fetch NDR by AWB from TMS -> upsert shipment -> create conversation -> send reason-specific opening (language-aware).
2. **Inbound message:** persist message -> safety checks (STOP/abuse/refund) -> intent/slot fill -> confirm -> idempotent TMS write -> verify-on-error -> mark resolved + timeline event.
3. **No reply:** reminder endpoint sends one reminder only when no customer reply; marks handover.
4. **Human takeover:** ops switches conversation to handover and can send manual agent messages (no automated write-back).

## Trade-offs
- **Deterministic agent over LLM:** safer for PII/policy and reliable for eval; multilingual templates + rule parsing cover the sample intents. Can add an LLM behind a PII-redaction gate later.
- **SQLite:** simple, durable, zero-infra for pilot; easy to migrate to Postgres.
- **Sync eval response:** write-back is performed before returning eval reply so judge TMS-check sees the outcome.
- **Idempotency:** deterministic keys + post-error shipment verification prevents double reschedule when TMS loses a 200.
- **Language:** detect from message script/keywords, else use NDR preferred_language, else English; context preserved across turns.

## Safety
- PII masked in stored event details/log-safe objects; no customer phone/address sent to external LLMs.
- STOP -> `opted_out` locally + TMS opt-out call; agent refuses further messaging.
- No refund/discount/free-delivery promises; policy response redirects to allowed actions.
- One reminder only; abuse -> polite close; "never ordered" -> confirm RTO (no argument).
