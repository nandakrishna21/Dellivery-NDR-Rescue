import { initDb } from "../src/db.js";
import { TmsClient } from "../src/tms.js";
import { startConversation, handleCustomerMessage } from "../src/agent.js";
import fs from "node:fs";
const key="tms_a5e90ee8b2c84cf1a9dee7a0f0e59ca1c1bc"; const baseUrl="https://d2fx6o52qv8n2b.cloudfront.net";
const tms = new TmsClient({baseUrl, apiKey:key});
const dbPath="./data/verify3.db"; try{fs.unlinkSync(dbPath);}catch{}
const db = initDb(dbPath);
const ndr = await tms.listNdr({status:"open", page:2, perPage:50});
const addr = ndr.data.find(x=>x.reason_code==="ADDRESS_ISSUE");
const s = await startConversation(db,tms,addr.awb);
console.log("OPEN:", s.messages[0].text.slice(0,60));
const turns = ["House 12 MG Road near SBI ATM pincode 999999","ok 560001","House 12, MG Road, near SBI ATM, 560001","Yes"];
for(const t of turns){ const r=await handleCustomerMessage(db,tms,s.conversation.id,t); console.log("IN:",t); for(const m of r.messages) console.log("OUT:",m.text.replace(/\n/g,' \\n ').slice(0,200)); }
console.log("SHIP:", JSON.stringify(await tms.getShipment(addr.awb)));
