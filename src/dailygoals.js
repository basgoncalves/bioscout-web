/**
 * dailygoals.js -- the tick list beside the overview circles. Pure: what is on the list, and what is done on a day.
 *
 * Kept on the profile (profiles.js): `daily` = [{ id, text? }], the list (missing = DEFAULTS), and `dailyDone` =
 * { day: { id: 1 | 0 } }, only what the person ticked by hand against what the day's log says.
 * The five in KNOWN tick themselves from the log; the person's own goals ("o...") only by hand.
 */
export const KNOWN = ["train", "kcal", "protein", "water", "sleep"];
export const DAILY_MAX = 10;
export const TEXT_MAX = 40;
export const SLEEP_MIN = 420;      // 7 hours: the least advised for adults (AASM 2015)
const DEFAULTS = { casual: ["train", "water", "sleep"], other: ["train", "protein", "water", "sleep"] };
const NEEDS_TARGET = ["kcal", "protein"], DAYS_KEPT = 400;

/** The list as it may be kept: known goals once, own ones with a text. */
export function cleanDaily(list) {
  const seen = new Set(), out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const id = String(x?.id || ""), text = String(x?.text || "").replace(/\s+/g, " ").trim().slice(0, TEXT_MAX), known = KNOWN.includes(id);
    if (seen.has(id) || !(known || (/^o[a-z0-9]{1,20}$/.test(id) && text)) || out.length >= DAILY_MAX) continue;
    seen.add(id); out.push(known ? { id } : { id, text });
  }
  return out;
}
export const dailyOf = (profile, level) => (Array.isArray(profile?.daily) ? cleanDaily(profile.daily) : DEFAULTS[level === "casual" ? "casual" : "other"].map((id) => ({ id })));
/** What the log says: day = { trained, kcal, protein, litres, sleepMin }, aims = { kcal, protein, litres }. */
export function metByLog(id, day, aims) {
  switch (id) {
    case "train": return !!day.trained;
    case "kcal": return day.kcal > 0 && aims.kcal > 0 && Math.abs(day.kcal / aims.kcal - 1) <= 0.1;
    case "protein": return aims.protein > 0 && day.protein >= aims.protein * 0.95;
    case "water": return aims.litres > 0 && day.litres >= aims.litres - 0.01;
    case "sleep": return day.sleepMin >= SLEEP_MIN;
    default: return false;
  }
}
/** [{ id, text, done }] for a day; a tick by hand wins over the log. */
export const dailyState = (list, ticks, day, aims) => list.map((g) => ({ ...g, done: ticks?.[g.id] != null ? !!ticks[g.id] : metByLog(g.id, day, aims) }));
/** `done` after one goal is set by hand on a day; the last DAYS_KEPT days stay. */
export function setTick(all, dayKey, id, on) {
  const next = { ...(all || {}), [dayKey]: { ...(all?.[dayKey] || {}), [id]: on ? 1 : 0 } }, days = Object.keys(next).sort();
  for (const d of days.slice(0, Math.max(0, days.length - DAYS_KEPT))) delete next[d];
  return next;
}
export const needsTarget = (id) => NEEDS_TARGET.includes(id);
