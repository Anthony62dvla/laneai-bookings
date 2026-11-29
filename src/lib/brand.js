// Everything a stylist's pages show about their brand comes from their own settings (My page tab).
import { setAppIdentity } from "./install";

export const DEFAULT_ACCENT = "#8c6446";

export const headlineOf = st => (st?.headline || "").trim() || (st?.stylist_name ? `Hair by ${st.stylist_name}` : st?.business_name || "");
export const darkLogoOf = st => st?.logo_dark_url || st?.logo_url || "";
export const iconOf = (st, size = 180) => (st?.icon_url ? `${st.icon_url}-${size}.png` : "");

// Readable text colour on top of the accent colour.
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return "#ffffff";
  const n = parseInt(m[1], 16), [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? "#1a1410" : "#ffffff";
}

// Props for a page's outer element so buttons, links and highlights use the stylist's colour.
// The default colour keeps the built-in light and dark palettes exactly as they were.
// An optional second colour (e.g. gold) is used for small headings and the italic word in the big title.
export function brandProps(st, className = "") {
  const a = st?.accent, h = st?.highlight;
  const style = /^#[0-9a-f]{6}$/i.test(h || "") ? { "--highlight": h } : {};
  if (!a || a.toLowerCase() === DEFAULT_ACCENT || !/^#[0-9a-f]{6}$/i.test(a)) return { className, style };
  return { className: (className + " branded").trim(), style: { ...style, "--brand": a, "--brand-ink": inkOn(a) } };
}

// "Beauty, *defined.*" -> ["Beauty, ", <em>defined.</em>]
export function withItalics(text) {
  return String(text || "").split(/(\*[^*]+\*)/g).filter(Boolean).map((part, i) =>
    /^\*[^*]+\*$/.test(part) ? { em: true, text: part.slice(1, -1), key: i } : { em: false, text: part, key: i });
}

// Home-screen name and icon for this stylist's pages.
export function applyIdentity(st) {
  if (!st) return;
  setAppIdentity({ title: st.business_name.slice(0, 14), icon: iconOf(st, 180) || undefined });
  const t = document.querySelector('meta[name="theme-color"]');
  if (t && st.accent && /^#[0-9a-f]{6}$/i.test(st.accent)) t.content = st.accent;
}

// Suggested booking link from a name: "Hair by Sharon" -> "hair-by-sharon"
export const toLink = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
