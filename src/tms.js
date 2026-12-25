const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class TmsClient {
  constructor({ baseUrl, apiKey, minIntervalMs = 2100 }) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.apiKey = apiKey;
    this.minIntervalMs = minIntervalMs; // ~28-30 rpm safety
    this._last = 0;
    this._chain = Promise.resolve();
  }

  async _rateLimit() {
    const now = Date.now();
    const wait = Math.max(0, this._last + this.minIntervalMs - now);
    if (wait) await sleep(wait);
    this._last = Date.now();
  }

  async request(path, { method = "GET", body, headers = {}, idempotencyKey, timeoutMs = 10000, retries = 4 } = {}) {
    const url = `${this.baseUrl}${path}`;
    let attempt = 0;
    let backoff = 500;
    while (true) {
      attempt++;
      await this._rateLimit();
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          method,
          headers: {
            "Authorization": `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
            ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
            ...headers,
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: ctrl.signal,
        });
        clearTimeout(t);
        if (res.status === 429) {
          const ra = Number(res.headers.get("retry-after") || "2");
          await sleep(Math.max(ra, 1) * 1000);
          if (attempt <= retries) continue;
        }
        if (res.status >= 500 && attempt <= retries) {
          await sleep(backoff + Math.random() * 200);
          backoff = Math.min(backoff * 2, 5000);
          continue;
        }
        const text = await res.text();
        let data;
        try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
        if (!res.ok) {
          const err = new Error(`TMS ${method} ${path} failed: ${res.status}`);
          err.status = res.status;
          err.data = data;
          err.retryable = res.status >= 500 || res.status === 429;
          throw err;
        }
        return data;
      } catch (e) {
        clearTimeout(t);
        const retryable = e.name === "AbortError" || e.retryable || (e.cause && e.cause.code);
        if (attempt <= retries && (retryable || e.status >= 500)) {
          await sleep(backoff + Math.random() * 200);
          backoff = Math.min(backoff * 2, 5000);
          continue;
        }
        throw e;
      }
    }
  }

  // --- reads ---
  async listNdr({ status = "open", page = 1, perPage = 50 } = {}) {
    return this.request(`/v1/ndr?status=${encodeURIComponent(status)}&page=${page}&per_page=${perPage}`);
  }
  async getNdrByAwb(awb) {
    // docs say ?awb= for one
    return this.request(`/v1/ndr?awb=${encodeURIComponent(awb)}`);
  }
  async getShipment(awb) {
    return this.request(`/v1/shipments/${encodeURIComponent(awb)}`);
  }
  async getPincode(pincode) {
    return this.request(`/v1/pincodes/${encodeURIComponent(pincode)}`);
  }

  // --- idempotent writes ---
  _idem(prefix, awb, payload) {
    // deterministic key so retries / lost-response are safe
    const raw = `${prefix}|${awb}|${JSON.stringify(payload)}`;
    // simple hash
    let h = 0;
    for (let i = 0; i < raw.length; i++) h = ((h << 5) - h + raw.charCodeAt(i)) | 0;
    return `${prefix}-${awb}-${(h >>> 0).toString(16)}`.slice(0, 120);
  }

  async postIdempotent(path, prefix, awb, payload) {
    const idempotencyKey = this._idem(prefix, awb, payload);
    try {
      const data = await this.request(path, { method: "POST", body: payload, idempotencyKey, retries: 4 });
      return { ok: true, data, idempotencyKey };
    } catch (e) {
      // If the write may have succeeded but response was lost (5xx/timeout),
      // caller should verify via shipment read. We surface the key.
      e.idempotencyKey = idempotencyKey;
      throw e;
    }
  }

  async scheduleReattempt(awb, { date, slot, note }) {
    return this.postIdempotent(`/v1/shipments/${encodeURIComponent(awb)}/reattempt`, "reattempt", awb, { date, slot, note });
  }
  async updateAddress(awb, { line1, landmark, city, pincode }) {
    return this.postIdempotent(`/v1/shipments/${encodeURIComponent(awb)}/address`, "address", awb, { line1, landmark, city, pincode });
  }
  async switchPrepaid(awb) {
    return this.postIdempotent(`/v1/shipments/${encodeURIComponent(awb)}/payment-mode`, "prepaid", awb, { mode: "prepaid" });
  }
  async markRto(awb, { reason }) {
    return this.postIdempotent(`/v1/shipments/${encodeURIComponent(awb)}/rto`, "rto", awb, { reason });
  }
  async optOut(awb) {
    return this.postIdempotent(`/v1/shipments/${encodeURIComponent(awb)}/opt-out`, "optout", awb, {});
  }

  async *iterateOpenNdrs() {
    let page = 1;
    while (true) {
      const res = await this.listNdr({ status: "open", page, perPage: 50 });
      const items = res?.data || res?.items || res?.ndrs || [];
      for (const item of items) yield item;
      const next = res?.next_page ?? res?.nextPage ?? null;
      if (!next) break;
      page = next;
    }
  }
}
