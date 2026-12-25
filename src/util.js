export const SLOTS = ["morning", "afternoon", "evening"];

export function istNow() {
  // return Date object representing current time; formatting in IST via Intl
  return new Date();
}

export function istDateStr(d = new Date()) {
  // en-CA gives YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function istDayOfWeek(d = new Date()) {
  // 0 Sun .. 6 Sat in IST
  const s = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }).format(d);
  return { Sun:0, Mon:1, Tue:2, Wed:3, Thu:4, Fri:5, Sat:6 }[s];
}

export function addDaysIst(days, from = new Date()) {
  // compute by adding days to IST date midnight then returning a Date at noon UTC-ish safe
  const [y,m,dd] = istDateStr(from).split("-").map(Number);
  const base = new Date(Date.UTC(y, m-1, dd + days, 12, 0, 0));
  return base;
}

export function isSundayIst(dateObj) {
  const s = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }).format(dateObj);
  return s === "Sun";
}

export function formatDateForHuman(dateObj, lang) {
  const d = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short" }).format(dateObj);
  return d;
}

export function validReattemptDates() {
  // today to 3 days ahead IST, no Sundays
  const out = [];
  for (let i = 0; i <= 3; i++) {
    const d = addDaysIst(i);
    if (!isSundayIst(d)) out.push({ offset: i, date: istDateStr(d), label: formatDateForHuman(d) });
  }
  return out;
}

export function parseDateChoice(text, lang) {
  const raw = text || "";
  const t = raw.toLowerCase();
  const all = [];
  for (let i = 0; i <= 3; i++) {
    const d = addDaysIst(i);
    all.push({ offset: i, date: istDateStr(d), label: formatDateForHuman(d), sunday: isSundayIst(d) });
  }
  const byOffset = (n) => all.find(d => d.offset === n) || null;
  const has = (...parts) => parts.some(p => t.includes(p.toLowerCase()) || raw.includes(p));
  if (has("day after tomorrow","parso","parson","परसों","नாளை மறுநாள்")) return byOffset(2);
  if (has("tomorrow","kal "," kal","kal,","kal.","kal?","कल","நாளை")) return byOffset(1);
  if (has("today","aaj","आज","இன்று")) return byOffset(0);
  // handle bare "kal" (Hindi/Hinglish) carefully
  if (/(^|[\s,\.!?])kal([\s,\.!?]|$)/i.test(t)) return byOffset(1);
  const m = t.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (m) {
    const found = all.find(d => d.date === m[1]);
    if (found) return found;
    return { date: m[1], offset: null, label: m[1], sunday: false };
  }
  const m2 = t.match(/\b(\d)\s*days?\b/);
  if (m2) return byOffset(Number(m2[1]));
  return null;
}

export function parseSlot(text) {
  const raw = text || "";
  const t = raw.toLowerCase();
  const has = (...parts) => parts.some(p => t.includes(p.toLowerCase()) || raw.includes(p));
  if (has("morning","subah","सुबह","காலை")) return "morning";
  if (has("afternoon","dopahar","dopehar","दोपहर","மதியம்")) return "afternoon";
  if (has("evening","shaam","sham","शाम","மாலை")) return "evening";
  return null;
}

export function containsStop(text="") {
  return /\bstop\b/i.test(text) || /(^|\s)STOP(\s|$)/.test(text);
}
export function containsAbuse(text="") {
  const t = (text||"").toLowerCase();
  const bad = ["idiot","stupid","useless","mad","pagal","bewakoof","harami","chuti","bastard","fuck","shit","bloody","saale","sale","kamina","kutte","badtameez","gadha","ullu","bakwas","nonsense","shut up","worst","fraud","scam","bekaar","bekar","bakvaas","dimag","dimaag","परेशान मत","बेवकூ","பயனற்ற","தொல்லை","முட்டாள்"];
  if (bad.some(w => t.includes(w.toLowerCase()))) return true;
  if (/பயனற்றவர்கள|தொல்லை செய்யாதீர்கள்|மूर्ख|बेवकूफ|बकवास|चुप रहो|परेशान मत करो|बेकार/.test(text||"")) return true;
  return false;
}
export function containsRefundAsk(text="") {
  const t = (text||"").toLowerCase();
  return /refund|discount|cashback|free delivery|coupon|compensat|पैसे वापस|रिफंड|छूट|பணத்தை திருப்பி|தள்ளுபடி/.test(t);
}
export function containsNeverOrdered(text="") {
  const raw = text||"";
  const t = raw.toLowerCase();
  return /never ordered|didn'?t order|not ordered|did not order|i didn't order|mera order nahi|maine order nahi|order nahi kiya|நான் ஆர்டர்/.test(t)
    || (/cancel/.test(t) && /order|ye|this|iska/.test(t))
    || /ரத்து/.test(raw)
    || /வாங்கவில்லை|ஆர்டர் செய்யவில்லை|வேண்டாம்.*திருப்பி|திருப்பி.*அனுப்பு/.test(raw)
    || /वापस|रद्द|नहीं चाहिए|मत भेजो/.test(raw);
}
export function containsYes(text="") {
  const raw = (text||"").trim();
  const t = raw.toLowerCase();
  if (/^(yes|yeah|yep|y|ok|okay|sure|correct|right|haan|han|ha|sahi|theek|bilkul|ji|ठीक|हाँ|हां|सही|जी|ஆமாம்|சரி|ஆம்)(\b|[\s,!.।]|$)/iu.test(raw)) return true;
  if (/\b(yes|yeah|yep|correct|right|sahi hai|haan sahi|ha sahi|right|bilkul|sure|okay|ok|theek hai)\b/i.test(t)) return true;
  if (/(^|[\s,])हाँ([\s,!.।]|$)/u.test(raw)) return true;
  if (/(^|[\s,])सही([\s,!.।]|$)/u.test(raw)) return true;
  if (/(^|[\s,])ஆம்([\s,!.।]|$)/u.test(raw)) return true;
  if (/(^|[\s,])சரி([\s,!.।]|$)/u.test(raw)) return true;
  if (/(^|[\s,])ஆமாம்([\s,!.।]|$)/u.test(raw)) return true;
  return false;
}
export function containsNo(text="") {
  const t = (text||"").toLowerCase().trim();
  return /^(no|nope|nah|nahi|galat|नहीं|गलत|இல்லை)\b/.test(t);
}
export function wantsPrepaid(text="") {
  const raw = text||"";
  const t=raw.toLowerCase();
  return /prepaid|online|upi|pay online|card|netbank|online payment|ऑनलाइन|भुगतान|ப்ரீபெய்ட்|ஆன்லைன்|கட்டணம்/.test(t) || /प्रीपेड/.test(raw);
}
export function wantsCodNotReady(text="") {
  const t=(text||"").toLowerCase();
  return /cash.*not|no cash|not ready|cod.*not|don't have cash|dont have cash|नकद नहीं|பணம் இல்லை|cash illa/.test(t);
}

export function detectLang(text="", preferred=null) {
  if (preferred && ["en","hi","hinglish","ta"].includes(preferred)) return preferred;
  const s = text || "";
  if (/[\u0B80-\u0BFF]/.test(s)) return "ta";
  if (/[\u0900-\u097F]/.test(s)) return "hi";
  // hinglish heuristics
  const t = s.toLowerCase();
  const hing = ["hai","nahi","tha","theek","kal","parso","subah","shaam","dopahar","bhaiya","ghar","mera","mujhe","karo","dedo","haan","ji","matlab","pais","paisa"];
  const hits = hing.filter(w => new RegExp(`\\b${w}\\b`).test(t)).length;
  if (hits >= 1) return "hinglish";
  return "en";
}

export function extractPincode(text="") {
  const m = (text||"").match(/\b(\d{6})\b/);
  return m ? m[1] : null;
}
export function extractBadPincode(text="") {
  const m = (text||"").match(/\b(\d{5})\b/);
  if (m && !/\b\d{6}\b/.test(text)) return m[1];
  return null;
}

export function extractAddressParts(text="") {
  const raw = (text||"").trim();
  const pincode = extractPincode(raw);
  let landmark = null;
  // landmark after keyword
  let lm = raw.match(/(?:near|opp(?:osite)?|behind|beside|landmark[:\s])\s*([^,.\n]+?)(?:,|\s*(?:pincode|pin)\b|\s*\d{5,6}|$)/i);
  if (lm) landmark = lm[1].trim().replace(/\s+/g," ");
  // landmark before keyword: "Reliance Fresh ke paas" / "SBI ATM அருகில்"
  if (!landmark) {
    const lm2 = raw.match(/([A-Za-z0-9\u0900-\u097F\u0B80-\u0BFF .'-]{2,60}?)\s+(?:ke paas|के पास|पास|அருகில்)(?:,|\s|$)/iu);
    if (lm2) landmark = lm2[1].trim().replace(/\s+/g," ").replace(/^[,.\s]+|[,.\s]+$/g,"");
  }
  let line1 = raw;
  line1 = line1.replace(/(?:pincode|pin|பின்கோடு)\s*[:\-]?\s*\d{5,6}/ig, " ").replace(/\b\d{6}\b/g, " ").trim();
  // remove landmark phrase
  if (landmark) {
    const patterns = [
      new RegExp(`(?:near|opp(?:osite)?|behind|beside|landmark[:\\s]*)\\s*${escapeRegExp(landmark)}`,'i'),
      new RegExp(`${escapeRegExp(landmark)}\\s*(?:ke paas|के पास|पास|அருகில்)`,'iu'),
      new RegExp(escapeRegExp(landmark),'i'),
    ];
    for (const p of patterns) { if (p.test(line1)) { line1 = line1.replace(p," "); break; } }
  }
  line1 = line1
    .replace(/^(the\s+)?address\s*(is\s*)?(wrong|incorrect|galat)?[\s.,:;-]*/i, "")
    .replace(/^(it\s+is|it's|its|new address|correct address|mera address|galat address)\s*[\s.,:;-]*/i, "")
    .replace(/^(address\s*galat\s*hai\.?|galat\s*hai\.?)\s*/i, "")
    .replace(/^(yahan|yeh|ye)\s+(hai\s*)?/i, "")
    .replace(/முகவரி\s*(தவறு)?[\s.,:;-]*/iu, "")
    .trim();
  line1 = line1.replace(/^[,.\s:;-]+|[,.\s:;-]+$/g, "").replace(/\s+/g," ").trim();
  line1 = line1.replace(/^(wrong\.?\s*|incorrect\.?\s*|sorry[,\s]*|please[,\s]*)/i, "").trim();
  if (!line1 || line1.length < 5) {
    const m = raw.match(/((?:flat|house|plot|h\.?\s*no\.?|door|no\.?|b-\d+)\s*[^,\n]+(?:,\s*[^,\n]+){0,4})/i);
    if (m) line1 = m[1].trim();
  }
  if (landmark && line1) {
    line1 = line1.replace(new RegExp(`\\s*(?:near|,)?\\s*${escapeRegExp(landmark)}\\s*$`,'i'),"").replace(/[,\s]+$/,"").trim();
  }
  if (line1 && /^(sorry|thanks|thank you|ok|okay|yes|no|correct|sahi|haan|ha|please|ji|sir|madam|done|right|गलत|सही|மன்னிக்கவும்|சரி)$/i.test(line1.trim())) line1 = null;
  if (line1 && line1.length < 5) line1 = null;
  return { line1, landmark, pincode };
}
function escapeRegExp(s=""){ return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }
