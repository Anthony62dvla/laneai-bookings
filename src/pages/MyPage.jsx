import { useState } from "react";
import { supabase, errText } from "../lib/supabase";
import { toast, copyText } from "../components/ui";
import { DEFAULT_ACCENT, headlineOf, inkOn } from "../lib/brand";
import { AiField } from "../components/AiWrite";
import { iconsFromLogo, removeUpload, shrink, stamp, upload } from "../lib/media";

// Dashboard > My page: everything clients see about the stylist's brand. Saved to their own row in `stylists`,
// so the booking page, salon page, emails and the client's home-screen app all follow it.
const SWATCHES = ["#8c6446", "#b5835a", "#a4506b", "#7a3d6c", "#4f5d95", "#2f6f73", "#4d7a4f", "#222222"];
const MAX_PHOTOS = 12;

export default function MyPage({ st, setSt, data, isAdmin }) {
  const [p, setP] = useState(() => ({
    business_name: st.business_name || "", stylist_name: st.stylist_name || "", headline: st.headline || "", tagline: st.tagline || "",
    hero_title: st.hero_title || "", bio: st.bio || "", about_title: st.about_title || "", highlight: st.highlight || "", work_title: st.work_title || "", wedding_text: st.wedding_text || "",
    instagram: st.instagram || "", area: st.area || "", phone: st.phone || "", accent: st.accent || DEFAULT_ACCENT, site_slug: st.site_slug || ""
  }));
  const [link, setLink] = useState(st.slug);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const set = k => e => setP({ ...p, [k]: e.target.value });
  const hasWedding = data.services.some(s => s.wedding);
  const gallery = Array.isArray(st.gallery) ? st.gallery : [];
  const base = location.origin;

  async function patch(fields, msg = "Saved. Your page is updated.") {
    const { data: s2, error } = await supabase.from("stylists").update(fields).eq("id", st.id).select().single();
    if (error) { toast(/site_slug|salon page link/i.test(error.message) ? "That salon page link is already taken. Please try another." : errText(error)); return false; }
    setSt(s2); if (msg) toast(msg); return true;
  }

  async function save() {
    if (!p.business_name.trim() || !p.stylist_name.trim()) return toast("Your salon or brand name and your first name can't be empty.");
    setSaving(true);
    const site = p.site_slug.trim().toLowerCase();
    if (site && !/^[a-z0-9][a-z0-9-]{2,40}$/.test(site)) { setSaving(false); return toast("The salon page link can only use letters, numbers and dashes (at least 3)."); }
    await patch({ ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])), site_slug: site || null });
    setSaving(false);
  }

  async function changeLink() {
    const n = link.trim().toLowerCase();
    if (n === st.slug) return;
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(n)) return toast("Links can only use letters, numbers and dashes (at least 3).");
    if (!confirm(`Change your booking link to ${location.host}/${n}?\n\nYour old link ${location.host}/${st.slug} keeps working and sends clients to the new one. Remember to update your Instagram bio.`)) return;
    setBusy("link");
    let error;
    if (isAdmin && st.owner !== (await supabase.auth.getUser()).data.user?.id) {
      ({ error } = await supabase.from("stylists").update({ slug: n, old_slugs: [...(st.old_slugs || []).filter(x => x !== n), st.slug] }).eq("id", st.id));
    } else ({ error } = await supabase.rpc("change_my_link", { p_new: n }));
    setBusy("");
    if (error) return toast(errText(error));
    const { data: s2 } = await supabase.from("stylists").select("*").eq("id", st.id).single();
    setSt(s2); toast("Link changed. Update the link in your Instagram bio.");
  }

  async function onLogo(e, dark = false) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    setBusy(dark ? "logo-dark" : "logo");
    try {
      const id = stamp();
      const url = await upload(st.id, `${dark ? "logo-dark" : "logo"}-${id}.png`, await shrink(file, { max: 900, png: true }));
      const fields = dark ? { logo_dark_url: url } : { logo_url: url };
      if (!dark) {
        // square home-screen icons for clients who save the page to their phone
        const icons = await iconsFromLogo(file, "#ffffff");
        let prefix = "";
        for (const [size, blob] of Object.entries(icons)) prefix = (await upload(st.id, `icon-${id}-${size}.png`, blob)).replace(/-\d+\.png$/, "");
        fields.icon_url = prefix;
      }
      const old = dark ? st.logo_dark_url : st.logo_url;
      if (await patch(fields, "Logo saved.")) {
        removeUpload(old);
        if (!dark && st.icon_url) for (const s of [180, 192, 512]) removeUpload(`${st.icon_url}-${s}.png`);
      }
    } catch (err) { toast(err.message); }
    setBusy("");
  }

  async function removeLogo(dark = false) {
    const old = dark ? st.logo_dark_url : st.logo_url;
    if (await patch(dark ? { logo_dark_url: "" } : { logo_url: "", logo_dark_url: "", icon_url: "" }, "Logo removed.")) {
      removeUpload(old);
      if (!dark) { removeUpload(st.logo_dark_url); if (st.icon_url) for (const s of [180, 192, 512]) removeUpload(`${st.icon_url}-${s}.png`); }
    }
  }

  async function onPhotos(e) {
    const files = [...(e.target.files || [])]; e.target.value = "";
    if (!files.length) return;
    const room = MAX_PHOTOS - gallery.length;
    if (room <= 0) return toast(`You can show up to ${MAX_PHOTOS} photos. Remove one first.`);
    setBusy("photos");
    const added = [];
    try {
      for (const f of files.slice(0, room)) added.push({ src: await upload(st.id, `photo-${stamp()}.jpg`, await shrink(f, { max: 1600 })), label: "" });
    } catch (err) { toast(err.message); }
    if (added.length) await patch({ gallery: [...gallery, ...added] }, `${added.length} photo${added.length === 1 ? "" : "s"} added.`);
    if (files.length > room) toast(`Only ${room} added: the page shows up to ${MAX_PHOTOS} photos.`);
    setBusy("");
  }
  const setGallery = (g, msg = "") => patch({ gallery: g }, msg);
  const move = (i, d) => { const g = [...gallery]; const j = i + d; if (j < 0 || j >= g.length) return; [g[i], g[j]] = [g[j], g[i]]; setGallery(g); };
  const removePhoto = async i => { const ph = gallery[i]; if (await setGallery(gallery.filter((_, j) => j !== i), "Photo removed.")) removeUpload(ph.src); };
  const caption = (i, label) => { if ((gallery[i].label || "") !== label) setGallery(gallery.map((g, j) => j === i ? { ...g, label } : g), "Caption saved."); };

  const pageUrl = `${base}/${st.slug}`, siteUrl = st.site_slug ? `${base}/${st.site_slug}` : `${base}/${st.slug}/home`;

  return (
    <div className="rows" style={{ gap: 18 }}>
      <div className="panel">
        <div className="sec-h"><h3>Your pages</h3></div>
        <p className="note">Everything on this tab shows on both pages, in your booking emails and reminders, and on the app icon when a client saves your page to their phone.</p>
        <div className="grid2">
          <div className="copyrow"><b style={{ fontSize: ".85rem" }}>Booking page</b><p className="mono">{pageUrl}</p>
            <div className="btnrow"><button className="btn small" onClick={() => copyText(pageUrl)}>Copy</button><a className="btn small" href={pageUrl} target="_blank" rel="noreferrer">Open</a></div></div>
          <div className="copyrow"><b style={{ fontSize: ".85rem" }}>Salon page (about you, photos, services, hours)</b><p className="mono">{siteUrl}</p>
            <div className="btnrow"><button className="btn small" onClick={() => copyText(siteUrl)}>Copy</button><a className="btn small" href={siteUrl} target="_blank" rel="noreferrer">Open</a></div></div>
        </div>
      </div>

      <div className="panel"><h3>Name and words</h3><div className="grid2">
        <label className="f" htmlFor="m-biz">Salon or brand name<input className="inp" id="m-biz" placeholder="e.g. Emvee" value={p.business_name} onChange={set("business_name")} /></label>
        <label className="f" htmlFor="m-name">Your first name<input className="inp" id="m-name" placeholder="e.g. Sharon" value={p.stylist_name} onChange={set("stylist_name")} /></label>
        <label className="f" htmlFor="m-head">Page heading<input className="inp" id="m-head" placeholder={headlineOf({ stylist_name: p.stylist_name, business_name: p.business_name })} value={p.headline} onChange={set("headline")} /></label>
        <label className="f" htmlFor="m-tag">Short intro (one line)<input className="inp" id="m-tag" placeholder="e.g. Colour, balayage and bridal hair in Leeds." value={p.tagline} onChange={set("tagline")} /></label>
        <label className="f" htmlFor="m-hero">Big title on your salon page<input className="inp" id="m-hero" placeholder={p.business_name || "e.g. Beauty, *defined.*"} value={p.hero_title} onChange={set("hero_title")} /></label>
        <label className="f" htmlFor="m-work">Title above your photos<input className="inp" id="m-work" placeholder="A few favourites" value={p.work_title} onChange={set("work_title")} /></label>
      </div>
        <p className="mini-note">Page heading: leave blank for "{headlineOf({ stylist_name: p.stylist_name, business_name: p.business_name })}". In the big title, put *stars* around a word to make it italic and coloured.</p>
        <AiField kind="tagline" current={p.tagline} slug={st.slug} notesHint="e.g. colour specialist, comes to you" onUse={t => setP(v => ({ ...v, tagline: t }))} />
        <label className="f" htmlFor="m-about">Title above your About text<input className="inp" id="m-about" placeholder={`Hi, I'm ${p.stylist_name || "Sharon"}`} value={p.about_title} onChange={set("about_title")} /></label>
        <label className="f" htmlFor="m-bio">About you (optional, shown on your salon page)<textarea className="inp" id="m-bio" rows="5" placeholder="A few lines about you, your training and what you love doing. Leave a blank line between paragraphs." value={p.bio} onChange={set("bio")} /></label>
        <AiField kind="bio" current={p.bio} slug={st.slug} onUse={t => setP(v => ({ ...v, bio: t }))} />
        {hasWedding && <label className="f" htmlFor="m-wed">Weddings section<textarea className="inp" id="m-wed" rows="3" placeholder="Bridal hair for you and your party, done at your venue or home on the morning…" value={p.wedding_text} onChange={set("wedding_text")} /></label>}
        {hasWedding && <AiField kind="wedding" current={p.wedding_text} slug={st.slug} notesHint="e.g. trials in my salon, travel across South Wales" onUse={t => setP(v => ({ ...v, wedding_text: t }))} />}
      </div>

      <div className="panel"><h3>Contact</h3><div className="grid2">
        <label className="f" htmlFor="m-ig">Instagram handle<input className="inp" id="m-ig" placeholder="@yourname" value={p.instagram} onChange={set("instagram")} /></label>
        <label className="f" htmlFor="m-area">Address or area<input className="inp" id="m-area" placeholder="e.g. Mobile, Leeds and surrounding areas" value={p.area} onChange={set("area")} /></label>
        <label className="f" htmlFor="m-phone">Your mobile (shown to clients)<input className="inp" id="m-phone" inputMode="tel" value={p.phone} onChange={set("phone")} /></label>
      </div></div>

      <div className="panel"><h3>Colour</h3>
        <p className="note">Used for buttons and highlights on your pages.</p>
        <div className="mp-swatches" role="group" aria-label="Page colour">
          {SWATCHES.map(c => <button key={c} type="button" style={{ background: c }} aria-pressed={p.accent.toLowerCase() === c} aria-label={c} onClick={() => setP({ ...p, accent: c })} />)}
          <label className="mini-note" htmlFor="m-colour" style={{ display: "flex", gap: 6, alignItems: "center" }}>Your own<input id="m-colour" type="color" value={p.accent} onChange={set("accent")} /></label>
          <label className="mini-note" htmlFor="m-hl" style={{ display: "flex", gap: 6, alignItems: "center" }}>Second colour (small headings)<input id="m-hl" type="color" value={p.highlight || p.accent} onChange={set("highlight")} /></label>
          {p.highlight && <button type="button" className="linkbtn" style={{ width: "auto", height: "auto", border: 0, boxShadow: "none", borderRadius: 0 }} onClick={() => setP({ ...p, highlight: "" })}>No second colour</button>}
          <span className="btn small primary branded" style={{ "--brand": p.accent, "--brand-ink": inkOn(p.accent), pointerEvents: "none" }}>Book now</span>
        </div>
      </div>

      <div className="btnrow"><button className="btn primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button></div>

      <div className="panel"><h3>Logo</h3>
        <p className="note">A PNG with a see-through background looks best. It's also used for the app icon on clients' phones. Saved as soon as you pick it.</p>
        <div className="mp-logo">
          {st.logo_url ? <img src={st.logo_url} alt="Your logo" /> : <span className="muted">No logo yet, so your name is shown instead.</span>}
          <span className="btn small upload-btn">{busy === "logo" ? "Uploading…" : st.logo_url ? "Change logo" : "Upload logo"}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => onLogo(e)} disabled={!!busy} aria-label="Upload logo" /></span>
          {st.logo_url && <button className="btn small danger" onClick={() => removeLogo()} disabled={!!busy}>Remove</button>}
        </div>
        {st.logo_url && <div className="mp-logo" style={{ marginTop: 12 }}>
          {st.logo_dark_url ? <img className="dark" src={st.logo_dark_url} alt="Your logo for dark mode" /> : <span className="mini-note">Optional: a light version of your logo for phones in dark mode.</span>}
          <span className="btn small upload-btn">{busy === "logo-dark" ? "Uploading…" : st.logo_dark_url ? "Change dark-mode logo" : "Add dark-mode logo"}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => onLogo(e, true)} disabled={!!busy} aria-label="Upload dark-mode logo" /></span>
          {st.logo_dark_url && <button className="btn small danger" onClick={() => removeLogo(true)} disabled={!!busy}>Remove</button>}
        </div>}
      </div>

      <div className="panel"><div className="sec-h"><h3>Photos of your work</h3><span className="chip">{gallery.length} of {MAX_PHOTOS}</span></div>
        <p className="note">The first three appear at the top of your salon page. Saved as soon as you add them.</p>
        <div className="mp-photos">
          {gallery.map((g, i) => <div key={g.src + i} className="mp-photo">
            <img src={g.src} alt={g.label || `Photo ${i + 1}`} />
            <input className="inp" defaultValue={g.label || ""} placeholder="Caption (optional)" aria-label={`Caption for photo ${i + 1}`} onBlur={e => caption(i, e.target.value.trim())} />
            <div className="row">
              <button className="btn small" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move earlier">←</button>
              <button className="btn small" onClick={() => move(i, 1)} disabled={i === gallery.length - 1} aria-label="Move later">→</button>
              <button className="btn small danger" onClick={() => removePhoto(i)} aria-label={`Remove photo ${i + 1}`}>✕</button>
            </div>
          </div>)}
        </div>
        {gallery.length < MAX_PHOTOS && <div className="btnrow"><span className="btn upload-btn">{busy === "photos" ? "Uploading…" : "+ Add photos"}<input type="file" accept="image/*" multiple onChange={onPhotos} disabled={!!busy} aria-label="Add photos" /></span></div>}
      </div>

      <div className="panel"><h3>Links</h3>
        <label className="f" htmlFor="m-link">Booking link</label>
        <div className="linkrow"><span className="pre">{location.host}/</span><input className="inp" id="m-link" autoCapitalize="off" spellCheck="false" value={link} onChange={e => setLink(e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, ""))} />
          <button className="btn small" onClick={changeLink} disabled={busy === "link" || link === st.slug}>{busy === "link" ? "Changing…" : "Change link"}</button></div>
        <p className="mini-note">Your old link keeps working and forwards clients to the new one.</p>
        <label className="f" htmlFor="m-site" style={{ marginTop: 12 }}>Short link for your salon page (optional)</label>
        <div className="linkrow"><span className="pre">{location.host}/</span><input className="inp" id="m-site" autoCapitalize="off" spellCheck="false" placeholder={`e.g. ${st.slug}-salon`} value={p.site_slug} onChange={e => setP({ ...p, site_slug: e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") })} />
          <button className="btn small" onClick={save} disabled={saving || p.site_slug === (st.site_slug || "")}>Save</button></div>
        <p className="mini-note">Without one, your salon page is at {location.host}/{st.slug}/home.</p>
      </div>
    </div>
  );
}
