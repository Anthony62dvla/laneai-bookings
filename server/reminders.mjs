// Automatic appointment reminders. Every few minutes the server asks the database which bookings are due
// (claim_due_reminders in 002_reminders.sql decides, and marks them so nothing is sent twice), then sends
// WhatsApp if it's set up, otherwise a text, otherwise an email. Texts count toward the plan's monthly allowance.
import { channels, sendEmail, sendSms, sendWhatsApp } from "./messaging.mjs";
import { runFollowups } from "./followups.mjs";

const EVERY_MS = 5 * 60_000;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtT = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
const londonToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

// "tomorrow (Wed 3 Dec) at 10:00", "today at 14:30", "on Fri 6 Dec at 11:00"
export function whenText(day, startMin, today = londonToday()) {
  const [y, mo, d] = day.split("-").map(Number);
  const short = new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
  const diff = Math.round((Date.UTC(y, mo - 1, d) - Date.parse(today + "T00:00:00Z")) / 86_400_000);
  const rel = diff === 0 ? "today" : diff === 1 ? `tomorrow (${short})` : `on ${short}`;
  return `${rel} at ${fmtT(startMin)}`;
}

export function reminderText(r, base, today) {
  const first = (r.client_name || "").trim().split(/\s+/)[0] || "there";
  return `Hi ${first}, a reminder from ${r.business_name}: ${r.service_name} ${whenText(r.day, r.start_min, today)}${r.area ? ", " + r.area : ""}. `
    + `View or change your booking: ${base}/b/${r.manage_token}`;
}

function reminderEmail(r, base) {
  const first = (r.client_name || "").trim().split(/\s+/)[0] || "there";
  const link = `${base}/b/${r.manage_token}`;
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#221c18;max-width:520px">
    <h2 style="margin:0 0 8px">See you soon, ${esc(first)}</h2>
    <p>Just a reminder of your appointment with ${esc(r.business_name)}:</p>
    <p><b>${esc(r.service_name)}</b><br>${esc(whenText(r.day, r.start_min))}${r.area ? "<br>" + esc(r.area) : ""}</p>
    <p>Need to change it? <a href="${link}">View your booking</a>${r.stylist_phone ? ` or message ${esc(r.stylist_name)} on ${esc(r.stylist_phone)}` : ""}.</p>
    <p>${esc(r.stylist_name)}</p>
    <p style="color:#6e635a;font-size:12px;margin-top:24px">Sent by Lane AI Bookings</p></div>`;
}

async function deliver(r, base, used) {
  const hasText = (channels.whatsapp || channels.sms) && r.client_phone;
  const underLimit = used < r.text_limit;
  if (hasText && underLimit) {
    let res, channel;
    if (channels.whatsapp) {
      channel = "whatsapp";
      const first = (r.client_name || "").trim().split(/\s+/)[0] || "there";
      res = await sendWhatsApp(r.client_phone, { 1: first, 2: r.business_name, 3: r.service_name, 4: whenText(r.day, r.start_min), 5: `${base}/b/${r.manage_token}` });
      if (!res.ok && channels.sms) { channel = "sms"; res = await sendSms(r.client_phone, reminderText(r, base)); }
    } else {
      channel = "sms"; res = await sendSms(r.client_phone, reminderText(r, base));
    }
    if (res.ok) return { channel, status: "sent", detail: res.detail };
    if (r.client_email && channels.email && await sendEmail(r.client_email, `Reminder: ${r.service_name} with ${r.business_name}`, { html: reminderEmail(r, base), fromName: r.business_name }))
      return { channel: "email", status: "sent", detail: `text failed (${res.detail}), emailed instead` };
    return { channel, status: "failed", detail: res.detail };
  }
  if (r.client_email && channels.email) {
    const ok = await sendEmail(r.client_email, `Reminder: ${r.service_name} with ${r.business_name}`, { html: reminderEmail(r, base), fromName: r.business_name });
    return { channel: "email", status: ok ? "sent" : "failed", detail: hasText && !underLimit ? "monthly text allowance used, emailed instead" : "" };
  }
  if (hasText && !underLimit) return { channel: "none", status: "limit", detail: `monthly text allowance of ${r.text_limit} used` };
  return { channel: "none", status: "no_contact", detail: "no way to reach this client automatically" };
}

export async function runReminders(admin, base) {
  const { data: rows, error } = await admin.rpc("claim_due_reminders", { p_max: 50 });
  if (error) { console.error("reminders: claim failed", error.message); return 0; }
  const used = {};
  for (const r of rows || []) {
    used[r.stylist_id] ??= r.texts_used;
    let out;
    try { out = await deliver(r, base, used[r.stylist_id]); }
    catch (e) { out = { channel: "none", status: "failed", detail: String(e.message || e).slice(0, 300) }; }
    if (out.status === "sent" && (out.channel === "sms" || out.channel === "whatsapp")) used[r.stylist_id]++;
    const bookingChannel = out.status === "sent" ? out.channel : out.status === "failed" ? "failed" : "none";
    await admin.from("bookings").update({ reminder_channel: bookingChannel }).eq("id", r.booking_id);
    await admin.from("reminder_log").insert({ stylist_id: r.stylist_id, booking_id: r.booking_id, channel: out.channel, status: out.status, detail: out.detail || "" });
  }
  if (rows?.length) console.log(`reminders: handled ${rows.length}`);
  return rows?.length || 0;
}

export function startReminders(admin, base) {
  const on = Object.entries(channels).filter(([, v]) => v).map(([k]) => k);
  if (!admin) return console.log("reminders: off (no SUPABASE_SERVICE_ROLE_KEY)");
  if (!base) return console.log("reminders: off (set PUBLIC_URL so reminder links work)");
  if (!on.length) return console.log("reminders: off (no email, SMS or WhatsApp set up)");
  console.log(`reminders: on (${on.join(", ")})${channels.email ? ", with waitlist alerts, rebook reminders and review requests" : ""}`);
  let busy = false;
  const tick = async () => { if (busy) return; busy = true; try { await runReminders(admin, base); } catch (e) { console.error("reminders:", e); }
    try { await runFollowups(admin, base); } catch (e) { console.error("follow-ups:", e); } finally { busy = false; } };
  setTimeout(tick, 20_000);
  setInterval(tick, EVERY_MS);
}
