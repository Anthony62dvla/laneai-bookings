import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { addDays, dow, dur, fmtDay, fmtT, money, priceLabel, slotsFor, todayKey, toMin } from "../lib/time";
import { Modal, SheetHead, Spinner, toast } from "../components/ui";
import { api } from "../lib/api";
import { InstallBanner, InstallButton } from "../components/InstallApp";
import { applyIdentity, brandProps, darkLogoOf, headlineOf } from "../lib/brand";
import Site from "./Site";
import { lookupPostcode, tidyPostcode } from "../lib/geo";
import { RatingLine, ReviewList, useReviews } from "../components/Reviews";

// Until 005_self_serve.sql has run, the salon page link is only known here.
const LEGACY_SITES = { emvee: "meggi" };

const notify = body => fetch("/api/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});

export default function Booking() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const [loadErr, setLoadErr] = useState("");
  const [st, setSt] = useState(null);
  const [services, setServices] = useState([]);
  const [busy, setBusy] = useState([]);
  const [state, setState] = useState("loading");
  const [step, setStep] = useState(1);
  const [svcId, setSvcId] = useState(null);
  const [day, setDay] = useState(null);
  const [time, setTime] = useState(null);
  const [done, setDone] = useState(null);
  const [modal, setModal] = useState(null);
  const [siteFor, setSiteFor] = useState(null);
  // A freed time from a waitlist email (?day=YYYY-MM-DD&t=minutes), shown first so the client can grab it.
  const [offer, setOffer] = useState(null);
  const reviews = useReviews(st?.slug);
  // Mobile stylists: where the appointment happens. away = at the client's address.
  const [visit, setVisit] = useState({ away: null, postcode: "", lat: null, lng: null, ok: false });
  const navigate = useNavigate();

  async function loadBusy(s) {
    const from = todayKey(), to = addDays(from, s.days_ahead || 42);
    const { data } = await supabase.rpc("public_busy", { p_slug: slug, p_from: from, p_to: to });
    setBusy(data || []);
  }
  useEffect(() => {
    setState("loading");
    (async () => {
      const { data: s, error } = await supabase.from("stylists").select("*").eq("slug", slug).eq("active", true).maybeSingle();
      if (error) { console.error("Could not load stylist", error); setLoadErr(error.message || String(error)); }
      if (!s) {
        // Maybe it's a salon page link (e.g. /emvee) or an old booking link that has moved.
        const { data: r, error: e2 } = await supabase.rpc("resolve_link", { p: slug });
        const hit = r?.[0] || (e2 && LEGACY_SITES[slug] ? { slug: LEGACY_SITES[slug], kind: "site" } : null);
        if (hit?.kind === "site") { setSiteFor(hit.slug); return setState("site"); }
        if (hit?.kind === "moved") return navigate(`/${hit.slug}${location.search}`, { replace: true });
        return setState("missing");
      }
      const { data: sv } = await supabase.from("services").select("*").eq("stylist_id", s.id).eq("active", true).order("sort");
      setSt(s); setServices(sv || []); await loadBusy(s); setState("ready");
      if (params.get("wedding") && (sv || []).some(x => x.wedding)) setModal({ type: "wedding", pre: null });
      // Links from emails: ?svc= (book this service again) and ?day=&t= (a time that just opened)
      const pDay = params.get("day"), pT = params.get("t");
      const okDay = /^\d{4}-\d{2}-\d{2}$/.test(pDay || "") && pDay >= todayKey() ? pDay : null;
      if (okDay) setOffer({ day: okDay, t: /^\d{1,4}$/.test(pT || "") ? Number(pT) : null });
      const pre = (sv || []).find(x => x.id === params.get("svc") && !x.wedding);
      if (pre) { setSvcId(pre.id); setDay(okDay); setStep(2); }
      document.title = `Book with ${s.business_name}`;
      applyIdentity(s);
    })();
  }, [slug]);

  const svc = services.find(x => x.id === svcId);
  const go = n => { setStep(n); window.scrollTo(0, 0); };

  if (state === "loading") return <Spinner />;
  if (state === "site") return <Site slug={siteFor} />;
  if (state === "missing") return <div className="center"><div className="card"><h2>Page not found</h2><p className="muted">This booking link isn't active. Check the link in the stylist's Instagram bio.</p>{loadErr && <p className="mini-note">Details: {loadErr}</p>}</div></div>;

  return (
    <div {...brandProps(st, "phone wrap")}>
      {step === 1 ? <Hero st={st} stats={reviews.stats} /> : <div style={{ paddingTop: 18 }}><button className="linkbtn" onClick={() => go(step === 4 ? 1 : step - 1)}>← Back</button></div>}
      <section className="sec">
        {step < 4 && <Steps step={step} />}
        {step === 1 && offer && <div className="picked offer"><div><b>A spot just opened</b><div className="note">{fmtDay(offer.day, { weekday: "long", day: "numeric", month: "long" })}{offer.t != null ? ` at ${fmtT(offer.t)}` : ""}. Pick a service to book it. First to book gets it.</div></div></div>}
        {step === 1 && <ServiceList services={services} st={st} onPick={id => { setSvcId(id); setTime(null); setDay(offer?.day || null); go(2); }} onWedding={id => setModal({ type: "wedding", pre: id })} />}
        {step === 1 && <ReviewList {...reviews} className="reviews-booking" />}
        {step === 2 && svc && <TimeStep st={st} svc={svc} busy={busy} day={day} offer={offer} setDay={setDay} slug={slug} visit={visit} setVisit={setVisit} onPick={t => { setTime(t); go(3); }} onChange={() => go(1)} onWait={() => setModal({ type: "wait" })} />}
        {step === 3 && svc && <Details st={st} svc={svc} day={day} time={time} slug={slug} visit={visit}
          onBooked={async r => { setDone(r); notify({ type: "booking", token: r.manage_token }); await loadBusy(st); go(4); }}
          onTaken={async () => { toast("Sorry, that time was just taken. Please pick another."); await loadBusy(st); go(2); }} />}
        {step === 4 && done && <Done st={st} svc={svc} day={day} time={time} done={done} visit={visit} onAgain={() => { setSvcId(null); setDone(null); go(1); }} />}
      </section>
      {step === 4 && <InstallBanner who="client" name={st.business_name} />}
      {step === 1 && <InstallButton who="client" name={st.business_name} className="ia-foot">📲 Save {st.business_name} to your home screen</InstallButton>}
      <p className="footer-note">Bookings by Lane AI · <a href="/privacy">Privacy</a></p>
      {modal?.type === "wait" && <Waitlist slug={slug} svc={svc} st={st} onClose={() => setModal(null)} />}
      {modal?.type === "wedding" && <Wedding slug={slug} st={st} services={services.filter(s => s.wedding)} pre={modal.pre} onClose={() => setModal(null)} />}
    </div>
  );
}

function Hero({ st, stats }) {
  return (
    <section className="hero">
      {st.logo_url ? (
        <div className="brand">
          <img className="logo logo-l" src={st.logo_url} alt={st.business_name} />
          <img className="logo logo-d" src={darkLogoOf(st)} onError={e => { e.currentTarget.src = st.logo_url; }} alt="" />
          <h1 className="sr">{st.business_name}</h1>
          <div className="meta">{st.instagram && <span>{st.instagram}</span>}{st.area && <span>{st.area}</span>}</div>
        </div>
      ) : (
        <div className="hero-row"><div className="avatar" aria-hidden="true">{st.business_name[0]}</div>
          <div><h1>{st.business_name}</h1>{headlineOf(st) !== st.business_name && <p className="muted">{headlineOf(st)}</p>}<div className="meta">{st.instagram && <span>{st.instagram}</span>}{st.area && <span>{st.area}</span>}</div></div></div>
      )}
      {st.tagline && <p>{st.tagline}</p>}
      <RatingLine stats={stats} />
      <div className="trust">{(st.visit_mode === "mobile" || st.visit_mode === "both") && <span>{st.visit_mode === "mobile" ? "Comes to you" : "Salon or at your home"}</span>}<span>No app or account needed</span><span>Live availability</span><span>Free changes up to {st.cancel_hours}h before</span></div>
      {st.gallery?.length > 0 && <div className="gallery" aria-label="Recent work">{st.gallery.slice(0, 9).map((g, i) => <div key={i}><img src={g.src} alt={g.label || "Recent work"} loading="lazy" />{g.label && <span>{g.label}</span>}</div>)}</div>}
    </section>
  );
}

function Steps({ step }) {
  const names = ["Service", "Time", "Details"];
  return <div className="steps" aria-label={`Step ${step} of 3`}>{names.map((n, i) => <i key={n} className={i < step ? "on" : ""} />)}<span>Step {step} of 3 · {names[step - 1]}</span></div>;
}

function ServiceList({ services, st, onPick, onWedding }) {
  const cats = [...new Set(services.map(s => s.category))];
  return (
    <>
      <div className="sec-h"><h2>Choose a service</h2></div>
      {cats.length > 1 && <div className="days" role="group" aria-label="Jump to category">{cats.map((c, i) =>
        <button key={c} className="chip" style={{ flex: "none", border: "1px solid var(--line)", padding: "6px 12px", fontSize: ".82rem" }}
          onClick={() => document.getElementById("cat-" + i)?.scrollIntoView({ behavior: "smooth" })}>{c}</button>)}</div>}
      {cats.map((c, i) => (
        <div key={c} style={{ display: "grid", gap: 12 }}>
          <div className="cat-title" id={"cat-" + i} style={{ scrollMarginTop: 20 }}>{c}</div>
          {services.some(s => s.category === c && s.wedding) && (
            <div className="picked" style={{ background: "var(--plum-soft)" }}>
              <div><b>Getting married?</b><div className="note">{st.stylist_name} comes to you on the morning, early starts included. Send the date and who needs what.</div></div>
              <button className="btn small" onClick={() => onWedding(null)}>Request a date</button>
            </div>
          )}
          {services.filter(s => s.category === c).map(s => (
            <button key={s.id} className="svc" onClick={() => s.wedding ? onWedding(s.id) : onPick(s.id)}>
              <span className="nm">{s.name}</span><span className="pr">{priceLabel(s)}</span>
              {s.description && <span className="ds">{s.description}</span>}
              <span className="sub"><span>{dur(s.mins)}</span>
                {s.deposit > 0 && <span className="chip dep">{money(s.deposit)} deposit</span>}
                {s.colour && <span className="chip col">Patch test needed</span>}
                {s.wedding && <span className="chip new">On location · request a date</span>}</span>
            </button>
          ))}
        </div>
      ))}
    </>
  );
}

// Mobile stylists: before showing times, ask where (for "both") and check the client's postcode is in the travel area.
const isMobile = st => st.visit_mode === "mobile" || st.visit_mode === "both";
const visitAway = (st, visit) => st.visit_mode === "mobile" || (st.visit_mode === "both" && visit.away === true);

function WherePicker({ st, slug, visit, setVisit }) {
  const [pc, setPc] = useState(visit.postcode);
  const [err, setErr] = useState("");
  const [checking, setChecking] = useState(false);
  const away = visitAway(st, visit);
  const salonLabel = st.area ? `At ${st.business_name}, ${st.area}` : `At ${st.business_name}`;
  async function check(e) {
    e.preventDefault(); setErr("");
    const tidy = tidyPostcode(pc);
    if (!tidy) return setErr("Please type a full UK postcode, like CF10 1AA.");
    setChecking(true);
    let hit = null, offline = false;
    try { hit = await lookupPostcode(tidy); } catch { offline = true; }
    if (!hit && !offline) { setChecking(false); return setErr("We couldn't find that postcode. Please check it."); }
    if (hit) {
      const { data: ok, error } = await supabase.rpc("travel_ok", { p_slug: slug, p_lat: hit.lat, p_lng: hit.lng });
      if (!error && ok === false) { setChecking(false); return setErr(`Sorry, ${hit.postcode} is outside the area ${st.stylist_name} travels to.${st.instagram ? ` Message ${st.instagram} to ask.` : ""}`); }
    }
    setChecking(false);
    setVisit({ ...visit, away: true, postcode: hit?.postcode || tidy, lat: hit?.lat ?? null, lng: hit?.lng ?? null, place: hit?.place || "", ok: true });
  }
  if (away && visit.ok) return (
    <div className="picked"><div><b>{st.stylist_name} comes to you</b><div className="note">{visit.postcode}{visit.place ? ` · ${visit.place}` : ""}</div></div>
      <button className="linkbtn" onClick={() => setVisit({ ...visit, ok: false })}>Change</button></div>);
  return (
    <div className="card rows">
      <b>Where would you like your appointment?</b>
      {st.visit_mode === "both" && <div className="btnrow" role="group" aria-label="Where">
        <button className={"btn" + (visit.away === false ? " primary" : "")} aria-pressed={visit.away === false} onClick={() => setVisit({ ...visit, away: false, ok: true })}>{salonLabel}</button>
        <button className={"btn" + (visit.away === true ? " primary" : "")} aria-pressed={visit.away === true} onClick={() => setVisit({ ...visit, away: true, ok: false })}>{st.stylist_name} comes to me</button>
      </div>}
      {away && <form className="rows" onSubmit={check} noValidate>
        <label className="f" htmlFor="v-pc">{st.visit_mode === "mobile" ? `${st.stylist_name} comes to you. ` : ""}Your postcode<input className="inp mono" id="v-pc" autoComplete="postal-code" placeholder="e.g. CF10 1AA" value={pc} onChange={e => setPc(e.target.value)} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary" type="submit" disabled={checking}>{checking ? "Checking…" : "Show times"}</button>
      </form>}
    </div>
  );
}

function TimeStep({ st, svc, busy, day, setDay, slug, visit, setVisit, onPick, onChange, onWait, offer }) {
  const t0 = todayKey();
  const away = visitAway(st, visit);
  const ready = !isMobile(st) || (visit.ok && (st.visit_mode !== "both" || visit.away !== null));
  const days = useMemo(() => Array.from({ length: st.days_ahead || 42 }, (_, i) => addDays(t0, i)), [t0, st.days_ahead]);
  const counts = useMemo(() => Object.fromEntries(days.map(k => [k, slotsFor(st, k, svc.mins, busy, 15, { away }).length])), [days, busy, svc, st, away]);
  const sel = day || days.find(k => counts[k] > 0) || t0;
  useEffect(() => { if (!day) setDay(sel); }, []); // eslint-disable-line
  // Mobile visits: days the stylist is already working near this client come first (less driving for everyone).
  const [near, setNear] = useState(() => new Set());
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!away || visit.lat == null || !visit.ok) { setNear(new Set()); return; }
    let live = true;
    supabase.rpc("nearby_days", { p_slug: slug, p_lat: visit.lat, p_lng: visit.lng, p_from: days[0], p_to: days[days.length - 1] })
      .then(({ data, error }) => { if (live && !error) setNear(new Set((data || []).map(r => String(r.day).slice(0, 10)))); });
    return () => { live = false; };
  }, [away, visit.lat, visit.lng, visit.ok, slug, days]);
  const nearOpen = days.filter(k => near.has(k) && counts[k] > 0);
  useEffect(() => { if (!picked && !offer?.day && nearOpen.length) setDay(nearOpen[0]); }, [near]); // eslint-disable-line
  const pickDay = k => { setPicked(true); setDay(k); };
  const slots = slotsFor(st, sel, svc.mins, busy, 15, { away });
  if (!ready) return (<>
    <div className="picked"><div><b>{svc.name}</b><div className="note">{dur(svc.mins)} · {priceLabel(svc)}</div></div><button className="linkbtn" onClick={onChange}>Change</button></div>
    <WherePicker st={st} slug={slug} visit={visit} setVisit={setVisit} />
  </>);
  const group = (label, arr) => arr.length > 0 && <><div className="cat-title">{label}</div><div className="slots">{arr.map(t => <button key={t} className="slot" onClick={() => onPick(t)}>{fmtT(t)}</button>)}</div></>;
  return (
    <>
      <div className="picked"><div><b>{svc.name}</b><div className="note">{dur(svc.mins)} · {priceLabel(svc)}</div></div><button className="linkbtn" onClick={onChange}>Change</button></div>
      {isMobile(st) && <WherePicker st={st} slug={slug} visit={visit} setVisit={setVisit} />}
      <h2>Pick a time</h2>
      {nearOpen.length > 0 && <p className="note near-note">📍 {st.stylist_name} is already working near you on the days marked <b>Nearby</b>. They're the easiest days to fit you in.</p>}
      <div className="days" role="group" aria-label="Dates">{days.map(k => {
        const open = !!st.hours?.[String(dow(k))];
        return <button key={k} className={"day" + (near.has(k) && counts[k] ? " near" : "")} aria-pressed={k === sel} disabled={!open} onClick={() => pickDay(k)}>
          <small>{fmtDay(k, { weekday: "short" })}</small><b>{Number(k.slice(8))}</b><em>{!open ? "Closed" : counts[k] ? (near.has(k) ? "Nearby" : counts[k] + " free") : "Full"}</em></button>;
      })}</div>
      <div className="muted" style={{ fontSize: ".88rem" }}>{fmtDay(sel, { weekday: "long", day: "numeric", month: "long" })}</div>
      {offer?.t != null && offer.day === sel && (slotsFor(st, sel, svc.mins, busy, 5, { away }).includes(offer.t)
        ? <div className="picked offer"><div><b>This time just opened: {fmtT(offer.t)}</b><div className="note">First to book gets it.</div></div><button className="btn primary small" onClick={() => onPick(offer.t)}>Book {fmtT(offer.t)}</button></div>
        : <p className="note">Sorry, the {fmtT(offer.t)} slot has gone, or is too short for this service. Here are the other free times.</p>)}
      {slots.length ? <>{group("Morning", slots.filter(t => t < 720))}{group("Afternoon", slots.filter(t => t >= 720 && t < 1020))}{group("Evening", slots.filter(t => t >= 1020))}
        <button className="linkbtn" style={{ justifySelf: "start" }} onClick={onWait}>Can't see a time that works? Join the waitlist</button></>
        : <div className="empty"><b>No times left this day</b><p className="note">Join the waitlist and you'll get an email the moment a time opens up.</p><button className="btn" onClick={onWait}>Join the waitlist</button></div>}
    </>
  );
}

function Details({ st, svc, day, time, slug, visit, onBooked, onTaken }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", instagram: "", notes: "", address: "" });
  const away = visitAway(st, visit);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [payLink, setPayLink] = useState("");
  const bankDep = svc.deposit > 0 && st.deposit_method === "manual" && st.manual_ready;   // pay by bank transfer / link, stylist confirms
  const cardDep = svc.deposit > 0 && st.deposit_method !== "manual" && st.stripe_ready;    // pay by card on Stripe
  const needsDep = bankDep || cardDep;
  const set = k => e => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (!f.name.trim() || !f.phone.trim()) return setErr("Add your name and mobile so we can confirm your booking.");
    if (away && !f.address.trim()) return setErr(`Add your address so ${st.stylist_name} knows where to come.`);
    setBusy(true); setErr("");
    // where the appointment is (only sent to stylists who offer home visits, so this works before the 007 update too)
    const where = isMobile(st) ? { p_at_client: away, p_address: away ? f.address : "", p_postcode: away ? visit.postcode : "", p_lat: away ? visit.lat : null, p_lng: away ? visit.lng : null } : {};
    const { data, error } = await supabase.rpc("create_booking", { p_slug: slug, p_service: svc.id, p_day: day, p_start: time,
      p_name: f.name, p_phone: f.phone, p_email: f.email, p_instagram: f.instagram, p_notes: f.notes, p_source: "Booking link", ...where });
    if (error) { setBusy(false); const m = errText(error); if (/taken/i.test(m)) return onTaken(); return setErr(m); }
    const r = data[0];
    if (bankDep) {   // show how to pay on their booking page; it also covers the case where the deposit turned out not to be needed
      await api("/api/notify", { type: "booking", token: r.manage_token });
      window.location.href = `/b/${r.manage_token}`; return;
    }
    if (cardDep) {
      const pay = await api("/api/deposit/checkout", { token: r.manage_token });
      if (pay.url) { window.location.href = pay.url; return; }   // off to Stripe's secure payment page
      if (pay.status !== "booked") { setBusy(false); setPayLink(`/b/${r.manage_token}`); return setErr(pay.error || "We couldn't open the payment page."); }
    }
    setBusy(false);
    onBooked({ ...r, name: f.name, email: f.email });
  }
  return (
    <>
      <div className="card"><div className="rows">
        <div className="row"><span><b>{svc.name}</b></span><span>{priceLabel(svc)}</span></div>
        <div className="row muted"><span>{fmtDay(day, { weekday: "long", day: "numeric", month: "long" })}</span><span className="mono">{fmtT(time)}–{fmtT(time + svc.mins)}</span></div>
        {away && <div className="row muted"><span>At your address</span><span className="mono">{visit.postcode}</span></div>}
        {svc.price_to && <p className="note">Final price depends on length and thickness, confirmed on the day.</p>}
        {needsDep ? <>
          <div className="row total"><span>Deposit to pay now</span><span>{money(svc.deposit)}</span></div>
          <div className="row muted"><span>Rest on the day</span><span>{svc.price > svc.deposit ? (svc.price_to ? "from " : "") + money(svc.price - svc.deposit) : "£0"}</span></div>
        </> : <div className="row total"><span>Pay on the day</span><span>{priceLabel(svc)}</span></div>}
      </div></div>
      <h2>Your details</h2>
      <form className="rows" onSubmit={submit} noValidate>
        <label className="f" htmlFor="f-name">Name<input className="inp" id="f-name" autoComplete="name" value={f.name} onChange={set("name")} /></label>
        <label className="f" htmlFor="f-phone">Mobile<input className="inp" id="f-phone" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} /></label>
        {away && <label className="f" htmlFor="f-addr">Address {st.stylist_name} should come to<input className="inp" id="f-addr" autoComplete="street-address" placeholder="House number and street, flat, town" value={f.address} onChange={set("address")} />
          <span className="note">Postcode: <b className="mono">{visit.postcode}</b>. Add parking or access tips in the box below.</span></label>}
        <label className="f" htmlFor="f-email">Email for your confirmation (optional)<input className="inp" id="f-email" type="email" autoComplete="email" value={f.email} onChange={set("email")} />
          {(st.rebook_on || st.reviews_on) && <span className="note">{st.stylist_name} may also email you when it's time to book again{st.reviews_on ? ", and ask how your visit went" : ""}. Every email has a link to stop them.</span>}</label>
        <label className="f" htmlFor="f-ig">Instagram handle (optional)<input className="inp" id="f-ig" placeholder="@yourname" value={f.instagram} onChange={set("instagram")} /></label>
        <label className="f" htmlFor="f-notes">Anything {st.stylist_name} should know? (optional)<textarea className="inp" id="f-notes" placeholder="e.g. inspiration pics in my DMs, sensitive scalp" value={f.notes} onChange={set("notes")} /></label>
        {svc.colour && <p className="note">Colour needs a quick patch test at least 48 hours before. {st.stylist_name} will arrange it with you, unless you've had one in the last 6 months.</p>}
        {bankDep ? <p className="note">Next you'll see how to pay the {money(svc.deposit)} deposit to {st.stylist_name} by bank transfer. Your time is held for {st.manual_hold_hours || 24} hours while you pay, and {st.stylist_name} confirms once it arrives. Cancel up to {st.cancel_hours} hours before and it's refunded.</p>
          : cardDep ? <p className="note">You'll pay the {money(svc.deposit)} deposit on a secure Stripe page, straight to {st.stylist_name}. Your time is held for 30 minutes while you pay. Cancel up to {st.cancel_hours} hours before and the deposit is refunded.</p>
          : <>{svc.deposit > 0 && <p className="note">{st.stylist_name} may ask for a {money(svc.deposit)} deposit to secure this booking.</p>}
            <p className="note">Free changes up to {st.cancel_hours} hours before, using the link in your confirmation.</p></>}
        {err && <p className="err" role="alert">{err}{payLink && <> Your time is held for now. <a href={payLink}>Try paying again</a>.</>}</p>}
        <button className="btn primary block" type="submit" disabled={busy || !!payLink}>{busy ? (cardDep ? "Opening payment…" : "Booking…") : bankDep ? `Book and pay ${money(svc.deposit)} deposit` : cardDep ? `Continue to pay ${money(svc.deposit)} deposit` : "Confirm booking"}</button>
      </form>
    </>
  );
}

function Done({ st, svc, day, time, done, visit, onAgain }) {
  const link = `${location.origin}/b/${done.manage_token}`;
  return (
    <>
      <div className="card" style={{ justifyItems: "start" }}>
        <div className="done-badge" aria-hidden="true">✓</div>
        <h2>You're booked in, {done.name.split(" ")[0]}</h2>
        <div className="rows" style={{ width: "100%" }}>
          <div className="row"><span>{svc.name}</span><span>{priceLabel(svc)}</span></div>
          <div className="row muted"><span>{fmtDay(day, { weekday: "short", day: "numeric", month: "short" })} at {fmtT(time)}</span><span>{dur(svc.mins)}</span></div>
          {visitAway(st, visit) ? <div className="row muted"><span>{st.stylist_name} comes to you</span><span className="mono">{visit.postcode}</span></div>
            : st.area && <div className="row muted"><span>{st.area}</span><span /></div>}
        </div>
      </div>
      <div className="card">
        <b>Need to change it?</b>
        <p className="note">Save this link. You can cancel free up to {st.cancel_hours} hours before.{done.email ? " We've also emailed it to you." : ""}</p>
        <a href={link} className="formula" style={{ color: "var(--accent)" }}>{link}</a>
      </div>
      <div className="btnrow"><button className="btn" onClick={onAgain}>Book something else</button></div>
    </>
  );
}

function Waitlist({ slug, svc, st, onClose }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", pref: "Any time" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (!f.name.trim() || !f.phone.trim()) return setErr("Add your name and mobile number.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return setErr("Add your email so we can tell you the moment a time opens.");
    let { error } = await supabase.rpc("join_waitlist", { p_slug: slug, p_service: svc?.id || null, p_name: f.name, p_phone: f.phone, p_preference: f.pref, p_email: f.email.trim() });
    // before the 009 database update, the waitlist has no email
    if (error && /p_email|function/i.test(error.message || "")) ({ error } = await supabase.rpc("join_waitlist", { p_slug: slug, p_service: svc?.id || null, p_name: f.name, p_phone: f.phone, p_preference: f.pref }));
    if (error) return setErr(errText(error));
    notify({ type: "waitlist", slug }); setOk(true);
  }
  return (
    <Modal onClose={onClose} label="Join the waitlist">
      <SheetHead title={ok ? "You're on the waitlist" : "Join the waitlist"} sub={ok ? `We'll email you the moment a time that suits you opens up. Be quick: the first to book gets it.` : `${svc ? svc.name + ". " : ""}When someone cancels, we'll email you straight away with a link to grab the time.`} onClose={onClose} />
      {ok ? <button className="btn primary" onClick={onClose}>Done</button> : (
        <form className="rows" onSubmit={submit} noValidate>
          <label className="f" htmlFor="wl-name">Name<input className="inp" id="wl-name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
          <label className="f" htmlFor="wl-phone">Mobile<input className="inp" id="wl-phone" type="tel" autoComplete="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
          <label className="f" htmlFor="wl-email">Email, for free-slot alerts<input className="inp" id="wl-email" type="email" autoComplete="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
          <label className="f" htmlFor="wl-when">When suits you?<select className="inp" id="wl-when" value={f.pref} onChange={e => setF({ ...f, pref: e.target.value })}>
            {["Any time", "Weekday mornings", "Weekday afternoons", "Evenings", "Saturdays"].map(o => <option key={o}>{o}</option>)}</select></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary block" type="submit">Add me to the waitlist</button>
        </form>
      )}
    </Modal>
  );
}

function Wedding({ slug, st, services, pre, onClose }) {
  const [q, setQ] = useState(Object.fromEntries(services.map(s => [s.id, s.id === pre ? 1 : 0])));
  const [f, setF] = useState({ day: addDays(todayKey(), 120), ready: "11:00", venue: "", name: "", phone: "", email: "", notes: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false);
  const items = services.filter(s => q[s.id] > 0);
  const total = items.reduce((n, s) => n + s.price * q[s.id], 0), mins = items.reduce((n, s) => n + s.mins * q[s.id], 0), deposit = items.reduce((n, s) => n + s.deposit * q[s.id], 0);
  const start = Math.max(0, toMin(f.ready || "11:00") - mins - 15);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (!items.length) return setErr("Add at least one person under Who needs what.");
    if (!f.day || !f.name.trim() || !f.phone.trim()) return setErr("Add the wedding date, your name and your mobile.");
    setBusy(true);
    const { error } = await supabase.rpc("request_wedding", { p_slug: slug, p_name: f.name, p_phone: f.phone, p_email: f.email, p_day: f.day, p_ready: f.ready, p_venue: f.venue,
      p_items: items.map(s => ({ service_id: s.id, qty: q[s.id] })), p_notes: f.notes });
    setBusy(false);
    if (error) return setErr(errText(error));
    notify({ type: "wedding", slug }); setOk(true);
  }
  if (ok) return (
    <Modal onClose={onClose} label="Request sent">
      <SheetHead title="Request sent" onClose={onClose} />
      <p>{st.stylist_name} will check {fmtDay(f.day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} and reply within 24 hours with your quote and how to pay the deposit. Your date is held once the deposit is paid.</p>
      <button className="btn primary" onClick={onClose}>Done</button>
    </Modal>
  );
  return (
    <Modal onClose={onClose} label="Request your wedding day">
      <SheetHead title="Request your wedding day" sub={`${st.stylist_name} comes to you on the morning. Send the date and who needs what, and you'll get a reply within 24 hours. Nothing to pay now.`} onClose={onClose} />
      <form className="rows" onSubmit={submit} noValidate>
        <div className="grid2">
          <label className="f" htmlFor="w-date">Wedding date<input className="inp" type="date" id="w-date" min={todayKey()} value={f.day} onChange={set("day")} /></label>
          <label className="f" htmlFor="w-ready">Everyone ready by<input className="inp" type="time" id="w-ready" value={f.ready} onChange={set("ready")} /></label>
        </div>
        <label className="f" htmlFor="w-venue">Where are you getting ready?<input className="inp" id="w-venue" placeholder="Venue, home address or postcode" value={f.venue} onChange={set("venue")} /></label>
        <div className="cat-title">Who needs what</div>
        {services.map(s => (
          <div key={s.id} className="row" style={{ alignItems: "center" }}>
            <label htmlFor={"w-q-" + s.id} style={{ fontSize: ".92rem" }}>{s.name}<br /><span className="note">{money(s.price)} each · {dur(s.mins)}</span></label>
            <input className="inp tnum" style={{ width: 72, flex: "none" }} type="number" min="0" max="15" id={"w-q-" + s.id} value={q[s.id]} onChange={e => setQ({ ...q, [s.id]: Math.max(0, Math.floor(+e.target.value || 0)) })} />
          </div>
        ))}
        <div className="card" aria-live="polite">{mins ? <>
          <div className="row"><span>Estimated total</span><b className="tnum">{money(total)}</b></div>
          <p className="muted" style={{ fontSize: ".9rem" }}>About {dur(mins)} of styling, so {st.stylist_name} would start around <span className="mono">{fmtT(start)}</span>.</p>
          <p className="note">Travel and very early starts may be added to the quote.{deposit ? ` A deposit of about ${money(deposit)} secures the date.` : ""}</p></>
          : <p className="note">Add at least one person above to see an estimate.</p>}</div>
        <label className="f" htmlFor="w-name">Your name<input className="inp" id="w-name" autoComplete="name" value={f.name} onChange={set("name")} /></label>
        <div className="grid2">
          <label className="f" htmlFor="w-phone">Mobile<input className="inp" id="w-phone" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} /></label>
          <label className="f" htmlFor="w-email">Email (optional)<input className="inp" id="w-email" type="email" autoComplete="email" value={f.email} onChange={set("email")} /></label>
        </div>
        <label className="f" htmlFor="w-notes">Anything else? (optional)<textarea className="inp" id="w-notes" placeholder="Styles you like, trial dates, timings for photos" value={f.notes} onChange={set("notes")} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary block" type="submit" disabled={busy}>{busy ? "Sending…" : `Send request to ${st.stylist_name}`}</button>
      </form>
    </Modal>
  );
}
