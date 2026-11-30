import { useEffect, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { api } from "../lib/api";
import { dur, fmtDay, fmtT, money, todayKey } from "../lib/time";
import { Spinner, copyText } from "../components/ui";

const fmtSort = sc => String(sc || "").replace(/(\d{2})(\d{2})(\d{2})/, "$1-$2-$3");
const holdText = ts => {
  const d = new Date(ts), opts = { timeZone: "Europe/London" };
  const sameDay = d.toLocaleDateString("en-GB", opts) === new Date().toLocaleDateString("en-GB", opts);
  return (sameDay ? "" : d.toLocaleDateString("en-GB", { ...opts, weekday: "long" }) + " ") + d.toLocaleTimeString("en-GB", { ...opts, hour: "2-digit", minute: "2-digit" });
};
const clock = ts => new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

export default function Manage() {
  const { token } = useParams();
  const [params] = useSearchParams();
  const justPaid = params.get("paid") === "1";
  const [b, setB] = useState(undefined);
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [paying, setPaying] = useState(false);
  const [waited, setWaited] = useState(0);
  const load = async () => { const { data } = await supabase.rpc("get_booking", { p_token: token }); setB(data?.[0] || null); return data?.[0]; };
  useEffect(() => { load(); }, [token]);
  // Back from Stripe: the payment confirmation can take a few seconds to reach us.
  useEffect(() => {
    if (!justPaid || !b || b.status !== "pending" || waited >= 15) return;
    const t = setTimeout(() => { setWaited(w => w + 1); load(); }, 2000);
    return () => clearTimeout(t);
  }, [justPaid, b, waited]);
  if (b === undefined) return <Spinner />;
  if (!b) return <div className="center"><div className="card"><h2>Booking not found</h2><p className="muted">Check the link in your confirmation.</p></div></div>;
  async function cancel() {
    setErr("");
    const { error } = await supabase.rpc("cancel_booking", { p_token: token });
    if (error) return setErr(errText(error));
    await api("/api/notify", { type: "cancel", token });   // also refunds a paid deposit
    setConfirm(false); load();
  }
  async function pay() {
    setErr(""); setPaying(true);
    const r = await api("/api/deposit/checkout", { token });
    if (r.url) { window.location.href = r.url; return; }
    setPaying(false);
    if (r.error) setErr(r.error); else load();
  }
  const past = b.day < todayKey();
  const dep = Number(b.deposit);
  const bank = b.deposit_method === "manual";
  const confirming = b.status === "pending" && justPaid && !bank;
  const title = { cancelled: "Booking cancelled", expired: "This time was released", pending: confirming ? "Confirming your payment…" : bank ? `Pay your ${money(Number(b.deposit))} deposit to confirm` : "Pay your deposit to confirm" }[b.status]
    || `Your booking${b.client_name ? ", " + b.client_name.split(" ")[0] : ""}`;
  return (
    <div className="phone wrap" style={{ paddingTop: 24 }}>
      <div className="card">
        <p className="muted">{b.business_name}</p>
        <h2>{title}</h2>
        <div className="rows">
          <div className="row"><span><b>{b.service_name}</b></span><span>{money(b.price)}</span></div>
          <div className="row muted"><span>{fmtDay(b.day, { weekday: "long", day: "numeric", month: "long" })}</span><span className="mono">{fmtT(b.start_min)}–{fmtT(b.end_min)}</span></div>
          <div className="row muted"><span>{dur(b.end_min - b.start_min)}</span><span>{b.at_client ? "" : b.area}</span></div>
          {b.at_client && <div className="row muted"><span>{b.stylist_name} comes to you</span><span>{[b.address, b.postcode].filter(Boolean).join(", ")}</span></div>}
          {b.deposit_paid && <>
            <div className="row"><span>Deposit {b.deposit_refunded ? "refunded" : "paid"}</span><span>{money(dep)}</span></div>
            {!b.deposit_refunded && b.status === "booked" && <div className="row muted"><span>Rest on the day</span><span>{b.price > dep ? money(b.price - dep) : "£0"}</span></div>}
          </>}
        </div>

        {b.status === "pending" && bank && <div className="rows">
          <p>{b.stylist_name} is holding this time for you until <b>{holdText(b.hold_until)}</b>. Please pay the deposit, and you'll get a confirmation once {b.stylist_name} has received it.</p>
          {b.pay_sort_code && b.pay_account_number && <div className="card" style={{ gap: 6 }}>
            <b>Bank transfer</b>
            {[["Name", b.pay_account_name], ["Sort code", fmtSort(b.pay_sort_code)], ["Account number", b.pay_account_number], ["Reference", b.pay_reference], ["Amount", money(dep)]].map(([k, v]) =>
              <div key={k} className="row"><span className="muted">{k}</span><span><b className="mono">{v}</b>{k !== "Amount" && <> <button className="linkbtn" onClick={() => copyText(v)} aria-label={"Copy " + k}>Copy</button></>}</span></div>)}
          </div>}
          {b.pay_link && <div className="btnrow"><a className="btn primary" href={b.pay_link} target="_blank" rel="noreferrer">{b.pay_sort_code ? "Or pay" : "Pay"} {money(dep)} online</a></div>}
          {b.pay_link && <p className="note">Add the reference <b className="mono">{b.pay_reference}</b> so {b.stylist_name} knows it's you.</p>}
          <div className="btnrow"><button className="btn" onClick={cancel}>I don't want this time</button></div>
          <p className="note">Save this page. If {b.stylist_name} doesn't receive the deposit in time, the slot goes back on the booking page. Cancel up to {b.cancel_hours} hours before and it's refunded.</p>
        </div>}

        {b.status === "pending" && !bank && (confirming && waited < 15
          ? <p className="note" role="status">Thanks! Stripe is confirming your payment. This usually takes a few seconds.</p>
          : <div className="rows">
              <p>{confirming ? "We haven't had confirmation from Stripe yet. If you paid, you'll get an email shortly and this page will update. " : ""}
                {b.stylist_name} asks for a {money(dep)} deposit to secure this time. We're holding it for you until <b className="mono">{clock(b.hold_until)}</b>.</p>
              <div className="btnrow"><button className="btn primary" onClick={pay} disabled={paying}>{paying ? "Opening payment…" : `Pay ${money(dep)} deposit`}</button>
                <button className="btn" onClick={cancel}>I don't want this time</button></div>
              <p className="note">Payment is on Stripe's secure page and goes straight to {b.stylist_name}. Cancel up to {b.cancel_hours} hours before and it's refunded.</p>
            </div>)}

        {b.status === "booked" && !past && (confirm ? (
          <div className="rows"><p>Cancel this booking? Free up to {b.cancel_hours} hours before{b.deposit_paid ? `, and your ${money(dep)} deposit ${bank ? `will be sent back to you by ${b.stylist_name}` : "is refunded"}` : ""}.</p>
            <div className="btnrow"><button className="btn danger" onClick={cancel}>Yes, cancel it</button><button className="btn" onClick={() => setConfirm(false)}>Keep it</button></div></div>
        ) : (
          <div className="btnrow"><Link className="btn" to={`/${b.slug}`}>Book another time</Link><button className="btn danger" onClick={() => setConfirm(true)}>Cancel booking</button></div>
        ))}
        {b.status === "cancelled" && <>
          {b.deposit_paid && <p className="note">{b.deposit_refunded ? `Your ${money(dep)} deposit has been refunded. It can take 5 to 10 days to reach your account.` : bank ? `${b.stylist_name} will send your ${money(dep)} deposit back to you.` : `Your ${money(dep)} deposit refund is on its way. If you don't see it within 10 days, message ${b.stylist_name}.`}</p>}
          <Link className="btn primary" to={`/${b.slug}`}>Book a new time</Link></>}
        {b.status === "expired" && <>
          <p className="note">{b.deposit_refunded ? `Someone else booked this time before your payment came through, so your ${money(dep)} has been refunded.` : bank ? `${b.stylist_name} didn't receive the deposit in time, so this slot is free again. If you did send it, message ${b.stylist_name} to sort it out.` : "The deposit wasn't paid in time, so this slot is free again. You haven't been charged."}</p>
          <Link className="btn primary" to={`/${b.slug}`}>Pick a time</Link></>}
        {err && <p className="err" role="alert">{err}</p>}
        {(b.status === "done" || (b.status === "booked" && past)) && <>
          <p>How did it go? {b.stylist_name} would love a quick review.</p>
          <div className="btnrow"><Link className="btn primary" to={`/b/${token}/review`}>Leave a review</Link><Link className="btn" to={`/${b.slug}`}>Book again</Link></div></>}
        {b.status === "booked" && !past && <p className="note">To move your appointment, cancel it here and book a new time, or message {b.stylist_name}.</p>}
      </div>
    </div>
  );
}
