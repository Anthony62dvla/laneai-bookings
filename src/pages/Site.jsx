import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { dur, money, priceLabel, todayKey, dow, toMin } from "../lib/time";
import { InstallButton } from "../components/InstallApp";
import { Spinner } from "../components/ui";
import { applyIdentity, brandProps, darkLogoOf, headlineOf, withItalics } from "../lib/brand";
import { RatingLine, ReviewList, useReviews } from "../components/Reviews";

// Salon landing page for any stylist, built from their own settings (dashboard > My page).
// Lives at /{booking link}/home, and at their optional salon page link (e.g. /emvee).
// Services, hours and photos are live, so anything they change in the dashboard shows up here too.
const CAT_COPY = {
  "Cut & finish": "Cuts, restyles and blow-dries, finished the way you'll actually wear it.",
  Colour: "Full colour, roots, balayage and gloss. Tones that grow out softly.",
  Treatments: "Smoothing and repair treatments for softer, stronger hair.",
  "Bridal & occasions": "Hair for you and your party, at your venue on the morning.",
  Extensions: "Added length and volume, fitted to blend with your own hair.",
  "Extension removal": "Gentle, careful removal that looks after your natural hair.",
  Extras: "Little add-ons to finish your visit.",
};
const WEDDING_DEFAULT = "Bridal hair for you and your party, done at your venue or home on the morning. Early starts are no problem, and trials happen beforehand so your look is just right.";
const DAYS = [["Monday", 1], ["Tuesday", 2], ["Wednesday", 3], ["Thursday", 4], ["Friday", 5], ["Saturday", 6], ["Sunday", 0]];
const ampm = t => { const m = toMin(t), h = Math.floor(m / 60), mm = m % 60; return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""}${h < 12 ? "am" : "pm"}`; };
const Rich = ({ text }) => withItalics(text).map(p => p.em ? <em key={p.key}>{p.text}</em> : <span key={p.key}>{p.text}</span>);

export default function Site({ slug }) {
  const [st, setSt] = useState(undefined);
  const [services, setServices] = useState([]);
  const navigate = useNavigate();
  const reviews = useReviews(st?.slug);

  useEffect(() => {
    (async () => {
      const { data: s } = await supabase.from("stylists").select("*").eq("slug", slug).eq("active", true).maybeSingle();
      if (!s) {
        const { data: r } = await supabase.rpc("resolve_link", { p: slug });   // an old link that has moved
        if (r?.[0] && r[0].slug !== slug) return navigate(`/${r[0].slug}/home`, { replace: true });
        return setSt(null);
      }
      setSt(s);
      document.title = `${s.business_name} · ${headlineOf(s)}`;
      applyIdentity(s);
      const { data: sv } = await supabase.from("services").select("*").eq("stylist_id", s.id).eq("active", true).order("sort");
      setServices(sv || []);
    })().catch(() => setSt(null));
  }, [slug]);

  const cats = useMemo(() => {
    const out = [];
    for (const s of services) {
      let c = out.find(x => x.name === s.category);
      if (!c) out.push(c = { name: s.category, items: [] });
      c.items.push(s);
    }
    return out.map(c => ({ ...c, from: Math.min(...c.items.map(s => Number(s.price) || Infinity)) }));
  }, [services]);

  if (st === undefined) return <Spinner />;
  if (!st) return <div className="center"><div className="card"><h2>Page not found</h2><p className="muted">This page isn't active. Check the link in the stylist's Instagram bio.</p></div></div>;

  const BOOK = `/${st.slug}`;
  const insta = st.instagram ? st.instagram.replace(/^@/, "") : "";
  const today = dow(todayKey());
  const g = Array.isArray(st.gallery) ? st.gallery : [];
  const headline = headlineOf(st);
  const title = st.hero_title || st.business_name;
  const hasWedding = services.some(s => s.wedding);
  const hasColour = services.some(s => s.colour);
  const first = st.stylist_name;

  return (
    <div {...brandProps(st, "ev")}>
      <header className="ev-nav wrap">
        <a href="#top" className="ev-mark" aria-label={`${st.business_name}, back to top`}>
          {st.logo_url
            ? <><img className="logo-l" src={st.logo_url} alt="" /><img className="logo-d" src={darkLogoOf(st)} alt="" onError={e => { e.currentTarget.src = st.logo_url; }} /></>
            : <span className="ev-wordmark">{st.business_name}</span>}
        </a>
        <nav aria-label="Sections">
          {g.length > 0 && <a href="#work">Work</a>}<a href="#services">Services</a>{hasWedding && <a href="#bridal">Bridal</a>}{reviews.stats && <a href="#reviews">Reviews</a>}<a href="#visit">Visit</a>
        </nav>
        <Link className="btn primary small" to={BOOK}>Book now</Link>
      </header>

      <main id="top">
        <section className={"ev-hero wrap" + (g.length ? "" : " ev-hero-solo")}>
          <div className="ev-hero-copy">
            {headline && headline !== title && <p className="ev-eyebrow">{headline}</p>}
            <h1><Rich text={title} /></h1>
            {st.tagline && <p className="ev-lede">{st.tagline}</p>}
            <RatingLine stats={reviews.stats} />
            <div className="ev-ctas">
              <Link className="btn primary ev-big" to={BOOK}>Book an appointment</Link>
              {g.length > 0 && <a className="btn ev-big" href="#work">See my work</a>}
            </div>
            <ul className="ev-trust">
              <li>Book in under a minute</li><li>No app or account</li><li>Free changes up to {st.cancel_hours}h before</li>
            </ul>
          </div>
          {g.length > 0 && <div className="ev-collage" aria-hidden="true">
            {[0, 1, 2].map(i => g[i] && <img key={i} src={g[i].src} alt="" />)}
          </div>}
        </section>

        {st.bio && (
          <section id="about" className="ev-sec wrap">
            <div className="ev-head"><p className="ev-eyebrow">About</p><h2>{st.about_title || `Hi, I'm ${first}`}</h2></div>
            <div className="ev-bio">{st.bio.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}</div>
          </section>
        )}

        {g.length > 0 && (
          <section id="work" className="ev-sec wrap">
            <div className="ev-head">
              <p className="ev-eyebrow">Recent work</p>
              <h2>{st.work_title || "A few favourites"}</h2>
              {insta && <a className="ev-link" href={`https://instagram.com/${insta}`} target="_blank" rel="noopener">More on Instagram @{insta} ↗</a>}
            </div>
            <div className="ev-gallery">
              {g.slice(0, 12).map((p, i) => (
                <figure key={i}><img src={p.src} alt={p.label || "Recent work by " + first} loading="lazy" />{p.label && <figcaption>{p.label}</figcaption>}</figure>
              ))}
            </div>
          </section>
        )}

        <section id="services" className="ev-sec wrap">
          <div className="ev-head">
            <p className="ev-eyebrow">Services</p>
            <h2>What I do</h2>
            <p className="muted">Prices and times are live from my booking page.{hasColour ? " Colour services need a quick patch test first, and it's free." : ""}</p>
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
          ) : <p className="muted">See the full menu on my booking page.</p>}
          <Link className="btn primary ev-big ev-center" to={BOOK}>{services.length ? `See all ${services.length} services and book` : "See all services and book"}</Link>
        </section>

        {hasWedding && (
          <section id="bridal" className="ev-bridal">
            <div className="wrap ev-bridal-in">
              {(g[6] || g[3] || g[0]) && <img src={(g[6] || g[3] || g[0]).src} alt="" aria-hidden="true" />}
              <div>
                <p className="ev-eyebrow">Weddings</p>
                <h2>I come to you on the morning</h2>
                <p>{st.wedding_text || WEDDING_DEFAULT}</p>
                <Link className="btn primary ev-big" to={`${BOOK}?wedding=1`}>Request your wedding date</Link>
                <p className="mini-note">Tell me the date and who needs what, and I'll reply within 24 hours. Nothing to pay now.</p>
              </div>
            </div>
          </section>
        )}

        {reviews.stats && <div className="ev-sec wrap"><ReviewList {...reviews} className="reviews-site" /></div>}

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
              {!st.lunch && <p className="muted">No fixed lunch break, so you can book any free slot.</p>}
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
          <Link className="btn primary ev-big" to={BOOK}>Book with {first}</Link>
          <InstallButton who="client" name={st.business_name} className="ia-foot">📲 Save {st.business_name} to your home screen</InstallButton>
        </section>
      </main>

      <footer className="ev-foot wrap">
        <span>© {new Date().getFullYear()} {st.business_name}</span>
        {insta && <a href={`https://instagram.com/${insta}`} target="_blank" rel="noopener">Instagram</a>}
        <span>Bookings by Lane AI · <a href="/privacy">Privacy</a></span>
      </footer>

      <div className="ev-sticky"><Link className="btn primary block" to={BOOK}>Book an appointment</Link></div>
    </div>
  );
}
