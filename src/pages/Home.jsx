import { useEffect } from "react";
import { Link } from "react-router-dom";
import "./landing.css";
import { LegalFooter } from "./Legal";

// Public product page at "/": what a stylist sees before signing up. Shown to everyone, logged in or not.
// Logged-in stylists get a "My dashboard" button instead of "Log in"; nobody is redirected away.

const FEATURES = [
  ["🔗", "One link for your Instagram bio", "Your services, prices, photos and live availability on one page. It opens straight inside Instagram and WhatsApp, with no app or account for clients."],
  ["🔎", "Found on Google and ChatGPT", "Your page is set up so Google and AI assistants like ChatGPT can read your services, prices, hours and area, and send clients straight to your Book button."],
  ["🚗", "Made for mobile stylists too", "Clients book at their own address. Set how far you travel, and the app keeps travel time free between home visits."],
  ["🧭", "Your day's route, one tap", "See your home visits in order with miles between them, open the whole day in Google Maps, and get directions in Google Maps, Apple Maps or Waze."],
  ["✨", "Write it for me", "Stuck on your bio, service descriptions or an Instagram caption? Tap one button for a first draft in your own style, then edit it."],
  ["✉", "Reminders sent for you", "Clients get a confirmation the moment they book and an email reminder before their appointment, so fewer people forget."],
  ["£", "Deposits, if you want them", "Ask for a deposit on colour, extensions or anything long. Clients pay by bank transfer or by card through your own Stripe account. The money goes to you, never through us."],
  ["💳", "Take payment on your phone", "Use a free tap-to-pay app like SumUp to take cards on your phone, then tap Paid on the appointment. Cash and bank transfer too."],
  ["📲", "Tap & share", "Show a QR code, share your page by AirDrop or WhatsApp, or put it on an NFC sticker so clients just tap their phone."],
  ["↺", "Cancellations filled for you", "When someone cancels, clients on your waitlist get an email straight away with a link to that exact time. The first to tap books it."],
  ["⏰", "Rebook reminders", "\"It's been 6 weeks since your cut, book again?\" sent for you, with a one-tap Book again button. You choose the weeks for each service."],
  ["★", "Reviews from real clients", "After each visit, clients are asked for a star rating. Reviews show on your page and in your Google search details, and only people who really booked can leave one."],
  ["✎", "Client cards", "Allergies, patch tests, notes and colour formulas, right there when you open the appointment."],
  ["♥", "Wedding requests", "Brides send their date, ready-by time and who needs what. You accept or decline, then take a deposit."],
];

const MOBILE = [
  ["Book at the client's address", "Clients type their postcode first. If they're outside your travel area, they're asked to message you instead."],
  ["Travel time built in", "Choose how long to keep free between home visits, so you're never double-booked across town."],
  ["Nearby days", "When a client books, days you're already working near them are marked Nearby and shown first."],
  ["Directions in one tap", "Google Maps, Apple Maps or Waze, straight from the appointment or your Next home visit card."],
];

// Follow-ups that bring clients back, shown in their own section.
const AUTOPILOT = [
  ["Gaps filled", "A cancellation emails everyone on your waitlist whose service and preferred times fit. First to book gets the slot, and you don't lift a finger."],
  ["Regulars come back on time", "A friendly reminder the number of weeks after a visit that you choose, like 6 weeks after a cut or 5 after roots. Only if they haven't booked already."],
  ["Stars that win new clients", "A quick rating request a couple of hours after the appointment. Reviews go on your page, and every reviewer is invited to post on Google too."],
  ["All free, all switched on", "Sent by email in your name, with replies coming to you. Turn each one off whenever you like."],
];

const COMPARE = [
  ["Commission on bookings", "None, ever", "Often, on new clients", "None"],
  ["Monthly cost", "£11.99 flat", "Subscription plus fees", "Free, but costs you hours"],
  ["Your clients stay yours", "Yes, your page and brand", "Listed next to other salons", "Yes"],
  ["Works from Instagram", "Made for it", "Sends clients to their app", "Slowly, in the DMs"],
  ["Home visits and route planning", "Built in", "Rarely", "A map and a notebook"],
  ["Found on Google and ChatGPT", "Your own page", "Their listing, next to rivals", "Only if you have a website"],
  ["Deposits", "To your own account", "Through their checkout", "Bank transfers you chase"],
  ["Cancellations refilled", "Waitlist emailed for you", "Sometimes", "Scrolling your DMs for someone free"],
  ["Rebook reminders and reviews", "Included", "Often extra", "Only if you remember"],
];

const FAQ = [
  ["Do my clients need to download anything?", "No. They tap your link, pick a service and a time, and book. No app, no account, no password. It works inside Instagram and WhatsApp."],
  ["How long does it take to set up?", "About ten minutes. Sign up with your name and email, and you get a page with a starter menu straight away. Then change your services, prices, hours, photos and colours whenever you like."],
  ["Do you take a cut of my bookings?", "No. It's a flat monthly price with 0% commission. Deposits go straight to you, by bank transfer or through your own Stripe account (Stripe charges its usual card fee)."],
  ["Can I still take bookings in my DMs?", "Yes. Add them to your diary yourself in a few taps. Most stylists find the DMs get much quieter once the link is in their bio."],
  ["What happens after the free 3 months?", "Founding stylists pay nothing for the first 3 months. After that it's £11.99 a month for Solo. No contract, cancel any time."],
  ["I'm a mobile stylist. Does it work for home visits?", "Yes. Choose \"I go to my clients\" or \"Both\" under Where you work. Clients book at their own postcode, you set how far you travel, and your day's route opens in Google Maps with one tap."],
  ["Will clients find me on Google?", "Your page is built so Google and AI assistants like ChatGPT can read your services, prices, hours and area. It can take a few weeks for a new page to show up in search, so keep the link in your Instagram bio too."],
  ["Can clients leave fake reviews?", "No. Only a client who booked through your page and had their appointment can leave a review, using the private link in their email. You can hide one that's abusive, spam or shares personal details."],
  ["I work with another stylist. Can we share?", "Salon pages with several stylists, each with their own diary, are coming soon on the Studio plan. Sign up now and we'll move you over when it's ready."],
];

function PhoneMock() {
  return (
    <div className="lp-phone" aria-hidden="true">
      <div className="lp-phone-in">
        <div className="lp-ph-head">
          <div className="lp-ph-logo">S</div>
          <div><b>Hair by Sharon</b><small>@hairbysharon · Leeds</small></div>
        </div>
        <p className="lp-ph-label">Pick a service</p>
        {[["Root colour", "1h 30m", "£65", true], ["Balayage & toner", "3h 30m", "£160", false], ["Cut & blow dry", "1h", "£45", false]].map(([n, d, p, on]) => (
          <div key={n} className={"lp-ph-svc" + (on ? " on" : "")}><span><b>{n}</b><small>{d}</small></span><b>{p}</b></div>
        ))}
        <p className="lp-ph-label">Saturday 6 December</p>
        <div className="lp-ph-times">{["10:00", "10:30", "13:00", "15:30"].map((t, i) => <span key={t} className={i === 1 ? "on" : ""}>{t}</span>)}</div>
        <div className="lp-ph-btn">Book Sat 10:30</div>
      </div>
    </div>
  );
}

export default function Home({ session }) {
  useEffect(() => {
    const old = document.title;
    document.title = "Lane AI Bookings · Booking pages for independent stylists";
    return () => { document.title = old; };
  }, []);
  const loggedIn = !!session;

  return (
    <div className="lp">
      <header className="lp-nav wrap">
        <div className="lp-nav-in">
          <Link to="/" className="lp-logo"><span>Lane</span> AI <small>Bookings</small></Link>
          <nav className="lp-links">
            <a href="#features">Features</a><a href="#mobile">Mobile</a><a href="#pricing">Pricing</a><a href="#faq">Questions</a>
          </nav>
          {loggedIn
            ? <Link className="btn small" to="/studio">My dashboard</Link>
            : <Link className="btn small" to="/login">Log in</Link>}
          <Link className="btn small primary lp-nav-cta" to="/signup">Start free</Link>
        </div>
      </header>

      <section className="lp-hero wrap">
        <div className="lp-hero-in">
          <div className="lp-hero-copy">
            <p className="lp-eyebrow">For independent and mobile hairstylists</p>
            <h1>Your Instagram followers, <em>booked in.</em> Without the DMs.</h1>
            <p className="lp-lead">One booking link for your bio. Clients see your prices and real availability and book in a minute, at your chair or their door, with no app to download. You keep every penny: a flat £11.99 a month and 0% commission.</p>
            <div className="lp-cta-row">
              <Link className="btn primary lp-big" to="/signup">Create your free page</Link>
              <a className="btn lp-big" href="#how">See how it works</a>
            </div>
            <p className="lp-small">Founding stylists: first 3 months free. No card needed.</p>
          </div>
          <PhoneMock />
        </div>
        <dl className="lp-stats">
          <div><dt>0%</dt><dd>commission</dd></div>
          <div><dt>£11.99</dt><dd>a month, flat</dd></div>
          <div><dt>No app</dt><dd>for your clients</dd></div>
          <div><dt>10 min</dt><dd>to set up</dd></div>
        </dl>
      </section>

      <section className="lp-sec lp-pain wrap">
        <div className="lp-in">
          <p className="lp-eyebrow">Sound familiar?</p>
          <h2>Instagram brings the clients. Then the admin starts.</h2>
          <div className="lp-grid3">
            <article><h3>“How much is a balayage? Are you free Saturday?”</h3><p>The same questions in your DMs every day, answered between clients. Some never reply, and the slot stays empty.</p></article>
            <article><h3>The 3-hour no-show</h3><p>A long colour or extensions appointment that doesn't turn up costs you a day's takings, and sometimes the hair you already bought.</p></article>
            <article><h3>Paying commission on your own clients</h3><p>Marketplace apps take a cut of bookings. You found these clients yourself. You should keep all of the money.</p></article>
          </div>
        </div>
      </section>

      <section className="lp-sec wrap" id="features">
        <div className="lp-in">
          <p className="lp-eyebrow">What you get</p>
          <h2>Everything a busy stylist needs. Nothing you don't.</h2>
          <div className="lp-feats">
            {FEATURES.map(([icon, t, d]) => (
              <article key={t}><span className="lp-ico" aria-hidden="true">{icon}</span><h3>{t}</h3><p>{d}</p></article>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-sec lp-mobile wrap" id="autopilot">
        <div className="lp-in lp-mobile-in">
          <div>
            <p className="lp-eyebrow">Keep your diary full</p>
            <h2>Cancellations filled. Regulars rebooked. Reviews collected.</h2>
            <p className="lp-lead">Three things that bring in bookings while you're with a client, all sent for you automatically. Nothing to set up and no extra cost.</p>
          </div>
          <ul className="lp-mlist">
            {AUTOPILOT.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}
          </ul>
        </div>
      </section>

      <section className="lp-sec lp-alt wrap" id="how">
        <div className="lp-in">
          <p className="lp-eyebrow">How it works</p>
          <h2>Live in three steps</h2>
          <ol className="lp-steps">
            <li><b>Sign up</b><p>Your name, your salon name and your email. You get a code by email, and your page is made with a starter menu.</p></li>
            <li><b>Make it yours</b><p>Set your services, prices, hours, photos, logo and colours, and whether you visit clients at home. Stuck for words? Tap ✨ Write it for me.</p></li>
            <li><b>Put the link in your bio</b><p>Clients book themselves. You see every booking in your diary, and reminders, waitlist alerts, rebook nudges and review requests go out automatically.</p></li>
          </ol>
          <Link className="btn primary lp-big" to="/signup">Create your free page</Link>
        </div>
      </section>

      <section className="lp-sec lp-mobile wrap" id="mobile">
        <div className="lp-in lp-mobile-in">
          <div>
            <p className="lp-eyebrow">For mobile stylists</p>
            <h2>Home visits, without the back-and-forth.</h2>
            <p className="lp-lead">Address, postcode, travel time and the day's route are handled for you. All free, with no extra apps or map subscriptions.</p>
          </div>
          <ul className="lp-mlist">
            {MOBILE.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}
          </ul>
        </div>
      </section>

      <section className="lp-sec wrap">
        <div className="lp-in">
          <p className="lp-eyebrow">How it compares</p>
          <h2>Built for one chair, priced like it.</h2>
          <div className="lp-table-wrap">
            <table className="lp-table">
              <thead><tr><th scope="col"><span className="sr">Feature</span></th><th scope="col" className="us">Lane AI</th><th scope="col">Marketplace apps</th><th scope="col">DMs and a paper diary</th></tr></thead>
              <tbody>{COMPARE.map(([k, a, b, c]) => <tr key={k}><th scope="row">{k}</th><td className="us">{a}</td><td>{b}</td><td>{c}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="lp-sec lp-alt wrap" id="pricing">
        <div className="lp-in">
          <p className="lp-eyebrow">Pricing</p>
          <h2>One flat price. 0% commission, always.</h2>
          <div className="lp-plans">
            <article className="lp-plan hi">
              <span className="chip new">Founding stylists</span>
              <h3>First 3 months</h3>
              <p className="lp-price">£0</p>
              <p>Everything in Solo, free for 3 months while we grow, in return for honest feedback.</p>
              <Link className="btn primary block" to="/signup">Claim a founding spot</Link>
            </article>
            <article className="lp-plan">
              <h3>Solo</h3>
              <p className="lp-price">£11.99<small>/month</small></p>
              <ul><li>Your booking page and link</li><li>Found on Google and ChatGPT</li><li>Home visits, travel area and route planning</li><li>Email confirmations and reminders</li><li>Deposits by bank transfer or card</li><li>Waitlist alerts that fill cancellations</li><li>Rebook reminders and client reviews</li><li>Client cards and wedding requests</li><li>"Write it for me" help, 30 a month</li><li>Your own logo, colours and photos</li></ul>
              <Link className="btn block" to="/signup">Start free</Link>
            </article>
            <article className="lp-plan">
              <span className="chip">Coming soon</span>
              <h3>Studio</h3>
              <p className="lp-price">£39<small>/month</small></p>
              <ul><li>One salon page, several stylists</li><li>Each stylist gets their own diary and login</li><li>Clients choose who they book with</li><li>Everything in Solo</li></ul>
            </article>
          </div>
          <p className="lp-small center-t">No contract. Cancel any time. If you take card deposits, Stripe charges its own card fee. We take nothing. See our <Link to="/terms">terms</Link> and <Link to="/privacy">privacy policy</Link>.</p>
        </div>
      </section>

      <section className="lp-sec wrap" id="faq">
        <div className="lp-in lp-narrow">
          <p className="lp-eyebrow">Questions</p>
          <h2>Before you ask</h2>
          <div className="lp-faq">
            {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </div>
      </section>

      <section className="lp-final wrap">
        <div className="lp-in">
          <h2>Ready to stop answering “are you free Saturday?”</h2>
          <p>Make your booking page in about ten minutes. Free for your first 3 months.</p>
          <Link className="btn primary lp-big" to="/signup">Create your free page</Link>
          <p className="lp-agree">By signing up you agree to our <Link to="/terms">terms</Link> and <Link to="/privacy">privacy policy</Link>.</p>
        </div>
      </section>

      <LegalFooter />
    </div>
  );
}
