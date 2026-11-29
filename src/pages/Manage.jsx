import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { dur, fmtDay, fmtT, money, todayKey } from "../lib/time";
import { Spinner } from "../components/ui";

export default function Manage() {
  const { token } = useParams();
  const [b, setB] = useState(undefined);
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  const load = async () => { const { data } = await supabase.rpc("get_booking", { p_token: token }); setB(data?.[0] || null); };
  useEffect(() => { load(); }, [token]);
  if (b === undefined) return <Spinner />;
  if (!b) return <div className="center"><div className="card"><h2>Booking not found</h2><p className="muted">Check the link in your confirmation.</p></div></div>;
  async function cancel() {
    setErr("");
    const { error } = await supabase.rpc("cancel_booking", { p_token: token });
    if (error) return setErr(errText(error));
    fetch("/api/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "cancel", token }) }).catch(() => {});
    setConfirm(false); load();
  }
  const past = b.day < todayKey();
  return (
    <div className="phone wrap" style={{ paddingTop: 24 }}>
      <div className="card">
        <p className="muted">{b.business_name}</p>
        <h2>{b.status === "cancelled" ? "Booking cancelled" : `Your booking${b.client_name ? ", " + b.client_name.split(" ")[0] : ""}`}</h2>
        <div className="rows">
          <div className="row"><span><b>{b.service_name}</b></span><span>{money(b.price)}</span></div>
          <div className="row muted"><span>{fmtDay(b.day, { weekday: "long", day: "numeric", month: "long" })}</span><span className="mono">{fmtT(b.start_min)}–{fmtT(b.end_min)}</span></div>
          <div className="row muted"><span>{dur(b.end_min - b.start_min)}</span><span>{b.area}</span></div>
        </div>
        {b.status === "booked" && !past && (confirm ? (
          <div className="rows"><p>Cancel this booking? Free up to {b.cancel_hours} hours before.</p>
            <div className="btnrow"><button className="btn danger" onClick={cancel}>Yes, cancel it</button><button className="btn" onClick={() => setConfirm(false)}>Keep it</button></div></div>
        ) : (
          <div className="btnrow"><Link className="btn" to={`/${b.slug}`}>Book another time</Link><button className="btn danger" onClick={() => setConfirm(true)}>Cancel booking</button></div>
        ))}
        {b.status === "cancelled" && <Link className="btn primary" to={`/${b.slug}`}>Book a new time</Link>}
        {err && <p className="err" role="alert">{err}</p>}
        <p className="note">To move your appointment, cancel it here and book a new time, or message {b.stylist_name}.</p>
      </div>
    </div>
  );
}
