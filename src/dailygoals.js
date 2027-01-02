/**
 * dailygoals.js -- the tick list beside the overview circles. Pure: what is on the list, and what is done on a day.
 *
 * Kept on the profile (profiles.js): `daily` = [{ id, text? }], the list (missing = DEFAULTS), and `dailyDone` =
 * { day: { id: 1 | -1 } }, only what the person set by hand against what the log says: ticked, or unticked. (A 0 is from build
 * 439 to 443, where unticking before anything was logged stayed as "not done" for good; it is not read any more.)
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
/** The log settles that it was not reached: a night that is over and was too short. The rest of a day can still be made good. */
export const missedByLog = (id, day) => id === "sleep" && day.sleepMin > 0 && day.sleepMin < SLEEP_MIN;
/** [{ id, text, done, log, miss }] for a day; what was set by hand wins over the log. */
export const dailyState = (list, ticks, day, aims) => list.map((g) => { const log = metByLog(g.id, day, aims); return { ...g, log, miss: missedByLog(g.id, day), done: ticks?.[g.id] ? ticks[g.id] > 0 : log }; });
/** `done` after one goal is set by hand on a day. What the log says anyway (`log`) is not kept, so a later entry still counts; the last DAYS_KEPT days stay. */
export function setTick(all, dayKey, id, on, log = false) {
  const { [id]: _, ...rest } = all?.[dayKey] || {}, next = { ...(all || {}), [dayKey]: on === !!log ? rest : { ...rest, [id]: on ? 1 : -1 } }, days = Object.keys(next).sort();
  for (const d of days.slice(0, Math.max(0, days.length - DAYS_KEPT))) delete next[d];
  return next;
}
export const needsTarget = (id) => NEEDS_TARGET.includes(id);
