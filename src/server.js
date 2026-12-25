import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initDb } from "./db.js";
import { apiRouter } from "./routes.js";
import { startPoller } from "./poller.js";
import { startReminderScheduler } from "./scheduler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "..", "data", "app.db");

export const db = initDb(DB_PATH);

app.use("/api", apiRouter(db));
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("*", (req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "not_found" });
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`dellivery-ndr-rescue listening on :${PORT}`);
  if (process.env.TMS_API_KEY && process.env.ENABLE_POLLER === "true") {
    startPoller(db, { baseUrl: process.env.TMS_BASE_URL, apiKey: process.env.TMS_API_KEY });
  }
  if (process.env.ENABLE_REMINDER_SCHEDULER !== "false") {
    startReminderScheduler(db, {
      baseUrl: process.env.TMS_BASE_URL,
      intervalMs: Number(process.env.REMINDER_INTERVAL_MS || 60000),
      delayMinutes: Number(process.env.REMINDER_DELAY_MINUTES || 10),
    });
  }
});
