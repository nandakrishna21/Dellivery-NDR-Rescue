# Discovery Note - Dellivery NDR Rescue Pilot

## Users
- **NDR desk (Gurugram, ~40 agents):** needs a live queue, conversation context, and ability to take over hard cases.
- **Customer (COD recipient):** gets a timely WhatsApp-style message in their language and resolves delivery with minimal effort.
- **Ops head (Ritu):** needs rescued/RTO metrics and confidence no double-actions/spam.
- **TMS/courier system:** consumes reattempt/address/payment/RTO/opt-out updates.
- **D2C brands:** care about lower RTO and no unauthorized promises.

## Today's process (as-is)
1. NDR occurs in TMS/courier run (reason: unreachable, address issue, COD not ready, refused, future request).
2. NDR desk works from a spreadsheet, manually calling customers.
3. ~35% contacted, often after courier already marks RTO; language mismatch slows resolution.
4. Outcome (if any) is manually updated; missed/duplicate updates happen.

## Success metrics
- **Primary:** RTO rate on pilot brands down from 31% to <24% (4 weeks).
- **Primary:** Re-attempt success rate >70%.
- **Primary:** Median time from NDR to resolution <2 hours.
- **Operational:** % NDRs contacted within 30 minutes; % resolved by agent vs handover; opt-out/abuse handling compliance.
- **Unit economics:** cost per rescued shipment (LLM+infra+messages) < ₹10 target; track per-outcome.

## Scope (pilot)
- Ingest NDRs from TMS sandbox (poll paginated feed; tolerate webhook drops/5xx/429).
- WhatsApp-style web chat (eval endpoints supported) with multilingual agent (en/hinglish/hi/ta).
- Flows: reschedule (today–+3 days IST, no Sunday, morning/afternoon/evening), address correction (line1+landmark+6-digit pincode, serviceability check), COD->prepaid switch, RTO confirmation.
- Confirm before write-back; idempotent TMS writes with Idempotency-Key; verify on lost-response.
- One reminder if no reply; then handover. STOP opt-out honored. Abuse/off-topic handled politely.
- Ops console: live list/filters, conversation + timeline, human takeover, metrics.

## Non-scope (pilot)
- Real WhatsApp Business API/Telegram/Twilio production integration (web chat simulates channel; adapter-ready).
- Automated voice calls (bonus only).
- Refunds/discounts/compensation, order cancellation beyond RTO marking, address changes outside TMS fields.
- Multi-tenant brand auth/RBAC beyond sandbox key; full analytics warehouse.

## Risks & mitigations
- **TMS flaky/500s/429:** retries with exponential backoff, rate limit (<=30 rpm), pagination resume. *Mitigation:* bounded retries + observability.
- **Double reattempt/write:** lost 200 after success. *Mitigation:* deterministic Idempotency-Key per action+payload; verify shipment state on error.
- **Wrong address/pincode:** courier bounce. *Mitigation:* require line1+landmark+6-digit pincode; `/v1/pincodes/{pincode}` check before write; confirm with customer.
- **PII leakage:** phone/address sent to LLM/logs. *Mitigation:* mask PII in logs/prompts; default no external LLM.
- **Policy violation:** agent promises refund/discount. *Mitigation:* hard policy guard + canned refusal.
- **Spam/consent:** repeated messages after STOP or no reply. *Mitigation:* STOP -> opt-out endpoint + local block; max 1 reminder then handover.
- **Language misunderstanding:** wrong action. *Mitigation:* confirm structured outcome before write; human takeover.

## Rollout / week-1 measurement
- Shadow mode day 1: agent drafts, desk confirms. Then enable auto-write for low-risk reschedules.
- Measure: contact rate <30 min, resolution rate, RTO delta vs control, reattempt success, write-back errors/duplicates, opt-outs, cost/rescued shipment.
