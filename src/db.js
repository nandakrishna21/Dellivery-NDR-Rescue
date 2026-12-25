import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export function initDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS shipments (
      awb TEXT PRIMARY KEY,
      tms_api_key TEXT,
      ndr_id TEXT,
      brand TEXT,
      reason_code TEXT,
      courier_remark TEXT,
      payment_mode TEXT,
      cod_amount INTEGER,
      customer_name TEXT,
      customer_phone TEXT,
      preferred_language TEXT,
      address_line1 TEXT,
      address_city TEXT,
      address_pincode TEXT,
      item_name TEXT,
      tms_status TEXT DEFAULT 'open',
      local_status TEXT DEFAULT 'pending', -- pending/contacted/resolved/handover/opted_out/closed
      opted_out INTEGER DEFAULT 0,
      last_contacted_at TEXT,
      resolved_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      awb TEXT NOT NULL,
      state TEXT DEFAULT 'open', -- open/awaiting_confirm/awaiting_address/awaiting_slot/resolved/handover/closed/opted_out
      turn_count INTEGER DEFAULT 0,
      reminder_sent INTEGER DEFAULT 0,
      last_outbound_at TEXT,
      last_inbound_at TEXT,
      resolved_action TEXT,
      context_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (awb) REFERENCES shipments(awb)
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL, -- agent/customer/system
      text TEXT NOT NULL,
      meta_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (conversation_id) REFERENCES conversations(id)
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      awb TEXT NOT NULL,
      kind TEXT NOT NULL,
      detail TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_events_awb ON events(awb);
    CREATE INDEX IF NOT EXISTS idx_conv_awb ON conversations(awb);
    CREATE INDEX IF NOT EXISTS idx_ship_status ON shipments(local_status);
    CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id);
  `);
  // migrations for existing db
  const cols = db.prepare("PRAGMA table_info(conversations)").all().map(r=>r.name);
  if (!cols.includes("context_json")) db.exec("ALTER TABLE conversations ADD COLUMN context_json TEXT");
  const scols = db.prepare("PRAGMA table_info(shipments)").all().map(r=>r.name);
  if (!scols.includes("item_name")) db.exec("ALTER TABLE shipments ADD COLUMN item_name TEXT");
  return db;
}

export function nowIso() { return new Date().toISOString(); }
export function q(db, sql, ...args) { return db.prepare(sql).all(...args); }
export function get(db, sql, ...args) { return db.prepare(sql).get(...args); }
export function run(db, sql, ...args) { return db.prepare(sql).run(...args); }
