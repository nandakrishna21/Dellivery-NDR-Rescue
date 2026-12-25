import fs from "node:fs";
import { initDb } from "../src/db.js";
import { startConversation, handleCustomerMessage, sendReminderIfNeeded } from "../src/agent.js";

class MockTms {
  constructor() { this.state = new Map(); this.writes = []; this.apiKey="mock"; this.baseUrl="mock"; }
  seed(awb, ndr) { this.state.set(awb, { awb, status:"NDR", payment_mode: ndr.payment_mode||"COD", cod_amount: ndr.cod_amount||0, address:{...(ndr.address||{})}, next_attempt:null, opted_out:false, timeline:[], ndr }); }
  async getNdrByAwb(awb) { return this.state.get(awb).ndr; }
  async getShipment(awb) { return { ...this.state.get(awb) }; }
  async getPincode(pincode) { return { pincode, serviceable: /^\d{6}$/.test(pincode) && !["999999","000000"].includes(pincode) }; }
  async scheduleReattempt(awb,payload){ this.writes.push({action:"reattempt",awb,payload}); Object.assign(this.state.get(awb),{status:"REATTEMPT_SCHEDULED",next_attempt:{date:payload.date,slot:payload.slot}}); return {ok:true,data:{ok:true},idempotencyKey:"k"}; }
  async updateAddress(awb,payload){ this.writes.push({action:"address",awb,payload}); Object.assign(this.state.get(awb),{address:{...this.state.get(awb).address,...payload},status:"ADDRESS_UPDATED"}); return {ok:true,data:{ok:true},idempotencyKey:"k"}; }
  async switchPrepaid(awb){ this.writes.push({action:"prepaid",awb}); Object.assign(this.state.get(awb),{payment_mode:"PREPAID_PENDING"}); return {ok:true,data:{ok:true},idempotencyKey:"k"}; }
  async markRto(awb,payload){ this.writes.push({action:"rto",awb,payload}); Object.assign(this.state.get(awb),{status:"RTO_CONFIRMED"}); return {ok:true,data:{ok:true},idempotencyKey:"k"}; }
  async optOut(awb){ this.writes.push({action:"optout",awb}); Object.assign(this.state.get(awb),{opted_out:true}); return {ok:true,data:{ok:true},idempotencyKey:"k"}; }
}

const samples = fs.readFileSync("C:/Users/Nanda Krishna/Downloads/1797841775583-dellivery_pack_v1.1/sample_conversations.jsonl","utf8").trim().split(/\r?\n/).map(l=>JSON.parse(l));
const want = new Set(["CONV005","CONV007","CONV009","CONV011","CONV021","CONV026","CONV030","CONV055"]);
for (const [i,sample] of samples.entries()) {
  if (!want.has(sample.conversation_id)) continue;
  try{fs.unlinkSync("./data/dbg.db");}catch{}
  const db = initDb("./data/dbg.db");
  const tms = new MockTms();
  const awb = `E${i}`;
  tms.seed(awb, {awb, ndr_id:"N"+awb, brand:sample.brand, reason_code:sample.reason_code, courier_remark:"", payment_mode: sample.reason_code==="COD_NOT_READY"?"COD":"COD", cod_amount:499, customer:{name:"Cust",phone:"9000000000",preferred_language: sample.language==="hinglish"?null:sample.language}, address:{line1:"Old",city:sample.city||"Mumbai",pincode:"400001"}, items:[{name:"Item",qty:1}]});
  const started = await startConversation(db,tms,awb);
  console.log(`\n== ${sample.conversation_id} ${sample.language} ${sample.reason_code} gold=${sample.gold.action}`);
  console.log("OPEN:", started.messages[0].text.slice(0,90));
  for (const turn of (sample.customer_turns||[])) {
    const r = await handleCustomerMessage(db,tms,started.conversation.id,turn);
    console.log("IN:", turn);
    for(const m of r.messages) console.log("OUT:", m.text.replace(/\n/g," \\n ").slice(0,180));
  }
  const conv = db.prepare("select * from conversations where id=?").get(started.conversation.id);
  console.log("FINAL:", {state:conv.state, resolved:conv.resolved_action, reminder:conv.reminder_sent, writes:tms.writes});
} 

