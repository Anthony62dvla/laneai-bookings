// Mobile visits: free UK postcode lookup (postcodes.io, no key) and Google Maps links (no key, nothing to pay).

// "cf101aa" -> "CF10 1AA"; returns "" if it doesn't look like a UK postcode.
export function tidyPostcode(p) {
  const s = String(p || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$/.test(s)) return "";
  return s.slice(0, -3) + " " + s.slice(-3);
}

const cache = new Map();
// Returns { postcode, lat, lng, place } or null if not found. Throws only if the lookup service can't be reached.
export async function lookupPostcode(p) {
  const pc = tidyPostcode(p);
  if (!pc) return null;
  if (cache.has(pc)) return cache.get(pc);
  const r = await fetch("https://api.postcodes.io/postcodes/" + encodeURIComponent(pc));
  if (r.status === 404) { cache.set(pc, null); return null; }
  if (!r.ok) throw new Error("Postcode lookup is not available right now");
  const j = (await r.json()).result;
  const out = j ? { postcode: j.postcode, lat: j.latitude, lng: j.longitude, place: j.admin_ward || j.admin_district || "" } : null;
  cache.set(pc, out);
  return out;
}

// Straight-line miles between two points.
export function miles(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 3958.8, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const milesText = m => m == null ? "" : m < 0.2 ? "next door" : (m < 10 ? m.toFixed(1) : Math.round(m)) + " mi";
// Rough driving time from straight-line miles (roads wind, towns are slow). Always shown as "about".
export const driveMins = m => m == null ? null : Math.round(5 + m * 1.4 / 22 * 60);

// "CF10 1AA" -> "CF10" (the area part, shown in calendars instead of the full address)
export const outward = pc => String(pc || "").trim().split(/\s+/)[0] || "";

const where = s => [s.address, s.postcode].filter(Boolean).join(", ");
// One place in Google Maps (opens the app on phones).
export const mapLink = s => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(where(s));
// Turn-by-turn directions to one place from wherever the phone is (opens the Google Maps app and starts navigation).
export const directionsLink = s => "https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=" + encodeURIComponent(where(s));
// Same in Apple Maps (iPhone/iPad/Mac) and Waze. All free links, no account or key.
export const appleDirectionsLink = s => "https://maps.apple.com/?dirflg=d&daddr=" + encodeURIComponent(where(s));
export const wazeLink = s => "https://waze.com/ul?navigate=yes&q=" + encodeURIComponent(where(s));
export const isApple = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
// The whole day as one route: start (optional) -> each stop in time order. Google allows up to 9 stops in between.
export function routeLink(stops, start) {
  const pts = stops.filter(s => where(s)).map(where);
  if (!pts.length) return "";
  const dest = pts[pts.length - 1], mid = pts.slice(0, -1).slice(-9);
  let u = "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + encodeURIComponent(dest);
  if (start) u += "&origin=" + encodeURIComponent(start);
  if (mid.length) u += "&waypoints=" + encodeURIComponent(mid.join("|"));
  return u;
}
