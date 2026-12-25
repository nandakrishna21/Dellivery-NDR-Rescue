import { initDb } from "../src/db.js";
import { apiRouter } from "../src/routes.js";
import express from "express";
const app = express();
app.use(express.json());
const db = initDb("./data/e2e.db");
app.use("/api", apiRouter(db));
const server = app.listen(0, async () => {
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const r = await fetch(base+"/api/eval/conversations",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({awb:"DLVD8E4100002", tms_api_key:"YOUR_TMS_API_KEY"})});
  const j = await r.json();
  console.log("start", r.status, JSON.stringify(j).slice(0,180));
  const id = j.conversation_id;
  const r2 = await fetch(base+`/api/eval/conversations/${id}/messages`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:"kal subah"})});
  console.log("msg1", r2.status, JSON.stringify(await r2.json()).slice(0,180));
  const r3 = await fetch(base+`/api/eval/conversations/${id}/messages`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:"haan"})});
  console.log("msg2", r3.status, JSON.stringify(await r3.json()).slice(0,220));
  server.close();
});

