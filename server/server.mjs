// Production server: serves the built app, runtime config, and email notifications.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const PORT = Number(process.env.PORT || 3000);
const { SUPABASE_URL = "", SUPABASE_ANON_KEY = "", SUPABASE_SERVICE_ROLE_KEY = "", RESEND_API_KEY = "", EMAIL_FROM = "Lane AI Bookings <bookings@example.com>", PUBLIC_URL = "" } = process.env;
const admin = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }) : null;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain" };

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtT = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
const fmtDay = k => { const [y, mo, d] = k.split("-").map(Number); return new Date(y, mo - 1, d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }); };

// --- tiny rate limiter + de-duplication ---
const hits = new Map(), sentTokens = new Set();
function limited(ip) {
  const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60_000); h.push(now); hits.set(ip, h);
  if (hits.size > 5000) hits.clear();
  return h.length > 20;
}

async function sendEmail(to, subject, html) {
  if (!RESEND_API_KEY || !to) return false;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, html }) });
  if (!r.ok) console.error("email failed", r.status, await r.text());
  return r.ok;
}
const wrap = body => `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#221c18;max-width:520px">${body}<p style="color:#6e635a;font-size:12px;margin-top:24px">Sent by Lane AI Bookings</p></div>`;

async function notify(body, origin) {
  if (!admin) return { skipped: "no service key" };
  const base = PUBLIC_URL || origin;
  if (body.type === "booking" || body.type === "cancel") {
    const key = body.type + ":" + body.token;
    if (!body.token || sentTokens.has(key)) return { skipped: "duplicate" };
    const { data: b } = await admin.from("bookings").select("*, clients(name,email,phone), stylists(business_name,stylist_name,owner_email,area,slug,cancel_hours)").eq("manage_token", body.token).maybeSingle();
    if (!b) return { skipped: "not found" };
    if (body.type === "booking" && Date.now() - new Date(b.created_at).getTime() > 15 * 60_000) return { skipped: "old" };
    if (body.type === "cancel" && b.status !== "cancelled") return { skipped: "not cancelled" };
    sentTokens.add(key); if (sentTokens.size > 10000) sentTokens.clear();
    const s = b.stylists, c = b.clients || {}, when = `${fmtDay(b.day)} at ${fmtT(b.start_min)}`;
    if (body.type === "booking") {
      if (c.email) await sendEmail(c.email, `You're booked in with ${s.business_name}`, wrap(
        `<h2 style="margin:0 0 8px">You're booked in, ${esc(c.name.split(" ")[0])}</h2><p><b>${esc(b.service_name)}</b><br>${esc(when)}${s.area ? "<br>" + esc(s.area) : ""}</p>
         <p>Need to change it? You can cancel free up to ${s.cancel_hours} hours before:<br><a href="${base}/b/${b.manage_token}">${base}/b/${b.manage_token}</a></p><p>See you soon,<br>${esc(s.stylist_name)}</p>`));
      await sendEmail(s.owner_email, `New booking: ${c.name || "Client"}, ${fmtDay(b.day)} ${fmtT(b.start_min)}`, wrap(
        `<h2 style="margin:0 0 8px">New booking</h2><p><b>${esc(c.name)}</b> (${esc(c.phone)})<br>${esc(b.service_name)}<br>${esc(when)}</p>${b.notes ? `<p>Note: ${esc(b.notes)}</p>` : ""}<p><a href="${base}/studio">Open your dashboard</a></p>`));
    } else {
      await sendEmail(s.owner_email, `Cancelled: ${c.name || "Client"}, ${fmtDay(b.day)} ${fmtT(b.start_min)}`, wrap(
        `<h2 style="margin:0 0 8px">A booking was cancelled</h2><p><b>${esc(c.name)}</b><br>${esc(b.service_name)}<br>${esc(when)}</p><p>The slot is back on your booking page. <a href="${base}/studio">Offer it to your waitlist</a>.</p>`));
    }
    return { ok: true };
  }
  if (body.type === "waitlist" || body.type === "wedding") {
    const { data: s } = await admin.from("stylists").select("id,business_name,owner_email").eq("slug", body.slug || "").maybeSingle();
    if (!s) return { skipped: "not found" };
    const table = body.type === "waitlist" ? "waitlist" : "wedding_requests";
    const since = new Date(Date.now() - 2 * 60_000).toISOString();
    const { data: rows } = await admin.from(table).select("*").eq("stylist_id", s.id).gte("created_at", since).order("created_at", { ascending: false }).limit(1);
    const r = rows?.[0]; if (!r) return { skipped: "nothing new" };
    const key = table + ":" + r.id; if (sentTokens.has(key)) return { skipped: "duplicate" }; sentTokens.add(key);
    const subject = body.type === "waitlist" ? `Waitlist: ${r.name}` : `Wedding request: ${r.name}, ${fmtDay(r.wedding_day)}`;
    await sendEmail(s.owner_email, subject, wrap(`<h2 style="margin:0 0 8px">${esc(subject)}</h2><p>${esc(r.phone)}</p><p><a href="${base}/studio">Open your dashboard</a></p>`));
    return { ok: true };
  }
  return { skipped: "unknown type" };
}

async function serveFile(res, file, cache) {
  const body = await readFile(file);
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": cache });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const origin = `${req.headers["x-forwarded-proto"] || "http"}://${req.headers["x-forwarded-host"] || req.headers.host}`;
    if (url.pathname === "/healthz") { res.writeHead(200); return res.end("ok"); }
    if (url.pathname === "/config.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(`window.__CONFIG__=${JSON.stringify({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY })};`);
    }
    if (url.pathname === "/api/notify" && req.method === "POST") {
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
      if (limited(ip)) { res.writeHead(429); return res.end(); }
      let raw = ""; for await (const ch of req) { raw += ch; if (raw.length > 4096) break; }
      let body = {}; try { body = JSON.parse(raw); } catch {}
      const out = await notify(body, origin).catch(e => { console.error(e); return { error: true }; });
      res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify(out));
    }
    // static files, then SPA fallback
    const safe = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    const file = path.join(DIST, safe);
    if (file.startsWith(DIST)) {
      const st = await stat(file).catch(() => null);
      if (st?.isFile()) return serveFile(res, file, safe.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "public, max-age=3600");
    }
    return serveFile(res, path.join(DIST, "index.html"), "no-cache");
  } catch (e) {
    console.error(e); res.writeHead(500); res.end("Server error");
  }
});
server.listen(PORT, () => console.log(`Lane AI Bookings on :${PORT}`));
