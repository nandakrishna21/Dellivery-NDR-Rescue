import { initDb } from "../src/db.js";
import { TmsClient } from "../src/tms.js";
import { startConversation, handleCustomerMessage, sendReminderIfNeeded } from "../src/agent.js";
import fs from "node:fs";
const key = "tms_a5e90ee8b2c84cf1a9dee7a0f0e59ca1c1bc";
const baseUrl = "https://d2fx6o52qv8n2b.cloudfront.net";
const tms = new TmsClient({ baseUrl, apiKey: key });
const dbPath = "./data/verify.db"; try{fs.unlinkSync(dbPath);}catch{} try{fs.unlinkSync(dbPath+"-wal");}catch{} try{fs.unlinkSync(dbPath+"-shm");}catch{}
const db = initDb(dbPath);

async function runCase(name, awb, turns) {
  const s = await startConversation(db, tms, awb);
  const out = [{role:"agent", text:s.messages[0].text}];
  let convId = s.conversation.id;
  for (const t of turns) {
    const r = await handleCustomerMessage(db, tms, convId, t);
    out.push({role:"customer", text:t});
    for (const m of r.messages) out.push({role:"agent", text:m.text});
  }
  const ship = await tms.getShipment(awb).catch(e=>({error:e.message}));
  console.log(`\n=== ${name} (${awb}) ===`);
  for (const m of out) console.log(`${m.role.toUpperCase()}: ${m.text.replace(/\n/g," \\n ").slice(0,220)}`);
  console.log("TMS:", JSON.stringify({status:ship.status, next_attempt:ship.next_attempt, address:ship.address, payment_mode:ship.payment_mode, opted_out:ship.opted_out}));
}

// find awbs by reason
const ndr = await tms.listNdr({status:"open", page:1, perPage:50});
const byReason = (r)=> ndr.data.find(x=>x.reason_code===r && !["DLVD8E4100002","DLVD8E4100013"].includes(x.awb));
const addr = ndr.data.find(x=>x.reason_code==="ADDRESS_ISSUE");
const cod = ndr.data.find(x=>x.reason_code==="COD_NOT_READY");
const refused = ndr.data.find(x=>x.reason_code==="CUSTOMER_REFUSED");
const unreach = ndr.data.find(x=>x.reason_code==="CUSTOMER_NOT_REACHABLE" && x.customer?.preferred_language!=="hi");
const fut = ndr.data.find(x=>x.reason_code==="FUTURE_DELIVERY_REQUESTED");

await runCase("ADDRESS_UPDATE", addr.awb, ["The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038", "Yes, correct"]);
await runCase("PREPAID", cod.awb, ["I don't have cash, can I pay online?", "Yes"]);
await runCase("RTO_REFUSED", refused.awb, ["I never ordered this. Cancel it.", "Yes"]);
await runCase("REATTTEMPT_EN", fut.awb, ["Please deliver tomorrow evening", "Yes"]);
await runCase("STOP", unreach.awb, ["STOP"]);

// reminder case
const unreach2 = ndr.data.find(x=>x.reason_code==="CUSTOMER_NOT_REACHABLE" && x.awb!==unreach.awb);
const s = await startConversation(db,tms,unreach2.awb);
const rem = await sendReminderIfNeeded(db,tms,s.conversation.id);
console.log(`\n=== REMINDER (${unreach2.awb}) ===`);
console.log("reminder:", JSON.stringify({sent:rem.sent, text: rem.text?.slice(0,120)}));
const ship = await tms.getShipment(unreach2.awb);
console.log("TMS:", JSON.stringify({status:ship.status, opted_out:ship.opted_out}));
