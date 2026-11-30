import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase, errText } from "../lib/supabase";
import { Spinner, toast } from "../components/ui";

const PLANS = [["founding_free", "Founding · free"], ["solo", "Solo · £11.99"], ["studio", "Studio · £39"], ["paused", "Paused"]];

// Starter menu for new stylists; they edit it in their dashboard. (Same list as add_starter_menu() in 005_self_serve.sql,
// which is used when it exists.)
const STARTER = [
  ["Cut & finish", "Wash, cut & blow-dry", 60, 45], ["Cut & finish", "Blow-dry", 45, 30], ["Cut & finish", "Fringe trim", 10, 10],
  ["Colour", "Root colour", 90, 65, true], ["Colour", "Full head colour", 120, 85, true], ["Colour", "Balayage & toner", 210, 160, true], ["Colour", "Toner & gloss", 45, 35, true],
  ["Treatments", "Bond repair", 45, 35]
];

export default function Admin({ session }) {
  const [ok, setOk] = useState(undefined);
  const [rows, setRows] = useState([]);
  const [f, setF] = useState({ slug: "", business_name: "", stylist_name: "", owner_email: "", plan: "founding_free", plan_note: "", copy_from: "starter" });
  const [err, setErr] = useState("");
  const [cfg, setCfg] = useState(null);
  const load = async () => {
    const { data } = await supabase.from("stylists").select("*").order("created_at", { ascending: false }); setRows(data || []);
    const { data: c } = await supabase.from("app_settings").select("*").maybeSingle(); setCfg(c || null);
  };
  async function setSignups(open) {
    const { error } = await supabase.from("app_settings").update({ signups_open: open }).eq("id", 1);
    if (error) return toast(errText(error));
    await load(); toast(open ? "Sign-ups are open." : "Sign-ups are closed. Existing stylists are not affected.");
  }
  useEffect(() => { (async () => { const { data } = await supabase.rpc("is_admin"); setOk(!!data); if (data) load(); })(); }, []);

  if (ok === undefined) return <Spinner />;
  if (!ok) return <div className="center"><div className="card"><h2>Admins only</h2><p className="muted">{session.user.email} isn't an admin.</p><Link className="btn" to="/studio">Go to my dashboard</Link></div></div>;

  async function create(e) {
    e.preventDefault(); setErr("");
    const slug = f.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!slug || !f.business_name.trim() || !f.stylist_name.trim() || !/^\S+@\S+\.\S+$/.test(f.owner_email)) return setErr("Fill in the link, business name, stylist name and a valid email.");
    const { data: s, error } = await supabase.from("stylists").insert({ slug, business_name: f.business_name.trim(), stylist_name: f.stylist_name.trim(), owner_email: f.owner_email.trim().toLowerCase(), plan: f.plan, plan_note: f.plan_note }).select().single();
    if (error) return setErr(/duplicate|unique/i.test(error.message) ? "That link is already taken." : errText(error));
    let svcs = [];
    const starter = f.copy_from === "starter" ? await supabase.rpc("add_starter_menu", { p_stylist: s.id }) : null;
    if (f.copy_from === "starter" && !starter.error) svcs = [];
    else if (f.copy_from === "starter") svcs = STARTER.map(([category, name, mins, price, colour], i) => ({ stylist_id: s.id, category, name, mins, price, colour: !!colour, sort: i * 10 }));
    else if (f.copy_from) {
      const { data: src } = await supabase.from("services").select("*").eq("stylist_id", f.copy_from).order("sort");
      svcs = (src || []).map(({ id, stylist_id, ...rest }) => ({ ...rest, stylist_id: s.id }));
    }
    if (svcs.length) { const { error: e2 } = await supabase.from("services").insert(svcs); if (e2) toast(errText(e2)); }
    setF({ ...f, slug: "", business_name: "", stylist_name: "", owner_email: "", plan_note: "" });
    await load(); toast(`Created. ${s.stylist_name} can log in at ${location.origin}/login with ${s.owner_email}.`);
  }
  async function update(id, patch) {
    const { error } = await supabase.from("stylists").update(patch).eq("id", id);
    if (error) return toast(errText(error));
    await load(); toast("Saved");
  }
  const set = k => e => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <header className="topbar"><div className="topbar-in wrap"><div className="demo-tag"><b>Lane AI</b> · Admin</div>
        <nav className="seg"><Link to="/studio">My dashboard</Link><a href="#logout" onClick={e => { e.preventDefault(); supabase.auth.signOut(); }}>Log out</a></nav></div></header>
      <div className="studio wrap">
        <div className="studio-head"><h1>Stylist accounts</h1><span className="chip">{rows.length} accounts · {rows.filter(r => r.plan === "founding_free").length} founding · {rows.filter(r => r.self_signup).length} signed up online</span></div>
        {cfg && <div className="panel" style={{ marginBottom: 14 }}>
          <div className="sec-h"><h3>Online sign-up ({location.host}/signup)</h3>
            <label className="check" htmlFor="a-open"><input type="checkbox" id="a-open" checked={cfg.signups_open} onChange={e => setSignups(e.target.checked)} /><b>{cfg.signups_open ? "Open" : "Closed"}</b></label></div>
          <p className="note">New stylists get the {PLANS.find(([v]) => v === cfg.signup_plan)?.[1] || cfg.signup_plan} plan for {cfg.signup_free_days} days and the starter menu. You can change their plan or take a page offline below.</p>
        </div>}
        <div className="split">
          <div className="panel">
            <div className="tbl-wrap"><table><thead><tr><th>Business</th><th>Link</th><th>Login email</th><th>Plan</th><th>Live</th></tr></thead><tbody>
              {rows.map(r => <tr key={r.id}>
                <td><b>{r.business_name}</b><div className="mini-note">{r.stylist_name} · {r.owner ? "has logged in" : "not logged in yet"}{r.self_signup ? " · signed up online" : ""}{r.plan_until ? ` · until ${r.plan_until}` : ""}</div></td>
                <td><a href={`/${r.slug}`} target="_blank" rel="noreferrer">/{r.slug}</a><div className="mini-note"><Link to={`/studio?s=${r.slug}`}>Open dashboard</Link></div></td>
                <td><input className="inp" defaultValue={r.owner_email} aria-label="Login email" onBlur={e => e.target.value.trim().toLowerCase() !== r.owner_email && update(r.id, { owner_email: e.target.value.trim().toLowerCase(), owner: null })} /></td>
                <td><select className="pill-select" value={r.plan} onChange={e => update(r.id, { plan: e.target.value })} aria-label="Plan">{PLANS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
                <td><input type="checkbox" checked={r.active} onChange={e => update(r.id, { active: e.target.checked })} aria-label="Booking page live" /></td>
              </tr>)}
            </tbody></table></div>
          </div>
          <form className="panel" onSubmit={create} noValidate>
            <h3>Add a stylist</h3>
            <label className="f" htmlFor="a-biz">Business name<input className="inp" id="a-biz" value={f.business_name} onChange={e => setF({ ...f, business_name: e.target.value, slug: f.slug || "" })} /></label>
            <label className="f" htmlFor="a-slug">Booking link<input className="inp" id="a-slug" placeholder="e.g. studio-rose" value={f.slug} onChange={set("slug")} /></label>
            <p className="mini-note">{location.origin}/{f.slug || "your-link"}</p>
            <label className="f" htmlFor="a-name">Stylist first name<input className="inp" id="a-name" value={f.stylist_name} onChange={set("stylist_name")} /></label>
            <label className="f" htmlFor="a-email">Their login email<input className="inp" id="a-email" type="email" value={f.owner_email} onChange={set("owner_email")} /></label>
            <label className="f" htmlFor="a-plan">Plan<select className="inp" id="a-plan" value={f.plan} onChange={set("plan")}>{PLANS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="f" htmlFor="a-note">Note (optional)<input className="inp" id="a-note" placeholder="e.g. free until June" value={f.plan_note} onChange={set("plan_note")} /></label>
            <label className="f" htmlFor="a-copy">Start services from<select className="inp" id="a-copy" value={f.copy_from} onChange={set("copy_from")}>
              <option value="starter">Starter menu</option><option value="">Empty</option>{rows.map(r => <option key={r.id} value={r.id}>Copy {r.business_name}</option>)}</select></label>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn primary" type="submit">Create account</button>
            <p className="note">They log in at /login with this email. The account links automatically the first time.</p>
          </form>
        </div>
      </div>
    </>
  );
}
