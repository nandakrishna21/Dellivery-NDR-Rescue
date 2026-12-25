import { initDb } from "../src/db.js";
import { TmsClient } from "../src/tms.js";
import { startConversation, handleCustomerMessage } from "../src/agent.js";
import fs from "node:fs";
const dbPath = "./data/test.db";
try{fs.unlinkSync(dbPath);}catch{}
const db = initDb(dbPath);
const tms = new TmsClient({ baseUrl: "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: "tms_a5e90ee8b2c84cf1a9dee7a0f0e59ca1c1bc" });
const awb = "DLVD8E4100002"; // hi, CUSTOMER_NOT_REACHABLE
const s = await startConversation(db, tms, awb);
console.log("START:", JSON.stringify(s.messages));
const r1 = await handleCustomerMessage(db, tms, s.conversation.id, "Main ghar pe nahi tha, parso subah theek hai");
console.log("R1:", JSON.stringify(r1.messages));
const r2 = await handleCustomerMessage(db, tms, s.conversation.id, "Haan sahi hai");
console.log("R2:", JSON.stringify(r2.messages));
const ship = await tms.getShipment(awb);
console.log("SHIP:", JSON.stringify(ship));
