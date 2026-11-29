import { useEffect, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { api } from "../lib/api";
import { dur, fmtDay, fmtT, money, todayKey } from "../lib/time";
import { Spinner } from "../components/ui";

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
  const confirming = b.status === "pending" && justPaid;
  const title = { cancelled: "Booking cancelled", expired: "This time was released", pending: confirming ? "Confirming your payment…" : "Pay your deposit to confirm" }[b.status]
    || `Your booking${b.client_name ? ", " + b.client_name.split(" ")[0] : ""}`;
  return (
    <div className="phone wrap" style={{ paddingTop: 24 }}>
      <div className="card">
        <p className="muted">{b.business_name}</p>
        <h2>{title}</h2>
        <div className="rows">
          <div className="row"><span><b>{b.service_name}</b></span><span>{money(b.price)}</span></div>
          <div className="row muted"><span>{fmtDay(b.day, { weekday: "long", day: "numeric", month: "long" })}</span><span className="mono">{fmtT(b.start_min)}–{fmtT(b.end_min)}</span></div>
          <div className="row muted"><span>{dur(b.end_min - b.start_min)}</span><span>{b.area}</span></div>
          {b.deposit_paid && <>
            <div className="row"><span>Deposit {b.deposit_refunded ? "refunded" : "paid"}</span><span>{money(dep)}</span></div>
            {!b.deposit_refunded && b.status === "booked" && <div className="row muted"><span>Rest on the day</span><span>{b.price > dep ? money(b.price - dep) : "£0"}</span></div>}
          </>}
        </div>

        {b.status === "pending" && (confirming && waited < 15
          ? <p className="note" role="status">Thanks! Stripe is confirming your payment. This usually takes a few seconds.</p>
          : <div className="rows">
              <p>{confirming ? "We haven't had confirmation from Stripe yet. If you paid, you'll get an email shortly and this page will update. " : ""}
                {b.stylist_name} asks for a {money(dep)} deposit to secure this time. We're holding it for you until <b className="mono">{clock(b.hold_until)}</b>.</p>
              <div className="btnrow"><button className="btn primary" onClick={pay} disabled={paying}>{paying ? "Opening payment…" : `Pay ${money(dep)} deposit`}</button>
                <button className="btn" onClick={cancel}>I don't want this time</button></div>
              <p className="note">Payment is on Stripe's secure page and goes straight to {b.stylist_name}. Cancel up to {b.cancel_hours} hours before and it's refunded.</p>
            </div>)}

        {b.status === "booked" && !past && (confirm ? (
          <div className="rows"><p>Cancel this booking? Free up to {b.cancel_hours} hours before{b.deposit_paid ? `, and your ${money(dep)} deposit is refunded` : ""}.</p>
            <div className="btnrow"><button className="btn danger" onClick={cancel}>Yes, cancel it</button><button className="btn" onClick={() => setConfirm(false)}>Keep it</button></div></div>
        ) : (
          <div className="btnrow"><Link className="btn" to={`/${b.slug}`}>Book another time</Link><button className="btn danger" onClick={() => setConfirm(true)}>Cancel booking</button></div>
        ))}
        {b.status === "cancelled" && <>
          {b.deposit_paid && <p className="note">{b.deposit_refunded ? `Your ${money(dep)} deposit has been refunded. It can take 5 to 10 days to reach your account.` : `Your ${money(dep)} deposit refund is on its way. If you don't see it within 10 days, message ${b.stylist_name}.`}</p>}
          <Link className="btn primary" to={`/${b.slug}`}>Book a new time</Link></>}
        {b.status === "expired" && <>
          <p className="note">{b.deposit_refunded ? `Someone else booked this time before your payment came through, so your ${money(dep)} has been refunded.` : "The deposit wasn't paid in time, so this slot is free again. You haven't been charged."}</p>
          <Link className="btn primary" to={`/${b.slug}`}>Pick a time</Link></>}
        {err && <p className="err" role="alert">{err}</p>}
        {b.status === "booked" && <p className="note">To move your appointment, cancel it here and book a new time, or message {b.stylist_name}.</p>}
      </div>
    </div>
  );
}
