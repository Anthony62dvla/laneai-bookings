import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { fmtDay } from "../lib/time";
import { Spinner } from "../components/ui";

// /b/<booking link>/review: the client rates their visit. Only works for a real booking that has happened.
export default function Review() {
  const { token } = useParams();
  const [params] = useSearchParams();
  const [b, setB] = useState(undefined);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    supabase.rpc("get_review", { p_token: token }).then(({ data }) => {
      const r = data?.[0] || null; setB(r);
      if (r) { document.title = `Review ${r.business_name}`; setRating(r.rating || Math.min(5, Math.max(0, Number(params.get("stars")) || 0))); setBody(r.body || ""); }
      if (r && /^#[0-9a-f]{6}$/i.test(r.accent || "")) document.documentElement.style.setProperty("--accent", r.accent);
    });
  }, [token]); // eslint-disable-line
  if (b === undefined) return <Spinner />;
  if (!b) return <div className="center"><div className="card"><h2>Link not found</h2><p className="muted">Check the link in your email.</p></div></div>;
  const name = b.stylist_name || b.business_name;
  if (!b.can_review) return (
    <div className="center"><div className="card"><p className="muted">{b.business_name}</p>
      <h2>{b.reason === "not_yet" ? "Your appointment hasn't happened yet" : b.reason === "too_old" ? "This visit was a while ago" : "This booking can't be reviewed"}</h2>
      <p className="muted">{b.reason === "not_yet" ? "Come back after your visit to leave a review." : b.reason === "too_old" ? "Reviews can be left up to 90 days after a visit." : "Reviews are only for appointments that went ahead."}</p>
      <a className="btn primary" href={`/${b.slug}`}>Book with {name}</a></div></div>);
  async function submit(e) {
    e.preventDefault(); setErr("");
    if (!rating) return setErr("Tap the stars to choose a rating.");
    setBusy(true);
    const { error } = await supabase.rpc("submit_review", { p_token: token, p_rating: rating, p_body: body });
    setBusy(false);
    if (error) return setErr(errText(error));
    setDone(true);
  }
  if (done) return (
    <div className="phone wrap" style={{ paddingTop: 24 }}><div className="card">
      {b.logo_url && <img src={b.logo_url} alt={b.business_name} style={{ maxHeight: 56, maxWidth: 200 }} />}
      <div className="done-badge" aria-hidden="true">✓</div>
      <h2>Thank you{b.client_first ? `, ${b.client_first}` : ""}!</h2>
      <p className="muted">Your review is on {name}'s page. You can change it any time from the link in your email.</p>
      {b.google_review_url && <><p>Would you also share it on Google? It really helps {name} get found.</p>
        <a className="btn primary" href={b.google_review_url} target="_blank" rel="noopener">Post it on Google too</a></>}
      <a className="btn" href={`/${b.slug}`}>Book your next visit</a>
    </div></div>);
  return (
    <div className="phone wrap" style={{ paddingTop: 24 }}>
      <form className="card rows" onSubmit={submit} noValidate>
        {b.logo_url ? <img src={b.logo_url} alt={b.business_name} style={{ maxHeight: 56, maxWidth: 200 }} /> : <p className="muted">{b.business_name}</p>}
        <h2>How was your {b.service_name}?</h2>
        <p className="muted">{fmtDay(String(b.day).slice(0, 10), { weekday: "long", day: "numeric", month: "long" })} with {name}</p>
        <div className="star-pick" role="radiogroup" aria-label="Your rating">
          {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n === 1 ? "" : "s"}`}
            className={n <= rating ? "on" : ""} onClick={() => setRating(n)}>★</button>)}
        </div>
        <label className="f" htmlFor="rv-body">Tell others about your visit (optional)
          <textarea className="inp" id="rv-body" maxLength={600} placeholder="What did you have done? How did it turn out?" value={body} onChange={e => setBody(e.target.value)} /></label>
        <p className="note">Shown on {name}'s booking page with your first name and last initial. Please keep it about your visit, and don't include phone numbers or other personal details.</p>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary block" type="submit" disabled={busy}>{busy ? "Sending…" : b.rating ? "Update my review" : "Send my review"}</button>
      </form>
      <p className="footer-note">Bookings by Lane AI · <a href="/privacy">Privacy</a></p>
    </div>
  );
}

// /b/stop/waitlist/<token> and /b/stop/rebook/<token>: one-tap unsubscribe links in emails.
export function Stop() {
  const { kind, token } = useParams();
  const [biz, setBiz] = useState(undefined);
  useEffect(() => {
    const fn = kind === "waitlist" ? "leave_waitlist" : kind === "rebook" ? "stop_rebook" : null;
    if (!fn || !/^[0-9a-f-]{36}$/i.test(token)) return setBiz(null);
    supabase.rpc(fn, { p_token: token }).then(({ data, error }) => setBiz(error ? null : data || ""));
  }, [kind, token]);
  if (biz === undefined) return <Spinner />;
  return (
    <div className="center"><div className="card">
      <h2>{biz === null ? "Link not recognised" : kind === "waitlist" ? "You're off the waitlist" : "No more reminders or review requests"}</h2>
      <p className="muted">{biz === null ? "Check the link in your email." : biz === ""
        ? "This link has already been used, so there's nothing more to do."
        : kind === "waitlist" ? `You won't get any more emails about free times from ${biz}.` : `${biz} won't email you any more reminders to book again or requests for reviews. You'll still get confirmations and reminders for bookings you make.`}</p>
    </div></div>
  );
}
