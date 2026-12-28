/* The kind of person a profile is for, and what the profile page shows them. Nothing is deleted by changing it:
 * a line that is not shown keeps its records. A profile from before this has no level and sees everything. */
import { fmtDuration } from "./cardio.js";
import { windowDays } from "./trainsummary.js";
import { meanSleep, fmt as fmtSleep } from "./sleep.js";
export const LEVELS = ["elite", "amateur", "casual"];
const ALL = ["health", "goal", "trends", "train", "weight", "meals", "water", "coffee", "own", "mood", "sleep", "vitals", "energy", "cycle", "ach", "plan", "assess"];
const LINES = { elite: ALL, amateur: ["health", "goal", "trends", "train", "weight", "water", "own", "mood", "sleep", "cycle", "ach", "plan", "assess"], casual: ["train", "water", "coffee", "own"] };
const NUMS = { elite: ["km", "time", "pace", "sessions", "sets", "reps", "sleep", "hr", "steps"], amateur: ["km", "time", "pace", "sessions", "reps", "sleep"], casual: ["km", "time", "pace", "acts"] };
export const levelOf = (p) => (LEVELS.includes(p?.level) ? p.level : null);
export const shows = (level, line) => (LINES[level] || ALL).includes(line);

/** The last seven days up to `today`, as [id, value or null]. Pace is for walks and runs only. */
export function weekNumbers(level, days, sleepDays, vitalsDays, paceOf, today = new Date()) {
  const list = windowDays(days, 7, today);
  let km = 0, sec = 0, fm = 0, fs = 0, sets = 0, reps = 0, acts = 0; const ses = new Set();
  for (const d of list) {
    sets += d.sets.length; reps += d.reps || 0; for (const s of d.sessions || []) ses.add(s);
    for (const c of d.cardio || []) { acts++; km += +c.metres || 0; sec += +c.seconds || 0; if (c.kind !== "ride" && +c.metres > 0 && !/rid|cycl|bik/i.test(c.sport || "")) { fm += +c.metres; fs += +c.seconds || 0; } }
  }
  const from = new Date(today); from.setDate(from.getDate() - 6); from.setHours(0, 0, 0, 0);
  const v = [...vitalsDays.values()].filter((x) => { const [y, m, k] = x.key.split("-").map(Number), at = new Date(y, m - 1, k); return at >= from && at <= today; });
  const mean = (k) => { const a = v.map((x) => x[k]).filter((x) => x != null); return a.length ? Math.round(a.reduce((p, q) => p + q, 0) / a.length) : null; };
  const sl = meanSleep(sleepDays, 7, today)?.mean ?? null;
  const all = { km: km ? (km / 1000).toFixed(1) + " km" : null, time: sec ? fmtDuration(sec) : null, pace: fm >= 100 ? paceOf(fs, fm) : null, sessions: ses.size + acts || null, acts: ses.size + acts || null,
                sets: sets || null, reps: reps || null, sleep: sl ? fmtSleep(sl) : null, hr: mean("restingHr"), steps: mean("steps") };
  return (NUMS[level] || NUMS.elite).map((k) => [k, all[k]]);
}
