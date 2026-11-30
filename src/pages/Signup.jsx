import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { toLink } from "../lib/brand";
import { Spinner } from "../components/ui";
import { isStandalone } from "../lib/install";

// Self-serve sign-up: a stylist creates their own booking page in about a minute.
// 1) name, salon or brand name, booking link, email  2) code from the email  3) page created with a starter menu.
const KEY = "signup-details";
const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} };
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
const clear = () => { try { localStorage.removeItem(KEY); } catch {} };

export default function Signup({ session }) {
  const navigate = useNavigate();
  const [f, setF] = useState(() => ({ name: "", business: "", headline: "", slug: "", email: "", ...(load() || {}) }));
  const [slugEdited, setSlugEdited] = useState(Boolean(load()?.slug));
  const [avail, setAvail] = useState(null);          // null = not checked, true/false
  const [step, setStep] = useState("form");          // form | code | creating
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const [ready, setReady] = useState(false);
  const [mine, setMine] = useState(null);          // the logged-in stylist's existing page, if they have one
  const finishing = useRef(false);

  const link = slugEdited ? f.slug : toLink(f.business || f.name);
  const headline = f.headline || (f.name ? `Hair by ${f.name.trim().split(/\s+/)[0]}` : "");

  // Already have a page? Say so and offer the dashboard (no silent redirect). Signed in after the email step? Finish creating the page.
  useEffect(() => {
    if (session === undefined) return;   // still checking whether they're logged in
    (async () => {
      const { data: cfg } = await supabase.from("app_settings").select("signups_open").maybeSingle();
      if (cfg && cfg.signups_open === false) setOpen(false);
      if (session) {
        const { data: mine } = await supabase.from("stylists").select("slug").eq("owner", session.user.id).limit(1);
        if (mine?.length) { setMine(mine[0].slug); setReady(true); return; }
        const pending = load();
        if (pending?.business && pending?.name && !finishing.current) { setReady(true); return finish(pending); }
      }
      setReady(true);
    })();
  }, [session]);

  useEffect(() => {
    setAvail(null);
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(link)) return;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("link_available", { p: link });
      setAvail(error ? null : !!data);
    }, 350);
    return () => clearTimeout(t);
  }, [link]);

  async function finish(d) {
    finishing.current = true; setStep("creating"); setErr("");
    const { data, error } = await supabase.rpc("create_my_stylist", { p_slug: d.slug, p_business: d.business, p_name: d.name, p_headline: d.headline || "" });
    if (error) { finishing.current = false; setStep("form"); return setErr(errText(error)); }
    clear();
    navigate(`/studio?welcome=${encodeURIComponent(data)}`, { replace: true });
  }

  async function submit(e) {
    e.preventDefault(); setErr("");
    const d = { name: f.name.trim(), business: f.business.trim(), headline: headline.trim(), slug: link, email: f.email.trim().toLowerCase() };
    if (!d.name) return setErr("Add your first name.");
    if (!d.business) return setErr("Add your salon or brand name. You can change it later.");
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(d.slug)) return setErr("Your booking link needs at least 3 letters or numbers (dashes are fine).");
    setBusy(true);
    const { data: free } = await supabase.rpc("link_available", { p: d.slug });
    if (free === false) { setBusy(false); setAvail(false); return setErr("That booking link is taken. Try adding your town, e.g. " + d.slug + "-leeds."); }
    save(d);
    if (session) { setBusy(false); return finish(d); }
    if (!/^\S+@\S+\.\S+$/.test(d.email)) { setBusy(false); return setErr("Add the email address you want to log in with."); }
    const { error } = await supabase.auth.signInWithOtp({ email: d.email, options: { emailRedirectTo: location.origin + "/signup", shouldCreateUser: true } });
    setBusy(false);
    if (error) return setErr(errText(error));
    setStep("code");
  }

  async function verify(e) {
    e.preventDefault(); setErr("");
    const token = code.replace(/\D/g, "");
    if (token.length < 6) return setErr("Type the code from the email. It's a number with 6 or more digits.");
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: f.email.trim().toLowerCase(), token, type: "email" });
    setBusy(false);
    if (error) return setErr(/expired|invalid/i.test(error.message) ? "That code didn't work. Check it, or go back and send a new email." : errText(error));
    // the session change re-runs the effect above, which creates the page
  }

  const set = k => e => setF({ ...f, [k]: e.target.value });
  if (!ready || step === "creating") return <div className="center"><div className="card"><h2>Creating your page…</h2><Spinner /></div></div>;
  if (mine && step !== "creating") return (
    <div className="center"><div className="card signup">
      <p className="demo-tag"><b>Lane AI</b> · Bookings</p>
      <h2>You already have a booking page</h2>
      <p className="muted">You're logged in as <b>{session?.user?.email}</b>, and that account already has the page <b>{location.host}/{mine}</b>.</p>
      <Link className="btn primary block" to="/studio">Go to my dashboard</Link>
      <button className="btn block" type="button" onClick={async () => { await supabase.auth.signOut(); setMine(null); }}>Log out to sign up someone new</button>
      <p className="mini-note"><Link to="/">← Back to the home page</Link></p>
    </div></div>
  );
  if (!open) return <div className="center"><div className="card"><h2>Sign-ups are closed for now</h2><p className="muted">We're letting stylists in a few at a time. Message Lane AI and we'll set you up.</p><Link className="btn" to="/login">I already have a page</Link></div></div>;

  return (
    <div className="center"><div className="card signup">
      <p className="demo-tag"><b>Lane AI</b> · Bookings</p>
      {step === "code" ? (
        <form className="rows" onSubmit={verify} noValidate>
          <h2>Check your email</h2>
          <p>We've sent a code to <b>{f.email}</b>.</p>
          <p className="muted">{isStandalone() ? "Type the code from the email here." : "Type the code from the email here, or tap the link in the email on this device."}</p>
          <label className="f" htmlFor="s-code">Code from the email<input className="inp mono" id="s-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} /></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary block" type="submit" disabled={busy}>{busy ? "Checking…" : "Create my page"}</button>
          <button className="linkbtn" type="button" onClick={() => { setStep("form"); setCode(""); setErr(""); }}>← Change my details or email</button>
        </form>
      ) : (
        <form className="rows" onSubmit={submit} noValidate>
          <h2>Create your booking page</h2>
          <p className="muted">Free for 3 months, then £11.99 a month. 0% commission. For salon and mobile stylists. You can change everything later.</p>
          <label className="f" htmlFor="s-name">Your first name<input className="inp" id="s-name" autoComplete="given-name" placeholder="e.g. Sharon" value={f.name} onChange={set("name")} /></label>
          <label className="f" htmlFor="s-biz">Salon or brand name<input className="inp" id="s-biz" autoComplete="organization" placeholder="e.g. Hair by Sharon" value={f.business} onChange={set("business")} /></label>
          <label className="f" htmlFor="s-head">Page heading<input className="inp" id="s-head" placeholder={headline || "e.g. Hair by Sharon"} value={f.headline} onChange={set("headline")} /></label>
          <p className="mini-note">Shown at the top of your page. Leave it blank for "{headline || "Hair by your name"}".</p>
          <label className="f" htmlFor="s-link">Your booking link
            <div className="linkrow"><span className="pre">{location.host}/</span><input className="inp" id="s-link" autoCapitalize="off" autoCorrect="off" spellCheck="false" value={link}
              onChange={e => { setSlugEdited(true); setF({ ...f, slug: e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").slice(0, 41) }); }} /></div>
          </label>
          <p className={"mini-note" + (avail === false ? " err" : "")} aria-live="polite">{avail === true ? "✓ Available" : avail === false ? "Taken. Try another, e.g. add your town." : "This is the link for your Instagram bio."}</p>
          {!session && <label className="f" htmlFor="s-email">Email (you'll log in with this)<input className="inp" id="s-email" type="email" autoComplete="email" value={f.email} onChange={set("email")} /></label>}
          {session && <p className="note">Logged in as {session.user.email}.</p>}
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary block" type="submit" disabled={busy}>{busy ? "One moment…" : session ? "Create my page" : "Email me a code"}</button>
          <p className="mini-note">By signing up you agree to our <Link to="/terms" target="_blank">terms</Link> and <Link to="/privacy" target="_blank">privacy policy</Link>.</p>
          <p className="mini-note">Already have a page? <Link to="/login">Log in</Link></p>
        </form>
      )}
    </div></div>
  );
}
