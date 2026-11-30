import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { copyText, toast } from "./ui";

// "Write it for me" buttons. They only appear once AI writing is switched on (ANTHROPIC_API_KEY on the server).
let statusP = null;
export function useAiOn() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    statusP ??= fetch("/api/ai/status").then(r => r.json()).then(j => !!j.on).catch(() => false);
    let live = true; statusP.then(v => live && setOn(v)); return () => { live = false; };
  }, []);
  return on;
}

export const aiWrite = (body, slug) => api("/api/ai/write", { ...body, slug }, { auth: true });
const leftNote = n => typeof n === "number" ? `${n} AI write${n === 1 ? "" : "s"} left this month` : "";

// Writes one piece of text (bio, weddings, intro). The stylist sees it first and chooses whether to use it.
export function AiField({ kind, current, onUse, slug, notesHint = "e.g. trained at Vidal Sassoon, love lived-in blondes" }) {
  const on = useAiOn();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);
  if (!on) return null;
  async function go() {
    setBusy(true);
    const r = await aiWrite({ kind, current, notes }, slug);
    setBusy(false);
    if (r.error) return toast(r.error);
    setOut(r);
  }
  if (!open) return <button type="button" className="linkbtn ai-btn" onClick={() => setOpen(true)}>✨ Write it for me</button>;
  return (
    <div className="ai-box">
      <label className="f">Anything to include? (optional)<input className="inp" placeholder={notesHint} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      {out?.text && <div className="ai-out">{out.text}</div>}
      <div className="btnrow">
        {out?.text && <button type="button" className="btn small primary" onClick={() => { onUse(out.text); setOpen(false); setOut(null); toast("Added. Press Save to put it on your page."); }}>Use this</button>}
        <button type="button" className="btn small" disabled={busy} onClick={go}>{busy ? "Writing…" : out ? "Try again" : "Write"}</button>
        <button type="button" className="linkbtn" onClick={() => { setOpen(false); setOut(null); }}>Close</button>
      </div>
      <p className="mini-note">Check it reads like you and that every fact is true before saving. {leftNote(out?.left)}</p>
    </div>
  );
}

// Instagram caption for the Share tab: copy and paste into a post.
export function AiCaption({ slug }) {
  const on = useAiOn();
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);
  if (!on) return null;
  async function go() {
    setBusy(true);
    const r = await aiWrite({ kind: "caption", topic }, slug);
    setBusy(false);
    if (r.error) return toast(r.error);
    setOut(r);
  }
  return (
    <div className="panel">
      <h3>✨ Instagram caption writer</h3>
      <p className="note">Say what the post is about and get a caption that sends people to your booking link.</p>
      <label className="f">What's the post about?<input className="inp" placeholder="e.g. copper balayage, Christmas party slots, new client offer" value={topic} onChange={e => setTopic(e.target.value)} /></label>
      {out?.text && <div className="ai-out">{out.text}</div>}
      <div className="btnrow">
        <button className="btn small primary" disabled={busy} onClick={go}>{busy ? "Writing…" : out ? "Try again" : "Write caption"}</button>
        {out?.text && <button className="btn small" onClick={() => copyText(out.text)}>Copy</button>}
      </div>
      {out && <p className="mini-note">{leftNote(out.left)}</p>}
    </div>
  );
}
