import express from "express";
import { q, get, run, nowIso } from "./db.js";
import { TmsClient } from "./tms.js";
import { ensureShipmentFromTms, startConversation, handleCustomerMessage, sendReminderIfNeeded, placeVoiceCall, getConvByAwb } from "./agent.js";
import { getBrandConfig, BRAND_CONFIGS, DEFAULT_BRAND_CONFIG } from "./config.js";
import { maskPiiKeepPincode } from "./pii.js";

function tmsFor(req) {
  const key = req.body?.tms_api_key || req.query?.tms_api_key || req.header("x-tms-api-key") || process.env.TMS_API_KEY;
  if (!key) return null;
  return new TmsClient({ baseUrl: process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: key });
}

export function apiRouter(db) {
  const r = express.Router();

  // --- Eval hooks (exact contract) ---
  r.post("/eval/conversations", async (req, res) => {
    try {
      if (process.env.ENABLE_EVAL_ENDPOINTS !== "true") return res.status(404).json({ error: "eval_disabled" });
      const { awb, tms_api_key } = req.body || {};
      if (!awb || !tms_api_key) return res.status(400).json({ error: "awb and tms_api_key required" });
      const tms = new TmsClient({ baseUrl: process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: tms_api_key });
      const { conversation, messages } = await startConversation(db, tms, awb);
      return res.json({ conversation_id: conversation.id, messages });
    } catch (e) {
      return res.status(500).json({ error: "eval_start_failed", message: e.message });
    }
  });

  r.post("/eval/conversations/:id/messages", async (req, res) => {
    try {
      if (process.env.ENABLE_EVAL_ENDPOINTS !== "true") return res.status(404).json({ error: "eval_disabled" });
      const { text } = req.body || {};
      if (typeof text !== "string") return res.status(400).json({ error: "text required" });
      const conv = get(db, "SELECT * FROM conversations WHERE id=?", req.params.id);
      if (!conv) return res.status(404).json({ error: "conversation_not_found" });
      const ship = get(db, "SELECT * FROM shipments WHERE awb=?", conv.awb);
      const key = ship?.tms_api_key || process.env.TMS_API_KEY;
      const tms = new TmsClient({ baseUrl: process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: key });
      const before = db.prepare("SELECT id FROM messages WHERE conversation_id=? AND role='agent' ORDER BY id DESC LIMIT 1").get(conv.id)?.id || 0;
      await handleCustomerMessage(db, tms, conv.id, text);
      const rows = db.prepare("SELECT text FROM messages WHERE conversation_id=? AND role='agent' AND id>? ORDER BY id ASC").all(conv.id, before);
      return res.json({ messages: rows.map(x => ({ text: x.text })) });
    } catch (e) {
      return res.status(500).json({ error: "eval_message_failed", message: e.message });
    }
  });

  // --- Ops / app API ---
  r.get("/health", (req,res)=> res.json({ok:true, ts: nowIso()}));

  r.get("/shipments", (req, res) => {
    const { status, reason, q: query } = req.query;
    const where = []; const args = [];
    if (status) { where.push("local_status=?"); args.push(status); }
    if (reason) { where.push("reason_code=?"); args.push(reason); }
    if (query) { where.push("(awb LIKE ? OR customer_name LIKE ? OR brand LIKE ?)"); args.push(`%${query}%`,`%${query}%`,`%${query}%`); }
    const sql = `SELECT s.*, c.id as conversation_id, c.state as conv_state, c.reminder_sent,
      (SELECT text FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) as last_message
      FROM shipments s LEFT JOIN conversations c ON c.awb=s.awb
      ${where.length?`WHERE ${where.join(" AND ")}`:""}
      ORDER BY s.updated_at DESC LIMIT 500`;
    const rows = q(db, sql, ...args).map(r => ({
      ...r,
      customer_phone: r.customer_phone ? maskPiiKeepPincode(r.customer_phone) : r.customer_phone,
    }));
    res.json({ data: rows });
  });

  r.get("/shipments/:awb", (req,res) => {
    const s = get(db, "SELECT * FROM shipments WHERE awb=?", req.params.awb);
    if (!s) return res.status(404).json({error:"not_found"});
    const conv = getConvByAwb(db, s.awb);
    const events = q(db, "SELECT * FROM events WHERE awb=? ORDER BY id ASC", s.awb);
    const messages = conv ? q(db, "SELECT role,text,created_at FROM messages WHERE conversation_id=? ORDER BY id ASC", conv.id) : [];
    res.json({ shipment: {...s, customer_phone: maskPiiKeepPincode(s.customer_phone||"")}, conversation: conv, events, messages });
  });

  r.post("/shipments/:awb/start", async (req,res) => {
    try {
      const tms = tmsFor(req);
      if (!tms) return res.status(400).json({error:"tms_api_key required"});
      const out = await startConversation(db, tms, req.params.awb);
      res.json({ conversation_id: out.conversation.id, messages: out.messages });
    } catch(e) { res.status(500).json({error:e.message}); }
  });

  r.post("/conversations/:id/messages", async (req,res) => {
    try {
      const conv = get(db, "SELECT * FROM conversations WHERE id=?", req.params.id);
      if (!conv) return res.status(404).json({error:"not_found"});
      const ship = get(db, "SELECT * FROM shipments WHERE awb=?", conv.awb);
      const key = ship?.tms_api_key || req.body?.tms_api_key || process.env.TMS_API_KEY;
      const tms = new TmsClient({ baseUrl: process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: key });
      const before = db.prepare("SELECT id FROM messages WHERE conversation_id=? AND role='agent' ORDER BY id DESC LIMIT 1").get(conv.id)?.id || 0;
      await handleCustomerMessage(db, tms, conv.id, req.body?.text || "");
      const rows = db.prepare("SELECT text FROM messages WHERE conversation_id=? AND role='agent' AND id>? ORDER BY id ASC").all(conv.id, before);
      res.json({ messages: rows.map(x=>({text:x.text})) });
    } catch(e) { res.status(500).json({error:e.message}); }
  });

  r.post("/conversations/:id/remind", async (req,res) => {
    try {
      const conv = get(db, "SELECT * FROM conversations WHERE id=?", req.params.id);
      if (!conv) return res.status(404).json({error:"not_found"});
      const ship = get(db, "SELECT * FROM shipments WHERE awb=?", conv.awb);
      const tms = new TmsClient({ baseUrl: process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: ship?.tms_api_key || process.env.TMS_API_KEY });
      const out = await sendReminderIfNeeded(db, tms, conv.id);
      let voice = null;
      if (out && out.sent) {
        try { voice = await placeVoiceCall(db, tms, conv.awb, { baseUrl: process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}` }); } catch {}
      }
      res.json({ ...(out || {sent:false}), voice });
    } catch(e) { res.status(500).json({error:e.message}); }
  });

  r.post("/conversations/:id/takeover", (req,res) => {
    const conv = get(db, "SELECT * FROM conversations WHERE id=?", req.params.id);
    if (!conv) return res.status(404).json({error:"not_found"});
    run(db, "UPDATE conversations SET state='handover', updated_at=? WHERE id=?", nowIso(), conv.id);
    run(db, "UPDATE shipments SET local_status='handover', updated_at=? WHERE awb=?", nowIso(), conv.awb);
    run(db, "INSERT INTO events(awb,kind,detail,created_at) VALUES(?,?,?,?)", conv.awb, "handover", JSON.stringify({by:"ops_console"}), nowIso());
    res.json({ok:true});
  });

  r.post("/conversations/:id/agent-message", (req,res) => {
    // human takeover: ops sends a manual message (no TMS side effect)
    const conv = get(db, "SELECT * FROM conversations WHERE id=?", req.params.id);
    if (!conv) return res.status(404).json({error:"not_found"});
    const text = String(req.body?.text||"").trim();
    if (!text) return res.status(400).json({error:"text required"});
    run(db, "INSERT INTO messages(conversation_id,role,text,created_at) VALUES(?,?,?,?)", conv.id, "agent", text, nowIso());
    run(db, "INSERT INTO events(awb,kind,detail,created_at) VALUES(?,?,?,?)", conv.awb, "outbound_manual", JSON.stringify({text}), nowIso());
    run(db, "UPDATE conversations SET last_outbound_at=?, updated_at=? WHERE id=?", nowIso(), nowIso(), conv.id);
    res.json({ok:true});
  });

  r.get("/metrics", (req,res) => {
    const total = get(db, "SELECT COUNT(*) c FROM shipments").c;
    const contacted = get(db, "SELECT COUNT(*) c FROM shipments WHERE local_status IN ('contacted','resolved','handover','opted_out','closed')").c;
    const resolved = get(db, "SELECT COUNT(*) c FROM shipments WHERE local_status='resolved'").c;
    const opted = get(db, "SELECT COUNT(*) c FROM shipments WHERE opted_out=1").c;
    const rescued = get(db, "SELECT COUNT(*) c FROM shipments WHERE local_status='resolved' AND awb IN (SELECT awb FROM conversations WHERE resolved_action IN ('reattempt','address_update','prepaid'))").c;
    const rto = get(db, "SELECT COUNT(*) c FROM conversations WHERE resolved_action='rto'").c;
    const avgMin = get(db, "SELECT AVG((julianday(resolved_at)-julianday(created_at))*24*60) m FROM shipments WHERE resolved_at IS NOT NULL").m;
    res.json({ total, contacted, resolved, rescued, rto, opted_out: opted,
      rescued_pct: contacted ? Math.round((rescued/contacted)*1000)/10 : 0,
      avg_time_to_resolve_min: avgMin ? Math.round(avgMin*10)/10 : null });
  });

  r.get("/timeline/:awb", (req,res) => {
    const events = q(db, "SELECT * FROM events WHERE awb=? ORDER BY id ASC", req.params.awb);
    res.json({ data: events });
  });

  r.get("/config/brands", (req,res) => {
    res.json({ default: DEFAULT_BRAND_CONFIG, brands: BRAND_CONFIGS });
  });
  r.get("/config/brands/:brand", (req,res) => {
    res.json({ brand: req.params.brand, config: getBrandConfig(req.params.brand) });
  });

  r.post("/shipments/:awb/voice-call", async (req,res) => {
    try {
      const ship = get(db, "SELECT * FROM shipments WHERE awb=?", req.params.awb);
      const key = ship?.tms_api_key || req.body?.tms_api_key || req.header("x-tms-api-key") || process.env.TMS_API_KEY;
      if (!key) return res.status(400).json({error:"tms_api_key required"});
      const tms = new TmsClient({ baseUrl: process.env.TMS_BASE_URL || "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: key });
      const baseUrl = process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}`;
      const out = await placeVoiceCall(db, tms, req.params.awb, { to: req.body?.to, baseUrl });
      res.json(out);
    } catch(e) { res.status(500).json({error:e.message}); }
  });

  r.post("/voice/status", (req,res) => {
    // Twilio status callback (optional). No auth required for sandbox demo; validates shape minimally.
    run(db, "INSERT INTO events(awb,kind,detail,created_at) VALUES(?,?,?,?)", req.body?.awb || "unknown", "voice_status_callback", JSON.stringify({callSid:req.body?.CallSid, status:req.body?.CallStatus}), nowIso());
    res.type("text/xml").send("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response></Response>");
  });

  return r;
}





