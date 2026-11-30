// Mobile stylists: "Where you work" settings, the day's route with Google Maps, and days that are near a new client.
// Everything here is free: postcodes.io for postcodes, plain Google Maps links (no API key).
import { useEffect, useMemo, useState } from "react";
import { supabase, errText } from "../lib/supabase";
import { toast } from "./ui";
import { addDays, dow, fmtDay, fmtT, todayKey } from "../lib/time";
import { appleDirectionsLink, directionsLink, driveMins, isApple, wazeLink, lookupPostcode, mapLink, miles, milesText, outward, routeLink, tidyPostcode } from "../lib/geo";

export const offersVisits = st => st?.visit_mode === "mobile" || st?.visit_mode === "both";
const placeOf = b => [b.address, b.postcode].filter(Boolean).join(", ");

// The stylist's private starting point (null until set, or before the 007 update).
export function useBase(st) {
  const [base, setBase] = useState(null);
  useEffect(() => {
    if (!st?.id || !offersVisits(st)) return;
    supabase.from("stylist_base").select("*").eq("stylist_id", st.id).maybeSingle().then(({ data }) => setBase(data || null));
  }, [st?.id, st?.visit_mode]);
  return [base, setBase];
}

/* ---------------- Settings: Where you work ---------------- */
export function WhereYouWork({ st, setSt }) {
  const [base, setBase] = useBase({ ...st, visit_mode: "mobile" });
  const [f, setF] = useState({ mode: st.visit_mode || "salon", miles: st.travel_miles ?? "", mins: st.travel_mins ?? 20, postcode: "" });
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (base?.postcode) setF(x => ({ ...x, postcode: x.postcode || base.postcode })); }, [base]);
  async function save() {
    setSaving(true);
    try {
      if (f.mode !== "salon" && f.postcode.trim()) {
        const pc = tidyPostcode(f.postcode);
        if (!pc) throw new Error("Please type a full UK postcode for where you start, like CF10 1AA.");
        let hit = null, offline = false;
        try { hit = await lookupPostcode(pc); } catch { offline = true; /* save the postcode without a map point */ }
        if (!hit && !offline) throw new Error(`We couldn't find ${pc}. Please check it.`);
        const row = { stylist_id: st.id, postcode: hit?.postcode || pc, lat: hit?.lat ?? null, lng: hit?.lng ?? null, updated_at: new Date().toISOString() };
        const { error } = await supabase.from("stylist_base").upsert(row);
        if (error) throw error;
        setBase(row);
      }
      const upd = { visit_mode: f.mode, travel_miles: f.miles === "" ? null : +f.miles, travel_mins: +f.mins };
      const { data, error } = await supabase.from("stylists").update(upd).eq("id", st.id).select().single();
      if (error) throw error;
      setSt(data);
      toast(f.mode === "salon" ? "Saved. Clients come to you." : "Saved. Clients can now book you at their address.");
    } catch (e) { toast(e.message ? e.message : errText(e)); }
    setSaving(false);
  }
  const modes = [["salon", "Clients come to me", "At your salon, studio or home."],
    ["mobile", "I go to my clients", "Clients give their address when they book."],
    ["both", "Both", "Clients choose when they book."]];
  return (
    <div className="panel"><h3>Where you work</h3>
      <div className="rows" role="radiogroup" aria-label="Where appointments happen">
        {modes.map(([v, l, d]) => <label key={v} className="check" htmlFor={"vm-" + v}>
          <input type="radio" id={"vm-" + v} name="visit_mode" checked={f.mode === v} onChange={() => setF({ ...f, mode: v })} />
          <span><b>{l}</b> <span className="note">{d}</span></span></label>)}
      </div>
      {f.mode !== "salon" && <>
        <div className="grid2">
          <label className="f" htmlFor="vm-pc">Where you start your day (postcode)<input className="inp mono" id="vm-pc" placeholder="e.g. CF10 1AA" value={f.postcode} onChange={e => setF({ ...f, postcode: e.target.value })} />
            <span className="note">Private: clients never see it. Used for your travel area and your daily route.</span></label>
          <label className="f" htmlFor="vm-miles">How far you travel<select className="inp" id="vm-miles" value={f.miles} onChange={e => setF({ ...f, miles: e.target.value })}>
            {[3, 5, 10, 15, 20, 30, 50].map(m => <option key={m} value={m}>Up to {m} miles</option>)}<option value="">No limit</option></select></label>
          <label className="f" htmlFor="vm-mins">Travel time between home visits<select className="inp" id="vm-mins" value={f.mins} onChange={e => setF({ ...f, mins: e.target.value })}>
            {[0, 10, 15, 20, 30, 45, 60].map(m => <option key={m} value={m}>{m ? `${m} minutes` : "None"}</option>)}</select>
            <span className="note">Kept free before and after each home visit, so you're never booked back to back across town.</span></label>
        </div>
      </>}
      <div className="btnrow"><button className="btn primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save where you work"}</button></div>
    </div>
  );
}

/* ---------------- Directions to a client ---------------- */
// Big "Directions" button that starts turn-by-turn navigation, plus Apple Maps (on Apple devices) and Waze.
export function NavButtons({ b, small = false }) {
  if (!placeOf(b)) return null;
  const cls = "btn" + (small ? " small" : "");
  return (
    <div className="btnrow nav-btns">
      <a className={cls + " primary"} href={directionsLink(b)} target="_blank" rel="noreferrer">🧭 Directions</a>
      {isApple() && <a className={cls} href={appleDirectionsLink(b)} target="_blank" rel="noreferrer">Apple Maps</a>}
      <a className={cls} href={wazeLink(b)} target="_blank" rel="noreferrer">Waze</a>
    </div>
  );
}

// Today: the next home visit, with directions one tap away.
export function NextVisit({ bookings, clients, now, onOpen }) {
  const next = bookings.filter(b => b.at_client && b.status === "booked" && b.end_min > now).sort((a, b) => a.start_min - b.start_min)[0];
  if (!next) return null;
  const c = clients.find(x => x.id === next.client_id);
  return (
    <div className="card next-visit">
      <span className="note">Next home visit</span>
      <button className="linkbtn" onClick={() => onOpen(next)}><b><span className="mono">{fmtT(next.start_min)}</span> {c?.name || "Client"}</b> · {next.service_name}</button>
      <span>📍 {placeOf(next) || "No address given"}</span>
      <NavButtons b={next} />
    </div>
  );
}

/* ---------------- Calendar: the day's route ---------------- */
// Nearest-next order from the starting point: a simple, good-enough way to spot a shorter day.
function nearestOrder(stops, start) {
  const left = stops.filter(s => s.lat != null), out = [];
  let at = start?.lat != null ? start : left[0];
  while (left.length) {
    let bi = 0; left.forEach((s, i) => { if (miles(at, s) < miles(at, left[bi])) bi = i; });
    at = left.splice(bi, 1)[0]; out.push(at);
  }
  return out;
}
const pathMiles = (stops, start) => stops.reduce((n, s, i) => n + (miles(i ? stops[i - 1] : start, s) || 0), 0);

export function DayRoute({ st, base, bookings, clients, onOpen }) {
  const cl = id => clients.find(c => c.id === id);
  const stops = bookings.filter(b => b.at_client && b.status !== "cancelled").sort((a, b) => a.start_min - b.start_min);
  if (!stops.length) return null;
  const start = base?.lat != null ? base : null;
  const route = routeLink(stops, base?.postcode);
  const located = stops.filter(s => s.lat != null);
  let tip = null;
  if (located.length === stops.length && stops.length >= 3) {
    const best = nearestOrder(stops, start), now = pathMiles(stops, start), better = pathMiles(best, start);
    if (now - better >= 2 && best.some((s, i) => s.id !== stops[i].id)) tip = { best, save: now - better };
  }
  return (
    <div className="card route">
      <div className="sec-h"><b>Your route · {stops.length} home visit{stops.length === 1 ? "" : "s"}</b>
        {route && <a className="btn small primary" href={route} target="_blank" rel="noreferrer">Open route in Google Maps</a>}</div>
      <ol className="route-list">
        {stops.map((b, i) => {
          const prev = i ? stops[i - 1] : start, m = miles(prev, b), drive = driveMins(m), gap = prev && i ? b.start_min - prev.end_min : null;
          const tight = gap != null && drive != null && gap < drive;
          return <li key={b.id}>
            <button className="linkbtn" onClick={() => onOpen(b)}><span className="mono">{fmtT(b.start_min)}</span> {cl(b.client_id)?.name || "Client"}</button>
            <span className="note">{placeOf(b) || "No address"}</span>
            {m != null && <span className={"note" + (tight ? " err" : "")}>{milesText(m)} from {i ? "the last visit" : "your start"}, about {drive} min drive{gap != null ? ` · ${gap} min gap` : ""}{tight ? ". Tight!" : ""}</span>}
            <NavButtons b={b} small />
          </li>;
        })}
      </ol>
      {tip && <p className="note">Tip: visiting in this order would save about {Math.round(tip.save)} miles: {tip.best.map(b => `${cl(b.client_id)?.name?.split(" ")[0] || "Client"} (${outward(b.postcode)})`).join(" → ")}. If it suits your clients, move the times around.</p>}
      <p className="note">Drive times are rough guesses from distance. Google Maps gives the real time with traffic.</p>
    </div>
  );
}

/* ---------------- Add booking: days you're already nearby ---------------- */
export function NearbyDays({ st, point, bookings, clients, onPick, picked }) {
  const days = useMemo(() => {
    if (point?.lat == null) return [];
    const t = todayKey(), out = [];
    for (let i = 0; i < 28; i++) {
      const k = addDays(t, i);
      if (!st.hours?.[String(dow(k))]) continue;
      const near = bookings.filter(b => b.day === k && b.at_client && b.lat != null && b.status !== "cancelled")
        .map(b => ({ b, m: miles(point, b) })).sort((a, b) => a.m - b.m)[0];
      if (near && near.m <= 5) out.push({ k, ...near });
    }
    return out.sort((a, b) => a.m - b.m).slice(0, 5);
  }, [point, bookings, st]);
  if (point?.lat == null) return null;
  if (!days.length) return <p className="note">You have no home visits near {point.postcode} in the next 4 weeks.</p>;
  return (
    <div className="rows" style={{ gap: 6 }}>
      <span className="note">You're already near {point.postcode} on these days:</span>
      <div className="btnrow">{days.map(d => <button type="button" key={d.k} className={"btn small" + (picked === d.k ? " primary" : "")} onClick={() => onPick(d.k)}>
        {fmtDay(d.k)} · {milesText(d.m)} from {clients.find(c => c.id === d.b.client_id)?.name?.split(" ")[0] || "a client"} ({fmtT(d.b.start_min)})</button>)}</div>
    </div>
  );
}
