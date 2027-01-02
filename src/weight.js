/**
 * weight.js -- body mass as a step function.
 *
 * Nobody weighs themselves daily, and a chart that draws a line between two
 * measurements a fortnight apart invents twelve days of data. So a weight
 * holds until it is changed: the value on any given day is the most recent
 * entry on or before it, and days before the first entry have no weight at
 * all rather than a guess.
 *
 * This is not cosmetic. Mass scales every joint moment and contact force the
 * app reports, and `applyProfile` deliberately refuses to restore a stored
 * mass for exactly that reason -- silently reusing a figure from weeks ago is
 * the kind of wrong that never announces itself. A dated log fixes that
 * honestly: the app can say which measurement it used and how old it is,
 * instead of either guessing or asking every session.
 *
 * There are no goals here, and no trend line. It is a record of what the
 * scale said.
 */

/** Local calendar day of an ISO timestamp, as YYYY-MM-DD. */
export function dayKey(iso) {
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** One athlete's weights, oldest first, bad rows dropped. */
export function collectWeights(entries, profile = null) {
  return (entries || [])
    .filter((w) => (!profile || w.profile === profile) &&
                   Number.isFinite(+w.kg) && +w.kg > 0 && dayKey(w.at))
    .map((w) => ({ ...w, kg: +w.kg, day: dayKey(w.at) }))
    .sort((a, b) => a.day.localeCompare(b.day) || String(a.at).localeCompare(String(b.at)));
}

/**
 * What the athlete weighed on `key`, and when that was actually measured.
 *
 * Returns null before the first entry: an app that reports a mass it was
 * never told is worse than one that says it does not know.
 *
 * `stale` is the age in days of the measurement being used, so the caller can
 * show "83.0 kg, measured 24 days ago" rather than presenting a month-old
 * figure as today's.
 */
export function weightOn(weights, key) {
  if (!key) return null;
  let hit = null;
  // Sorted ascending, so the last one that is not in the future wins. More
  // than one on the same day: the later measurement is the one that stands.
  for (const w of weights) {
    if (w.day <= key) hit = w; else break;
  }
  if (!hit) return null;
  return { kg: hit.kg, at: hit.at, day: hit.day, stale: daysBetween(hit.day, key) };
}

/** The most recent measurement overall. */
export function latestWeight(weights, today = new Date()) {
  return weightOn(weights, dayKey(today));
}

/** Whole days from `a` to `b`, both YYYY-MM-DD. Uses UTC noon so a clock
 *  change in between cannot round the answer off by one. */
export function daysBetween(a, b) {
  const t = (k) => {
    const [y, m, d] = k.split("-").map(Number);
    return Date.UTC(y, m - 1, d, 12);
  };
  return Math.round((t(b) - t(a)) / 86400000);
}

/**
 * A weight for each day of a month, carried forward.
 *
 * Days before the first ever measurement are null, not the first value
 * projected backwards -- that would be inventing history rather than
 * continuing it.
 */
export function weightSeries(weights, year, month) {
  const p = (n) => String(n).padStart(2, "0");
  const last = new Date(year, month + 1, 0).getDate();
  const out = [];
  for (let d = 1; d <= last; d++) {
    const key = `${year}-${p(month + 1)}-${p(d)}`;
    const w = weightOn(weights, key);
    out.push({ key, kg: w ? w.kg : null, measured: w ? w.stale === 0 : false });
  }
  return out;
}

/**
 * The weight to OFFER for a day: the entry on that day, else the most recent
 * one before it, else -- for a day before anything was logged -- the nearest
 * one after it. This is a default for a form, not a statement about the day:
 * `offset` says how far away (in days, negative = earlier) the figure came
 * from, so the form can say so instead of passing it off as that day's.
 */
export function weightNear(weights, key) {
  if (!key || !weights || !weights.length) return null;
  const before = weightOn(weights, key);
  if (before) return { kg: before.kg, at: before.at, day: before.day, offset: -before.stale };
  const after = weights.find((w) => w.day > key);
  return after ? { kg: after.kg, at: after.at, day: after.day,
                   offset: daysBetween(key, after.day) } : null;
}

/** YYYY-MM-DD `n` days from `key` (negative for earlier). */
export function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n, 12));
  const p = (v) => String(v).padStart(2, "0");
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`;
}

/**
 * The weights to draw for the `days` days ending on `endKey`.
 *
 * `points` are the actual measurements in the window, one per day (the later
 * one when a day has two, as weightOn does). `carried` is the weight that was
 * already standing when the window opened -- the last measurement before it --
 * so the line can start at the left edge instead of appearing out of nowhere
 * at the first weigh-in. Nothing is interpolated between measurements: a
 * weight holds until the next one (see the header).
 */
export function weightWindow(weights, endKey, days) {
  const start = addDays(endKey, -(days - 1));
  const byDay = new Map();
  for (const w of weights || []) if (w.day >= start && w.day <= endKey) byDay.set(w.day, w.kg);
  const points = [...byDay].map(([day, kg]) => ({ day, kg }))
    .sort((a, b) => a.day.localeCompare(b.day));
  const prev = weightOn(weights || [], addDays(start, -1));
  return { start, end: endKey, days, carried: prev ? prev.kg : null, carriedDay: prev ? prev.day : null, points };
}

/**
 * A smooth curve through the measurements of a weightWindow: value(x) at x days after its start, null before the first one.
 * Monotone cubic (Fritsch and Carlson 1980): it passes through every measurement and never swings above or below the two it
 * runs between, so the curve shows no high or low that was not measured. After the last one the value stays.
 * `kind(i)` says what a whole day i is: "seen" (measured), "between", "after" (the last one still standing), or null.
 */
export function smoothWeights(win) {
  const pts = [...(win.carriedDay ? [{ x: -daysBetween(win.carriedDay, win.start), v: win.carried }] : []), ...win.points.map((p) => ({ x: daysBetween(win.start, p.day), v: p.kg }))], n = pts.length;
  const s = pts.slice(1).map((p, i) => (p.v - pts[i].v) / (p.x - pts[i].x)), m = pts.map((_, i) => (i === 0 ? s[0] ?? 0 : i === n - 1 ? s[n - 2] : s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2));
  s.forEach((d, i) => { if (!d) { m[i] = m[i + 1] = 0; return; } const a = m[i] / d, b = m[i + 1] / d, h = Math.hypot(a, b); if (h > 3) { m[i] = 3 * a / h * d; m[i + 1] = 3 * b / h * d; } });
  const value = (x) => {
    if (!n || x < pts[0].x) return null; if (x >= pts[n - 1].x) return pts[n - 1].v;
    const i = pts.findIndex((p, k) => x < pts[k + 1].x), h = pts[i + 1].x - pts[i].x, t = (x - pts[i].x) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i].v + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * pts[i + 1].v + (t3 - t2) * h * m[i + 1];
  };
  return { value, last: n ? pts[n - 1].x : null, first: n ? pts[0].x : null, kind: (i) => (!n || i < pts[0].x ? null : pts.some((p) => p.x === i) ? "seen" : i > pts[n - 1].x ? "after" : "between") };
}
