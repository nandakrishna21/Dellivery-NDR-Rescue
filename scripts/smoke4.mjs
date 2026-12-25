import { initDb } from "../src/db.js";
import { TmsClient } from "../src/tms.js";
import { startConversation, handleCustomerMessage } from "../src/agent.js";
import fs from "node:fs";
const dbPath = "./data/test4.db"; try{fs.unlinkSync(dbPath);}catch{}
const db = initDb(dbPath);
const tms = new TmsClient({ baseUrl: "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: "tms_a5e90ee8b2c84cf1a9dee7a0f0e59ca1c1bc" });
const awb = "DLVD8E4100002";
const s = await startConversation(db, tms, awb);
console.log("START LANG context:", JSON.stringify(s.messages[0].text.slice(0,40)));
const r1 = await handleCustomerMessage(db, tms, s.conversation.id, "kal dopahar");
console.log("R1:", JSON.stringify(r1.messages));
