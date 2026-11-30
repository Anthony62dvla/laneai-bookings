import { useEffect } from "react";
import { Link } from "react-router-dom";
import "./landing.css";

// /privacy and /terms. Plain-English policies for stylists and their clients.
// Change OPERATOR once the legal entity name is confirmed (e.g. "Lane AI, a trading name of X Limited, company no. 12345678").
const OPERATOR = "Lane AI";
const CONTACT = "hello@laneai.co.uk";
const UPDATED = "30 November 2026";

function Shell({ title, children }) {
  useEffect(() => {
    const old = document.title;
    document.title = `${title} · Lane AI Bookings`;
    window.scrollTo(0, 0);
    return () => { document.title = old; };
  }, [title]);
  return (
    <div className="lp">
      <header className="lp-nav wrap">
        <div className="lp-nav-in">
          <Link to="/" className="lp-logo"><span>Lane</span> AI <small>Bookings</small></Link>
          <Link className="btn small primary" to="/signup">Start free</Link>
        </div>
      </header>
      <main className="lp-sec wrap">
        <article className="lp-in lp-narrow lp-legal">
          <p className="lp-eyebrow">Last updated {UPDATED}</p>
          <h1>{title}</h1>
          {children}
        </article>
      </main>
      <LegalFooter />
    </div>
  );
}

export function LegalFooter() {
  return (
    <footer className="lp-foot wrap">
      <div className="lp-in">
        <span>© {OPERATOR} · Booking pages for independent stylists · Made in the UK</span>
        <span><Link to="/privacy">Privacy</Link> · <Link to="/terms">Terms</Link> · <a href={`mailto:${CONTACT}`}>{CONTACT}</a></span>
      </div>
    </footer>
  );
}

export function Privacy() {
  return (
    <Shell title="Privacy policy">
      <p className="lp-lead">This explains what information our booking service holds, why, who can see it, and what you can ask us to do with it. It covers two groups of people: <b>stylists</b> who use {OPERATOR} to run their bookings, and <b>clients</b> who book with them.</p>

      <h2>Who is responsible for your information</h2>
      <p><b>If you are a stylist</b>, {OPERATOR} is the controller of your account information (your name, email, business details and how you use the service).</p>
      <p><b>If you are a client</b>, the stylist or salon you book with is the controller of your booking information. They decide what to keep and how to use it. {OPERATOR} stores and processes it on their behalf, only to run their bookings. Questions about your booking, or requests to see or delete your details, should go to your stylist first. You can also contact us and we will pass your request on and help them deal with it.</p>
      <p>Contact: <a href={`mailto:${CONTACT}`}>{CONTACT}</a></p>

      <h2>What we hold</h2>
      <h3>About stylists</h3>
      <ul>
        <li>Your name, email address, business name, booking link, and anything you add to your page (bio, photos, logo, services, prices, opening hours, area).</li>
        <li>If you take deposits by bank transfer: the account name, sort code and account number you choose to show clients. If you take card deposits, you connect your own Stripe account and we keep only the Stripe account ID, not your card or bank login.</li>
        <li>Basic technical logs (such as when you logged in) to keep the service secure.</li>
      </ul>
      <h3>About clients</h3>
      <ul>
        <li>What you give when you book: your name, phone number and email, the service, date and time, and any note you add.</li>
        <li>If your stylist comes to you: the address and postcode of the appointment, so they can find you and plan their day.</li>
        <li>If you join a waitlist or send a wedding request: your name, phone, email, the date, ready-by time, venue and what you need.</li>
        <li>If you leave a review: your star rating, what you write, and your first name and last initial, which are shown on your stylist's page with the service and month of your visit.</li>
        <li>What your stylist adds about you, such as appointment history, notes, colour formulas, and allergy or patch-test results. Allergy information can count as health information. Your stylist records it only to keep you safe during treatments.</li>
        <li>Whether a deposit has been paid. If you pay by card, Stripe handles your card details. We never see or store your card number.</li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To let clients book, change or cancel appointments, and to show stylists their diary (this is needed to provide the service: our contract with stylists, and the stylist's contract with their clients).</li>
        <li>To send booking confirmations, reminders and cancellation emails (needed to provide the service).</li>
        <li>For your stylist, to email clients on their waitlist when a time opens up, to remind past clients when it's time to book the same service again, and to ask for a review after a visit (the stylist's legitimate interest in looking after existing clients). Every one of these emails has a one-tap link to stop them.</li>
        <li>To log stylists in with a one-time email code, and to keep the service secure and working (our legitimate interest in running a safe service).</li>
        <li>To email stylists about their account and important changes to the service. We never send clients marketing of our own, and we never sell anyone's information.</li>
      </ul>

      <h2>Who else handles it</h2>
      <p>We use a small number of trusted providers to run the service. Each only gets what it needs:</p>
      <ul>
        <li><b>Supabase</b>: our database and login system. Data is stored in London, UK.</li>
        <li><b>Hostinger</b>: sends our emails from {CONTACT}.</li>
        <li><b>Our hosting provider</b>: runs the website and app servers.</li>
        <li><b>Stripe</b>: only if your stylist takes card deposits. The payment is between you and the stylist's own Stripe account, under <a href="https://stripe.com/gb/privacy" target="_blank" rel="noreferrer">Stripe's privacy policy</a>.</li>
        <li><b>postcodes.io</b>: if your stylist comes to you, the postcode you type is checked with this free UK postcode service to see if it is in their travel area. Only the postcode is sent, not your name or address.</li>
        <li><b>Anthropic</b>: only if a stylist taps "Write it for me". Their business details, service names and any text they type are sent to Anthropic's Claude AI to draft wording. No client information is sent, and Anthropic does not use it to train its models.</li>
        <li><b>Google Maps, Apple Maps or Waze</b>: only when a mobile stylist taps Directions or opens their route. The appointment address or postcode is passed to the map app they choose, under that company's privacy policy.</li>
        <li><b>Google Fonts</b>: our pages load fonts from Google, which receives your device's IP address when you open a page.</li>
      </ul>
      <p>Your stylist can see and manage their own clients' information. Stylists cannot see each other's clients. We may share information if the law requires it.</p>
      <p><b>Stylists' public pages</b> (business name, services, prices, hours, area, photos and bio) are published so search engines such as Google and AI assistants such as ChatGPT can find them. Your private starting postcode, client details and dashboard are never published.</p>

      <h2>How long we keep it</h2>
      <p>Stylist accounts are kept while the account is open. If a stylist closes their account, we delete their page and their clients' information within 90 days, unless the law requires us to keep something longer. A stylist or a client can ask us to delete a client's details at any time, and we will.</p>

      <h2>Cookies and storage on your device</h2>
      <p>We do not use advertising or tracking cookies. We store a few small items in your browser that the service needs to work: your login session if you are a stylist, sign-up details while you finish signing up, and whether you have installed the app. We don't need to ask for consent for these, because the service doesn't work without them.</p>

      <h2>Your rights</h2>
      <p>Under UK data protection law you can ask to see the information held about you, correct it, delete it, limit or object to how it is used, or get a copy to take elsewhere. Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. If you are a client, we will involve your stylist. We will reply within one month.</p>
      <p>If you are unhappy with how we have handled your information, you can complain to the Information Commissioner's Office at <a href="https://ico.org.uk/make-a-complaint/" target="_blank" rel="noreferrer">ico.org.uk</a>. We'd be grateful for the chance to put it right first.</p>

      <h2>Keeping it safe</h2>
      <p>Information is sent over encrypted connections. Each stylist can only reach their own data, which the database enforces. Logins use one-time codes sent by email, so there are no passwords to steal.</p>

      <h2>Changes</h2>
      <p>If we change this policy, we will update the date at the top. If a change matters, we will email stylists before it takes effect.</p>
    </Shell>
  );
}

export function Terms() {
  return (
    <Shell title="Terms of service">
      <p className="lp-lead">These terms are the agreement between {OPERATOR} ("we", "us") and you, the stylist or salon who signs up ("you"). They are written to be read. If anything is unclear, email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>

      <h2>1. What we provide</h2>
      <p>An online booking service: a booking page and link for your clients, a diary and dashboard for you, email confirmations and reminders, and optional tools such as home visits and route planning, deposits, recording payments, a waitlist with automatic alerts, rebook reminders, client reviews, client cards, wedding requests, sharing tools and AI writing help. Clients can only review appointments they really had. You may hide a review only if it is abusive, shares personal details, is spam or is not about a visit; you must not hide honest reviews because they are negative. Your public page is made visible to search engines and AI assistants. We can't promise where, or whether, it appears in their results. Features may change as we improve the service. If we remove something important, we will tell you first.</p>

      <h2>2. Your account</h2>
      <ul>
        <li>You must be 18 or over and running a genuine hair or beauty business.</li>
        <li>Keep access to your login email secure. Anything done from your account is your responsibility.</li>
        <li>Make sure what you publish on your page (prices, photos, descriptions, policies) is accurate and is yours to use.</li>
      </ul>

      <h2>3. Price and payment</h2>
      <ul>
        <li>Founding stylists use the service free for their first 3 months. After that, the Solo plan is £11.99 a month unless we have agreed a different price with you.</li>
        <li>We take 0% commission on your bookings and deposits.</li>
        <li>We will tell you at least 30 days before any price change. There is no minimum contract, so you can cancel before it applies.</li>
        <li>We will never charge you without telling you first. Billing details will be agreed with you before your free period ends.</li>
      </ul>

      <h2>4. Your clients and deposits</h2>
      <ul>
        <li>Your clients book with you, not with us. Your contract for the appointment, your prices, your cancellation policy and any refunds are between you and your client.</li>
        <li>Deposits go directly to you, either by bank transfer to your account or by card through your own Stripe account. We never hold your money. Stripe's own terms and fees apply to card payments.</li>
        <li>You are responsible for your own tax, insurance, licences, and safety checks such as patch tests.</li>
      </ul>

      <h2>5. Your clients' information</h2>
      <p>For your clients' personal information, you are the controller and we are your processor. We will:</p>
      <ul>
        <li>use it only to provide the service to you, and on your instructions;</li>
        <li>keep it confidential and secure, and make sure our providers do too (they are listed in our <Link to="/privacy">privacy policy</Link>);</li>
        <li>help you respond to client requests to see or delete their information;</li>
        <li>tell you without undue delay if we become aware of a breach affecting it;</li>
        <li>delete it when you close your account (within 90 days), unless the law requires otherwise.</li>
      </ul>
      <p>You must have a lawful reason to collect what you record, tell your clients how you use it, and only record sensitive information such as allergies where it is needed for their safety.</p>

      <h2>5a. AI writing help and directions</h2>
      <p>"Write it for me" drafts wording with AI. Check it before you use it: you are responsible for what you publish. It is limited to a fair number of uses a month (currently 30) and may be paused if the AI service is unavailable. Travel times, distances and routes are estimates. Always follow the road and your map app's directions.</p>

      <h2>6. Fair use</h2>
      <p>Don't use the service to send spam, break the law, harass anyone, or try to access other stylists' accounts or data. We may suspend an account that does, and will tell you why.</p>

      <h2>7. Cancelling</h2>
      <p>You can stop at any time by emailing us. We will close your account and delete your page and clients' information within 90 days. Ask us before you leave and we will send you a copy of your clients and bookings. We may close the service or your account with 30 days' notice, or straight away for a serious breach of these terms.</p>

      <h2>8. Our responsibility</h2>
      <ul>
        <li>We work hard to keep the service running, but we can't promise it will never be interrupted. Keep your own note of important appointments.</li>
        <li>We are not responsible for losses we could not reasonably foresee, for lost profits or business, or for anything between you and your clients.</li>
        <li>Apart from that, our total liability to you in any 12 months is limited to the amount you paid us in those 12 months, or £100 if that is more.</li>
        <li>Nothing in these terms limits liability that the law does not allow us to limit, such as for death or personal injury caused by negligence, or for fraud.</li>
      </ul>

      <h2>9. Changes to these terms</h2>
      <p>We may update these terms. We will email you at least 30 days before a change that matters takes effect. If you don't agree, you can cancel before then.</p>

      <h2>10. Law</h2>
      <p>These terms are governed by the law of England and Wales, and the courts of England and Wales can deal with any dispute.</p>
    </Shell>
  );
}
