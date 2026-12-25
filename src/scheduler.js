import { q, get } from "./db.js";
import { TmsClient } from "./tms.js";
import { sendReminderIfNeeded } from "./agent.js";

export function startReminderScheduler(db, { baseUrl, intervalMs = 60000, delayMinutes = 10 } = {}) {
  const tick = async () => {
    try {
      const rows = q(db, `
        SELECT c.id, c.awb, s.tms_api_key
        FROM conversations c
        JOIN shipments s ON s.awb = c.awb
        WHERE c.reminder_sent = 0
          AND c.state = 'open'
          AND s.opted_out = 0
          AND s.local_status IN ('contacted','pending')
          AND datetime(c.last_outbound_at) <= datetime('now', ?)
          AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.role='customer')
      `, `-${delayMinutes} minutes`);
      for (const row of rows) {
        const key = row.tms_api_key || process.env.TMS_API_KEY;
        if (!key) continue;
        const tms = new TmsClient({ baseUrl: baseUrl || process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: key });
        await sendReminderIfNeeded(db, tms, row.id);
      }
    } catch (e) {
      console.error("[reminder-scheduler]", e.message);
    }
  };
  tick();
  const t = setInterval(tick, intervalMs);
  return () => clearInterval(t);
}
