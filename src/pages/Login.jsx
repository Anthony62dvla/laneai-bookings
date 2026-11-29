import { useState } from "react";
import { supabase, errText } from "../lib/supabase";

export default function Login() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e) {
    e.preventDefault(); setErr("");
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr("Enter the email address your account was set up with.");
    const next = new URLSearchParams(location.search).get("next") || "/studio";
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + next, shouldCreateUser: true } });
    if (error) return setErr(errText(error));
    setSent(true);
  }
  return (
    <div className="center"><div className="card">
      <h2>Stylist login</h2>
      {sent ? <p>Check your email. We've sent a login link to <b>{email}</b>. Open it on this device.</p> : (
        <form className="rows" onSubmit={submit} noValidate>
          <p className="muted">We'll email you a link. No password needed.</p>
          <label className="f" htmlFor="l-email">Email<input className="inp" id="l-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary block" type="submit">Email me a login link</button>
        </form>
      )}
    </div></div>
  );
}
