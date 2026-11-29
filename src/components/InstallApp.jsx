import { useState } from "react";
import { Modal, SheetHead, toast } from "./ui";
import { useInstall, promptInstall, bannerSnoozed, snoozeBanner } from "../lib/install";

const ShareIcon = () => (
  <svg className="ia-glyph" viewBox="0 0 24 24" aria-label="Share button" role="img"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const InstallIcon = () => (
  <svg className="ia-glyph" viewBox="0 0 24 24" aria-label="Install icon" role="img"><path d="M4 5h16v11H4zM9 20h6M12 16v4M12 7.5v5M9.8 10.5 12 12.7l2.2-2.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const K = ({ children }) => <b className="ia-key">{children}</b>;

const buttonLabel = d => ({ iphone: "Add to Home Screen", android: "Install the app", windows: "Install on this PC", mac: "Install on this Mac" }[d] || "Install the app");

// Click-by-click steps for each device. `who` is "stylist" or "client".
function Guide({ tab, who }) {
  const openIt = who === "stylist" ? "your dashboard" : "this page";
  if (tab === "iphone") return (
    <>
      <h3>iPhone or iPad, in Safari</h3>
      <ol className="ia-steps">
        <li>Tap the <K>Share</K> button <ShareIcon />. On iPhone it's in the bar at the bottom of the screen. On iPad it's at the top right. If you can't see it, tap the <K>•••</K> button at the bottom right first, then tap <K>Share</K>.</li>
        <li>Scroll down the list that opens and tap <K>Add to Home Screen</K>. If it isn't there, tap <K>View More</K> (or <K>Edit Actions</K>) at the bottom of the list to find it.</li>
        <li>If you see a switch called <K>Open as Web App</K>, leave it switched on (green).</li>
        <li>Tap <K>Add</K> at the top right.</li>
        <li>Go to your Home Screen. You'll see the new icon. Tap it to open {openIt} full screen, like an app.</li>
      </ol>
      {who === "stylist" && <p className="ia-note">The first time you open it from your Home Screen, log in once. Type your email, then type the <b>code from the email</b> into the app (don't tap the link in the email, as that opens Safari instead of the app).</p>}
      <h3>Using Chrome on iPhone?</h3>
      <ol className="ia-steps">
        <li>Tap the <K>Share</K> button <ShareIcon /> at the top right, next to the web address.</li>
        <li>Tap <K>Add to Home Screen</K>, then tap <K>Add</K>.</li>
      </ol>
    </>
  );
  if (tab === "android") return (
    <>
      <h3>Android phone, in Chrome</h3>
      <ol className="ia-steps">
        <li>Tap the <K>⋮</K> button (three dots) at the top right of Chrome.</li>
        <li>Tap <K>Install app</K>. (On some phones it's called <K>Add to Home screen</K>.)</li>
        <li>Tap <K>Install</K> in the box that pops up.</li>
        <li>The icon appears on your home screen and in your app list. Tap it to open {openIt} like an app.</li>
      </ol>
      <h3>Using Samsung Internet?</h3>
      <ol className="ia-steps">
        <li>Tap the <K>☰</K> button (three lines) at the bottom right.</li>
        <li>Tap <K>Add page to</K>, then tap <K>Home screen</K>, then tap <K>Add</K>.</li>
      </ol>
    </>
  );
  if (tab === "windows") return (
    <>
      <h3>Windows, in Microsoft Edge</h3>
      <ol className="ia-steps">
        <li>Click the <K>…</K> button (three dots) at the top right of Edge.</li>
        <li>Point to <K>Apps</K>, then click <K>Install this site as an app</K>.</li>
        <li>Click <K>Install</K>.</li>
        <li>It opens in its own window and is added to your Start menu. To keep it on the taskbar, right-click its icon on the taskbar and click <K>Pin to taskbar</K>.</li>
      </ol>
      <h3>Windows, in Google Chrome</h3>
      <ol className="ia-steps">
        <li>Click the install icon <InstallIcon /> at the right-hand end of the address bar (where the web address is). If it isn't there, click the <K>⋮</K> button at the top right, then <K>Cast, save and share</K>, then <K>Install page as app…</K></li>
        <li>Click <K>Install</K>.</li>
        <li>To keep it on the taskbar, right-click its icon on the taskbar and click <K>Pin to taskbar</K>.</li>
      </ol>
    </>
  );
  return (
    <>
      <h3>Mac, in Safari</h3>
      <ol className="ia-steps">
        <li>Click the <K>File</K> menu at the top of the screen.</li>
        <li>Click <K>Add to Dock…</K>, then click <K>Add</K>.</li>
        <li>The icon appears in your Dock. Click it to open {openIt} in its own window.</li>
      </ol>
      <h3>Mac, in Google Chrome or Edge</h3>
      <ol className="ia-steps">
        <li>Click the install icon <InstallIcon /> at the right-hand end of the address bar. If it isn't there, click <K>⋮</K> (or <K>…</K> in Edge), then <K>Cast, save and share</K> → <K>Install page as app…</K> (in Edge: <K>Apps</K> → <K>Install this site as an app</K>).</li>
        <li>Click <K>Install</K>.</li>
      </ol>
    </>
  );
}

const TABS = [["iphone", "iPhone"], ["android", "Android"], ["windows", "Windows"], ["mac", "Mac"]];

function HowTo({ who, name, onClose }) {
  const { device, browser } = useInstall();
  const [tab, setTab] = useState(TABS.some(t => t[0] === device) ? device : "iphone");
  return (
    <Modal onClose={onClose} label="Install as an app">
      <SheetHead title={who === "stylist" ? "Install Lane AI as an app" : `Save ${name} as an app`} sub="Free. Nothing to download from an app store." onClose={onClose} />
      <div className="ia-how">
        {browser === "inapp" && <p className="ia-warn">You're in Instagram's (or another app's) built-in browser, which can't install apps. Tap the <K>•••</K> button at the top right and choose <K>Open in external browser</K> (it may say <K>Open in Safari</K> or <K>Open in Chrome</K>). Then follow the steps below.</p>}
        {browser === "firefox" && device !== "android" && device !== "iphone" && <p className="ia-warn">Firefox on a computer can't install web apps. Open this page in Google Chrome or Microsoft Edge instead, then follow the steps below.</p>}
        <div className="seg ia-tabs" role="tablist" aria-label="Device">
          {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}{k === device && <span className="ia-here" title="This device"> •</span>}</button>)}
        </div>
        <Guide tab={tab} who={who} />
      </div>
    </Modal>
  );
}

// One hook for every Install button: uses the browser's own install window when it offers one,
// otherwise shows the step-by-step guide for this device.
function useInstallAction() {
  const [how, setHow] = useState(false);
  const go = async () => {
    const r = await promptInstall();
    if (r === "accepted") toast("Installed. Look for the new icon on your home screen or desktop.");
    else if (r === null) setHow(true);
  };
  return { go, how, close: () => setHow(false) };
}

// Big banner, e.g. at the top of the stylist dashboard. "Not now" hides it for two weeks.
export function InstallBanner({ who = "stylist", name = "" }) {
  const { installed, device } = useInstall();
  const [hidden, setHidden] = useState(bannerSnoozed);
  const a = useInstallAction();
  if (installed) return null;
  return (
    <>
      {!hidden && (
        <section className={"ia-banner" + (who === "client" ? " ia-client" : "")} aria-label="Install as an app">
          <img className="ia-icon" src={who === "stylist" ? "/icons/studio-192.png" : (document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href") || "/icons/studio-192.png")} alt="" width="56" height="56" />
          <div className="ia-text">
            <h2>{who === "stylist" ? `Get Lane AI as an app on your ${device === "windows" || device === "mac" ? "computer" : "phone"}` : `Save ${name} as an app`}</h2>
            <p>{who === "stylist"
              ? "Open your bookings in one tap from your home screen, taskbar or dock, full screen like any other app. Free, and nothing to download from an app store."
              : "Rebook in one tap next time. No app store, and nothing to sign up for."}</p>
          </div>
          <div className="ia-actions">
            <button className="btn primary" onClick={a.go}>{buttonLabel(device)}</button>
            <button className="linkbtn" onClick={() => { snoozeBanner(); setHidden(true); }}>Not now</button>
          </div>
        </section>
      )}
      {a.how && <HowTo who={who} name={name} onClose={a.close} />}
    </>
  );
}

// Small always-there button (top bar, footer). Hidden once the app is installed.
export function InstallButton({ who = "stylist", name = "", className = "", children }) {
  const { installed } = useInstall();
  const a = useInstallAction();
  if (installed) return null;
  return (
    <>
      <button type="button" className={className} onClick={a.go}>{children || "Install app"}</button>
      {a.how && <HowTo who={who} name={name} onClose={a.close} />}
    </>
  );
}
