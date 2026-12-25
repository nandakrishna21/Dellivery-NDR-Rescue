import { initDb } from "../src/db.js";
import { TmsClient } from "../src/tms.js";
import { startConversation, handleCustomerMessage } from "../src/agent.js";
import fs from "node:fs";
const dbPath = "./data/test5.db"; try{fs.unlinkSync(dbPath);}catch{}
const db = initDb(dbPath);
const tms = new TmsClient({ baseUrl: "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: "tms_a5e90ee8b2c84cf1a9dee7a0f0e59ca1c1bc" });
const awb = "DLVD8E4100002"; // preferred hi
const s = await startConversation(db, tms, awb);
const conv = db.prepare('select context_json from conversations where id=?').get(s.conversation.id);
console.log('ctx after start:', conv.context_json);
const r1 = await handleCustomerMessage(db, tms, s.conversation.id, "Main ghar pe nahi tha, parso subah theek hai");
const conv2 = db.prepare('select context_json from conversations where id=?').get(s.conversation.id);
console.log('ctx after r1:', conv2.context_json);
console.log('R1:', r1.messages[0].text);
