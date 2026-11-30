import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { Spinner } from "../components/ui";
import { isStandalone } from "../lib/install";

// Remembered on this device so the stylist never has to type her email twice.
const EMAIL_KEY = "login-email";
const savedEmail = () => { try { return localStorage.getItem(EMAIL_KEY) || ""; } catch { return ""; } };

export default function Login({ session }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState(savedEmail);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const next = new URLSearchParams(location.search).get("next") || "/studio";
  const app = isStandalone();
  // Already logged in (for example the home-screen icon was saved from this page): go straight to the dashboard.
  if (session === undefined) return <Spinner />;
  if (session) return <Navigate to={next} replace />;
  async function submit(e) {
    e.preventDefault(); setErr("");
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr("Enter the email address your account was set up with.");
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + next, shouldCreateUser: true } });
    if (error) return setErr(errText(error));
    try { localStorage.setItem(EMAIL_KEY, email.trim()); } catch {}
    setSent(true);
  }
  // The code in the email logs in right here. Needed for the iPhone home-screen app, where the email link opens Safari instead.
  async function verify(e) {
    e.preventDefault(); setErr("");
    const token = code.replace(/\D/g, "");
    if (token.length < 6) return setErr("Type the code from the email. It's a number with 6 or more digits.");
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
    setBusy(false);
    if (error) return setErr(/expired|invalid/i.test(error.message) ? "That code didn't work. Check it, or tap \"Send a new email\" below." : errText(error));
    navigate(next, { replace: true });
  }
  return (
    <div className="center"><div className="card">
      <h2>Stylist login</h2>
      {sent ? (
        <form className="rows" onSubmit={verify} noValidate>
          <p>Check your email. We've sent a login email to <b>{email}</b>.</p>
          <p className="muted">{app
            ? "Type the code from the email here. (Don't tap the link in the email: it opens your browser, not this app.)"
            : "Tap the link in the email on this device, or type the code from the email here."}</p>
          <label className="f" htmlFor="l-code">Code from the email<input className="inp mono" id="l-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} /></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary block" type="submit" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
          <button className="linkbtn" type="button" onClick={() => { setSent(false); setCode(""); setErr(""); }}>Send a new email</button>
        </form>
      ) : (
        <form className="rows" onSubmit={submit} noValidate>
          <p className="muted">{app ? "We'll email you a code to type in here. You only need to do this once on this phone: after that the app keeps you logged in." : "We'll email you a login link and code. No password needed. You'll stay logged in on this device."}</p>
          <label className="f" htmlFor="l-email">Email<input className="inp" id="l-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary block" type="submit">{app ? "Email me a login code" : "Email me a login link"}</button>
        </form>
      )}
    </div></div>
  );
}
