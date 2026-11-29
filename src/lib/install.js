// "Install as an app" support: works out which device and browser this is, keeps the browser's
// own install prompt (Chrome and Edge on Android, Windows and Mac) and knows when we're already installed.
import { useEffect, useState } from "react";

let deferred = null;
const listeners = new Set();
const emit = () => listeners.forEach(f => f());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; emit(); });
  window.addEventListener("appinstalled", () => { deferred = null; try { localStorage.setItem("app-installed", "1"); } catch {} emit(); });
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
}

export function isStandalone() {
  return window.matchMedia?.("(display-mode: standalone)").matches || window.matchMedia?.("(display-mode: window-controls-overlay)").matches || window.navigator.standalone === true;
}

// device: iphone | android | windows | mac | other   browser: safari | chrome | edge | samsung | firefox | inapp | other
export function detectDevice() {
  const ua = navigator.userAgent || "";
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const device = ios ? "iphone" : /Android/.test(ua) ? "android" : /Windows/.test(ua) ? "windows" : /Macintosh/.test(ua) ? "mac" : "other";
  const browser = /Instagram|FBAN|FBAV|FB_IAB|Messenger|TikTok|Snapchat|LinkedInApp|Line\//.test(ua) ? "inapp"
    : /SamsungBrowser/.test(ua) ? "samsung"
    : /EdgiOS|EdgA|Edg\//.test(ua) ? "edge"
    : /FxiOS|Firefox/.test(ua) ? "firefox"
    : /CriOS|Chrome|Chromium/.test(ua) ? "chrome"
    : /Safari/.test(ua) ? "safari" : "other";
  return { device, browser, ipad: /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) };
}

// Shows the browser's own install window if it offered one. Returns "accepted", "dismissed" or null (no prompt available).
export async function promptInstall() {
  if (!deferred) return null;
  const e = deferred; deferred = null; emit();
  e.prompt();
  const { outcome } = await e.userChoice.catch(() => ({ outcome: "dismissed" }));
  return outcome;
}

export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick(n => n + 1);
    listeners.add(f);
    const mq = window.matchMedia?.("(display-mode: standalone)"); mq?.addEventListener?.("change", f);
    return () => { listeners.delete(f); mq?.removeEventListener?.("change", f); };
  }, []);
  return { installed: isStandalone(), canPrompt: !!deferred, ...detectDevice() };
}

// The name and icon a phone uses when someone adds this page to their home screen.
export function setAppIdentity({ title, icon }) {
  if (title) { const m = document.querySelector('meta[name="apple-mobile-web-app-title"]'); if (m) m.content = title; }
  if (icon) { const l = document.querySelector('link[rel="apple-touch-icon"]'); if (l) l.href = icon; }
}

// "Not now" hides the big banner for two weeks. The smaller Install buttons stay.
const KEY = "install-banner-hidden-until";
export const bannerSnoozed = () => { try { return Number(localStorage.getItem(KEY) || 0) > Date.now(); } catch { return false; } };
export const snoozeBanner = () => { try { localStorage.setItem(KEY, String(Date.now() + 14 * 864e5)); } catch {} };
