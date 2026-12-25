import { initDb } from "../src/db.js";
import { TmsClient } from "../src/tms.js";
import { startConversation, handleCustomerMessage } from "../src/agent.js";
import fs from "node:fs";
const key="tms_a5e90ee8b2c84cf1a9dee7a0f0e59ca1c1bc"; const baseUrl="https://d2fx6o52qv8n2b.cloudfront.net";
const tms = new TmsClient({baseUrl, apiKey:key});
const dbPath="./data/verify2.db"; try{fs.unlinkSync(dbPath);}catch{}
const db = initDb(dbPath);
const ndr = await tms.listNdr({status:"open", page:2, perPage:20});
const target = ndr.data.find(x=>x.reason_code==="CUSTOMER_NOT_REACHABLE" && x.customer?.preferred_language===null) || ndr.data[0];
const s = await startConversation(db,tms,target.awb);
console.log("OPEN:", s.messages[0].text);
for (const t of ["tum refund doge kya? discount de do","kal shaam"]) {
  const r = await handleCustomerMessage(db,tms,s.conversation.id,t);
  console.log("IN:", t);
  for(const m of r.messages) console.log("OUT:", m.text);
}
const r2 = await handleCustomerMessage(db,tms,s.conversation.id,"haan");
for(const m of r2.messages) console.log("OUT2:", m.text);
console.log("SHIP:", JSON.stringify(await tms.getShipment(target.awb)));
