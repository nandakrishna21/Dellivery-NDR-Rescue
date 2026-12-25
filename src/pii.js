export function maskPii(text = "") {
  if (!text) return text;
  return String(text)
    .replace(/\b(\+?91[-\s]?)?[6-9]\d{9}\b/g, "[PHONE]")
    .replace(/\b\d{6}\b/g, (m, off, s) => {
      // keep pincode visible only when clearly labelled? safer to mask in logs/prompts
      return "[PIN]";
    })
    .replace(/\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, "[EMAIL]");
}

export function maskPiiKeepPincode(text = "") {
  // for console display we can show pincode but mask phone/email; used carefully
  if (!text) return text;
  return String(text)
    .replace(/\b(\+?91[-\s]?)?[6-9]\d{9}\b/g, "[PHONE]")
    .replace(/\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, "[EMAIL]");
}

export function safeLog(obj) {
  const clone = JSON.parse(JSON.stringify(obj ?? null));
  const walk = (v) => {
    if (typeof v === "string") return maskPii(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out = {};
      for (const [k, val] of Object.entries(v)) {
        if (/phone|address|line1|landmark|email/i.test(k)) out[k] = typeof val === "string" ? maskPii(val) : walk(val);
        else out[k] = walk(val);
      }
      return out;
    }
    return v;
  };
  return walk(clone);
}
