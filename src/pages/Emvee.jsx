import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { dur, money, priceLabel, todayKey, dow, toMin } from "../lib/time";
import { InstallButton } from "../components/InstallApp";
import { setAppIdentity } from "../lib/install";

// Public landing page for Emvee (Meggi). Services, hours and gallery come live from her
// booking profile, so anything she changes in her dashboard shows up here too.
// The copy below is the only Emvee-specific text; FALLBACK is used if the database can't be reached.
const SLUG = "meggi";
const BOOK = `/${SLUG}`;
const FALLBACK = {
  business_name: "Emvee", stylist_name: "Meggi", cancel_hours: 48, logo_url: "/stylists/emvee/logo.png",
  tagline: "Colour, balayage, extensions, smoothing treatments and bridal hair.",
  hours: { 0: null, 1: null, 2: ["10:00", "19:00"], 3: ["10:00", "14:00"], 4: ["10:00", "19:00"], 5: ["10:00", "19:00"], 6: ["10:00", "19:00"] },
  gallery: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ src: `/stylists/emvee/${n}.jpg` })),
};
const CAT_COPY = {
  "Cut & finish": "Cuts, restyles and blow-dries, finished the way you'll actually wear it.",
  Colour: "Balayage, full colour, roots and gloss. Lived-in tones that grow out softly.",
  Treatments: "Nanoplastia, keratin and bond repair for smoother, stronger hair.",
  "Bridal & occasions": "Hair and makeup for you and your party, at your venue on the morning.",
  Extensions: "Added length and volume, fitted to blend with your own hair.",
  "Extension removal": "Gentle, careful removal that looks after your natural hair.",
  Extras: "Little add-ons to finish your visit.",
};
const DAYS = [["Monday", 1], ["Tuesday", 2], ["Wednesday", 3], ["Thursday", 4], ["Friday", 5], ["Saturday", 6], ["Sunday", 0]];
const ampm = t => { const m = toMin(t), h = Math.floor(m / 60), mm = m % 60; return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""}${h < 12 ? "am" : "pm"}`; };

export default function Emvee() {
  const [st, setSt] = useState(FALLBACK);
  const [services, setServices] = useState([]);

  useEffect(() => {
    document.title = "Emvee · Hair by Meggi";
    setAppIdentity({ title: "Emvee", icon: "/stylists/emvee/icon-180.png" });
    (async () => {
      const { data: s } = await supabase.from("stylists").select("*").eq("slug", SLUG).eq("active", true).maybeSingle();
      if (!s) return;
      setSt({ ...FALLBACK, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== null && v !== "")), gallery: s.gallery?.length ? s.gallery : FALLBACK.gallery });
      const { data: sv } = await supabase.from("services").select("*").eq("stylist_id", s.id).eq("active", true).order("sort");
      setServices(sv || []);
    })().catch(() => {});
  }, []);

  const cats = useMemo(() => {
    const out = [];
    for (const s of services) {
      let c = out.find(x => x.name === s.category);
      if (!c) out.push(c = { name: s.category, items: [] });
      c.items.push(s);
    }
    return out.map(c => ({ ...c, from: Math.min(...c.items.map(s => Number(s.price) || Infinity)) }));
  }, [services]);

  const insta = st.instagram ? st.instagram.replace(/^@/, "") : "";
  const today = dow(todayKey());
  const g = st.gallery;
  const darkLogo = st.logo_url.replace(/(\.\w+)$/, "-dark$1");

  return (
    <div className="ev">
      <header className="ev-nav wrap">
        <a href="#top" className="ev-mark" aria-label="Emvee, back to top">
          <img className="logo-l" src={st.logo_url} alt="" /><img className="logo-d" src={darkLogo} alt="" onError={e => { e.currentTarget.src = st.logo_url; }} />
        </a>
        <nav aria-label="Sections">
          <a href="#work">Work</a><a href="#services">Services</a><a href="#bridal">Bridal</a><a href="#visit">Visit</a>
        </nav>
        <Link className="btn primary small" to={BOOK}>Book now</Link>
      </header>

      <main id="top">
        <section className="ev-hero wrap">
          <div className="ev-hero-copy">
            <p className="ev-eyebrow">Hair by {st.stylist_name}</p>
            <h1>Beauty, <em>defined.</em></h1>
            <p className="ev-lede">{st.tagline}</p>
            <div className="ev-ctas">
              <Link className="btn primary ev-big" to={BOOK}>Book an appointment</Link>
              <a className="btn ev-big" href="#work">See my work</a>
            </div>
            <ul className="ev-trust">
              <li>Book in under a minute</li><li>No app or account</li><li>Free changes up to {st.cancel_hours}h before</li>
            </ul>
          </div>
          <div className="ev-collage" aria-hidden="true">
            {[0, 1, 2].map(i => g[i] && <img key={i} src={g[i].src} alt="" />)}
          </div>
        </section>

        <section id="work" className="ev-sec wrap">
          <div className="ev-head">
            <p className="ev-eyebrow">Recent work</p>
            <h2>Colour that grows out beautifully</h2>
            {insta && <a className="ev-link" href={`https://instagram.com/${insta}`} target="_blank" rel="noopener">More on Instagram @{insta} ↗</a>}
          </div>
          <div className="ev-gallery">
            {g.slice(0, 9).map((p, i) => (
              <figure key={i}><img src={p.src} alt={p.label || "Recent work by " + st.stylist_name} loading="lazy" />{p.label && <figcaption>{p.label}</figcaption>}</figure>
            ))}
          </div>
        </section>

        <section id="services" className="ev-sec wrap">
          <div className="ev-head">
            <p className="ev-eyebrow">Services</p>
            <h2>What I do</h2>
            <p className="muted">Prices and times are live from my booking page. Colour services need a quick patch test first, and it's free.</p>
          </div>
          {cats.length > 0 ? (
            <div className="ev-cats">
              {cats.map(c => (
                <article key={c.name} className="ev-cat">
                  <div className="ev-cat-h"><h3>{c.name}</h3>{isFinite(c.from) && <span>from {money(c.from)}</span>}</div>
                  {CAT_COPY[c.name] && <p className="muted">{CAT_COPY[c.name]}</p>}
                  <ul>
                    {c.items.slice(0, 4).map(s => <li key={s.id}><span>{s.name}<small>{dur(s.mins)}</small></span><b>{priceLabel(s)}</b></li>)}
                  </ul>
                  {c.items.length > 4 && <p className="mini-note">+ {c.items.length - 4} more</p>}
                </article>
              ))}
            </div>
          ) : <div className="ev-cats ev-skel" aria-hidden="true">{[0, 1, 2, 3].map(i => <div key={i} className="ev-cat" />)}</div>}
          <Link className="btn primary ev-big ev-center" to={BOOK}>{services.length ? `See all ${services.length} services and book` : "See all services and book"}</Link>
        </section>

        <section id="bridal" className="ev-bridal">
          <div className="wrap ev-bridal-in">
            {g[6] && <img src={g[6].src} alt="" aria-hidden="true" />}
            <div>
              <p className="ev-eyebrow">Weddings</p>
              <h2>I come to you on the morning</h2>
              <p>Bridal hair and makeup for you, your bridesmaids and your mum, done at your venue or home. Early starts are no problem. Trials happen in the salon so we can get your look just right beforehand.</p>
              <Link className="btn primary ev-big" to={`${BOOK}?wedding=1`}>Request your wedding date</Link>
              <p className="mini-note">Tell me the date and who needs what, and I'll reply within 24 hours. Nothing to pay now.</p>
            </div>
          </div>
        </section>

        <section className="ev-sec wrap">
          <div className="ev-head"><p className="ev-eyebrow">How it works</p><h2>Booking is easy</h2></div>
          <ol className="ev-steps">
            <li><b>Pick a service</b><span>Browse everything with prices and how long it takes.</span></li>
            <li><b>Choose a time</b><span>You only see times that are really free.</span></li>
            <li><b>You're booked</b><span>Confirmation by email, with a link to change or cancel free up to {st.cancel_hours} hours before.</span></li>
          </ol>
        </section>

        <section id="visit" className="ev-sec wrap">
          <div className="ev-visit">
            <div>
              <p className="ev-eyebrow">Visit</p>
              <h2>Opening hours</h2>
              {st.area && <p className="muted">{st.area}</p>}
              <p className="muted">No fixed lunch break, so you can book any free slot.</p>
            </div>
            <table className="ev-hours">
              <tbody>
                {DAYS.map(([name, n]) => {
                  const h = st.hours?.[String(n)];
                  return <tr key={n} className={n === today ? "is-today" : ""}><th scope="row">{name}{n === today && <span className="chip new">Today</span>}</th><td>{h ? `${ampm(h[0])} – ${ampm(h[1])}` : "Closed"}</td></tr>;
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="ev-final wrap">
          <h2>Ready when you are</h2>
          <p className="muted">Pick a time that suits you. It takes less than a minute.</p>
          <Link className="btn primary ev-big" to={BOOK}>Book with {st.stylist_name}</Link>
          <InstallButton who="client" name={st.business_name} className="ia-foot">📲 Save {st.business_name} to your home screen</InstallButton>
        </section>
      </main>

      <footer className="ev-foot wrap">
        <span>© {new Date().getFullYear()} {st.business_name}</span>
        {insta && <a href={`https://instagram.com/${insta}`} target="_blank" rel="noopener">Instagram</a>}
        <span>Bookings by Lane AI</span>
      </footer>

      <div className="ev-sticky"><Link className="btn primary block" to={BOOK}>Book an appointment</Link></div>
    </div>
  );
}
