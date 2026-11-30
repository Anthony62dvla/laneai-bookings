import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

// Star ratings from clients of real, completed bookings (009_followups.sql). Shows nothing until there are some,
// or before that database update has run.
export function useReviews(slug, limit = 12) {
  const [r, setR] = useState({ stats: null, list: [] });
  useEffect(() => {
    if (!slug) return;
    let live = true;
    Promise.all([supabase.rpc("review_stats", { p_slug: slug }), supabase.rpc("public_reviews", { p_slug: slug, p_limit: limit })])
      .then(([s, l]) => { if (live) setR({ stats: s.data?.[0]?.n ? s.data[0] : null, list: l.data || [] }); })
      .catch(() => {});
    return () => { live = false; };
  }, [slug, limit]);
  return r;
}

export const Stars = ({ n, label = true }) => (
  <span className="stars" role={label ? "img" : undefined} aria-label={label ? `${n} out of 5 stars` : undefined} aria-hidden={label ? undefined : true}>
    {"★★★★★".slice(0, Math.round(n))}<i>{"★★★★★".slice(Math.round(n))}</i>
  </span>
);

export const RatingLine = ({ stats }) => stats ? (
  <a href="#reviews" className="rating-line"><Stars n={Number(stats.average)} /> <b>{Number(stats.average).toFixed(1)}</b> <span>({stats.n} review{stats.n === 1 ? "" : "s"})</span></a>
) : null;

const when = ts => new Date(ts).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

export function ReviewList({ stats, list, max = 6, className = "" }) {
  const [all, setAll] = useState(false);
  if (!stats) return null;
  const shown = all ? list : list.slice(0, max);
  return (
    <section id="reviews" className={"reviews " + className}>
      <div className="reviews-h"><h2>What clients say</h2><span className="reviews-avg"><Stars n={Number(stats.average)} /> {Number(stats.average).toFixed(1)} from {stats.n} review{stats.n === 1 ? "" : "s"}</span></div>
      <div className="reviews-list">
        {shown.map((r, i) => (
          <figure key={i} className="review">
            <Stars n={r.rating} />
            {r.body && <blockquote>{r.body}</blockquote>}
            <figcaption><b>{r.author}</b> · {r.service_name} · {when(r.created_at)}</figcaption>
          </figure>
        ))}
      </div>
      {list.length > max && !all && <button className="linkbtn" onClick={() => setAll(true)}>Show more reviews</button>}
      <p className="mini-note">Reviews come only from clients who booked and had their appointment.</p>
    </section>
  );
}
