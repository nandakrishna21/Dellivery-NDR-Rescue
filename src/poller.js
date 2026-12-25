import { get, run, q, nowIso } from "./db.js";
import { TmsClient } from "./tms.js";
import { ensureShipmentFromTms, startConversation } from "./agent.js";

export async function ingestOnce(db, { baseUrl, apiKey, maxPages = 5 }) {
  const tms = new TmsClient({ baseUrl, apiKey });
  let count = 0;
  let pages = 0;
  for await (const item of tms.iterateOpenNdrs()) {
    const awb = item.awb || item.shipment_id;
    if (!awb) continue;
    try {
      await ensureShipmentFromTms(db, tms, awb);
      count++;
    } catch (e) { /* continue */ }
    if (count % 50 === 0) pages++;
    if (pages >= maxPages) break;
  }
  return { ingested: count };
}

export function startPoller(db, { baseUrl, apiKey, intervalMs = 120000 }) {
  const runOnce = async () => {
    try {
      const r = await ingestOnce(db, { baseUrl, apiKey, maxPages: 40 });
      console.log(`[poller] ingested ${r.ingested}`);
    } catch (e) {
      console.error("[poller] error", e.message);
    }
  };
  runOnce();
  const t = setInterval(runOnce, intervalMs);
  return () => clearInterval(t);
}
