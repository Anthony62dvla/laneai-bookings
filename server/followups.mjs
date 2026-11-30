// Follow-up emails, sent from the same 5-minute loop as reminders (009_followups.sql decides who is due and marks
// them so nothing goes twice):
//  - Gap alerts: a booking was cancelled, so clients on the waitlist get a link straight to that time. First to book gets it.
//  - Rebook reminders: "It's been 6 weeks since your cut", with a one-tap link to book the same service again.
//  - Review requests: a couple of hours after a visit, a link to leave a star rating.
// Emails go out in the stylist's name, with replies going to the stylist. Email only, so they cost nothing.
import { channels, sendEmail } from "./messaging.mjs";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtT = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
const fmtDay = k => { const [y, mo, d] = String(k).slice(0, 10).split("-").map(Number); return new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }); };
const first = n => String(n || "").trim().split(/\s+/)[0] || "there";
const colour = r => /^#[0-9a-f]{6}$/i.test(r.accent || "") ? r.accent : "#8c6446";

// A big tappable button in the stylist's colour.
const button = (r, href, label) => `<p style="margin:20px 0"><a href="${esc(href)}" style="display:inline-block;background:${colour(r)};color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px">${esc(label)}</a></p>`;

function branded(r, body, footer) {
  return {
    html: `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#221c18;max-width:520px">`
      + (r.logo_url && /^https?:\/\//.test(r.logo_url) ? `<img src="${esc(r.logo_url)}" alt="${esc(r.business_name)}" style="max-height:56px;max-width:200px;margin-bottom:12px">` : "")
      + body
      + `<p style="color:#6e635a;font-size:12px;margin-top:24px">${footer}<br>Sent by Lane AI Bookings for ${esc(r.business_name)}. Reply to this email to reach ${esc(r.stylist_name || r.business_name)}.</p></div>`,
    fromName: r.business_name, replyTo: r.owner_email
  };
}

export function gapEmail(r, base) {
  const when = `${fmtDay(r.day)} at ${fmtT(r.start_min)}`;
  const q = new URLSearchParams({ day: String(r.day).slice(0, 10), t: String(r.start_min) });
  if (r.service_id) q.set("svc", r.service_id);
  const link = `${base}/${r.slug}?${q}`;
  return {
    subject: `A spot just opened with ${r.business_name}: ${when}`,
    ...branded(r,
      `<h2 style="margin:0 0 8px">A spot just opened, ${esc(first(r.waitlist_name))}</h2>
       <p>You're on ${esc(r.stylist_name || r.business_name)}'s waitlist, and this time has just become free:</p>
       <p><b>${esc(when)}</b>${r.service_name ? `<br>${esc(r.service_name)}` : ""}</p>
       <p>It goes to whoever books first, so if you'd like it, tap below now.</p>${button(r, link, "Book this time")}`,
      `<a href="${esc(`${base}/b/stop/waitlist/${r.waitlist_token}`)}" style="color:#6e635a">Take me off the waitlist</a>`)
  };
}

export function rebookEmail(r, base) {
  const link = `${base}/${r.slug}?svc=${encodeURIComponent(r.service_id)}`;
  return {
    subject: `Time for your next ${r.service_name}?`,
    ...branded(r,
      `<h2 style="margin:0 0 8px">Hi ${esc(first(r.client_name))}, it's been ${r.weeks} weeks</h2>
       <p>Your last <b>${esc(r.service_name)}</b> with ${esc(r.stylist_name || r.business_name)} was on ${esc(fmtDay(r.visit_day))}. Now's a good time to book your next one, so it stays looking its best.</p>
       ${button(r, link, "Book again")}<p style="color:#6e635a">You'll see live availability and can book in under a minute.</p>`,
      `<a href="${esc(`${base}/b/stop/rebook/${r.client_token}`)}" style="color:#6e635a">Stop rebook and review emails</a>`)
  };
}

export function reviewEmail(r, base) {
  const link = `${base}/b/${r.manage_token}/review`;
  const stars = [5, 4, 3, 2, 1].map(n => `<a href="${esc(link + "?stars=" + n)}" style="color:${colour(r)};text-decoration:none;font-size:22px;margin-right:6px" aria-label="${n} stars">${"★".repeat(n)}</a>`).join("<br>");
  return {
    subject: `How was your ${r.service_name} with ${r.business_name}?`,
    ...branded(r,
      `<h2 style="margin:0 0 8px">How did we do, ${esc(first(r.client_name))}?</h2>
       <p>Thank you for booking your <b>${esc(r.service_name)}</b>. ${esc(r.stylist_name || r.business_name)} would love to know how it went. Tap a rating:</p>
       <p style="line-height:1.6">${stars}</p>
       <p style="color:#6e635a">It takes 30 seconds. Your first name and last initial are shown with your review.</p>`,
      `You're getting this because you had an appointment with ${esc(r.business_name)}. <a href="${esc(`${base}/b/stop/rebook/${r.client_token}`)}" style="color:#6e635a">Stop review and rebook emails</a>`)
  };
}

async function run(admin, fn, label, build, base) {
  const { data: rows, error } = await admin.rpc(fn, { p_max: 50 });
  if (error) { if (!/does not exist|schema cache/i.test(error.message)) console.error(`${label}: claim failed`, error.message); return 0; }
  for (const r of rows || []) {
    const to = r.waitlist_email || r.client_email;
    const m = build(r, base);
    const ok = await sendEmail(to, m.subject, m).catch(() => false);
    if (!ok) console.error(`${label}: email failed for ${r.booking_id || r.gap_id}`);
  }
  if (rows?.length) console.log(`${label}: sent ${rows.length}`);
  return rows?.length || 0;
}

// Called from the reminders loop. Quietly does nothing until 009_followups.sql has run.
export async function runFollowups(admin, base) {
  if (!channels.email) return;
  await run(admin, "claim_gap_alerts", "gap alerts", gapEmail, base);
  await run(admin, "claim_rebook_reminders", "rebook", rebookEmail, base);
  await run(admin, "claim_review_requests", "reviews", reviewEmail, base);
}
