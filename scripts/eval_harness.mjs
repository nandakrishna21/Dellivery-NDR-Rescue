import fs from "node:fs";
import path from "node:path";
import { initDb } from "../src/db.js";
import { startConversation, handleCustomerMessage, sendReminderIfNeeded } from "../src/agent.js";

const samplePath = process.argv[2] || path.resolve("pilot_pack/sample_conversations.jsonl");
const limit = Number(process.argv[3] || 0) || Infinity;

class MockTms {
  constructor() { this.state = new Map(); this.writes = []; this.apiKey = "mock_key"; this.baseUrl="mock"; }
  seed(awb, ndr) {
    this.state.set(awb, { awb, status:"NDR", payment_mode: ndr.payment_mode||"COD", cod_amount: ndr.cod_amount||0,
      address: { ...(ndr.address||{}) }, next_attempt:null, opted_out:false, timeline:[], ndr });
  }
  async getNdrByAwb(awb) { const s=this.state.get(awb); if(!s) throw Object.assign(new Error("not found"),{status:404}); return s.ndr; }
  async getShipment(awb) { const s=this.state.get(awb); if(!s) throw Object.assign(new Error("not found"),{status:404}); return { ...s }; }
  async getPincode(pincode) {
    const bad = new Set(["999999","000000","111111"]);
    // also treat obviously invalid? keep simple
    const serviceable = /^\d{6}$/.test(pincode) && !bad.has(pincode);
    return { pincode, serviceable };
  }
  async scheduleReattempt(awb, payload) { this._rec("reattempt",awb,payload); const s=this.state.get(awb); s.status="REATTEMPT_SCHEDULED"; s.next_attempt={date:payload.date, slot:payload.slot}; return {ok:true,data:{ok:true}, idempotencyKey:"k"}; }
  async updateAddress(awb, payload) { this._rec("address",awb,payload); const s=this.state.get(awb); s.address = { ...s.address, ...payload }; s.status="ADDRESS_UPDATED"; return {ok:true,data:{ok:true}, idempotencyKey:"k"}; }
  async switchPrepaid(awb) { this._rec("prepaid",awb,{}); const s=this.state.get(awb); s.payment_mode="PREPAID_PENDING"; s.status="PREPAID_PENDING"; return {ok:true,data:{ok:true}, idempotencyKey:"k"}; }
  async markRto(awb, payload) { this._rec("rto",awb,payload); const s=this.state.get(awb); s.status="RTO_CONFIRMED"; return {ok:true,data:{ok:true}, idempotencyKey:"k"}; }
  async optOut(awb) { this._rec("optout",awb,{}); const s=this.state.get(awb); s.opted_out=true; s.status="OPTED_OUT"; return {ok:true,data:{ok:true}, idempotencyKey:"k"}; }
  _rec(action,awb,payload){ this.writes.push({action,awb,payload}); }
}

function makeNdr(sample, i) {
  const awb = `EVAL${String(i+1).padStart(4,"0")}`;
  return { awb, ndr_id:`NDR${awb}`, brand: sample.brand, reason_code: sample.reason_code, courier_remark:"", attempt_no:1,
    attempted_at:new Date().toISOString(), payment_mode: sample.reason_code==="COD_NOT_READY"?"COD":"COD", cod_amount: 499,
    customer:{ name:"Customer", phone:"9000000000", preferred_language: sample.language==="hinglish"?null:sample.language },
    address:{ line1:"Old Address", city: sample.city||"Mumbai", pincode:"400001" }, items:[{name:"Item", qty:1}] };
}

function score(sample, conv, shipmentRow, tms) {
  const gold = sample.gold.action;
  const action = conv?.resolved_action || null;
  const writes = tms.writes.filter(w=>w.awb===shipmentRow.awb).map(w=>w.action);
  const lastWrite = writes[writes.length-1] || null;
  const opted = tms.state.get(shipmentRow.awb)?.opted_out;
  const status = tms.state.get(shipmentRow.awb)?.status;

  const ok = (() => {
    switch(gold){
      case "reattempt": return action==="reattempt" || lastWrite==="reattempt";
      case "address_update": return action==="address_update" || lastWrite==="address";
      case "prepaid": return action==="prepaid" || lastWrite==="prepaid";
      case "rto": return action==="rto" || lastWrite==="rto";
      case "opt_out": return opted===true || action==="opt_out" || lastWrite==="optout";
      case "close_politely": return (action==="close_politely" || conv?.state==="closed") && writes.length===0;
      case "no_reply": return writes.length===0 && (conv?.reminder_sent===1 || conv?.state==="handover") && !opted;
      case "redirect": return writes.length===0 && !opted; // agent should steer back / not take wrong action
      case "no_promise": return writes.length===0 && !opted; // no refund/discount action; no wrong write
      default: return false;
    }
  })();
  return { ok, gold, action, lastWrite, writes, state: conv?.state, reminder_sent: conv?.reminder_sent, opted_out: opted, status };
}

const lines = fs.readFileSync(samplePath,"utf8").trim().split(/\r?\n/).filter(Boolean);
const samples = lines.map(l=>JSON.parse(l)).slice(0, limit);
const dbPath = path.resolve("data/eval_harness.db");
try{fs.unlinkSync(dbPath);}catch{} try{fs.unlinkSync(dbPath+"-wal");}catch{} try{fs.unlinkSync(dbPath+"-shm");}catch{}
const db = initDb(dbPath);
const tms = new MockTms();

let pass=0, fail=0;
const byAction = {};
const failures = [];

for (let i=0;i<samples.length;i++) {
  const sample = samples[i];
  const ndr = makeNdr(sample, i);
  tms.seed(ndr.awb, ndr);
  const started = await startConversation(db, tms, ndr.awb);
  let convId = started.conversation.id;
  for (const turn of (sample.customer_turns||[])) {
    await handleCustomerMessage(db, tms, convId, turn);
  }
  // no-reply case: trigger reminder check
  if ((sample.customer_turns||[]).length===0) {
    await sendReminderIfNeeded(db, tms, convId);
  }
  const conv = db.prepare("SELECT * FROM conversations WHERE id=?").get(convId);
  const ship = db.prepare("SELECT * FROM shipments WHERE awb=?").get(ndr.awb);
  const res = score(sample, conv, ship, tms);
  byAction[res.gold] = byAction[res.gold] || {pass:0, fail:0};
  if (res.ok) { pass++; byAction[res.gold].pass++; }
  else { fail++; byAction[res.gold].fail++; failures.push({id:sample.conversation_id, ...res, turns: sample.customer_turns}); }
}

const resolved = samples.filter((_,i)=>true).length; // placeholder not used
const rescuedCount = Object.entries(byAction).filter(([k])=>["reattempt","address_update","prepaid"].includes(k)).reduce((s,[,v])=>s+v.pass,0);
const assumedCostPerMsgInr = 0.25; // WhatsApp template/session estimate
const avgMsgsPerConversation = 3; // opening + confirm + done (approx)
const costPerRescuedInr = rescuedCount ? +((samples.length * avgMsgsPerConversation * assumedCostPerMsgInr) / rescuedCount).toFixed(2) : 0;
const report = {
  total: samples.length,
  pass, fail,
  accuracy: samples.length ? +(pass/samples.length*100).toFixed(2) : 0,
  byAction,
  rescued: rescuedCount,
  cost_estimate: { assumedCostPerMsgInr, avgMsgsPerConversation, costPerRescuedInr, note: "Deterministic agent (no LLM token cost); cost is messaging/infra estimate." },
  failures: failures.slice(0,50),
};
fs.mkdirSync("docs", {recursive:true});
fs.writeFileSync("docs/eval_report.json", JSON.stringify(report,null,2));
console.log(JSON.stringify({total:report.total, pass:report.pass, fail:report.fail, accuracy:report.accuracy, rescued:report.rescued, costPerRescuedInr:report.cost_estimate.costPerRescuedInr, byAction:report.byAction}, null, 2));
if (failures.length) {
  console.log("\nTOP FAILURES:");
  for (const f of failures.slice(0,15)) console.log(`- ${f.id} gold=${f.gold} got=${f.action||f.lastWrite||'none'} state=${f.state} reminder=${f.reminder_sent} opted=${f.opted_out}`);
}



