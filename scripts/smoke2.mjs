import { initDb } from "../src/db.js";
import { TmsClient } from "../src/tms.js";
import { startConversation, handleCustomerMessage } from "../src/agent.js";
import fs from "node:fs";
const dbPath = "./data/test2.db"; try{fs.unlinkSync(dbPath);}catch{}
const db = initDb(dbPath);
const tms = new TmsClient({ baseUrl: "https://d2fx6o52qv8n2b.cloudfront.net", apiKey: "tms_a5e90ee8b2c84cf1a9dee7a0f0e59ca1c1bc" });
// address issue - find one
const ndr = await tms.listNdr({status:"open", page:1, perPage:20});
const addr = ndr.data.find(x=>x.reason_code==="ADDRESS_ISSUE");
console.log("ADDR AWB", addr.awb);
const s = await startConversation(db,tms,addr.awb);
console.log("S:", s.messages[0].text.slice(0,80));
const r1 = await handleCustomerMessage(db,tms,s.conversation.id, "The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038");
console.log("R1:", r1.messages.map(m=>m.text));
const r2 = await handleCustomerMessage(db,tms,s.conversation.id, "Yes, correct");
console.log("R2:", r2.messages.map(m=>m.text));
console.log("SHIP:", JSON.stringify(await tms.getShipment(addr.awb)));
