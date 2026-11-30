// Search and AI visibility: every stylist page tells Google, ChatGPT, Perplexity and link previews
// (Instagram, WhatsApp, iMessage) who the stylist is, what they offer, prices, area and hours.
// Free: no paid API, nothing for the stylist to set up. Everything comes from their existing settings.
import { readFile } from "node:fs/promises";
import path from "node:path";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const PRIVATE = /^\/(studio|admin|login|signup|b)(\/|$)/;
const RESERVED = new Set(["", "studio", "admin", "login", "signup", "b", "privacy", "terms", "api", "assets", "icons", "stylists"]);
// Test pages stay out of search. Add more with the SEO_HIDE setting, e.g. "test-salon,demo".
const HIDDEN = new Set(String(process.env.SEO_HIDE ?? "test-salon").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => "£" + (Number(n) % 1 ? Number(n).toFixed(2) : Number(n));
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };
const plain = s => String(s || "").replace(/\*/g, "");
const abs = (u, base) => !u ? "" : /^https?:\/\//.test(u) ? u : u.startsWith("/") ? base + u : "";
// JSON inside <script>: stop "</script>" or "<!--" in a bio from ending the block early.
const jsonLd = o => JSON.stringify(o).replace(/</g, "\\u003c");
const headlineOf = st => (st.headline || "").trim() || (st.stylist_name ? `Hair by ${st.stylist_name}` : st.business_name);
const mobileOf = st => st.visit_mode === "mobile" ? "mobile" : st.visit_mode === "both" ? "both" : "salon";

export function makeSeo({ admin, DIST, publicUrl = "" }) {
  let shell = null;
  const loadShell = async () => (shell ??= await readFile(path.join(DIST, "index.html"), "utf8"));
  const cache = new Map();   // page -> { at, meta }, 10 minutes, so search bots don't hit the database on every visit

  async function stylistPage(seg) {
    if (!admin || RESERVED.has(seg) || !/^[a-z0-9-]{1,60}$/.test(seg)) return null;
    const hit = cache.get(seg); if (hit && Date.now() - hit.at < 600_000) return hit.meta;
    const { data: found } = await admin.rpc("resolve_link", { p: seg });
    const link = found?.[0];
    let meta = null;
    if (link) {
      const { data: st } = await admin.from("stylists").select("*").eq("slug", link.slug).eq("active", true).maybeSingle();
      if (st) {
        const { data: services } = await admin.from("services").select("*")
          .eq("stylist_id", st.id).eq("active", true).order("sort").limit(200);
        // A moved link points search engines at the new address; a salon page link is its own page.
        const own = link.kind === "site" ? seg : st.slug;
        // Reviews from real bookings (009_followups.sql). Missing before that update runs, which is fine.
        const [{ data: stats }, { data: reviews }] = await Promise.all([
          admin.rpc("review_stats", { p_slug: st.slug }), admin.rpc("public_reviews", { p_slug: st.slug, p_limit: 10 })]);
        meta = { st, services: services || [], path: "/" + own, site: link.kind === "site", stats: stats?.[0]?.n ? stats[0] : null, reviews: reviews || [] };
      }
    }
    if (cache.size > 1000) cache.clear();
    cache.set(seg, { at: Date.now(), meta });
    return meta;
  }

  function describe({ st, services }) {
    const area = (st.area || "").trim();
    const mode = mobileOf(st);
    const top = [...new Set(services.filter(s => !s.wedding).map(s => s.category))].slice(0, 3).join(", ").toLowerCase();
    const from = services.filter(s => Number(s.price) > 0).map(s => Number(s.price));
    const where = mode === "mobile" ? (area ? `Mobile hairdresser covering ${area}` : "Mobile hairdresser who comes to you")
      : mode === "both" ? `Hairdresser${area ? ` in ${area}` : ""}, in the salon or at your home` : `Hairdresser${area ? ` in ${area}` : ""}`;
    const auto = `${where}.${top ? ` ${top[0].toUpperCase() + top.slice(1)}.` : ""}${from.length ? ` Prices from ${money(Math.min(...from))}.` : ""} See live availability and book online, no app needed.`;
    const bio = plain(st.bio).trim();
    return clip(bio ? `${bio}${/[.!?]$/.test(bio) ? "" : "."} ${auto}` : auto, 300);
  }

  function hoursSpec(hours) {
    const out = [];
    for (let d = 0; d < 7; d++) {
      const h = hours?.[d] ?? hours?.[String(d)];
      if (Array.isArray(h) && h[0] && h[1]) out.push({ "@type": "OpeningHoursSpecification", dayOfWeek: "https://schema.org/" + DAYS[d], opens: h[0], closes: h[1] });
    }
    return out;
  }

  function schema(m, base, url, description, image) {
    const { st, services } = m;
    const priced = services.filter(s => Number(s.price) > 0);
    const prices = priced.map(s => Number(s.price)).concat(priced.map(s => Number(s.price_to || 0)).filter(Boolean));
    const mode = mobileOf(st);
    const ig = (st.instagram || "").replace(/^@/, "").trim();
    const o = {
      "@context": "https://schema.org", "@type": "HairSalon", "@id": url + "#business",
      name: st.business_name, alternateName: headlineOf(st) !== st.business_name ? headlineOf(st) : undefined,
      description, url, image: image || undefined, logo: abs(st.logo_url, base) || undefined,
      founder: st.stylist_name ? { "@type": "Person", name: st.stylist_name } : undefined,
      sameAs: /^[A-Za-z0-9._]{1,30}$/.test(ig) ? ["https://www.instagram.com/" + ig] : undefined,
      priceRange: prices.length ? `${money(Math.min(...prices))}-${money(Math.max(...prices))}` : undefined,
      currenciesAccepted: "GBP",
      openingHoursSpecification: hoursSpec(st.hours),
      potentialAction: { "@type": "ReserveAction", target: { "@type": "EntryPoint", urlTemplate: base + "/" + st.slug, actionPlatform: ["https://schema.org/DesktopWebPlatform", "https://schema.org/MobileWebPlatform"] }, result: { "@type": "Reservation", name: "Appointment" } },
      hasOfferCatalog: services.length ? { "@type": "OfferCatalog", name: "Services", itemListElement: services.slice(0, 100).map(s => ({
        "@type": "Offer", priceCurrency: "GBP",
        ...(Number(s.price) > 0 ? (s.price_to ? { priceSpecification: { "@type": "PriceSpecification", minPrice: Number(s.price), maxPrice: Number(s.price_to), priceCurrency: "GBP" } } : { price: Number(s.price) }) : {}),
        itemOffered: { "@type": "Service", name: s.name, category: s.category, ...(s.description ? { description: s.description } : {}), ...(s.mins ? { duration: `PT${s.mins}M` } : {}) }
      })) } : undefined
    };
    // Star rating from clients' reviews of real, completed bookings, all shown on the page itself.
    if (m.stats) {
      o.aggregateRating = { "@type": "AggregateRating", ratingValue: Number(m.stats.average), reviewCount: m.stats.n, bestRating: 5, worstRating: 1 };
      o.review = (m.reviews || []).slice(0, 5).map(r => ({ "@type": "Review", author: { "@type": "Person", name: r.author || "A client" },
        datePublished: String(r.created_at).slice(0, 10), reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
        ...(r.body ? { reviewBody: r.body } : {}) }));
    }
    if (st.area) {
      if (mode === "salon" || mode === "both") o.address = { "@type": "PostalAddress", addressLocality: st.area, addressCountry: "GB" };
      o.areaServed = { "@type": "Place", name: st.area };
    }
    return JSON.parse(JSON.stringify(o));   // drop the undefined fields
  }

  // Readable text for crawlers that don't run JavaScript (most AI search bots). The app replaces it as soon as it loads.
  function snapshot(m, description, base) {
    const { st, services } = m;
    const byCat = new Map();
    for (const s of services.filter(s => !s.wedding).slice(0, 120)) (byCat.get(s.category) || byCat.set(s.category, []).get(s.category)).push(s);
    const hours = hoursSpec(st.hours).map(h => `${h.dayOfWeek.split("/").pop()} ${h.opens}-${h.closes}`).join(", ");
    const cats = [...byCat].map(([c, list]) => `<h3>${esc(c)}</h3><ul>${list.map(s =>
      `<li>${esc(s.name)}${Number(s.price) > 0 ? ` ${money(s.price)}${s.price_to ? "-" + money(s.price_to) : ""}` : ""}${s.mins ? `, ${s.mins} min` : ""}${s.description ? `. ${esc(s.description)}` : ""}</li>`).join("")}</ul>`).join("");
    const weddings = services.some(s => s.wedding) ? `<p>Wedding and occasion hair on location, by request.</p>` : "";
    const rated = m.stats ? `<p>Rated ${esc(m.stats.average)} out of 5 from ${m.stats.n} client review${m.stats.n === 1 ? "" : "s"}.</p>` : "";
    const said = (m.reviews || []).filter(r => r.body).slice(0, 5).map(r => `<li>${"★".repeat(r.rating)} “${esc(r.body)}” ${esc(r.author)}</li>`).join("");
    return `<main class="seo-snap"><h1>${esc(st.business_name)}</h1><p>${esc(headlineOf(st))}${st.area ? " · " + esc(st.area) : ""}</p><p>${esc(description)}</p>${rated}`
      + (hours ? `<p>Opening hours: ${esc(hours)}.</p>` : "") + cats + weddings + (said ? `<h3>What clients say</h3><ul>${said}</ul>` : "")
      + `<p><a href="${esc(base + "/" + st.slug)}">Book online with ${esc(st.stylist_name || st.business_name)}</a></p></main>`;
  }

  function head({ title, description, url, image, noindex, ld }) {
    return [
      `<title>${esc(title)}</title>`,
      `<meta name="description" content="${esc(description)}">`,
      noindex ? `<meta name="robots" content="noindex">` : `<link rel="canonical" href="${esc(url)}">`,
      `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="Lane AI Bookings">`,
      `<meta property="og:title" content="${esc(title)}">`, `<meta property="og:description" content="${esc(description)}">`,
      `<meta property="og:url" content="${esc(url)}">`, `<meta property="og:locale" content="en_GB">`,
      image ? `<meta property="og:image" content="${esc(image)}">` : "",
      `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">`,
      ld ? `<script type="application/ld+json">${jsonLd(ld)}</script>` : ""
    ].filter(Boolean).join("\n  ");
  }

  const fill = (html, headHtml, body = "") => html
    .replace(/<title>[\s\S]*?<\/title>\s*/, "")
    .replace(/<meta name="description"[^>]*>\s*/, "")
    .replace("</head>", () => `  ${headHtml}\n  <style>.seo-snap{max-width:640px;margin:40px auto;padding:0 16px;font:15px/1.5 system-ui,sans-serif;color:#6e635a}.seo-snap h1{font-size:22px;color:#221c18}.seo-snap h3{font-size:15px;margin:16px 0 4px}.seo-snap ul{padding-left:18px;margin:0}</style>\n</head>`)
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);

  const LANDING = {
    title: "Lane AI Bookings: booking links for independent hairdressers",
    description: "A booking page for your Instagram bio, for salon and mobile hairstylists. Clients book in seconds with no app. Home visits and route planning, reminders, waitlist alerts, rebook reminders, reviews, deposits, found on Google and ChatGPT. £11.99 a month, 0% commission."
  };
  // Plain-text copy of the sales page for search and AI bots that don't run JavaScript. The app replaces it on load.
  const LANDING_SNAP = `<div class="seo-snap"><h1>Lane AI Bookings: booking pages for independent and mobile hairstylists</h1>
<p>One booking link for your Instagram bio. Clients see your prices and live availability and book in a minute, at your chair or their door, with no app or account. Flat £11.99 a month, 0% commission. Founding stylists get the first 3 months free.</p>
<h3>What's included</h3><ul><li>Booking page and link that works inside Instagram and WhatsApp</li><li>Found on Google and AI assistants like ChatGPT</li><li>Mobile stylists: bookings at the client's address, travel area, travel time between visits, Nearby days, the day's route in Google Maps, directions in Google Maps, Apple Maps or Waze</li><li>"Write it for me" AI help for bios, service descriptions and Instagram captions</li><li>Email confirmations and reminders</li><li>Deposits by bank transfer or the stylist's own Stripe account</li><li>Record tap-to-pay, cash and bank transfer payments</li><li>QR code, share and NFC sticker sharing</li><li>Waitlist alerts: when someone cancels, waitlist clients are emailed a link to the free time and the first to book gets it</li><li>Rebook reminders a set number of weeks after a visit, with a one-tap Book again link</li><li>Star-rated reviews from clients who really booked, shown on the stylist page and in its Google search data</li><li>Client cards with allergies and colour formulas, wedding requests</li></ul>
<h3>Pricing</h3><ul><li>Founding stylists: £0 for the first 3 months</li><li>Solo: £11.99 a month</li><li>Studio (several stylists, coming soon): £39 a month</li></ul>
<p><a href="/signup">Create your free page</a></p></div>`;

  async function page(pathname, origin) {
    const base = (publicUrl || origin).replace(/\/+$/, "");
    const html = await loadShell();
    if (PRIVATE.test(pathname)) return fill(html, head({ title: "Lane AI Bookings", description: LANDING.description, url: base + pathname, noindex: true }));
    if (pathname === "/" || pathname === "") return fill(html, head({ ...LANDING, url: base + "/", image: base + "/icons/studio-512.png", ld: {
      "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Lane AI Bookings", applicationCategory: "BusinessApplication", operatingSystem: "Web",
      description: LANDING.description, url: base + "/", offers: { "@type": "Offer", price: "11.99", priceCurrency: "GBP" } } }), LANDING_SNAP);
    if (pathname === "/privacy" || pathname === "/terms") return fill(html, head({ title: `${pathname === "/privacy" ? "Privacy policy" : "Terms"} | Lane AI Bookings`, description: LANDING.description, url: base + pathname }));
    const segs = pathname.split("/").filter(Boolean);
    const m = segs.length <= 2 ? await stylistPage(segs[0].toLowerCase()).catch(e => { console.error("seo", e.message); return null; }) : null;
    if (!m) return html;
    const { st } = m;
    const sitePage = m.site || segs[1] === "home";
    const url = base + (segs[1] === "home" ? `/${st.slug}/home` : m.path);
    const description = describe(m);
    const g = Array.isArray(st.gallery) ? st.gallery : [];
    const image = abs(g[0]?.src, base) || abs(st.logo_url, base) || (st.icon_url ? abs(st.icon_url + "-512.png", base) : "");
    const where = st.area ? ` in ${st.area}` : "";
    const title = sitePage ? `${st.business_name}: ${headlineOf(st)}${where}` : `Book ${st.business_name}${where} | ${headlineOf(st)}`;
    const noindex = HIDDEN.has(st.slug) || segs.length === 2 && segs[1] !== "home";
    return fill(html, head({ title: clip(title, 70), description, url, image, noindex, ld: noindex ? null : schema(m, base, url, description, image) }), snapshot(m, description, base));
  }

  async function listed() {
    if (!admin) return [];
    const { data } = await admin.from("stylists").select("*").eq("active", true).limit(5000);
    return (data || []).filter(s => !HIDDEN.has(s.slug));
  }

  async function sitemap(origin) {
    const base = (publicUrl || origin).replace(/\/+$/, "");
    const urls = ["/", "/privacy", "/terms"];
    for (const s of await listed()) { urls.push("/" + s.slug); if (s.site_slug) urls.push("/" + s.site_slug); }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${esc(base + u)}</loc></url>`).join("\n")}\n</urlset>\n`;
  }

  function robots(origin) {
    const base = (publicUrl || origin).replace(/\/+$/, "");
    // Search engines and AI assistants (ChatGPT, Claude, Perplexity, Gemini) are all welcome on the public pages.
    return `User-agent: *\nAllow: /\nDisallow: /studio\nDisallow: /admin\nDisallow: /login\nDisallow: /b/\nDisallow: /api/\n\nSitemap: ${base}/sitemap.xml\n`;
  }

  // A plain-text directory for AI assistants (the llms.txt convention).
  async function llms(origin) {
    const base = (publicUrl || origin).replace(/\/+$/, "");
    const lines = [`# Lane AI Bookings`, ``, `> Booking pages for independent hairdressers in the UK. Each page shows live availability and takes bookings online, with no app or account needed.`, ``, `## Hairdressers`, ``];
    for (const s of await listed()) {
      const mode = mobileOf(s);
      const bits = [headlineOf(s), s.area, mode === "mobile" ? "mobile, comes to you" : mode === "both" ? "salon or home visits" : ""].filter(Boolean).join(", ");
      lines.push(`- [${s.business_name}](${base}/${s.site_slug || s.slug}): ${bits}. Book: ${base}/${s.slug}`);
    }
    lines.push(``, `## For stylists`, ``, `- [Lane AI Bookings](${base}/): for salon and mobile hairstylists. £11.99 a month (first 3 months free for founding stylists), 0% commission. Home visits and route planning, reminders, deposits, found on Google and ChatGPT. Sign up: ${base}/signup`);
    return lines.join("\n") + "\n";
  }

  return { page, sitemap, robots, llms, forget: () => cache.clear() };
}
