import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { addDays, dow, dur, fmtDay, fmtT, money, priceLabel, slotsFor, todayKey, toMin, weekStart, londonNow, waLink } from "../lib/time";
import { Modal, SheetHead, Spinner, toast, copyText } from "../components/ui";
import { api } from "../lib/api";
import { InstallBanner, InstallButton } from "../components/InstallApp";
import { setAppIdentity } from "../lib/install";
import TapShare from "../components/TapShare";
import { AiCaption, aiWrite, useAiOn } from "../components/AiWrite";
import MyPage from "./MyPage";
import { DayRoute, NavButtons, NearbyDays, NextVisit, WhereYouWork, offersVisits, useBase } from "../components/Mobile";
import { lookupPostcode, mapLink, outward, tidyPostcode } from "../lib/geo";
import { Stars } from "../components/Reviews";

const PLAN = { founding_free: "Founding · free", solo: "Solo", studio: "Studio", paused: "Paused" };
// Same as deposit_reference() in the database, e.g. "EMVE 3F9A2C".
const depositRef = (business, token) => (String(business || "").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase() + " " + String(token).replace(/-/g, "").slice(0, 6).toUpperCase()).trim();
const holdUntil = ts => new Date(ts).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function Studio({ session }) {
  const [params] = useSearchParams();
  const [st, setSt] = useState(undefined);
  const [isAdmin, setIsAdmin] = useState(false);
  const [data, setData] = useState({ services: [], clients: [], bookings: [], waitlist: [], weddings: [], formulas: [], reviews: [] });
  const [tab, setTab] = useState(params.get("stripe") ? "settings" : params.get("welcome") ? "page" : "calendar");

  const loadAll = useCallback(async s => {
    const t = todayKey();
    const [sv, cl, bk, wl, wr, fm, rv] = await Promise.all([
      supabase.from("services").select("*").eq("stylist_id", s.id).order("sort"),
      supabase.from("clients").select("*").eq("stylist_id", s.id).order("name"),
      supabase.from("bookings").select("*").eq("stylist_id", s.id).neq("status", "expired").gte("day", addDays(t, -120)).lte("day", addDays(t, 180)).order("day").order("start_min"),
      supabase.from("waitlist").select("*").eq("stylist_id", s.id).order("created_at"),
      supabase.from("wedding_requests").select("*").eq("stylist_id", s.id).order("wedding_day"),
      supabase.from("formulas").select("*").eq("stylist_id", s.id).order("made_on"),
      supabase.from("reviews").select("*").eq("stylist_id", s.id).order("created_at", { ascending: false })   // empty until 009 has run
    ]);
    // unpaid deposit holds only count while they are still being held
    const bookings = (bk.data || []).filter(b => b.status !== "pending" || new Date(b.hold_until) > new Date());
    setData({ services: sv.data || [], clients: cl.data || [], bookings, waitlist: wl.data || [], weddings: wr.data || [], formulas: fm.data || [], reviews: rv.data || [] });
  }, []);

  useEffect(() => {
    (async () => {
      const { data: adm } = await supabase.rpc("is_admin"); setIsAdmin(!!adm);
      const slug = params.get("s");
      let q = supabase.from("stylists").select("*");
      q = slug && adm ? q.eq("slug", slug) : q.eq("owner", session.user.id);
      const { data: rows } = await q.limit(1);
      const s = rows?.[0] || null; setSt(s);
      if (s) await loadAll(s);
    })();
  }, [session, params, loadAll]);

  useEffect(() => { setAppIdentity({ title: "Lane AI", icon: "/icons/studio-180.png" }); }, []);
  const reload = () => loadAll(st);
  if (st === undefined) return <Spinner />;
  if (!st) return (
    <div className="center"><div className="card">
      <h2>No booking page yet</h2>
      <p className="muted">You're logged in as {session.user.email}, but there's no booking page for this email yet. Create one now (it takes a minute), or log in with the email your page was set up with.</p>
      <div className="btnrow"><Link className="btn primary" to="/signup">Create my page</Link>{isAdmin && <Link className="btn" to="/admin">Go to admin</Link>}<button className="btn" onClick={() => supabase.auth.signOut()}>Log out</button></div>
    </div></div>
  );

  const pending = data.weddings.filter(w => w.status === "new").length;
  const fresh = data.bookings.filter(b => !b.seen && (b.status === "booked" || (b.status === "pending" && b.deposit_method === "manual"))).length;
  const tabs = [["calendar", "Calendar", fresh || null], ["clients", "Clients", data.clients.length], ["waitlist", "Waitlist", data.waitlist.length],
    ...("reviews_on" in st ? [["reviews", "Reviews", data.reviews.length || null]] : []),
    ["weddings", "Wedding requests", pending || null], ["page", "My page"], ["share", "Share & Instagram"], ["settings", "Services & hours"]];
  const ctx = { st, setSt, data, reload, isAdmin };

  return (
    <>
      <header className="topbar"><div className="topbar-in wrap">
        <div className="demo-tag"><b>{st.business_name}</b> · {PLAN[st.plan] || st.plan}</div>
        <nav className="seg" aria-label="Account">
          <InstallButton className="ia-top">Install app</InstallButton>
          <a href={`/${st.slug}`} target="_blank" rel="noreferrer">View my page</a>
          {isAdmin && <Link to="/admin">Admin</Link>}
          <a href="#logout" onClick={e => { e.preventDefault(); supabase.auth.signOut(); }}>Log out</a>
        </nav>
      </div></header>
      <div className="studio wrap">
        {params.get("welcome") && <div className="panel welcome" role="status">
          <h3>Your page is live 🎉</h3>
          <p>Clients can book you at <b>{location.host}/{st.slug}</b>. Next: add your logo and photos below, then check your prices and opening hours under <b>Services & hours</b> (we've added a starter menu to edit). When it looks right, put the link in your Instagram bio.</p>
          <p className="note">Visit clients at home? Choose <b>I go to my clients</b> under <b>Services & hours → Where you work</b>. Stuck for words? Tap <b>✨ Write it for me</b> on My page. Your page is also set up to be found on Google and ChatGPT.</p>
        </div>}
        <InstallBanner who="stylist" />
        <Kpis {...ctx} />
        <div className="tabs" role="tablist">{tabs.map(([k, l, n]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}{n != null && <span className="count">{n}</span>}</button>)}</div>
        {tab === "calendar" && <Calendar {...ctx} />}
        {tab === "clients" && <Clients {...ctx} />}
        {tab === "waitlist" && <Waitlist {...ctx} />}
        {tab === "reviews" && <Reviews {...ctx} />}
        {tab === "weddings" && <Weddings {...ctx} />}
        {tab === "page" && <MyPage {...ctx} />}
        {tab === "share" && <Share {...ctx} />}
        {tab === "settings" && <Settings {...ctx} />}
      </div>
    </>
  );
}

function Kpis({ st, data }) {
  const t = todayKey(), ws = weekStart(t), we = addDays(ws, 6);
  const live = data.bookings.filter(b => b.status !== "cancelled" && b.status !== "pending");
  const today = live.filter(b => b.day === t), week = live.filter(b => b.day >= ws && b.day <= we);
  return (
    <>
      <div className="studio-head"><div><p className="muted">{fmtDay(t, { weekday: "long", day: "numeric", month: "long" })}</p><h1>Hi {st.stylist_name}</h1></div></div>
      <div className="kpis">
        <div className="kpi"><small>Today</small><b>{today.length}</b><em>{today.length ? "first at " + fmtT(Math.min(...today.map(b => b.start_min))) : "no appointments"}</em></div>
        <div className="kpi"><small>Booked this week</small><b>{money(week.reduce((n, b) => n + Number(b.price), 0)) === "Free" ? "£0" : money(week.reduce((n, b) => n + Number(b.price), 0))}</b><em>{week.length} appointments</em></div>
        <div className="kpi"><small>Clients</small><b>{data.clients.length}</b><em>{data.waitlist.length} on waitlist</em></div>
        <div className="kpi"><small>Commission paid</small><b>£0</b><em>always</em></div>
      </div>
    </>
  );
}

/* ---------------- Calendar ---------------- */
function Calendar({ st, data, reload }) {
  const t = todayKey();
  const [day, setDay] = useState(t);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [base] = useBase(st);
  const ws = weekStart(day);
  const from = 7, to = 22, px = 56 / 60;
  const hrs = st.hours?.[String(dow(day))];
  const svcById = id => data.services.find(s => s.id === id);
  const cl = id => data.clients.find(c => c.id === id);
  const dayB = data.bookings.filter(b => b.day === day).sort((a, b) => a.start_min - b.start_min || (a.status === "cancelled" ? -1 : 1));
  const weds = data.weddings.filter(w => w.status === "accepted" && w.wedding_day === day);
  const now = londonNow();
  const upcoming = data.bookings.filter(b => (b.status === "booked" || (b.status === "pending" && b.deposit_method === "manual")) && (b.day > t || (b.day === t && b.end_min > now.min))).slice(0, 8);
  return (
    <div className="split">
      <div className="panel">
        <div className="week">
          <button className="nav" onClick={() => setDay(addDays(day, -7))} aria-label="Previous week">‹</button>
          {Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map(k => {
            const n = data.bookings.filter(b => b.day === k && b.status !== "cancelled").length;
            return <button key={k} className={"wd" + (k === t ? " today" : "")} aria-pressed={k === day} onClick={() => setDay(k)}>
              <small>{fmtDay(k, { weekday: "short" })}</small><b>{Number(k.slice(8))}</b><em>{st.hours?.[String(dow(k))] ? `${n} appt${n === 1 ? "" : "s"}` : "Closed"}</em></button>;
          })}
          <button className="nav" onClick={() => setDay(addDays(day, 7))} aria-label="Next week">›</button>
        </div>
        <div className="sec-h"><h3>{fmtDay(day, { weekday: "long", day: "numeric", month: "long" })}</h3>
          <div className="row-actions">{day !== t && <button className="btn small" onClick={() => setDay(t)}>Today</button>}<button className="btn small primary" onClick={() => setAdding(true)}>+ Add booking</button></div></div>
        <p className="note">{hrs ? `Open ${hrs[0]}–${hrs[1]}` : "Closed"}</p>
        {day === t && <NextVisit bookings={dayB} clients={data.clients} now={now.min} onOpen={setOpen} />}
        <div className="daygrid">
          <div className="hours">{Array.from({ length: to - from }, (_, i) => <div key={i}>{String(from + i).padStart(2, "0")}:00</div>)}</div>
          <div className="lane" style={{ height: (to - from) * 56 }}>
            {!hrs && <div className="closed-band" style={{ top: 0, bottom: 0 }} />}
            {hrs && <><div className="closed-band" style={{ top: 0, height: (toMin(hrs[0]) - from * 60) * px }} /><div className="closed-band" style={{ top: (toMin(hrs[1]) - from * 60) * px, bottom: 0 }} /></>}
            {weds.map(w => { const mins = w.items.reduce((n, i) => n + i.mins * i.qty, 0), en = toMin(w.ready_by) + 90, s0 = Math.max(from * 60, toMin(w.ready_by) - mins - 15);
              return <div key={w.id} className="appt colour" style={{ top: (s0 - from * 60) * px, height: (en - s0) * px - 2, pointerEvents: "none" }}><b>Wedding on location: {w.name}</b><span className="mono">ready by {w.ready_by}</span><span>{w.venue}</span></div>; })}
            {dayB.map(b => { const s = svcById(b.service_id), c = cl(b.client_id);
              return <button key={b.id} className={`appt ${s?.colour ? "colour" : ""} ${b.status}`} onClick={() => setOpen(b)}
                style={{ top: (b.start_min - from * 60) * px, height: Math.max((b.end_min - b.start_min) * px - 2, 22) }}>
                <b>{c?.name || "Client"} {!b.seen && b.status === "booked" && <span className="chip new">New</span>}{b.status === "pending" && <span className="chip">Awaiting deposit</span>}{c?.allergies && <span className="chip bad">Allergy</span>}</b>
                <span className="mono">{fmtT(b.start_min)}–{fmtT(b.end_min)}</span><span>{b.service_name}{b.at_client && b.postcode ? ` · 📍 ${outward(b.postcode)}` : ""}</span></button>; })}
            {day === t && now.min > from * 60 && now.min < to * 60 && <div className="nowline" style={{ top: (now.min - from * 60) * px }} />}
          </div>
        </div>
        <DayRoute st={st} base={base} bookings={dayB} clients={data.clients} onOpen={setOpen} />
      </div>
      <div className="panel">
        <h3>Coming up</h3>
        <div className="list">{upcoming.map(b => <button key={b.id} className="li" onClick={() => setOpen(b)}><span className="t">{cl(b.client_id)?.name || "Client"}</span><span className="mono">{fmtT(b.start_min)}</span><span className="s">{fmtDay(b.day)} · {b.service_name}{b.status === "pending" ? " · awaiting deposit" : ""}</span></button>)}
          {!upcoming.length && <p className="note">Nothing booked yet. Share your link to get started.</p>}</div>
      </div>
      {open && <ApptSheet b={open} st={st} data={data} reload={reload} onClose={() => setOpen(null)} />}
      {adding && <AddBooking st={st} data={data} day={day} reload={reload} onClose={() => setAdding(false)} />}
    </div>
  );
}

function ApptSheet({ b, st, data, reload, onClose }) {
  const c = data.clients.find(x => x.id === b.client_id);
  const s = data.services.find(x => x.id === b.service_id);
  const lastF = data.formulas.filter(f => f.client_id === b.client_id).slice(-1)[0];
  const [freed, setFreed] = useState(false);
  useEffect(() => { if (!b.seen) supabase.from("bookings").update({ seen: true }).eq("id", b.id).then(reload); }, []); // eslint-disable-line
  const paid = b.deposit_paid && !b.deposit_refunded;
  const bank = b.deposit_method === "manual";
  const due = Math.max(0, Number(b.price) - (paid ? Number(b.deposit) : 0));   // left to pay on the day
  const ref = depositRef(st.business_name, b.manage_token);
  const received = async () => {
    const { error } = await supabase.rpc("mark_deposit_received", { p_booking: b.id });
    if (error) return toast(errText(error));
    api("/api/notify", { type: "deposit_received", token: b.manage_token });   // emails the client their confirmation
    await reload(); toast(`Deposit received. ${c?.name?.split(" ")[0] || "The client"} is booked in.`); onClose();
  };
  const markRefunded = async () => {
    const { error } = await supabase.rpc("mark_deposit_refunded", { p_booking: b.id });
    if (error) return toast(errText(error));
    await reload(); toast("Marked as refunded"); onClose();
  };
  const setStatus = async (status, msg, refund = false) => {
    const { error } = await supabase.from("bookings").update({ status, seen: true }).eq("id", b.id);
    if (error) return toast(errText(error));
    if (refund && bank) msg = `Cancelled. Please send ${money(b.deposit)} back to ${c?.name?.split(" ")[0] || "the client"}, then tap Deposit refunded on the booking.`;
    else if (refund) { const r = await api("/api/deposit/refund", { booking_id: b.id, slug: st.slug }, { auth: true }); msg = r.ok ? msg + ` ${money(b.deposit)} deposit refunded.` : `Cancelled, but the refund didn't go through: ${r.error} You can refund it in your Stripe dashboard.`; }
    await reload(); toast(msg);
    if (status === "cancelled") setFreed(true); else onClose();
  };
  const when = `${fmtDay(b.day, { weekday: "long", day: "numeric", month: "short" })} at ${fmtT(b.start_min)}`;
  const link = `${location.origin}/${st.slug}`;
  if (freed) {
    const matches = data.waitlist.filter(w => { const ws = data.services.find(x => x.id === w.service_id); return !ws || ws.mins <= (b.end_min - b.start_min) + 30; });
    return (
      <Modal onClose={onClose} label="Slot freed">
        <SheetHead title={`Slot freed: ${fmtDay(b.day)} at ${fmtT(b.start_min)}`} sub={`${dur(b.end_min - b.start_min)} is back on your booking page.${st.gap_alerts_on ? " Waitlist clients it suits who gave an email will get an alert in the next few minutes. You can also message them:" : " Offer it to someone on your waitlist:"}`} onClose={onClose} />
        <div className="list">{matches.map(w => <div key={w.id} className="li"><span className="t">{w.name}</span>
          <a className="btn small primary" target="_blank" rel="noreferrer" href={waLink(w.phone, `Hi ${w.name.split(" ")[0]}! A spot just opened with ${st.business_name}: ${fmtDay(b.day, { weekday: "long", day: "numeric", month: "short" })} at ${fmtT(b.start_min)}. Want it? Book it here before it goes: ${link}`)}>WhatsApp offer</a>
          <span className="s">{data.services.find(x => x.id === w.service_id)?.name || "Any service"} · {w.preference}</span></div>)}
          {!matches.length && <p className="note">Nobody on the waitlist fits this slot.</p>}</div>
        <button className="btn" onClick={onClose}>Done</button>
      </Modal>
    );
  }
  const status = { pending: <span className="chip">Awaiting deposit</span>, booked: <span className="chip new">Booked</span>, done: <span className="chip ok">Completed</span>, cancelled: <span className="chip bad">Cancelled</span>, noshow: <span className="chip bad">No-show</span> }[b.status];
  return (
    <Modal onClose={onClose} label="Appointment">
      <SheetHead title={c?.name || "Client"} sub={`${b.service_name} · ${when}–${fmtT(b.end_min)}`} onClose={onClose} />
      <div className="btnrow">{status}<span className="chip">{money(b.price)}</span>{b.deposit_paid && <span className={"chip " + (b.deposit_refunded ? "bad" : "ok")}>{money(b.deposit)} deposit {b.deposit_refunded ? "refunded" : "paid"}</span>}{b.paid_at && <span className="chip ok">{gbp(b.paid_amount)} paid {PAY[b.paid_method] || ""}</span>}<span className="chip">via {b.source}</span></div>
      {b.status === "pending" && !bank && <p className="note">The client is paying the {money(b.deposit)} deposit now. If they don't pay within 30 minutes, the time goes back on your page.</p>}
      {b.status === "pending" && bank && <div className="card" style={{ gap: 8 }}>
        <p style={{ margin: 0 }}>Waiting for <b>{money(b.deposit)}</b> with reference <b className="mono">{ref}</b>. Held until {holdUntil(b.hold_until)}, then the time goes back on your page.</p>
        <div className="btnrow"><button className="btn primary" onClick={received}>Deposit received</button></div></div>}
      {b.status === "cancelled" && bank && paid && <div className="btnrow"><span className="note">Send {money(b.deposit)} back to the client, then:</span><button className="btn small" onClick={markRefunded}>Deposit refunded</button></div>}
      {b.at_client && <div className="card" style={{ gap: 6 }}><span>📍 At the client's address: <b>{[b.address, b.postcode].filter(Boolean).join(", ") || "not given"}</b></span>
        <NavButtons b={b} />
        {(b.address || b.postcode) && <a className="linkbtn" href={mapLink(b)} target="_blank" rel="noreferrer">Show on map</a>}</div>}
      {c?.allergies && <div className="allergy">⚠ {c.allergies}</div>}
      {c?.notes && <p style={{ whiteSpace: "pre-wrap" }}>{c.notes}</p>}
      {b.notes && <p className="note">Booking note: {b.notes}</p>}
      {s?.colour && lastF && <div><div className="cat-title">Last formula · {fmtDay(lastF.made_on)}</div><div className="formula">{lastF.body}</div></div>}
      {b.reminder_sent_at && <p className="note">{b.reminder_channel === "failed" ? "Automatic reminder could not be sent." : b.reminder_channel === "none" || b.reminder_channel === "pending" ? "No automatic reminder could be sent." : `Reminder sent by ${CH[b.reminder_channel] || b.reminder_channel} on ${new Date(b.reminder_sent_at).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}.`}</p>}
      {c?.phone && <div className="btnrow"><span className="mono muted">{c.phone}</span>
        <a className="btn small" target="_blank" rel="noreferrer" href={waLink(c.phone, `Hi ${c.name.split(" ")[0]}, just a reminder of your ${b.service_name} with ${st.business_name} on ${when}. See you then! ${st.stylist_name}`)}>WhatsApp reminder</a></div>}
      {(b.status === "booked" || b.status === "done") && <TakePayment b={b} due={due} reload={reload} onClose={onClose} />}
      {b.status === "booked" && <div className="btnrow">
        <button className="btn primary" onClick={() => setStatus("done", "Marked complete")}>Mark complete</button>
        {paid ? <>
          <button className="btn danger" onClick={() => setStatus("cancelled", "Cancelled. The slot is back on your page.", true)}>Cancel & refund {money(b.deposit)}</button>
          <button className="btn" onClick={() => setStatus("cancelled", "Cancelled. You kept the deposit.")}>Cancel & keep deposit</button>
        </> : <button className="btn danger" onClick={() => setStatus("cancelled", "Cancelled. The slot is back on your page.")}>Cancel & offer slot</button>}
        <button className="btn" onClick={() => setStatus("noshow", "No-show logged")}>No-show</button></div>}
    </Modal>
  );
}

/* ---------------- Payment on the day ----------------
   The stylist takes the money with their own tap-to-pay app (or cash / bank transfer) and records it here.
   Lane AI never touches it. */
const PAY = { card: "by card", cash: "in cash", bank: "by bank transfer", other: "" };
const gbp = n => { n = Number(n || 0); return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: n % 1 ? 2 : 0 }).format(n); };

function TakePayment({ b, due, reload, onClose }) {
  const [amount, setAmount] = useState(String(due % 1 ? due.toFixed(2) : due));
  const [busy, setBusy] = useState(false);
  const save = async (method) => {
    const n = Number(String(amount).replace(/[£,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0) return toast("Type the amount you took, e.g. 45");
    setBusy(true);
    const upd = method ? { paid_at: new Date().toISOString(), paid_method: method, paid_amount: n, seen: true } : { paid_at: null, paid_method: null, paid_amount: null };
    if (method && b.status === "booked") upd.status = "done";   // paying at the end means the appointment happened
    const { error } = await supabase.from("bookings").update(upd).eq("id", b.id);
    setBusy(false);
    if (error) return toast(/paid_/.test(error.message) ? "Payments need a quick database update. Ask Lane AI to run update 006." : errText(error));
    await reload();
    toast(method ? `${gbp(n)} paid ${PAY[method]}.${b.status === "booked" ? " Marked complete." : ""}` : "Payment removed");
    if (method) onClose();
  };
  if (b.paid_at) return (
    <div className="btnrow"><span className="note">Paid {gbp(b.paid_amount)} {PAY[b.paid_method]} on {new Date(b.paid_at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.</span>
      <button className="btn small" onClick={() => save(null)} disabled={busy}>Undo</button></div>);
  return (
    <div className="card pay-card">
      <div className="sec-h"><b>Take payment</b><span className="note">{due > 0 ? `${gbp(due)} left to pay${b.deposit_paid && !b.deposit_refunded ? " after the deposit" : ""}` : "Nothing left to pay"}</span></div>
      <p className="note">Take it with your tap-to-pay app, cash or a bank transfer, then tap how they paid.</p>
      <label className="f" htmlFor={"pay-" + b.id}>Amount taken (£)<input className="inp mono" id={"pay-" + b.id} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <div className="btnrow">
        <button className="btn primary" onClick={() => save("card")} disabled={busy}>💳 Paid by card</button>
        <button className="btn" onClick={() => save("cash")} disabled={busy}>💷 Cash</button>
        <button className="btn" onClick={() => save("bank")} disabled={busy}>🏦 Bank transfer</button>
      </div>
    </div>
  );
}

const TAP_APPS = [
  ["SumUp", "https://www.sumup.com/en-gb/", "Free app, no card reader needed. iPhone and Android."],
  ["Square", "https://squareup.com/gb/en", "Free app, works on iPhone and Android."],
  ["Tide", "https://www.tide.co/", "If you already bank with Tide."],
  ["Revolut Business", "https://www.revolut.com/business/", "If you already bank with Revolut Business."],
];

function TapToPay() {
  return (
    <div className="panel"><h3>Take card payments on your phone</h3>
      <p>Clients can tap their card, phone or watch on the back of your phone to pay, like a card machine. You use a free tap-to-pay app, the money goes straight to your bank, and Lane AI takes nothing. The app's provider takes a small fee per payment (check their website for the current fee).</p>
      <div className="list">{TAP_APPS.map(([n, url, d]) => (
        <div key={n} className="li"><span className="t">{n}</span><a className="btn small" href={url} target="_blank" rel="noreferrer">Open website</a><span className="s">{d}</span></div>))}</div>
      <details className="howto"><summary>Step by step, with SumUp</summary>
        <ol>
          <li>On your phone, open the <b>App Store</b> (iPhone) or <b>Google Play</b> (Android). Search for <b>SumUp</b> and tap <b>Get</b> or <b>Install</b>.</li>
          <li>Open SumUp and follow the sign-up steps. If you work for yourself, choose sole trader when it asks about your business. Have photo ID ready: SumUp asks for it to check who you are.</li>
          <li>Add the bank account you want the money paid into.</li>
          <li>In the app, tap <b>Tap to Pay</b> (on iPhone you may see <b>Tap to Pay on iPhone</b>) and follow the short set-up. Your iPhone needs to be an XS or newer. On Android, make sure NFC is switched on: open Settings and search for NFC.</li>
          <li>To take a payment: open SumUp, type the amount, tap <b>Charge</b>, and hold your phone out. The client taps their card or phone on the top of the back of your phone.</li>
          <li>Back here, open the appointment in your Calendar, check the amount and tap <b>Paid by card</b>. It's recorded and the appointment is marked complete.</li>
        </ol>
      </details>
    </div>
  );
}

function AddBooking({ st, data, day, reload, onClose }) {
  const bookable = data.services.filter(s => !s.wedding);
  const [f, setF] = useState({ clientId: "", name: "", phone: "", serviceId: bookable[0]?.id || "", day, time: "",
    away: st.visit_mode === "mobile", address: "", postcode: "" });
  const [err, setErr] = useState("");
  const [point, setPoint] = useState(null);   // the client's postcode on the map, for "days you're nearby"
  const mobile = offersVisits(st);
  const svc = bookable.find(s => s.id === f.serviceId);
  const busy = data.bookings.filter(b => b.status !== "cancelled");
  const free = svc ? slotsFor({ ...st, min_notice_hours: 0 }, f.day, svc.mins, busy, 15, { away: mobile && f.away }) : [];
  const findPoint = async pc => { const p = tidyPostcode(pc); if (!p) return setPoint(null); try { setPoint(await lookupPostcode(p)); } catch { setPoint(null); } };
  const pickClient = id => {
    const c = data.clients.find(x => x.id === id);
    setF({ ...f, clientId: id, address: c?.address || f.address, postcode: c?.postcode || f.postcode });
    if (c?.postcode) findPoint(c.postcode);
  };
  async function save(e) {
    e.preventDefault(); setErr("");
    if (!svc) return setErr("Pick a service.");
    const start = f.time === "" ? null : Number(f.time);
    if (start === null) return setErr("Pick a time.");
    const away = mobile && f.away;
    if (away && !tidyPostcode(f.postcode)) return setErr("Add the client's full postcode, like CF10 1AA.");
    let pt = point;
    if (away && (!pt || pt.postcode !== tidyPostcode(f.postcode))) { try { pt = await lookupPostcode(f.postcode); } catch { pt = null; } }
    const where = away ? { at_client: true, address: f.address.trim(), postcode: pt?.postcode || tidyPostcode(f.postcode), lat: pt?.lat ?? null, lng: pt?.lng ?? null } : {};
    let cid = f.clientId;
    if (!cid) {
      if (!f.name.trim()) return setErr("Pick a client or add a new one.");
      const { data: c, error } = await supabase.from("clients").insert({ stylist_id: st.id, name: f.name.trim(), phone: f.phone.trim(), source: "Added by you" }).select().single();
      if (error) return setErr(/duplicate/i.test(error.message) ? "A client with that mobile already exists. Pick them from the list." : errText(error));
      cid = c.id;
    }
    const { error } = await supabase.from("bookings").insert({ stylist_id: st.id, client_id: cid, service_id: svc.id, service_name: svc.name, price: svc.price, deposit: svc.deposit,
      day: f.day, start_min: start, end_min: start + svc.mins, source: "Added by you", seen: true, ...where });
    if (error) return setErr(errText(error));
    if (away) await supabase.from("clients").update({ address: where.address, postcode: where.postcode, lat: where.lat, lng: where.lng }).eq("id", cid);
    await reload(); toast("Booking added"); onClose();
  }
  return (
    <Modal onClose={onClose} label="Add booking">
      <SheetHead title="Add a booking" sub="For clients who message you or call." onClose={onClose} />
      <form className="rows" onSubmit={save} noValidate>
        <label className="f" htmlFor="ab-client">Client<select className="inp" id="ab-client" value={f.clientId} onChange={e => pickClient(e.target.value)}>
          <option value="">New client…</option>{data.clients.map(c => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` (${c.phone})` : ""}</option>)}</select></label>
        {!f.clientId && <div className="grid2">
          <label className="f" htmlFor="ab-name">Name<input className="inp" id="ab-name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
          <label className="f" htmlFor="ab-phone">Mobile<input className="inp" id="ab-phone" type="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label></div>}
        {mobile && <>
          {st.visit_mode === "both" && <label className="check" htmlFor="ab-away"><input type="checkbox" id="ab-away" checked={f.away} onChange={e => setF({ ...f, away: e.target.checked, time: "" })} /><b>At the client's address</b></label>}
          {f.away && <div className="grid2">
            <label className="f" htmlFor="ab-addr">Address<input className="inp" id="ab-addr" placeholder="House number and street" value={f.address} onChange={e => setF({ ...f, address: e.target.value })} /></label>
            <label className="f" htmlFor="ab-pc">Postcode<input className="inp mono" id="ab-pc" value={f.postcode} onChange={e => setF({ ...f, postcode: e.target.value })} onBlur={e => findPoint(e.target.value)} /></label></div>}
          {f.away && <NearbyDays st={st} point={point} bookings={data.bookings} clients={data.clients} picked={f.day} onPick={k => setF({ ...f, day: k, time: "" })} />}
        </>}
        <label className="f" htmlFor="ab-svc">Service<select className="inp" id="ab-svc" value={f.serviceId} onChange={e => setF({ ...f, serviceId: e.target.value, time: "" })}>
          {bookable.map(s => <option key={s.id} value={s.id}>{s.name} · {dur(s.mins)} · {priceLabel(s)}</option>)}</select></label>
        <div className="grid2">
          <label className="f" htmlFor="ab-day">Date<input className="inp" id="ab-day" type="date" value={f.day} onChange={e => setF({ ...f, day: e.target.value, time: "" })} /></label>
          <label className="f" htmlFor="ab-time">Time<select className="inp" id="ab-time" value={f.time} onChange={e => setF({ ...f, time: e.target.value })}>
            <option value="">{free.length ? "Pick a time" : "No free times"}</option>{free.map(t => <option key={t} value={t}>{fmtT(t)}</option>)}</select></label>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary block" type="submit">Add booking</button>
      </form>
    </Modal>
  );
}

/* ---------------- Clients ---------------- */
function Clients({ st, data, reload }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(null);
  const list = data.clients.filter(c => !q || c.name.toLowerCase().includes(q.toLowerCase()) || c.phone.replace(/\s/g, "").includes(q.replace(/\s/g, "")));
  const c = data.clients.find(x => x.id === sel) || list[0];
  const [f, setF] = useState(null);
  useEffect(() => { setF(c ? { name: c.name, phone: c.phone, email: c.email, instagram: c.instagram, allergies: c.allergies, notes: c.notes, formula: "" } : null); }, [c?.id]); // eslint-disable-line
  const visits = c ? data.bookings.filter(b => b.client_id === c.id).sort((a, b) => b.day.localeCompare(a.day)) : [];
  const formulas = c ? data.formulas.filter(x => x.client_id === c.id).slice().reverse() : [];
  async function save() {
    const { error } = await supabase.from("clients").update({ name: f.name, phone: f.phone, email: f.email, instagram: f.instagram, allergies: f.allergies, notes: f.notes }).eq("id", c.id);
    if (error) return toast(errText(error));
    if (f.formula.trim()) await supabase.from("formulas").insert({ stylist_id: st.id, client_id: c.id, body: f.formula.trim() });
    await reload(); setF({ ...f, formula: "" }); toast("Client card saved");
  }
  async function add() {
    const { data: n, error } = await supabase.from("clients").insert({ stylist_id: st.id, name: "New client", source: "Added by you" }).select().single();
    if (error) return toast(errText(error));
    await reload(); setQ(""); setSel(n.id);
  }
  const set = k => e => setF({ ...f, [k]: e.target.value });
  return (
    <div className="clients">
      <div className="panel">
        <div className="row-actions"><input className="inp" style={{ flex: 1 }} placeholder="Search name or number" value={q} onChange={e => setQ(e.target.value)} aria-label="Search clients" /><button className="btn small" onClick={add}>+ New</button></div>
        <div className="list">{list.map(x => <button key={x.id} className="li" onClick={() => setSel(x.id)}><span className="t" style={x.id === c?.id ? { color: "var(--accent)" } : null}>{x.name}</span>{x.allergies ? <span className="chip bad">Allergy</span> : <span />}<span className="s">{x.source}</span></button>)}
          {!list.length && <p className="note">No clients yet. They're added automatically when someone books.</p>}</div>
      </div>
      {c && f && <div className="panel">
        <div className="grid2">
          <label className="f" htmlFor="c-name">Name<input className="inp" id="c-name" value={f.name} onChange={set("name")} /></label>
          <label className="f" htmlFor="c-phone">Mobile<input className="inp" id="c-phone" value={f.phone} onChange={set("phone")} /></label>
          <label className="f" htmlFor="c-email">Email<input className="inp" id="c-email" value={f.email} onChange={set("email")} /></label>
          <label className="f" htmlFor="c-ig">Instagram<input className="inp" id="c-ig" value={f.instagram} onChange={set("instagram")} /></label>
          <label className="f" htmlFor="c-all">Allergies & sensitivities<textarea className="inp" id="c-all" placeholder="None recorded" value={f.allergies} onChange={set("allergies")} /></label>
          <label className="f" htmlFor="c-notes">Notes & preferences<textarea className="inp" id="c-notes" value={f.notes} onChange={set("notes")} /></label>
        </div>
        <div className="rows"><h3>Colour formulas</h3>
          {formulas.map(x => <div key={x.id}><div className="cat-title">{fmtDay(x.made_on, { day: "numeric", month: "short", year: "numeric" })}</div><div className="formula">{x.body}</div></div>)}
          {!formulas.length && <p className="note">No formulas yet.</p>}
          <label className="f" htmlFor="c-form">Add today's formula<textarea className="inp mono" id="c-form" placeholder="e.g. Roots: 6/0 + 6/1 (1:1) 40g, 20 vol 1:1.5, 35 min" value={f.formula} onChange={set("formula")} /></label>
        </div>
        <div className="btnrow"><button className="btn primary" onClick={save}>Save client card</button>{c.phone && <a className="btn" target="_blank" rel="noreferrer" href={waLink(c.phone, `Hi ${c.name.split(" ")[0]}, `)}>WhatsApp</a>}</div>
        <h3>History</h3>
        <div className="list">{visits.map(v => <div key={v.id} className="li"><span className="t">{v.service_name}</span>
          <span className={"chip " + (v.status === "done" ? "ok" : v.status === "booked" ? "new" : "bad")}>{{ done: "Done", booked: "Upcoming", noshow: "No-show", cancelled: "Cancelled" }[v.status]}</span>
          <span className="s">{fmtDay(v.day)} · {fmtT(v.start_min)}</span></div>)}{!visits.length && <p className="note">No visits yet.</p>}</div>
      </div>}
    </div>
  );
}

/* ---------------- Waitlist ---------------- */
function Waitlist({ st, data, reload }) {
  const link = `${location.origin}/${st.slug}`;
  const remove = async id => { await supabase.from("waitlist").delete().eq("id", id); await reload(); toast("Removed from waitlist"); };
  return (
    <div className="panel">
      <h3>Waiting for a cancellation</h3>
      <p className="note">{st.gap_alerts_on ? "When an appointment is cancelled, everyone here whose service and preferred times fit gets an email with a link to that time, and the first to book gets it. You can also message them yourself." : "When you cancel an appointment you'll be offered these clients. You can also message them any time."}</p>
      <div className="list">{data.waitlist.map(w => <div key={w.id} className="li"><span className="t">{w.name}</span>
        <span className="row-actions"><a className="btn small" target="_blank" rel="noreferrer" href={waLink(w.phone, `Hi ${w.name.split(" ")[0]}! A spot has opened with ${st.business_name}. Book it here: ${link}`)}>WhatsApp</a><button className="btn small" onClick={() => remove(w.id)}>Remove</button></span>
        <span className="s">{data.services.find(x => x.id === w.service_id)?.name || "Any service"} · {w.preference} · added {fmtDay(w.created_at.slice(0, 10))} · <span className="mono">{w.phone}</span>{w.email ? <> · {w.email}</> : st.gap_alerts_on && "email" in w ? " · no email, so no automatic alerts" : ""}{w.last_alert_at ? ` · last alerted ${fmtDay(w.last_alert_at.slice(0, 10))}` : ""}</span></div>)}
        {!data.waitlist.length && <p className="note">Nobody waiting. Clients can join from a full day on your booking page.</p>}</div>
    </div>
  );
}

/* ---------------- Reviews ---------------- */
const HIDE_REASONS = [["abusive", "Abusive or offensive"], ["personal", "Shares personal details"], ["spam", "Spam or advertising"], ["not_a_visit", "Not about a visit"]];
function Reviews({ st, data, reload }) {
  const [hiding, setHiding] = useState(null);
  const shown = data.reviews.filter(r => !r.hidden);
  const avg = shown.length ? shown.reduce((n, r) => n + r.rating, 0) / shown.length : 0;
  const cl = id => data.clients.find(c => c.id === id);
  const setHidden = async (r, reason) => {
    const { error } = await supabase.from("reviews").update({ hidden: !!reason, hidden_reason: reason || "" }).eq("id", r.id);
    if (error) return toast(errText(error));
    setHiding(null); await reload(); toast(reason ? "Review hidden from your page" : "Review shown on your page again");
  };
  return (
    <div className="split"><div className="panel">
      <div className="sec-h"><h3>Reviews</h3>{shown.length > 0 && <span><Stars n={avg} /> <b>{avg.toFixed(1)}</b> from {shown.length}</span>}</div>
      <p className="note">{st.reviews_on ? "Clients are asked for a star rating a couple of hours after their appointment, by email. Reviews show on your booking page and salon page, and help you get found on Google." : "Review requests are switched off. Turn them on under Services & hours."}</p>
      {data.reviews.map(r => { const c = cl(r.client_id); return (
        <div key={r.id} className="card review-card" style={{ opacity: r.hidden ? 0.7 : 1 }}>
          <div className="sec-h"><span><Stars n={r.rating} /> <b>{r.author}</b></span>{r.hidden ? <span className="chip bad">Hidden: {HIDE_REASONS.find(x => x[0] === r.hidden_reason)?.[1] || r.hidden_reason}</span> : <span className="chip ok">On your page</span>}</div>
          {r.body ? <p style={{ margin: 0 }}>“{r.body}”</p> : <p className="note" style={{ margin: 0 }}>Stars only, no comment.</p>}
          <p className="note" style={{ margin: 0 }}>{r.service_name} · visit on {r.visit_day ? fmtDay(r.visit_day) : "?"} · reviewed {fmtDay(r.created_at.slice(0, 10))}</p>
          {hiding === r.id ? <div className="rows">
            <p className="note" style={{ margin: 0 }}>Why should this be hidden?</p>
            <div className="btnrow">{HIDE_REASONS.map(([k, l]) => <button key={k} className="btn small" onClick={() => setHidden(r, k)}>{l}</button>)}<button className="btn small" onClick={() => setHiding(null)}>Keep it</button></div>
          </div> : <div className="btnrow">
            {r.hidden ? <button className="btn small" onClick={() => setHidden(r, null)}>Show on my page</button> : <button className="btn small" onClick={() => setHiding(r.id)}>Hide…</button>}
            {r.rating <= 3 && c?.phone && <a className="btn small" target="_blank" rel="noreferrer" href={waLink(c.phone, `Hi ${c.name.split(" ")[0]}, thank you for your feedback on your ${r.service_name}. I'm sorry it wasn't perfect. Could I put it right for you? ${st.stylist_name}`)}>Message {c.name.split(" ")[0]}</a>}
          </div>}
        </div>); })}
      {!data.reviews.length && <p className="note">No reviews yet. They'll start arriving after your next appointments.</p>}
    </div><div className="panel">
      <h3>Fair reviews</h3>
      <p className="note">Only clients who booked and had their appointment can leave a review, so every one is genuine.</p>
      <p className="note">Hide a review only if it's abusive, shares someone's personal details, is spam, or isn't about a real visit. Hiding honest reviews, even bad ones, isn't allowed under UK consumer law, and an honest mix is what makes clients trust the good ones.</p>
      <p className="note">Had a low rating? A friendly message offering to put it right often turns it around. The client can update their review from the link in their email.</p>
    </div></div>
  );
}

/* ---------------- Weddings ---------------- */
function Weddings({ st, data, reload }) {
  const order = { new: 0, accepted: 1, declined: 2 };
  const list = data.weddings.slice().sort((a, b) => order[a.status] - order[b.status] || a.wedding_day.localeCompare(b.wedding_day));
  const setStatus = async (w, status) => { const { error } = await supabase.from("wedding_requests").update({ status }).eq("id", w.id); if (error) return toast(errText(error)); await reload(); };
  return (
    <div className="split"><div className="panel">
      <h3>Wedding requests</h3>
      <p className="note">Accepting blocks that morning on your booking page. Then send the bride your quote and deposit details on WhatsApp.</p>
      {list.map(w => {
        const total = w.items.reduce((n, i) => n + i.price * i.qty, 0), mins = w.items.reduce((n, i) => n + i.mins * i.qty, 0), dep = w.items.reduce((n, i) => n + i.deposit * i.qty, 0);
        const start = Math.max(0, toMin(w.ready_by) - mins - 15);
        const when = fmtDay(w.wedding_day, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
        const chip = { new: <span className="chip new">New</span>, accepted: <span className="chip ok">Accepted</span>, declined: <span className="chip bad">Declined</span> }[w.status];
        return <div key={w.id} className="card" style={{ gap: 10 }}>
          <div className="sec-h"><div><b>{w.name}</b><div className="note">{when} · ready by <span className="mono">{w.ready_by}</span></div></div>{chip}</div>
          {w.venue && <p className="note">📍 {w.venue}</p>}
          <div className="rows">{w.items.map((i, k) => <div key={k} className="row" style={{ fontSize: ".9rem" }}><span>{i.qty} × {i.name}</span><span>{money(i.price * i.qty)}</span></div>)}
            <div className="row total"><span>Estimate</span><span>{money(total)}</span></div>
            <div className="row muted" style={{ fontSize: ".85rem" }}><span>{dur(mins)} of styling, start around <span className="mono">{fmtT(start)}</span></span><span>Deposit {money(dep)}</span></div></div>
          {w.notes && <p className="note">“{w.notes}”</p>}
          <p className="mono muted">{w.phone}{w.email ? " · " + w.email : ""}</p>
          <div className="btnrow">
            {w.status === "new" && <><button className="btn primary small" onClick={() => setStatus(w, "accepted")}>Accept</button><button className="btn small danger" onClick={() => setStatus(w, "declined")}>Decline</button></>}
            {w.status === "accepted" && <a className="btn small primary" target="_blank" rel="noreferrer" href={waLink(w.phone, `Hi ${w.name.split(" ")[0]}! I'd love to do your wedding on ${when}. Your quote is ${money(total)}. A ${money(dep)} deposit secures the date. ${st.stylist_name}`)}>Send quote on WhatsApp</a>}
            {w.status === "declined" && <a className="btn small" target="_blank" rel="noreferrer" href={waLink(w.phone, `Hi ${w.name.split(" ")[0]}, thank you so much for thinking of me. Unfortunately I'm not available on ${when}. Congratulations and I hope the day is perfect! ${st.stylist_name}`)}>Send polite no</a>}
          </div>
        </div>;
      })}
      {!list.length && <p className="note">No wedding requests yet. They arrive from the bridal section of your booking page.</p>}
    </div></div>
  );
}

/* ---------------- Share ---------------- */
function Share({ st }) {
  const L = `${location.origin}/${st.slug}`;
  const replies = [
    ["Price or availability question", `Hi lovely! You can see all my prices and live availability here, and book straight in (no app needed): ${L}`],
    ["Colour enquiry", `Thank you! For colour I'll need a quick patch test 48h before. Book your colour here and I'll arrange it: ${L}`],
    ["Fully booked", `I'm fully booked that week, but join my waitlist and you'll get first dibs if anything opens up: ${L}`],
    ["Story caption", `New spots just opened ✂️ Tap the link to book`]
  ];
  const site = st.site_slug ? `${location.origin}/${st.site_slug}` : `${L}/home`;
  const [which, setWhich] = useState("site");
  return (<>
    <div className="ts-pick seg" role="radiogroup" aria-label="Which page to share">
      {[["site", "Salon page"], ["book", "Booking page"]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={which === k} className={which === k ? "on" : ""} onClick={() => setWhich(k)}>{l}</button>)}
    </div>
    <TapShare key={which} url={which === "site" ? site : L} name={st.business_name} slug={st.slug} />
    <div className="split"><div className="panel">
      <h3>Quick replies for Instagram messages</h3>
      <p className="note">Save these as quick replies in Instagram so every message ends with your booking link.</p>
      {replies.map(([t, r]) => <div key={t} className="copyrow"><b style={{ fontSize: ".85rem" }}>{t}</b><p>{r}</p><button className="btn small" onClick={() => copyText(r)}>Copy</button></div>)}
      <AiCaption slug={st.slug} />
    </div><div className="panel">
      <h3>Your booking link</h3>
      <div className="formula">{L}</div>
      <div className="btnrow"><button className="btn small" onClick={() => copyText(L)}>Copy link</button><a className="btn small" href={L} target="_blank" rel="noreferrer">Open</a></div>
      <ul className="note" style={{ margin: 0, paddingLeft: "1.1em", display: "grid", gap: 6 }}>
        <li>Put it in your Instagram bio, and add it as a link sticker on stories.</li>
        <li>It opens inside Instagram, so clients never need an app or account.</li>
      </ul>
      <h3 style={{ marginTop: 18 }}>Your salon page</h3>
      <p className="note">About you, your photos, services and hours, with Book buttons everywhere. Edit it on the My page tab.</p>
      <div className="formula">{st.site_slug ? `${location.origin}/${st.site_slug}` : `${L}/home`}</div>
      <div className="btnrow"><button className="btn small" onClick={() => copyText(st.site_slug ? `${location.origin}/${st.site_slug}` : `${L}/home`)}>Copy link</button><a className="btn small" href={st.site_slug ? `/${st.site_slug}` : `/${st.slug}/home`} target="_blank" rel="noreferrer">Open</a></div>
    </div></div>
  </>);
}

/* ---------------- Reminders ---------------- */
const TEXT_LIMIT = { founding_free: 300, solo: 300, studio: 1000, paused: 0 };
const CH = { sms: "Text", whatsapp: "WhatsApp", email: "Email", none: "Not sent" };
function Reminders({ st, p, setP }) {
  const [status, setStatus] = useState(null);
  const [log, setLog] = useState([]);
  useEffect(() => {
    fetch("/api/reminders/status").then(r => r.json()).then(setStatus).catch(() => setStatus({}));
    const from = new Date(); from.setDate(1); from.setHours(0, 0, 0, 0);
    supabase.from("reminder_log").select("*").eq("stylist_id", st.id).gte("created_at", from.toISOString()).order("created_at", { ascending: false }).then(r => setLog(r.data || []));
  }, [st.id]);
  const texts = log.filter(l => l.status === "sent" && (l.channel === "sms" || l.channel === "whatsapp")).length;
  const emails = log.filter(l => l.status === "sent" && l.channel === "email").length;
  const limit = TEXT_LIMIT[st.plan] ?? 0;
  const how = !status ? "Checking…" : !status.running ? "Not switched on yet. Lane AI is setting this up." :
    status.whatsapp ? "WhatsApp, or a text if WhatsApp fails, or email." : status.sms ? "Text message, or email if the client has no mobile." : "Email (to clients who gave an email address). Texts are coming soon.";
  return (
    <div className="panel"><h3>Automatic reminders</h3>
      <label className="check" htmlFor="p-rem"><input type="checkbox" id="p-rem" checked={p.reminders_on} onChange={e => setP({ ...p, reminders_on: e.target.checked })} /><b>Send clients a reminder before their appointment</b></label>
      <div className="grid2" style={{ marginTop: 10 }}>
        <label className="f" htmlFor="p-remh">When to send<select className="inp" id="p-remh" value={p.reminder_hours} onChange={e => setP({ ...p, reminder_hours: +e.target.value })} disabled={!p.reminders_on}>
          {[[2, "2 hours before"], [12, "12 hours before"], [24, "1 day before"], [48, "2 days before"], [72, "3 days before"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <div className="f">Sent by<span className="muted">{how}</span></div>
      </div>
      <p className="note">This month: <b className="tnum">{texts}</b> of {limit} texts used{emails ? `, ${emails} email${emails === 1 ? "" : "s"} (free)` : ""}. Reminders aren't sent between 9pm and 8am, or for bookings made after the reminder time had already passed.</p>
      {log.length > 0 && <details><summary className="muted">Recent reminders</summary><div className="rows">{log.slice(0, 15).map(l =>
        <div key={l.id} className="row"><span className="mono muted">{new Date(l.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
          <span>{CH[l.channel] || l.channel}</span><span className={l.status === "sent" ? "chip ok" : "chip bad"}>{l.status === "sent" ? "Sent" : l.status === "limit" ? "Allowance used" : l.status === "no_contact" ? "No contact" : "Failed"}</span></div>)}</div></details>}
    </div>
  );
}

/* ---------------- Follow-ups: waitlist alerts, rebook reminders, reviews ---------------- */
function FollowUps({ p, setP }) {
  const tick = (k, title, sub) => (
    <label className="check" htmlFor={"fu-" + k} style={{ alignItems: "flex-start" }}>
      <input type="checkbox" id={"fu-" + k} checked={p[k]} onChange={e => setP({ ...p, [k]: e.target.checked })} />
      <span><b>{title}</b><br /><span className="note">{sub}</span></span>
    </label>);
  return (
    <div className="panel rows"><h3>Bring clients back automatically</h3>
      <p className="note">All by email, all free, and all on to start with. Press Save changes at the bottom after changing anything.</p>
      {tick("gap_alerts_on", "Email my waitlist when a time opens up", "When an appointment is cancelled, waitlist clients whose service and preferred times fit get an email with a link to that time. The first to book gets it.")}
      {tick("rebook_on", "Remind clients when it's time to book again", "For example, 6 weeks after a cut: \"Time for your next cut?\" with a one-tap Book again button. Set the weeks for each service in the Rebook after column below. Only sent if they haven't booked again already.")}
      {tick("reviews_on", "Ask clients for a review after their visit", "A couple of hours after the appointment. Star ratings show on your page and help you get found on Google. Regulars are asked at most once every 2 months.")}
      {p.reviews_on && <label className="f" htmlFor="fu-google">Your Google review link (optional)
        <input className="inp" id="fu-google" placeholder="https://g.page/r/…/review" value={p.google_review_url} onChange={e => setP({ ...p, google_review_url: e.target.value })} />
        <span className="note">If you have a Google Business Profile, open it on Google, tap <b>Ask for reviews</b> (or <b>Share review form</b>), copy the link and paste it here. After leaving a review on your page, every client is invited to post it on Google too.</span></label>}
    </div>
  );
}

/* ---------------- Settings ---------------- */
function Deposits({ st, setSt }) {
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState(null);   // Stripe: { connected, ready, submitted } or { off: true }
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState(st.deposit_method || "stripe");
  const [bankF, setBankF] = useState({ account_name: "", sort_code: "", account_number: "", pay_link: "", hold: st.manual_hold_hours || 24 });
  const slug = params.get("s") || undefined;   // admin viewing someone else's dashboard
  useEffect(() => {
    (async () => {
      const { data: pd } = await supabase.from("stylist_payment_details").select("*").eq("stylist_id", st.id).maybeSingle();
      if (pd) setBankF(f => ({ ...f, account_name: pd.account_name, sort_code: pd.sort_code.replace(/(\d{2})(\d{2})(\d{2})/, "$1-$2-$3"), account_number: pd.account_number, pay_link: pd.pay_link }));
      if (!st.stripe_account_id && !params.get("stripe")) return setState({ connected: false, ready: false });
      const r = await api("/api/stripe/status", { slug }, { auth: true });
      if (r.error) return setState({ ...r, connected: !!st.stripe_account_id, ready: st.stripe_ready });
      setState(r);
      if (r.ready !== st.stripe_ready) setSt(cur => ({ ...cur, stripe_ready: r.ready }));
      if (params.get("stripe") === "done") toast(r.ready ? "All set. Card deposits are on." : "A few more details are needed before you can take card deposits.");
      if (params.get("stripe")) { params.delete("stripe"); setParams(params, { replace: true }); }
    })();
  }, []); // eslint-disable-line
  async function saveMethod(m) {
    const { data: ok, error } = await supabase.rpc("save_deposit_settings", { p_stylist: st.id, p_method: m, p_account_name: bankF.account_name,
      p_sort_code: bankF.sort_code, p_account_number: bankF.account_number, p_pay_link: bankF.pay_link, p_hold_hours: +bankF.hold || 24 });
    if (error) { toast(errText(error)); return false; }
    setSt(cur => ({ ...cur, deposit_method: m, manual_ready: !!ok, manual_hold_hours: +bankF.hold || 24 }));
    return true;
  }
  async function go(path, fallback) {
    setBusy(true);
    if (path === "/api/stripe/connect" && st.deposit_method !== "stripe" && !(await saveMethod("stripe"))) return setBusy(false);
    const r = await api(path, { slug }, { auth: true });
    if (r.url) { window.location.href = r.url; return; }
    setBusy(false); toast(r.error || fallback);
  }
  async function saveBank() { setBusy(true); if (await saveMethod("manual")) toast("Saved. Bank transfer deposits are on."); setBusy(false); }
  const stripeReady = state?.ready ?? st.stripe_ready;
  const on = st.deposit_method === "manual" ? st.manual_ready : stripeReady;
  const setB = k => e => setBankF({ ...bankF, [k]: e.target.value });
  const choice = (m, title, sub) => (
    <label className="card check" htmlFor={"dm-" + m} style={{ alignItems: "flex-start", cursor: "pointer", borderColor: method === m ? "var(--accent)" : undefined }}>
      <input type="radio" name="dep-method" id={"dm-" + m} checked={method === m} onChange={() => setMethod(m)} />
      <span><b>{title}</b><br /><span className="note">{sub}</span></span>
    </label>);
  return (
    <div className="panel"><h3>Deposits</h3>
      <p>{on ? <><span className="chip ok">On</span> Clients pay a deposit when they book {st.deposit_method === "manual" ? "by bank transfer" : "by card"}. Set the amount for each service in the Deposit £ column below (0 for none).</>
        : "Take a deposit when clients book, so no-shows don't cost you. Lane AI takes no commission. Choose how clients pay:"}</p>
      <div className="grid2">
        {choice("manual", "Bank transfer", "1 minute to set up, no fees. Clients pay you directly and you tap Deposit received when it arrives.")}
        {choice("stripe", "Card, automatic", "About 5 minutes to set up with Stripe. Clients pay by card, it's confirmed for you. Stripe's fee is about 50p on £20.")}
      </div>
      {method === "manual" ? <div className="rows">
        <div className="grid2">
          <label className="f" htmlFor="bk-name">Name on the account<input className="inp" id="bk-name" autoComplete="off" value={bankF.account_name} onChange={setB("account_name")} /></label>
          <label className="f" htmlFor="bk-sort">Sort code<input className="inp mono" id="bk-sort" inputMode="numeric" placeholder="12-34-56" value={bankF.sort_code} onChange={setB("sort_code")} /></label>
          <label className="f" htmlFor="bk-acct">Account number<input className="inp mono" id="bk-acct" inputMode="numeric" placeholder="12345678" value={bankF.account_number} onChange={setB("account_number")} /></label>
          <label className="f" htmlFor="bk-link">Or a payment link (optional)<input className="inp" id="bk-link" placeholder="https://paypal.me/yourname" value={bankF.pay_link} onChange={setB("pay_link")} /></label>
          <label className="f" htmlFor="bk-hold">Hold the time while they pay<select className="inp" id="bk-hold" value={bankF.hold} onChange={setB("hold")}>
            {[[12, "12 hours"], [24, "24 hours"], [48, "48 hours"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        </div>
        <p className="note">Clients only see these details on their own booking after they book, never on your public page. A PayPal.me, Monzo or SumUp link works too, on its own or as well as your bank details.</p>
        <div className="btnrow"><button className="btn primary" onClick={saveBank} disabled={busy}>{busy ? "Saving…" : st.deposit_method === "manual" && st.manual_ready ? "Save changes" : "Turn on bank transfer deposits"}</button></div>
      </div> : state === null ? <p className="note">Checking…</p> : stripeReady ? <div className="rows">
        <p className="note">Stripe pays card deposits into your bank, usually within 2 to 3 working days. Only Stripe's own card fee (about 1.5% + 20p) is taken off, by Stripe.</p>
        <div className="btnrow">
          {st.deposit_method !== "stripe" && <button className="btn primary" onClick={async () => { if (await saveMethod("stripe")) toast("Card deposits are on."); }}>Use card deposits</button>}
          <a className="btn small" href="https://dashboard.stripe.com/payouts" target="_blank" rel="noreferrer">See payouts in Stripe</a></div>
      </div> : <div className="rows">
        {state.connected && <p className="note">You're nearly there. Finish the last few details to switch card deposits on.</p>}
        {state.off && <p className="note">Card deposits aren't switched on for this site yet. Use bank transfer for now.</p>}
        <div className="btnrow"><button className="btn primary" onClick={() => go("/api/stripe/connect", "Couldn't open the setup. Please try again.")} disabled={busy || state.off}>{busy ? "Opening…" : state.connected ? "Finish card setup" : "Set up card deposits"}</button></div>
        <p className="note">Your name, email and business are already filled in. You'll add your date of birth, home address and bank details, and pick a password. Already have Stripe? Just log in.</p>
      </div>}
    </div>
  );
}

function Settings({ st, setSt, data, reload }) {
  const [p, setP] = useState({ cancel_hours: st.cancel_hours, min_notice_hours: st.min_notice_hours, days_ahead: st.days_ahead,
    reminders_on: st.reminders_on !== false, reminder_hours: st.reminder_hours || 24,
    gap_alerts_on: st.gap_alerts_on !== false, rebook_on: st.rebook_on !== false, reviews_on: st.reviews_on !== false, google_review_url: st.google_review_url || "" });
  const [hours, setHours] = useState(() => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, st.hours?.[String(d)] || null])));
  const [svcs, setSvcs] = useState(() => data.services.map(s => ({ ...s })));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setSvcs(data.services.map(s => ({ ...s }))); }, [data.services]);
  const upd = (i, k, v) => setSvcs(svcs.map((s, j) => j === i ? { ...s, [k]: v } : s));
  // Service descriptions exist once 008_ai.sql has run.
  const hasDesc = data.services.length > 0 && "description" in data.services[0];
  // Rebook reminders, waitlist alerts and reviews exist once 009_followups.sql has run.
  const hasRebook = data.services.length > 0 && "rebook_weeks" in data.services[0];
  const hasFollow = "reviews_on" in st;
  const aiOn = useAiOn();
  const [writing, setWriting] = useState(false);
  async function writeDescriptions() {
    const todo = svcs.map((s, i) => ({ id: s.id || "new" + i, name: s.name, category: s.category, mins: +s.mins, i })).filter(s => s.name?.trim() && !svcs[s.i].description?.trim());
    if (!todo.length) return toast("Every service already has a description. Clear one to have it rewritten.");
    setWriting(true);
    const r = await aiWrite({ kind: "services", services: todo.slice(0, 40) }, st.slug);
    setWriting(false);
    if (r.error) return toast(r.error);
    const byId = new Map(r.items.map(x => [x.id, x.description]));
    setSvcs(svcs.map((s, i) => { const d = byId.get(s.id || "new" + i); return d && !s.description?.trim() ? { ...s, description: d } : s; }));
    toast(`Wrote ${byId.size} description${byId.size === 1 ? "" : "s"}. Check them, then press Save changes.${todo.length > 40 ? " Press the button again for the rest." : ""}`);
  }
  async function save() {
    setSaving(true);
    const h = Object.fromEntries(Object.entries(hours).map(([d, v]) => [d, v && v[0] < v[1] ? v : null]));
    const { reminders_on, reminder_hours, gap_alerts_on, rebook_on, reviews_on, google_review_url, ...base } = p;   // reminder settings only exist once 002_reminders.sql has run
    const rem = "reminder_hours" in st ? { reminders_on, reminder_hours: Math.min(72, Math.max(2, +reminder_hours || 24)) } : {};
    const gUrl = google_review_url.trim();
    if (hasFollow && gUrl && !/^https:\/\/\S+$/.test(gUrl)) { setSaving(false); return toast("The Google review link should start with https://"); }
    if (hasFollow) Object.assign(rem, { gap_alerts_on, rebook_on, reviews_on, google_review_url: gUrl.slice(0, 300) });
    const { data: s2, error } = await supabase.from("stylists").update({ ...base, cancel_hours: +p.cancel_hours || 0, min_notice_hours: +p.min_notice_hours || 0, days_ahead: Math.max(7, +p.days_ahead || 42), hours: h, ...rem }).eq("id", st.id).select().single();
    if (error) { setSaving(false); return toast(errText(error)); }
    for (const [i, s] of svcs.entries()) {
      const row = { stylist_id: st.id, category: s.category || "Services", name: s.name || "Service", mins: Math.max(5, Math.round((+s.mins || 30) / 5) * 5), price: +s.price || 0,
        price_to: s.price_to ? +s.price_to : null, deposit: +s.deposit || 0, colour: !!s.colour, wedding: !!s.wedding, active: s.active !== false, sort: i * 10,
        ...(hasDesc ? { description: (s.description || "").trim().slice(0, 300) } : {}),
        ...(hasRebook ? { rebook_weeks: s.rebook_weeks === "" || s.rebook_weeks == null ? null : +s.rebook_weeks } : {}) };
      const r = s.id ? await supabase.from("services").update(row).eq("id", s.id) : await supabase.from("services").insert(row);
      if (r.error) { setSaving(false); return toast(errText(r.error)); }
    }
    setSt(s2); await reload(); setSaving(false); toast("Saved. Your booking page is updated.");
  }
  async function removeSvc(i) {
    const s = svcs[i];
    if (s.id) { const { error } = await supabase.from("services").delete().eq("id", s.id); if (error) return toast(errText(error)); await reload(); }
    else setSvcs(svcs.filter((_, j) => j !== i));
  }
  const set = k => e => setP({ ...p, [k]: e.target.value });
  return (
    <div className="rows" style={{ gap: 18 }}>
      {"visit_mode" in st && <WhereYouWork st={st} setSt={setSt} />}
      <Deposits st={st} setSt={setSt} />
      <TapToPay />
      <div className="panel"><h3>Booking rules</h3>
        <p className="note">Your name, logo, photos and links are on the <b>My page</b> tab.</p><div className="grid2">
        <label className="f" htmlFor="p-cancel">Free cancellation up to (hours before)<input className="inp" id="p-cancel" type="number" min="0" value={p.cancel_hours} onChange={set("cancel_hours")} /></label>
        <label className="f" htmlFor="p-notice">Minimum notice for online bookings (hours)<input className="inp" id="p-notice" type="number" min="0" value={p.min_notice_hours} onChange={set("min_notice_hours")} /></label>
        <label className="f" htmlFor="p-ahead">How far ahead clients can book (days)<input className="inp" id="p-ahead" type="number" min="7" value={p.days_ahead} onChange={set("days_ahead")} /></label>
      </div></div>
      {"reminder_hours" in st && <Reminders st={st} p={p} setP={setP} />}
      {hasFollow && <FollowUps p={p} setP={setP} />}
      <div className="panel"><h3>Opening hours</h3><div className="hours-grid">
        {[1, 2, 3, 4, 5, 6, 0].map(d => { const v = hours[d]; return <div key={d} className="card">
          <label className="check" htmlFor={"h-on-" + d}><input type="checkbox" id={"h-on-" + d} checked={!!v} onChange={e => setHours({ ...hours, [d]: e.target.checked ? ["10:00", "18:00"] : null })} /><b>{DAYS[d]}</b></label>
          {v && <div className="row"><input className="inp mono" type="time" value={v[0]} aria-label={DAYS[d] + " opens"} onChange={e => setHours({ ...hours, [d]: [e.target.value, v[1]] })} />
            <input className="inp mono" type="time" value={v[1]} aria-label={DAYS[d] + " closes"} onChange={e => setHours({ ...hours, [d]: [v[0], e.target.value] })} /></div>}</div>; })}
      </div></div>
      <div className="panel"><div className="sec-h"><h3>Services & prices</h3><button className="btn small" onClick={() => setSvcs([...svcs, { category: svcs[svcs.length - 1]?.category || "Services", name: "", mins: 60, price: 0, deposit: 0, active: true }])}>+ Add service</button></div>
        <div className="tbl-wrap"><table><thead><tr><th>Category</th><th>Service</th><th>Mins</th><th>Price £</th><th>Up to £</th><th>Deposit £</th>{hasRebook && <th>Rebook after</th>}<th>Patch test</th><th>Wedding</th><th>Show</th><th /></tr></thead><tbody>
          {svcs.map((s, i) => <tr key={s.id || "n" + i}>
            <td><input className="inp" value={s.category} onChange={e => upd(i, "category", e.target.value)} aria-label="Category" /></td>
            <td><input className="inp wide" value={s.name} onChange={e => upd(i, "name", e.target.value)} aria-label="Service name" />
              {hasDesc && <input className="inp wide desc" maxLength={300} placeholder="Short description (optional)" value={s.description || ""} onChange={e => upd(i, "description", e.target.value)} aria-label={"Description for " + (s.name || "service")} />}</td>
            <td><input className="inp num tnum" type="number" step="5" min="5" value={s.mins} onChange={e => upd(i, "mins", e.target.value)} aria-label="Minutes" /></td>
            <td><input className="inp num tnum" type="number" min="0" value={s.price} onChange={e => upd(i, "price", e.target.value)} aria-label="Price" /></td>
            <td><input className="inp num tnum" type="number" min="0" value={s.price_to ?? ""} onChange={e => upd(i, "price_to", e.target.value)} aria-label="Price up to" /></td>
            <td><input className="inp num tnum" type="number" min="0" value={s.deposit} onChange={e => upd(i, "deposit", e.target.value)} aria-label="Deposit" /></td>
            {hasRebook && <td><select className="inp" value={s.rebook_weeks ?? ""} onChange={e => upd(i, "rebook_weeks", e.target.value)} aria-label={"Rebook reminder for " + (s.name || "service")} disabled={!!s.wedding}>
              {!s.id && <option value="">Suggest</option>}<option value="0">Off</option>{[3, 4, 5, 6, 8, 10, 12, 16, 26].map(w => <option key={w} value={w}>{w} weeks</option>)}</select></td>}
            <td><input type="checkbox" checked={!!s.colour} onChange={e => upd(i, "colour", e.target.checked)} aria-label="Needs patch test" /></td>
            <td><input type="checkbox" checked={!!s.wedding} onChange={e => upd(i, "wedding", e.target.checked)} aria-label="Wedding request" /></td>
            <td><input type="checkbox" checked={s.active !== false} onChange={e => upd(i, "active", e.target.checked)} aria-label="Show on booking page" /></td>
            <td><button className="btn small danger" onClick={() => removeSvc(i)} aria-label={"Delete " + s.name}>✕</button></td>
          </tr>)}
        </tbody></table></div>
        {hasDesc && aiOn && <div className="btnrow"><button className="btn small" disabled={writing} onClick={writeDescriptions}>{writing ? "Writing…" : "✨ Write descriptions for me"}</button><span className="mini-note">Fills in services with no description. Uses 1 AI write.</span></div>}
        <p className="note">{hasRebook ? "Rebook after: how many weeks after a visit the client is emailed a reminder to book that service again (Off for none). " : ""}"Up to" shows a price range such as £180–£200. Wedding services are booked by request. Untick Show to hide a service without deleting it.</p>
      </div>
      <div className="btnrow"><button className="btn primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button></div>
    </div>
  );
}
