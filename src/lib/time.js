// Dates are handled as Europe/London local "YYYY-MM-DD" keys plus minutes from midnight.
export const TZ = "Europe/London";
export const toMin = t => { const [a, b] = String(t).split(":").map(Number); return a * 60 + (b || 0); };
export const fmtT = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
export const fromKey = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
export const dKey = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dKey(d); };
export const dow = k => fromKey(k).getDay();
export const fmtDay = (k, o = { weekday: "short", day: "numeric", month: "short" }) => fromKey(k).toLocaleDateString("en-GB", o);
export const dur = m => m >= 60 ? Math.floor(m / 60) + "h" + (m % 60 ? " " + (m % 60) + "m" : "") : m + " min";

export function londonNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return { key: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
export const todayKey = () => londonNow().key;
export const weekStart = k => addDays(k, -((dow(k) + 6) % 7));

export const money = n => {
  n = Number(n || 0);
  return n === 0 ? "Free" : new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: n % 1 ? 2 : 0 }).format(n);
};
export const priceLabel = s => s.price_to ? money(s.price) + "–" + money(s.price_to) : money(s.price);

// Free start times for a service on a day, given busy ranges [{start_min,end_min}].
// Mobile stylists: travel time (stylist.travel_mins) is kept free either side of a visit to a client's address,
// i.e. around busy items marked away / at_client, and around everything when this booking itself is a home visit.
export function slotsFor(stylist, key, mins, busy, step = 15, { away = false } = {}) {
  const hrs = stylist.hours?.[String(dow(key))];
  if (!hrs) return [];
  const open = toMin(hrs[0]), close = toMin(hrs[1]);
  const gap = stylist.visit_mode && stylist.visit_mode !== "salon" ? Number(stylist.travel_mins ?? 20) : 0;
  const ranges = busy.filter(b => b.day === key && b.status !== "cancelled").map(b => {
    const pad = gap && (away || b.away || b.at_client) ? gap : 0;
    return [b.start_min - pad, b.end_min + pad];
  });
  if (stylist.lunch) ranges.push([toMin(stylist.lunch[0]), toMin(stylist.lunch[1])]);
  const now = londonNow();
  const earliest = key === now.key ? now.min + (stylist.min_notice_hours ?? 2) * 60 : -1;
  if (key < now.key) return [];
  const out = [];
  for (let t = open; t + mins <= close; t += step) {
    if (t < earliest) continue;
    if (ranges.some(([a, b]) => t < b && t + mins > a)) continue;
    out.push(t);
  }
  return out;
}

// UK mobile to wa.me number: 07700 900123 -> 447700900123
export const waNumber = p => { let d = String(p || "").replace(/\D/g, ""); if (d.startsWith("0")) d = "44" + d.slice(1); return d; };
export const waLink = (phone, text) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
