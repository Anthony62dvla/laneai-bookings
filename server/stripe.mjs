// Minimal Stripe client (no SDK): form-encoded REST calls and webhook signature checks.
import crypto from "node:crypto";

const API = process.env.STRIPE_API_BASE || "https://api.stripe.com";

// Stripe wants nested form fields: a[b][0][c]=1
export function formEncode(obj, prefix = "", out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") formEncode(v, key, out);
    else out.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(v)));
  }
  return out.join("&");
}

export function makeStripe(secretKey) {
  if (!secretKey) return null;
  return async function stripe(method, path, params, { account, idempotencyKey } = {}) {
    const headers = { Authorization: `Bearer ${secretKey}`, "Stripe-Version": "2024-06-20" };
    if (account) headers["Stripe-Account"] = account;
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    let url = API + path, body;
    if (params && method === "GET") url += "?" + formEncode(params);
    else if (params) { body = formEncode(params); headers["Content-Type"] = "application/x-www-form-urlencoded"; }
    const r = await fetch(url, { method, headers, body });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(json?.error?.message || `Stripe ${r.status}`);
      err.status = r.status; err.stripe = json?.error;
      throw err;
    }
    return json;
  };
}

// Checks the Stripe-Signature header. Returns the parsed event, or null if it is not genuine.
export function verifyWebhook(raw, header, secret, toleranceSec = 300) {
  if (!secret || !header) return null;
  const parts = Object.fromEntries(header.split(",").map(p => p.split("=")).filter(p => p.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
  const sigs = header.split(",").map(p => p.trim()).filter(p => p.startsWith("v1=")).map(p => p.slice(3));
  const t = Number(parts.t);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > toleranceSec) return null;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  const ok = sigs.some(s => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
  if (!ok) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
