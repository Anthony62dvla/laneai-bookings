// Outgoing messages: email (SMTP, e.g. Hostinger, or Resend), SMS and WhatsApp (Twilio).
// Every channel is optional and switches on when its environment variables are set.
import nodemailer from "nodemailer";

const env = process.env;
const EMAIL_FROM = env.EMAIL_FROM || "Lane AI Bookings <bookings@example.com>";

const smtp = env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS
  ? nodemailer.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465), secure: Number(env.SMTP_PORT || 465) === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } })
  : null;

const twilioReady = Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN);

export const channels = {
  email: Boolean(smtp || env.RESEND_API_KEY),
  sms: twilioReady && Boolean(env.TWILIO_SMS_FROM || env.TWILIO_MESSAGING_SERVICE_SID),
  whatsapp: twilioReady && Boolean(env.TWILIO_WHATSAPP_FROM && env.TWILIO_WHATSAPP_CONTENT_SID)
};

// "Emvee <hello@laneai.co.uk>": the stylist's name in front of our own sending address (the address itself never changes,
// so emails still pass SPF/DKIM checks). Quotes and angle brackets are removed from the name.
export function fromFor(name) {
  const addr = (EMAIL_FROM.match(/<([^>]+)>/) || [, EMAIL_FROM])[1].trim();
  const clean = String(name || "").replace(/["<>\r\n\\]/g, "").trim().slice(0, 60);
  return clean ? `"${clean}" <${addr}>` : EMAIL_FROM;
}

// html can be a string, or { html, fromName, replyTo } to send in a stylist's name with replies going to them.
export async function sendEmail(to, subject, html) {
  if (!to) return false;
  const msg = typeof html === "string" ? { html } : html;
  const from = msg.fromName ? fromFor(msg.fromName) : EMAIL_FROM;
  const replyTo = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(msg.replyTo || "") ? msg.replyTo : undefined;
  try {
    if (smtp) { await smtp.sendMail({ from, to, subject, html: msg.html, replyTo }); return true; }
    if (env.RESEND_API_KEY) {
      const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, html: msg.html, ...(replyTo ? { reply_to: replyTo } : {}) }) });
      if (!r.ok) console.error("email failed", r.status, await r.text());
      return r.ok;
    }
  } catch (e) { console.error("email failed", e.message); }
  return false;
}

// UK numbers to international format: 07700 900123 -> +447700900123. Returns "" if it doesn't look like a mobile.
export function toE164(phone) {
  let d = String(phone || "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "44" + d.slice(1);
  return /^\d{8,15}$/.test(d) ? "+" + d : "";
}

async function twilio(params) {
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, detail: `${j.code || r.status}: ${j.message || "Twilio error"}`.slice(0, 300) };
  return { ok: true, detail: j.sid || "" };
}

export async function sendSms(phone, body) {
  const to = toE164(phone);
  if (!channels.sms || !to) return { ok: false, detail: to ? "SMS not set up" : "No valid mobile number" };
  const from = env.TWILIO_MESSAGING_SERVICE_SID ? { MessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID } : { From: env.TWILIO_SMS_FROM };
  return twilio({ To: to, Body: body, ...from });
}

// WhatsApp messages to clients must use a template approved by Meta (set up in Twilio as a "Content Template").
export async function sendWhatsApp(phone, variables) {
  const to = toE164(phone);
  if (!channels.whatsapp || !to) return { ok: false, detail: to ? "WhatsApp not set up" : "No valid mobile number" };
  const from = env.TWILIO_WHATSAPP_FROM.startsWith("whatsapp:") ? env.TWILIO_WHATSAPP_FROM : "whatsapp:" + env.TWILIO_WHATSAPP_FROM;
  return twilio({ To: "whatsapp:" + to, From: from, ContentSid: env.TWILIO_WHATSAPP_CONTENT_SID, ContentVariables: JSON.stringify(variables) });
}
