// Production server: serves the built app, runtime config, email notifications and Stripe deposits.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { channels, sendEmail } from "./messaging.mjs";
import { startReminders } from "./reminders.mjs";
import { makeStripe, verifyWebhook } from "./stripe.mjs";
import { makeSeo } from "./seo.mjs";
import { aiOn, aiWrite } from "./ai.mjs";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const PORT = Number(process.env.PORT || 3000);
const { SUPABASE_URL = "", SUPABASE_ANON_KEY = "", SUPABASE_SERVICE_ROLE_KEY = "", PUBLIC_URL = "",
  STRIPE_SECRET_KEY = "", STRIPE_WEBHOOK_SECRET = "" } = process.env;
const admin = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }) : null;
const stripe = makeStripe(STRIPE_SECRET_KEY);
const seo = makeSeo({ admin, DIST, publicUrl: PUBLIC_URL });
const gbp = n => "£" + (Number(n) % 1 ? Number(n).toFixed(2) : Number(n));

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain", ".webmanifest": "application/manifest+json" };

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

const wrap = body => `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#221c18;max-width:520px">${body}<p style="color:#6e635a;font-size:12px;margin-top:24px">Sent by Lane AI Bookings</p></div>`;

const BOOKING_SELECT = "*, clients(name,email,phone), stylists(*)";   // all columns, so pages work before and after each database update

// Client emails carry the stylist's own name, logo and colour, and replies go straight to the stylist.
const wrapFor = (s, body) => ({
  html: `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#221c18;max-width:520px">`
    + (s.logo_url && /^https?:\/\//.test(s.logo_url) ? `<img src="${esc(s.logo_url)}" alt="${esc(s.business_name)}" style="max-height:56px;max-width:200px;margin-bottom:12px">` : "")
    + body.replace(/<a href=/g, `<a style="color:${/^#[0-9a-f]{6}$/i.test(s.accent || "") ? s.accent : "#8c6446"}" href=`)
    + `<p style="color:#6e635a;font-size:12px;margin-top:24px">Booked through Lane AI. Reply to this email to reach ${esc(s.stylist_name || s.business_name)}.</p></div>`,
  fromName: s.business_name, replyTo: s.owner_email
});

// Same as deposit_reference() in the database, e.g. "EMVE 3F9A2C".
const depositRef = (business, token) => (String(business || "").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase() + " " + String(token).replace(/-/g, "").slice(0, 6).toUpperCase()).trim();
const fmtSort = sc => String(sc || "").replace(/(\d{2})(\d{2})(\d{2})/, "$1-$2-$3");

async function bookingEmails(b, base, { owner = true } = {}) {
  const key = "booking:" + b.manage_token;
  if (sentTokens.has(key)) return;
  sentTokens.add(key); if (sentTokens.size > 10000) sentTokens.clear();
  const s = b.stylists, c = b.clients || {}, when = `${fmtDay(b.day)} at ${fmtT(b.start_min)}`;
  const addr = b.at_client ? [b.address, b.postcode].filter(Boolean).join(", ") : "";
  const place = addr ? `<br>${esc(s.stylist_name)} comes to you: ${esc(addr)}` : s.area ? "<br>" + esc(s.area) : "";
  const mapsUrl = "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + encodeURIComponent(addr);
  const dep = b.deposit_paid ? `<p>Deposit paid: <b>${gbp(b.deposit)}</b>. The rest is paid on the day.</p>` : "";
  const refundLine = b.deposit_paid ? " and your deposit is refunded" : "";
  if (c.email) await sendEmail(c.email, `You're booked in with ${s.business_name}`, wrapFor(s,
    `<h2 style="margin:0 0 8px">You're booked in, ${esc((c.name || "").split(" ")[0])}</h2><p><b>${esc(b.service_name)}</b><br>${esc(when)}${place}</p>${dep}
     <p>Need to change it? You can cancel free up to ${s.cancel_hours} hours before${refundLine}:<br><a href="${base}/b/${b.manage_token}">${base}/b/${b.manage_token}</a></p><p>See you soon,<br>${esc(s.stylist_name)}</p>`));
  if (owner) await sendEmail(s.owner_email, `New booking: ${c.name || "Client"}, ${fmtDay(b.day)} ${fmtT(b.start_min)}`, wrap(
    `<h2 style="margin:0 0 8px">New booking</h2><p><b>${esc(c.name)}</b> (${esc(c.phone)})<br>${esc(b.service_name)}<br>${esc(when)}</p>${addr ? `<p>At the client's address: <b>${esc(addr)}</b><br><a href="${mapsUrl}">Directions in Google Maps</a></p>` : ""}${b.deposit_paid ? `<p>Deposit of ${gbp(b.deposit)} paid${b.deposit_method === "manual" ? "" : " to your Stripe account"}.</p>` : ""}${b.notes ? `<p>Note: ${esc(b.notes)}</p>` : ""}<p><a href="${base}/studio">Open your dashboard</a></p>`));
}

// Bank-transfer deposit: tell the client how to pay, and the stylist what to look out for.
async function manualDepositEmails(b, base) {
  const key = "pending:" + b.manage_token;
  if (sentTokens.has(key)) return;
  sentTokens.add(key);
  const s = b.stylists, c = b.clients || {}, when = `${fmtDay(b.day)} at ${fmtT(b.start_min)}`;
  const ref = depositRef(s.business_name, b.manage_token);
  const by = new Date(b.hold_until).toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
  const { data: p } = await admin.from("stylist_payment_details").select("*").eq("stylist_id", b.stylist_id).maybeSingle();
  const bank = p?.sort_code && p?.account_number ? `<p>Bank transfer to:<br><b>${esc(p.account_name)}</b><br>Sort code <b>${fmtSort(p.sort_code)}</b><br>Account <b>${esc(p.account_number)}</b><br>Reference <b>${esc(ref)}</b></p>` : "";
  const link = p?.pay_link ? `<p>${bank ? "Or pay" : "Pay"} here: <a href="${esc(p.pay_link)}">${esc(p.pay_link)}</a> (add the reference <b>${esc(ref)}</b>)</p>` : "";
  if (c.email) await sendEmail(c.email, `Pay your ${gbp(b.deposit)} deposit to confirm your booking with ${s.business_name}`, wrapFor(s,
    `<h2 style="margin:0 0 8px">Nearly booked, ${esc((c.name || "").split(" ")[0])}</h2><p><b>${esc(b.service_name)}</b><br>${esc(when)}</p>
     <p>${esc(s.stylist_name)} is holding this time for you until <b>${esc(by)}</b>. Please pay the <b>${gbp(b.deposit)}</b> deposit to confirm it.</p>${bank}${link}
     <p>You'll get a confirmation once ${esc(s.stylist_name)} has received it. Your booking: <a href="${base}/b/${b.manage_token}">${base}/b/${b.manage_token}</a></p>`));
  await sendEmail(s.owner_email, `New booking, deposit due: ${c.name || "Client"}, ${fmtDay(b.day)} ${fmtT(b.start_min)}`, wrap(
    `<h2 style="margin:0 0 8px">New booking, waiting for the deposit</h2><p><b>${esc(c.name)}</b> (${esc(c.phone)})<br>${esc(b.service_name)}<br>${esc(when)}${b.at_client ? "<br>At the client's address: " + esc([b.address, b.postcode].filter(Boolean).join(", ")) : ""}</p>
     <p>Look out for <b>${gbp(b.deposit)}</b> with the reference <b>${esc(ref)}</b>. When it arrives, open the booking and tap <b>Deposit received</b>. If it hasn't arrived by ${esc(by)}, the time goes back on your page.</p>${b.notes ? `<p>Note: ${esc(b.notes)}</p>` : ""}<p><a href="${base}/studio">Open your dashboard</a></p>`));
}

// Refund a paid deposit on the stylist's own Stripe account. Safe to call twice.
async function refundDeposit(b) {
  if (!stripe || b.deposit_method === "manual" || !b.deposit_paid || b.deposit_refunded || !b.stripe_payment_intent || !b.stylists?.stripe_account_id) return false;
  await stripe("POST", "/v1/refunds", { payment_intent: b.stripe_payment_intent, metadata: { booking_id: b.id } },
    { account: b.stylists.stripe_account_id, idempotencyKey: "refund-" + b.id });
  await admin.from("bookings").update({ deposit_refunded: true }).eq("id", b.id);
  return true;
}

async function notify(body, origin) {
  if (!admin) return { skipped: "no service key" };
  const base = PUBLIC_URL || origin;
  if (body.type === "booking" || body.type === "cancel" || body.type === "deposit_received") {
    const key = body.type + ":" + body.token;
    if (!body.token || sentTokens.has(key)) return { skipped: "duplicate" };
    const { data: b } = await admin.from("bookings").select(BOOKING_SELECT).eq("manage_token", body.token).maybeSingle();
    if (!b) return { skipped: "not found" };
    if (body.type === "deposit_received") {
      if (b.deposit_method !== "manual" || !b.deposit_paid || b.status !== "booked") return { skipped: "not received" };
      await bookingEmails(b, base, { owner: false });
      return { ok: true };
    }
    if (body.type === "booking") {
      if (Date.now() - new Date(b.created_at).getTime() > 15 * 60_000) return { skipped: "old" };
      if (b.status === "pending" && b.deposit_method === "manual") { await manualDepositEmails(b, base); return { ok: true }; }
      if (b.status !== "booked") return { skipped: "not booked" };   // card deposit bookings email once Stripe confirms payment
      await bookingEmails(b, base);
      return { ok: true };
    }
    if (b.status !== "cancelled") return { skipped: "not cancelled" };
    sentTokens.add(key); if (sentTokens.size > 10000) sentTokens.clear();
    // The client could only cancel inside the free-cancellation window (checked in the database), so the deposit goes back.
    const refunded = await refundDeposit(b).catch(e => { console.error("refund failed", b.id, e.message); return false; });
    const s = b.stylists, c = b.clients || {}, when = `${fmtDay(b.day)} at ${fmtT(b.start_min)}`;
    await sendEmail(s.owner_email, `Cancelled: ${c.name || "Client"}, ${fmtDay(b.day)} ${fmtT(b.start_min)}`, wrap(
      `<h2 style="margin:0 0 8px">A booking was cancelled</h2><p><b>${esc(c.name)}</b><br>${esc(b.service_name)}<br>${esc(when)}</p>${refunded ? `<p>Their ${gbp(b.deposit)} deposit was refunded automatically.</p>` : b.deposit_method === "manual" && b.deposit_paid && !b.deposit_refunded ? `<p>They cancelled inside your free-cancellation window, so please send their <b>${gbp(b.deposit)}</b> deposit back, then tap <b>Deposit refunded</b> on the booking in your dashboard.</p>` : ""}<p>The slot is back on your booking page.${s.gap_alerts_on ? " Anyone on your waitlist it suits will be emailed in the next few minutes, and the first to book gets it." : ""} <a href="${base}/studio">Open your dashboard</a>.</p>`));
    return { ok: true, refunded };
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


// ---------------- Deposits (Stripe Connect, direct charges on the stylist's own account) ----------------
const HOLD_MAX_MS = 2 * 60 * 60_000;   // a slot can be held unpaid for at most 2 hours in total

async function depositCheckout(body, base) {
  if (!admin || !stripe) return { error: "Card deposits are not switched on yet." };
  const { data: b } = await admin.from("bookings").select(BOOKING_SELECT).eq("manage_token", body.token || "").maybeSingle();
  if (!b) return { error: "Booking not found." };
  if (b.status === "booked") return { status: "booked" };
  if (b.status !== "pending" || !b.hold_until || new Date(b.hold_until) <= new Date()) return { status: "expired" };
  const acct = b.stylists.stripe_account_id;
  if (!acct) return { error: "This stylist can't take card payments right now. Please message them." };

  // Reuse an open checkout page if it still has a few minutes left.
  let old = null;
  if (b.stripe_session_id) {
    old = await stripe("GET", `/v1/checkout/sessions/${b.stripe_session_id}`, null, { account: acct }).catch(() => null);
    if (old?.status === "complete") return { status: "paying" };
    if (old?.status === "open" && old.expires_at * 1000 - Date.now() > 5 * 60_000) return { url: old.url };
  }
  if (Date.now() - new Date(b.created_at).getTime() > HOLD_MAX_MS) return { status: "expired" };

  const expiresAt = Math.floor(Date.now() / 1000) + 31 * 60;   // Stripe minimum is 30 minutes
  const c = b.clients || {}, s = b.stylists, when = `${fmtDay(b.day)} at ${fmtT(b.start_min)}`;
  const session = await stripe("POST", "/v1/checkout/sessions", {
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: "gbp", unit_amount: Math.round(Number(b.deposit) * 100),
      product_data: { name: `Deposit: ${b.service_name}`, description: `${s.business_name}, ${when}` } } }],
    customer_email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email || "") ? c.email : undefined,
    client_reference_id: b.id,
    metadata: { booking_id: b.id },
    payment_intent_data: { description: `Deposit: ${b.service_name}, ${when}`, metadata: { booking_id: b.id } },
    expires_at: expiresAt,
    success_url: `${base}/b/${b.manage_token}?paid=1`,
    cancel_url: `${base}/b/${b.manage_token}`
  }, { account: acct });
  await admin.from("bookings").update({ stripe_session_id: session.id, hold_until: new Date((expiresAt + 5 * 60) * 1000).toISOString() })
    .eq("id", b.id).eq("status", "pending");
  // Close the old page only after the booking points at the new one, so its "expired" event doesn't release the slot.
  if (old?.status === "open") await stripe("POST", `/v1/checkout/sessions/${old.id}/expire`, {}, { account: acct }).catch(() => {});
  return { url: session.url };
}

async function markPaid(session, account, base) {
  const id = session.metadata?.booking_id || session.client_reference_id;
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  const { data: b } = await admin.from("bookings").select(BOOKING_SELECT).eq("id", id || "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!b || b.stylists.stripe_account_id !== account) return "unknown booking";
  const refund = () => stripe("POST", "/v1/refunds", { payment_intent: pi }, { account, idempotencyKey: "refund-pi-" + pi });
  if (b.deposit_paid) {
    if (b.stripe_payment_intent !== pi) { await refund(); return "duplicate payment refunded"; }
    return "already paid";
  }
  if (b.status !== "pending" && b.status !== "expired") { await refund(); return "booking no longer open, refunded"; }
  // If the hold ran out and someone else took the time, give the money back.
  const { data: others } = await admin.from("bookings").select("id,status,hold_until,start_min,end_min")
    .eq("stylist_id", b.stylist_id).eq("day", b.day).neq("id", b.id).lt("start_min", b.end_min).gt("end_min", b.start_min);
  const clash = (others || []).some(o => ["booked", "done", "noshow"].includes(o.status) || (o.status === "pending" && new Date(o.hold_until) > new Date()));
  if (clash) {
    await refund();
    await admin.from("bookings").update({ status: "expired", deposit_paid: true, deposit_refunded: true, stripe_payment_intent: pi }).eq("id", b.id);
    return "slot gone, refunded";
  }
  const { data: done } = await admin.from("bookings").update({ status: "booked", deposit_paid: true, deposit_paid_at: new Date().toISOString(),
    stripe_payment_intent: pi, stripe_session_id: session.id, hold_until: null, seen: false }).eq("id", b.id).eq("deposit_paid", false).select(BOOKING_SELECT).maybeSingle();
  if (done) await bookingEmails(done, base).catch(e => console.error("email failed", e));
  return "paid";
}

async function stripeWebhook(event, base) {
  if (!admin) return "no service key";
  const obj = event.data?.object || {};
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    if (obj.payment_status !== "paid") return "not paid yet";
    return markPaid(obj, event.account, base);
  }
  if (event.type === "checkout.session.expired") {
    await admin.from("bookings").update({ status: "expired" }).eq("stripe_session_id", obj.id).eq("status", "pending");
    return "expired";
  }
  if (event.type === "account.updated") {
    await admin.from("stylists").update({ stripe_ready: !!obj.charges_enabled }).eq("stripe_account_id", obj.id);
    return "account updated";
  }
  return "ignored";
}

// The logged-in stylist (or an admin looking at ?s=slug) from the Supabase access token.
async function stylistFor(req, body) {
  const jwt = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data: u } = await admin.auth.getUser(jwt);
  const user = u?.user; if (!user) return null;
  const cols = "id,slug,business_name,stylist_name,phone,owner_email,stripe_account_id,stripe_ready";
  if (body.slug) {
    const { data: isAdm } = await admin.from("app_admins").select("email").ilike("email", user.email || "").maybeSingle();
    if (isAdm) { const { data } = await admin.from("stylists").select(cols).eq("slug", body.slug).maybeSingle(); return data; }
  }
  const { data } = await admin.from("stylists").select(cols).eq("owner", user.id).limit(1).maybeSingle();
  return data;
}

const ukPhone = p => { const d = String(p || "").replace(/[^\d+]/g, ""); return /^07\d{9}$/.test(d) ? "+44" + d.slice(1) : /^\+447\d{9}$/.test(d) ? d : undefined; };

// Creates (once) the stylist's own Standard Stripe account with everything we already know filled in, so Stripe's form only
// asks for what it must: date of birth, home address, bank details, a text code and a password. Stripe charges its card fee
// to her and handles disputes with her directly, so Lane AI pays nothing and carries no risk.
async function stripeConnect(st, body, base) {
  let acct = st.stripe_account_id;
  if (!acct) {
    const first = String(st.stylist_name || "").trim().split(/\s+/)[0] || undefined;
    const basic = { type: "standard", country: "GB", email: st.owner_email, business_type: "individual",
      business_profile: { name: st.business_name, url: `${base}/${st.slug}`, mcc: "7230", product_description: "Hair appointments booked online",
        support_email: st.owner_email, support_phone: ukPhone(st.phone) },
      metadata: { stylist_id: st.id, slug: st.slug } };
    const full = { ...basic, individual: { first_name: first, email: st.owner_email, phone: ukPhone(st.phone) } };
    // If Stripe won't take some of the prefilled details, fall back to the basics rather than failing.
    const a = await stripe("POST", "/v1/accounts", full, { idempotencyKey: "acct-std-" + st.id })
      .catch(e => { console.warn("prefill refused, using basics:", e.message); return stripe("POST", "/v1/accounts", basic, { idempotencyKey: "acct-std-basic-" + st.id }); });
    acct = a.id;
    await admin.from("stylists").update({ stripe_account_id: acct, stripe_ready: !!a.charges_enabled }).eq("id", st.id);
  }
  const q = body.slug ? `&s=${encodeURIComponent(body.slug)}` : "";
  const link = await stripe("POST", "/v1/account_links", { account: acct, type: "account_onboarding", collection_options: { fields: "currently_due" },
    refresh_url: `${base}/studio?stripe=refresh${q}`, return_url: `${base}/studio?stripe=done${q}` });
  return { url: link.url };
}

async function stripeStatus(st) {
  if (!st.stripe_account_id) return { connected: false, ready: false };
  const a = await stripe("GET", `/v1/accounts/${st.stripe_account_id}`);
  const ready = !!a.charges_enabled;
  if (ready !== st.stripe_ready) await admin.from("stylists").update({ stripe_ready: ready }).eq("id", st.id);
  return { connected: true, ready, submitted: !!a.details_submitted };
}

// --- "Install as an app" manifest: one per page, so a client's home-screen icon opens the stylist's page
// and a stylist's opens their dashboard. Stylist lookups are cached for 10 minutes.
const STUDIO_PATHS = new Set(["", "studio", "login", "admin", "signup"]);
const LEGACY_SITES = { emvee: "meggi" };   // only used until 005_self_serve.sql has run
const appCache = new Map();
const iconSet = base => [
  { src: `${base}-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
  { src: `${base}-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
  { src: `${base}-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" }
];
const studioManifest = () => ({ id: "/studio", name: "Lane AI Studio", short_name: "Lane AI", description: "Your bookings, clients and calendar.",
  start_url: "/studio", scope: "/", display: "standalone", background_color: "#f7f4f1", theme_color: "#8c6446", icons: iconSet("/icons/studio") });
async function appManifest(pagePath) {
  const seg = String(pagePath || "").split("/")[1]?.toLowerCase() || "";
  if (STUDIO_PATHS.has(seg) || !/^[a-z0-9-]{1,60}$/.test(seg) || !admin) return studioManifest();
  const hit = appCache.get(seg); if (hit && Date.now() - hit.at < 600_000) return hit.m;
  // The page may be a booking link, a salon page link (e.g. /emvee) or an old link that has moved.
  const { data: found, error } = await admin.rpc("resolve_link", { p: seg });
  const slug = found?.[0]?.slug || (error ? LEGACY_SITES[seg] || seg : null);
  const { data: st } = slug ? await admin.from("stylists").select("*").eq("slug", slug).eq("active", true).maybeSingle() : { data: null };
  let m = studioManifest();
  if (st) {
    // Square icons made from the stylist's logo when they upload it (My page), e.g. <icon_url>-192.png and -512.png.
    // Older pages can keep icons in public/stylists/<dir>/ next to their logo.
    let icon = st.icon_url || "";
    if (!icon && /^\/stylists\/[a-z0-9-]+\//.test(st.logo_url || "")) icon = st.logo_url.slice(0, st.logo_url.lastIndexOf("/")) + "/icon";
    if (icon.startsWith("/") && !(await stat(path.join(DIST, icon + "-512.png")).then(() => true, () => false))) icon = "";
    const theme = /^#[0-9a-f]{6}$/i.test(st.accent || "") ? st.accent : "#8c6446";
    m = { id: "/" + seg, name: st.business_name, short_name: st.business_name.slice(0, 12), description: `Book with ${st.stylist_name || st.business_name}.`,
      start_url: "/" + seg, scope: "/", display: "standalone", background_color: "#f7f4f1", theme_color: theme, icons: iconSet(icon || "/icons/studio") };
  }
  if (appCache.size > 500) appCache.clear();
  appCache.set(seg, { at: Date.now(), m });
  return m;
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
    if (url.pathname === "/manifest.webmanifest") {
      const m = await appManifest(url.searchParams.get("page")).catch(e => { console.error("manifest", e.message); return studioManifest(); });
      res.writeHead(200, { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" });
      return res.end(JSON.stringify(m));
    }
    if (url.pathname === "/robots.txt") { res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" }); return res.end(seo.robots(origin)); }
    if (url.pathname === "/sitemap.xml" || url.pathname === "/llms.txt") {
      const out = await (url.pathname === "/llms.txt" ? seo.llms(origin) : seo.sitemap(origin));
      res.writeHead(200, { "Content-Type": url.pathname === "/llms.txt" ? "text/plain; charset=utf-8" : "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" });
      return res.end(out);
    }
    if (url.pathname === "/sw.js") return serveFile(res, path.join(DIST, "sw.js"), "no-cache");
    if (url.pathname === "/api/reminders/status") {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ ...channels, running: Boolean(admin && PUBLIC_URL && Object.values(channels).some(Boolean)) }));
    }
    if (url.pathname === "/api/ai/status") {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ on: Boolean(admin && aiOn()) }));
    }
    if (url.pathname === "/api/ai/write" && req.method === "POST") {
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
      if (limited(ip)) { res.writeHead(429); return res.end(); }
      let raw = ""; for await (const ch of req) { raw += ch; if (raw.length > 32_000) break; }
      let body = {}; try { body = JSON.parse(raw); } catch {}
      const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
      if (!admin || !aiOn()) return send(200, { error: "AI writing isn't switched on yet.", off: true });
      const st = await stylistFor(req, body).catch(() => null);
      if (!st) return send(401, { error: "Please log in again." });
      const out = await aiWrite(admin, st, body).catch(e => { console.error("ai", e); return { error: "AI writing is busy right now. Please try again in a minute." }; });
      return send(200, out);
    }
    if (url.pathname === "/api/stripe/webhook" && req.method === "POST") {
      let raw = ""; for await (const ch of req) { raw += ch; if (raw.length > 1_000_000) break; }
      const event = verifyWebhook(raw, String(req.headers["stripe-signature"] || ""), STRIPE_WEBHOOK_SECRET);
      if (!event) { res.writeHead(400); return res.end("bad signature"); }
      try {
        const out = await stripeWebhook(event, PUBLIC_URL || origin);
        console.log("stripe", event.type, event.id, out);
        res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ received: true }));
      } catch (e) { console.error("stripe webhook", event.type, e); res.writeHead(500); return res.end(); }   // Stripe retries
    }
    if (url.pathname.startsWith("/api/") && req.method === "POST" && ["/api/deposit/checkout", "/api/deposit/refund", "/api/stripe/connect", "/api/stripe/status"].includes(url.pathname)) {
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
      if (limited(ip)) { res.writeHead(429); return res.end(); }
      let raw = ""; for await (const ch of req) { raw += ch; if (raw.length > 4096) break; }
      let body = {}; try { body = JSON.parse(raw); } catch {}
      const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
      try {
        if (!admin || !stripe) return send(200, { error: "Card deposits are not switched on yet.", off: true });
        if (url.pathname === "/api/deposit/checkout") return send(200, await depositCheckout(body, PUBLIC_URL || origin));
        const st = await stylistFor(req, body);
        if (!st) return send(401, { error: "Please log in again." });
        if (url.pathname === "/api/stripe/connect") return send(200, await stripeConnect(st, body, PUBLIC_URL || origin));
        if (url.pathname === "/api/deposit/refund") {
          const { data: b } = await admin.from("bookings").select(BOOKING_SELECT).eq("id", body.booking_id || "00000000-0000-0000-0000-000000000000").eq("stylist_id", st.id).maybeSingle();
          if (!b) return send(404, { error: "Booking not found." });
          if (b.deposit_refunded) return send(200, { ok: true });
          return send(200, (await refundDeposit(b)) ? { ok: true } : { error: "There's no card deposit to refund on this booking." });
        }
        return send(200, await stripeStatus(st));
      } catch (e) {
        console.error(url.pathname, e.message, e.stripe || "");
        return send(200, { error: "Payments are having a problem right now. Please try again in a minute." });
      }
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
    // The app page, with this page's own title, description, link preview and search details filled in.
    const html = await seo.page(url.pathname, origin).catch(e => { console.error("seo", e.message); return null; });
    if (html == null) return serveFile(res, path.join(DIST, "index.html"), "no-cache");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return res.end(html);
  } catch (e) {
    console.error(e); res.writeHead(500); res.end("Server error");
  }
});
server.listen(PORT, () => { console.log(`Lane AI Bookings on :${PORT}`); startReminders(admin, PUBLIC_URL.replace(/\/+$/, "")); });
