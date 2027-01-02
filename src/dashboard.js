/**
 * dashboard.js -- the training history: what was done, on which days.
 *
 * Everything here reads the archive and the open session that profiles.js
 * already keeps. Nothing new is stored, so the dashboard cannot disagree with
 * the session card -- there is one record and two views of it.
 *
 * Two things about that record shape the whole file:
 *
 *   1. A session is archived only when the athlete starts a NEXT one. The
 *      session they are in the middle of is not in the archive, and leaving it
 *      out would mean today's training is missing from the calendar until
 *      tomorrow. `allSessions()` puts it back.
 *
 *   2. Sets carry `at`, sessions carry `started`, and both are UTC ISO. A
 *      calendar is a local-time object: an 8pm session in Vienna is 18:00Z and
 *      slicing the ISO string would file it on the right day, but a 1am one is
 *      23:00Z the day BEFORE and would not. Days are therefore keyed off the
 *      local calendar fields, never off the string.
 *
 * The computation is separate from the markup so test_dashboard.mjs can check
 * the bucketing -- which is the part with edge cases -- without a DOM.
 */
import { t as tr } from "./i18n.js";
import { pt as say } from "./profiletext.js";
import { collectMetrics, slots, fmtMetric, iconSVG, metricSeries } from "./metrics.js";
import { MOODS, collectDiary, moodTrend, tagLevels, LEVEL_MAX } from "./diary.js";
import { collectWeights, weightOn, weightSeries, weightNear, weightWindow, smoothWeights } from "./weight.js";
import { collectCycle, cycleStarts, cycleLengths, lengthStats, predictNext,
         dayOfCycle, phaseModel, cycleDayKey, LUTEAL_DAYS, FLOWS } from "./cycle.js";
import { itemKcal, mealKcal, describe, UNITS } from "./foods.js";
import { dayMacros } from "./macros.js";
import { bodyHeatHTML, regionsFor } from "./bodymap.js";
import { collectSleep, meanSleep, meanQuality, duration as sleepMins, fmt as fmtSleep } from "./sleep.js";
import { collectVitals, meanSteps } from "./vitals.js";
import { collectWater, collectCoffee, fmtVolume, DRINKS } from "./water.js";
import { collectReaction, reactionTrend } from "./reaction.js";
import { plansOn, planProgress, plannedDays } from "./plans.js";
import { SUMMARY_WINDOWS, windowDays, timeOfDay, intensity, weekdayVolume, muscleBalance,
         movementMix, restGaps, weeksIn, weeklySets, topExercises } from "./trainsummary.js";
import { MOVES, drawMove, frameCount } from "./movedraw.js";
import { mealName } from "./mealbuild.js";
import { menuText, menuKcal } from "./programui.js";
import { setWork } from "./musclework.js";
import { dailyState, SLEEP_MIN } from "./dailygoals.js";
import { fridgeIconHTML } from "./fridgeui.js";
import { collectCardio, fmtDuration, fmtDistance, pace } from "./cardio.js";
import { rate, scoreColour } from "./health.js";
import { shows, weekNumbers } from "./levels.js";
import { mapSVG, unpackRoute } from "./track.js";
import { paceText, kindName, clock, kmText, osm } from "./trackui.js";
import { MILESTONES, badgeCount, repUnit } from "./achievements.js";

/* Plurals come from the dictionary keys the session card already uses, rather
 * than from new ones. "3 reps in 1 sets" is the kind of thing that makes an
 * app look machine-made, and English is the easy case -- German needs it too. */
const nSets = (n) => tr(n === 1 ? "nSet" : "nSets", { n });
const nReps = (n) => tr(n === 1 ? "nRep" : "nRepsCount", { n });
const nDays = (n) => tr(n === 1 ? "nDay" : "nDays", { n });
const nActs = (n) => tr(n === 1 ? "nActivity" : "nActivities", { n });

/* ---- days ------------------------------------------------------------- */

/** Local calendar day of an ISO timestamp, as YYYY-MM-DD. */
export function dayKey(iso) {
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Archive plus the session still open, oldest first.
 *
 * `profile` scopes the result to one athlete. The archive is device-wide and
 * always has been, so a shared phone holds everyone's sessions in one list;
 * once the app asks who is training, the calendar has to answer for that
 * person alone. Sessions recorded with no profile selected belong to nobody
 * and are therefore in nobody's history -- they are still on the device, and
 * still in the export, but they do not silently pad someone else's totals.
 */
export function allSessions(archive, open, profile = null) {
  let out = Array.isArray(archive) ? archive.slice() : [];
  // The open session may already be in the archive if it was imported from
  // another device, and a session with no sets is not training that happened.
  if (open && open.sets && open.sets.length &&
      !out.some((s) => s.started === open.started)) out.push(open);
  if (profile) out = out.filter((s) => s.profile === profile);
  return out.sort((a, b) => String(a.started).localeCompare(String(b.started)));
}

/** Meals for one athlete, grouped into local calendar days. */
export function collectMeals(meals, profile = null) {
  const days = new Map();
  for (const m of meals || []) {
    if (profile && m.profile !== profile) continue;
    const key = dayKey(m.at);
    if (!key) continue;
    if (!days.has(key)) days.set(key, { key, meals: [], kcal: 0, counted: 0 });
    const d = days.get(key);
    d.meals.push(m);
    // Calories are optional, so a day's total is only over the meals that
    // carry one. `counted` says how many that was, because "1400 kcal" from
    // two of five meals is a different claim from "1400 kcal" from all five.
    if (Number.isFinite(m.kcal)) { d.kcal += m.kcal; d.counted++; }
  }
  for (const d of days.values()) d.meals.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return days;
}

/**
 * Group sets into local calendar days.
 *
 * Sets are bucketed individually rather than by the session's start time. A
 * session that runs through midnight is two days of training, and the athlete
 * looking at the calendar means the day they did the work.
 */
const emptyDay = (key) => ({
  key, sets: [], reps: 0, activities: new Set(), sessions: new Set(),
  cardio: [], cardioSeconds: 0, cardioMetres: 0, assess: false,
});

/**
 * Days that have training on them, from sets and from imported cardio both.
 *
 * `cardio` is optional and folds into the SAME day rather than a calendar of
 * its own: the day you ran and the day you squatted are both training days.
 * What it does not do is add to `reps` -- a 40-minute run has no reps, and
 * inventing some would corrupt every volume bar in the app. A cardio-only day
 * therefore exists with reps of zero, which the shading handles deliberately.
 */
export function collectDays(sessions, cardio = []) {
  const days = new Map();
  for (const s of sessions) {
    for (const set of s.sets || []) {
      const key = dayKey(set.at || s.started);
      if (!key) continue;
      if (!days.has(key)) days.set(key, emptyDay(key));
      const d = days.get(key);
      d.sets.push({ ...set, session: s.started, profile: s.profile ?? null, sport: s.sport ?? null });
      d.reps += set.reps || 0;
      if (set.assess) d.assess = true;
      if (set.activity) d.activities.add(set.activity);
      d.sessions.add(s.started);
    }
  }
  for (const [key, c] of collectCardio(cardio)) {
    if (!days.has(key)) days.set(key, emptyDay(key));
    const d = days.get(key);
    d.cardio = c.items;
    d.cardioSeconds = c.seconds;
    d.cardioMetres = c.metres;
  }
  for (const d of days.values()) d.sets.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return days;
}

/**
 * Consecutive training days ending today, or ending yesterday if today has no
 * training yet -- a streak should not read zero all morning just because the
 * session has not happened yet.
 */
export function streak(days, today = new Date()) {
  const has = (d) => days.has(dayKey(d));
  const cur = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!has(cur)) {
    cur.setDate(cur.getDate() - 1);
    if (!has(cur)) return 0;
  }
  let n = 0;
  while (has(cur)) { n++; cur.setDate(cur.getDate() - 1); }
  return n;
}

/** Headline totals across everything on the device. */
export function overall(days, today = new Date()) {
  const keys = [...days.keys()].sort();
  const sessions = new Set();
  let sets = 0, reps = 0;
  for (const d of days.values()) {
    sets += d.sets.length;
    reps += d.reps;
    for (const s of d.sessions) sessions.add(s);
  }
  return {
    days: keys.length,
    sessions: sessions.size,
    sets,
    reps,
    first: keys[0] ?? null,
    last: keys[keys.length - 1] ?? null,
    streak: streak(days, today),
  };
}

/* ---- calendar --------------------------------------------------------- */

/**
 * Weeks of a month as a 7-column grid, Monday first, padded with the
 * neighbouring months' days so every row is full. Cells carry `inMonth` so the
 * padding can be dimmed rather than dropped -- a grid with holes in it reads
 * as missing data.
 */
export function monthMatrix(year, month) {
  const first = new Date(year, month, 1);
  // getDay() is Sunday-first; shift so Monday is column 0.
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - lead);
  const weeks = [];
  const cur = new Date(start);
  do {
    const week = [];
    for (let i = 0; i < 7; i++) {
      week.push({
        date: new Date(cur),
        key: dayKey(cur),
        inMonth: cur.getMonth() === month && cur.getFullYear() === year,
      });
      cur.setDate(cur.getDate() + 1);
    }
    weeks.push(week);
  } while (cur.getMonth() === month && cur.getFullYear() === year);
  return weeks;
}

/** Reps per ISO week (Monday-start) for the last `n` weeks, oldest first. */
export function weeklyVolume(days, n = 12, today = new Date()) {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const out = [];
  for (let w = n - 1; w >= 0; w--) {
    const start = new Date(monday);
    start.setDate(start.getDate() - w * 7);
    let reps = 0, sets = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const hit = days.get(dayKey(d));
      if (hit) { reps += hit.reps; sets += hit.sets.length; }
    }
    out.push({ start: dayKey(start), reps, sets });
  }
  return out;
}

/* ---- markup ----------------------------------------------------------- */

const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* "8,432 steps · 58 bpm resting · 120/80 mmHg", or just the parts logged. Shared by
 * the calendar cell label and the day card so the two cannot say different
 * things about the same day. */
function vitalsInfo(hit) {
  const parts = [];
  if (Number.isFinite(hit?.steps)) parts.push(tr("vitalsSteps", { n: hit.steps.toLocaleString() }));
  if (Number.isFinite(hit?.restingHr)) parts.push(tr("vitalsHr", { n: hit.restingHr }));
  if (Number.isFinite(hit?.sys) && Number.isFinite(hit?.dia)) {
    parts.push(tr("vitalsBp", { sys: hit.sys, dia: hit.dia }));
  }
  return parts.join(" · ");
}

/** "6 Sep", for buttons and captions that name a day other than today. */
const shortDay = (key) =>
  localeDay(key).toLocaleDateString([], { day: "numeric", month: "short" });

const localeDay = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/* Shading runs in four steps against the busiest day on screen, not against a
 * fixed rep count: 30 reps is a heavy day of squats and a light one of
 * skipping, and the calendar should not claim to know which. */
function level(reps, max) {
  if (!reps) return 0;
  if (!max) return 1;
  return Math.min(4, 1 + Math.floor((3 * reps) / max));
}

/* What the shading means depends on the mode: reps on a training day, meals
 * logged on a food day. Calories would be the obvious alternative, but they
 * are optional per meal, so a day of untyped meals would read as an empty one. */
const weightOf = (mode) => (d) =>
  mode === "sleep" ? (d.minutes || 1)       // a night with no parseable duration still shows
  : mode === "vitals" ? (d.steps || 1)      // a HR- or pressure-only day still shows
  : mode === "all" ? d.n
  : mode === "meals" ? d.meals.length
  : mode === "diary" ? (d.rated ? d.mood : 0.5)   // an unrated day still shows faintly
  // A run has no reps, so a cardio-only day would shade as an empty one.
  // It shows at the lowest level instead: present, without claiming a volume
  // it does not have.
  : (d.reps || (d.cardio && d.cardio.length ? 1 : 0));

/* One calendar for everything (Bas, 2026-10-09): a day is shaded by how many
 * kinds of thing were logged on it -- training, meals, diary, sleep, vitals,
 * cycle, drinks, weight -- not split by category. Assessment days keep their
 * outline from the training map. */
export function anyLogDays(maps, wts, training) {
  const out = new Map();
  const bump = (key) => {
    const d = out.get(key) || { n: 0 };
    d.n++; out.set(key, d);
  };
  for (const m of maps) if (m) for (const key of m.keys()) bump(key);
  for (const day of new Set((wts || []).map((w) => w && w.day).filter(Boolean))) bump(day);
  for (const [key, d] of out) if (training?.get(key)?.assess) d.assess = true;
  return out;
}

function calendarHTML(days, year, month, selected, todayKey, mode, planned = new Set(), open = true) {
  const weeks = monthMatrix(year, month);
  const w = weightOf(mode);
  const inView = weeks.flat().filter((c) => c.inMonth).map((c) => days.get(c.key)).filter(Boolean);
  const max = Math.max(0, ...inView.map(w));

  // Weekday initials from the locale rather than hardcoded: a German user
  // should not get M T W T F S S.
  const heads = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(2024, 0, 1 + i);           // 2024-01-01 was a Monday
    heads.push(`<div class="dow">${esc(d.toLocaleDateString([], { weekday: "narrow" }))}</div>`);
  }

  const inWeek = new Set((weeks.find((row) => row.some((c) => c.key === selected)) || []).map((c) => c.key));
  const strip = !open && inWeek.size > 0;
  const cells = weeks.flat().map((c) => {
    const hit = days.get(c.key);
    const cls = ["day"];
    if (!c.inMonth) cls.push("out");
    if (hit) cls.push("has", "l" + level(w(hit), max));
    // Outlined, not recoloured: the fill still means training volume, and an
    // assessment day is usually a training day too.
    if (hit?.assess) cls.push("assessDay");
    // A planned day: a dashed outline in training view, whatever else it has.
    const plan = (mode === "training" || mode === "all") && planned.has(c.key);
    if (plan) cls.push("planned");
    if (c.key === todayKey) cls.push("today");
    if (c.key === selected) cls.push("sel");
    if (inWeek.has(c.key)) cls.push("wk");   // the week strip shows only these (index.html, .cal.strip)
    const assessNote = hit?.assess ? " \u00b7 " + tr("assessTag") : "";
    const label = !hit ? c.key
      : mode === "all" ? tr("dayCellLogs", { date: c.key, n: hit.n })
      : mode === "sleep"
        ? tr("dayCellSleep", { date: c.key,
            hours: hit.minutes != null ? fmtSleep(hit.minutes) : tr("logged") })
      : mode === "diary"
        ? tr("dayCellDiary", { date: c.key, mood: hit.rated ? hit.mood.toFixed(1) : "—" })
      : mode === "meals"
        ? tr("dayCellMeals", { date: c.key, n: hit.meals.length })
      : mode === "vitals"
        ? tr("dayCellVitals", { date: c.key, info: vitalsInfo(hit) })
        : tr("dayCellLabel", { date: c.key, reps: nReps(hit.reps), sets: nSets(hit.sets.length) });
    // Every day is selectable, empty ones included: the dashboard is where
    // things get added, and you cannot add to a day you cannot select.
    // The red outline says something happened; the label says what, for anyone
    // reading by tooltip or by screen reader rather than by colour.
    const full = label + assessNote + (plan ? " \u00b7 " + tr("planTag") : "");
    return `<button type="button" class="${cls.join(" ")}" data-day="${c.key}"
      title="${esc(full)}" aria-label="${esc(full)}">
      <span>${c.date.getDate()}</span>${assessNote
        ? `<span class="dayDot" aria-hidden="true"></span>` : ""}</button>`;
  }).join("");

  const title = new Date(year, month, 1)
    .toLocaleDateString([], { month: "long", year: "numeric" });

  return `
    <div class="calnav">
      <button type="button" class="ghost calbtn" id="dashPrev" aria-label="${esc(strip ? say("prevWeek") : tr("prevMonth"))}">‹</button>
      <div class="calmonth">${esc(title)}</div>
      <button type="button" class="ghost calbtn" id="dashNext" aria-label="${esc(strip ? say("nextWeek") : tr("nextMonth"))}">›</button>
    </div>
    <div class="cal${strip ? " strip" : ""}">${heads.join("")}${cells}</div>`;
}

function volumeHTML(days, today) {
  const weeks = weeklyVolume(days, 12, today);
  const max = Math.max(1, ...weeks.map((w) => w.reps));
  if (!weeks.some((w) => w.reps)) return "";
  const bars = weeks.map((w) => {
    const h = Math.round((100 * w.reps) / max);
    const d = localeDay(w.start).toLocaleDateString([], { day: "numeric", month: "short" });
    return `<div class="vbar" title="${esc(tr("weekOf", { date: d, reps: nReps(w.reps) }))}">
      <i style="height:${h}%"></i></div>`;
  }).join("");
  return `<div class="vol"><div class="sub" style="margin:14px 0 4px">${
    esc(tr("weeklyVolume"))}</div><div class="vbars">${bars}</div></div>`;
}

/* ---- training summary ----------------------------------------------------
 * One chart at a time, picked from a list, over the last week or month
 * (trainsummary.js does the counting). Small inline SVG in the page's own
 * colours, so it follows light/dark and the accent. Every chart says what it
 * rests on, and one with nothing to show says so instead of drawing an empty
 * frame. */
const SVG_W = 320, SVG_H = 150, PADL = 8, PADR = 8, PADT = 10, PADB = 24;
const svgWrap = (inner, h = SVG_H) =>
  `<svg class="sumChart" viewBox="0 0 ${SVG_W} ${h}" role="img" preserveAspectRatio="none">${inner}</svg>`;
const axisText = (x, y, t, anchor = "middle") =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="10" fill="var(--muted)">${esc(t)}</text>`;

/** Vertical bars with a label under each; `labels` may skip some (""). */
/** `ref`: a dashed line at a target, { v, label }; `colour` of the bars. */
function barsSVG(values, labels, { highlight = -1, ref = null, colour = "var(--accent)" } = {}) {
  const n = values.length, max = Math.max(1, ...values, ref ? ref.v * 1.12 : 0);
  const w = (SVG_W - PADL - PADR) / n, ch = SVG_H - PADT - PADB;
  let out = `<line x1="${PADL}" x2="${SVG_W - PADR}" y1="${SVG_H - PADB}" y2="${SVG_H - PADB}" stroke="var(--line)"/>`;
  values.forEach((v, i) => {
    const h = v ? Math.max(2, (ch * v) / max) : 0;
    const x = PADL + i * w + w * 0.14;
    out += `<rect x="${x.toFixed(1)}" y="${(SVG_H - PADB - h).toFixed(1)}" width="${(w * 0.72).toFixed(1)}"
      height="${h.toFixed(1)}" rx="2" fill="${colour}" opacity="${i === highlight ? 1 : 0.75}"><title>${v}</title></rect>`;
    if (labels[i]) out += axisText(PADL + i * w + w / 2, SVG_H - 8, labels[i]);
  });
  if (ref) { const y = (SVG_H - PADB - (ch * ref.v) / max).toFixed(1), d = `M${PADL} ${y}H${SVG_W - PADR}`; out += `<path d="${d}" stroke="var(--bg)" stroke-width="4" opacity=".5"/><path d="${d}" stroke="var(--ink)" stroke-width="1.8" stroke-dasharray="5 4"><title>${esc(ref.label)}</title></path>`; }
  return svgWrap(out);
}

function timeSVG(t) {
  const cw = SVG_W - PADL - PADR, ch = SVG_H - PADT - PADB, base = SVG_H - PADB;
  const pts = t.curve.map((v, i) => [PADL + (cw * i) / (t.curve.length - 1), base - v * ch]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  const area = `${line}L${PADL + cw},${base}L${PADL},${base}Z`;
  let out = `<path d="${area}" fill="var(--accent)" opacity=".22"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2"/>`;
  out += `<line x1="${PADL}" x2="${SVG_W - PADR}" y1="${base}" y2="${base}" stroke="var(--line)"/>`;
  for (const h of [0, 6, 12, 18, 24]) out += axisText(PADL + (cw * h) / 24, SVG_H - 8, `${String(h).padStart(2, "0")}:00`,
    h === 0 ? "start" : h === 24 ? "end" : "middle");
  const px = PADL + (cw * t.peak) / 24;
  out += `<line x1="${px.toFixed(1)}" x2="${px.toFixed(1)}" y1="${PADT}" y2="${base}" stroke="var(--ink)" stroke-dasharray="3 3" opacity=".5"/>`;
  return svgWrap(out);
}

const hhmm = (h) => {
  const m = Math.round(h * 60) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/**
 * The muscle-balance radar.
 *
 * Square on purpose: the shared svgWrap stretches with
 * preserveAspectRatio="none", which is right for a bar chart and wrong here --
 * a stretched radar turns a balanced shape into a lopsided one, which is the
 * single thing the plot exists to show. So it gets its own wrapper.
 *
 * The rim is the busiest group, not a fixed number of reps, so the shape reads
 * as proportion. The busiest group's rep count is printed under the plot, or
 * the rim would be a scale with no units.
 */
const RADAR = { w: 320, h: 208, cx: 160, cy: 100, r: 66 };
function radarSVG(regions, max) {
  const n = regions.length;
  const ang = (i) => (2 * Math.PI * i) / n - Math.PI / 2;   // first axis at the top
  const at = (i, f) => [RADAR.cx + Math.cos(ang(i)) * RADAR.r * f,
                        RADAR.cy + Math.sin(ang(i)) * RADAR.r * f];
  const poly = (f, cls) => `<polygon points="${regions.map((_, i) =>
    at(i, f).map((v) => v.toFixed(1)).join(",")).join(" ")}" ${cls}/>`;
  let out = poly(1, 'fill="none" stroke="var(--line)"')
          + poly(0.5, 'fill="none" stroke="var(--line)" opacity=".6"');
  regions.forEach((_, i) => {
    const [x, y] = at(i, 1);
    out += `<line x1="${RADAR.cx}" y1="${RADAR.cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--line)" opacity=".6"/>`;
  });
  // With nothing trained every point sits at the centre, which is a dot, not a
  // shape -- the caller shows the empty line instead and never gets here.
  const pts = regions.map((r, i) => at(i, max ? r.reps / max : 0));
  out += `<polygon points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}"
           fill="var(--accent)" fill-opacity=".28" stroke="var(--accent)" stroke-width="2"/>`;
  pts.forEach(([x, y], i) => {
    out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5" fill="var(--accent)"><title>${
      esc(tr("bm_" + regions[i].region))}: ${regions[i].reps}</title></circle>`;
  });
  regions.forEach((r, i) => {
    const [x, y] = at(i, 1.17);
    // Anchor by which side of the circle the label sits on, or the long names
    // (hamstrings, shoulders) run off the edge of the picture.
    const dx = Math.cos(ang(i));
    const anchor = dx > 0.25 ? "start" : dx < -0.25 ? "end" : "middle";
    out += `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="${anchor}"
             font-size="10" fill="var(--muted)">${esc(tr("bm_" + r.region))}</text>`;
  });
  return `<svg class="sumChart radar" viewBox="0 0 ${RADAR.w} ${RADAR.h}" role="img"
           aria-label="${esc(tr("sumChart_balance"))}">${out}</svg>`;
}

/** The muscle balance radar over some training days, with the line under it; empty when no group was trained. */
function balanceHTML(list) {
  const b = muscleBalance(list), top = b.regions.reduce((a, r) => (r.reps > a.reps ? r : a), b.regions[0]);
  return !b.max ? "" : `${radarSVG(b.regions, b.max)}<p class="sub" style="margin:4px 0 0">${esc(tr("sumBalance", {
          group: tr("bm_" + top.region), n: top.reps, sets: b.sets }))}</p>
      <p class="note" style="margin:2px 0 0">${esc(tr("sumBalanceHow"))}</p>`;
}

/* The window ends on the selected day -- today unless another day is picked --
 * so a past month can be looked back on by picking a day in it. */
/** Body fat by day as the list of measurements the weight functions read. */
const fatList = (by) => Object.entries(by || {}).map(([day, v]) => ({ day, at: day, kg: +v })).filter((x) => x.kg > 0).sort((a, b) => a.day.localeCompare(b.day));
/* Progress: five subjects behind icons, each with everything there is to see about it. Earlier builds kept one chart by name. */
const PROGRESS = [["body", "body", "b"], ["train", "train", "t"], ["muscle", "spider", "g"], ["food", "food", "n"], ["sleep", "sleep", "s"]];
const WAS = { weight: "body", bodyfat: "body", time: "train", intensity: "train", weekday: "train", rest: "train", movements: "muscle", balance: "muscle" };
function summaryHTML(days, wts, view) {
  const chart = PROGRESS.some(([k]) => k === view.summaryChart) ? view.summaryChart : WAS[view.summaryChart] || (String(view.summaryChart || "").startsWith("m:") ? "food" : "body");
  const win = SUMMARY_WINDOWS[view.summaryWin] ? view.summaryWin : "month", n = SUMMARY_WINDOWS[win], today = localeDay(view.selected), list = windowDays(days, n, today);
  const empty = (key) => `<p class="sub" style="margin:8px 0 0">${esc(tr(key))}</p>`, none = `<p class="sub" style="margin:8px 0 0">${esc(say("none"))}</p>`, cap = (t) => `<h3 class="sumCap">${esc(t)}</h3>`, num = (v, k = 0) => v.toLocaleString([], { maximumFractionDigits: k });
  const labels = (L) => { const last = L.length - 1; return L.map(({ d }, i) => (n === 7 ? d.toLocaleDateString([], { weekday: "short" }) : n > 31 ? (i % 2 ? "" : d.toLocaleDateString([], { month: "short" })) : i % 7 === (last - 3) % 7 ? d.toLocaleDateString([], { day: "numeric", month: "short" }) : "")); };
  const tiles = (L) => `<dl class="sumTiles">${L.map(([t, v, u]) => `<div><dt>${esc(t)}</dt><dd>${esc(v)}${u ? `<small> ${esc(u)}</small>` : ""}</dd></div>`).join("")}</dl>`;
  let body = "";
  if (chart === "body") {
    const fats = fatList(view.bodyFat);
    body = `${cap(`${tr("weightTitle")}, kg`)}${weightChartSVG(weightWindow(wts, view.selected, n))}`
      + (view.bodyFat ? `${cap(`${say("bcFat")}, %`)}${weightChartSVG(weightWindow(fats, view.selected, n), { unit: "%", none: say("bcNone"), label: say("bcFat"), colour: "var(--hB)" })}` : "");
  } else if (chart === "train") {
    const t = timeOfDay(list), x = intensity(list), r = restGaps(days, n, today), kj = Array(7).fill(0), w = weekdayVolume(list), bodyIs = { massKg: view.massKg, heightM: view.heightM };
    for (const day of list) for (const s of day.sets || []) kj[(localeDay(day.key).getDay() + 6) % 7] += (setWork(s, bodyIs) || 0) / 1000;
    const work = kj.some(Boolean), vals = work ? kj.map((v) => Math.round(v * 10) / 10) : w.minutes, top = vals.indexOf(Math.max(...vals)), dayOf = (i, weekday) => new Date(2024, 0, 1 + i).toLocaleDateString([], { weekday });
    body = `${cap(tr("sumChart_time"))}${!t.n ? empty("sumNone") : `${timeSVG(t)}<p class="sub">${esc(tr("sumTimePeak", { time: hhmm(t.peak), n: t.n }))}</p>`}
      ${cap(tr("sumChart_intensity"))}${!x.n ? empty("sumNoLoad") : `${barsSVG(x.bins, x.bins.map((_, i) => (i % 5 === 0 ? `${(i * x.binW).toFixed(1).replace(/\.0$/, "")}\u00d7` : "")))}<p class="sub">${esc(tr("sumIntensity", { mean: x.mean.toFixed(2), n: x.n }))}${x.skipped ? " " + esc(tr("sumSkipped", { n: x.skipped })) : ""}</p><p class="note">${esc(tr("sumIntensityHow"))}</p>`}
      ${cap(tr("sumChart_weekday"))}${!vals.some(Boolean) ? empty("sumNone") : `${barsSVG(vals, Array.from({ length: 7 }, (_, i) => dayOf(i, "short")), { highlight: top })}<p class="sub">${esc(work ? say("sumWork", { day: dayOf(top, "long"), n: num(vals[top], vals[top] < 10 ? 1 : 0) }) : tr("sumWeekdayMin", { day: dayOf(top, "long"), n: vals[top] }))}</p>`}
      ${cap(tr("sumChart_rest"))}${!r.n ? empty("sumNoRest") : `${barsSVG(r.bins, ["1", "2", "3", "4", "5", "6", "7+"])}<p class="sub">${esc(tr("sumRest", { mean: r.mean.toFixed(1), n: r.n }))}</p><p class="note">${esc(tr("sumRestHow"))}</p>`}`;
  } else if (chart === "muscle") {
    const m = movementMix(list), max = Math.max(1, ...m.map((r) => r.reps));
    body = `${cap(tr("sumChart_balance"))}${balanceHTML(list) || empty("sumNone")}
      ${cap(tr("sumChart_movements"))}${!m.length ? empty("sumNone") : `<div class="sumRows">${m.slice(0, 8).map((r) => `<div class="sumRow"><span class="sumName">${esc(tr(r.activity))}</span>
        <span class="sumBar"><i style="width:${Math.max(3, Math.round((100 * r.reps) / max))}%"></i></span>
        <span class="sumVal">${esc(/\.$/.test(say("rReps")) ? `${num(r.reps)} ${say("rReps")}` : tr(r.reps === 1 ? "nRep" : "nRepsCount", { n: r.reps }))}</span></div>`).join("")}</div>`}`;
  } else if (chart === "food") {
    const f = view.food || {}, eaten = new Map([...(f.days || [])].filter(([, x]) => x.counted && x.kcal > 0).map(([k, x]) => [k, x.kcal])), s = metricSeries(eaten, n, today), g = [0, 0, 0], miss = [false, false, false], water = metricSeries(new Map([...(f.water || [])].map(([k, x]) => [k, x.n * DRINKS.water.cupL])), n, today), from = today.getTime() - n * 864e5; let days1 = 0;
    for (const [k, x] of f.days || []) { const at = localeDay(k).getTime(); if (at <= from || at > today.getTime() || !eaten.has(k)) continue; days1++; const mp = macroParts(x, f.needed, view.foodMacros); for (let i = 0; i < 3; i++) { g[i] += mp.g[i] || 0; miss[i] ||= !!mp.part[i]; } }
    const gOf = (i) => (!g[i] && miss[i] ? "\u2013" : `${miss[i] ? "\u2265 " : ""}${num(g[i] / days1)}`);      // some food without known values: at least this much
    const of = (v) => (v > 0 ? `/ ${num(v)} g` : "g");
    body = `${cap(say("sumKcal"))}${!s.logged ? none : `${barsSVG(s.list.map((e) => Math.round(e.v)), labels(s.list), { colour: "var(--hN)", ref: f.target ? { v: f.target, label: `${num(f.target)} kcal` } : null })}
      <p class="sub">${esc(say("sumDays", { n: s.logged }))}</p>
      ${tiles([[say("nuKcal"), num(s.mean), f.target ? `/ ${num(f.target)}` : "kcal"], [tr("macroProtein"), gOf(0), of(f.needed?.protein_g)], [tr("macroCarb"), gOf(1), of(f.needed?.carb_g)], [tr("macroFat"), gOf(2), of(f.needed?.fat_g)], ...(water.logged ? [[tr("water"), num(water.mean, 1), "L"]] : [])])}<p class="note">${esc(say("sumFoodHow"))}</p>`}`;
    for (const m of view.metrics || []) { const x = metricSeries(view.mDays?.get(m.id), n, today); body += `${cap(m.name)}${!x.logged ? none : `${barsSVG(x.list.map((e) => e.v), labels(x.list))}<p class="sub">${esc(say(x.logged === 1 ? "mMean1" : "mMean", { v: fmtMetric(m, x.mean), n: x.logged }))}</p>`}`; }
  } else {
    const nights = [...(view.nights || [])], mins = new Map(nights.filter(([, x]) => x.minutes > 0).map(([k, x]) => [k, x.minutes / 60])), s = metricSeries(mins, n, today), q = meanQuality(view.nights || new Map(), n, today), from = today.getTime() - n * 864e5, inWin = [...mins].filter(([k]) => { const at = localeDay(k).getTime(); return at > from && at <= today.getTime(); });
    body = `${cap(say("sumHours"))}${!s.logged ? none : `${barsSVG(s.list.map((e) => Math.round(e.v * 10) / 10), labels(s.list), { colour: "var(--hS)", ref: { v: SLEEP_MIN / 60, label: `${SLEEP_MIN / 60} h` } })}
      <p class="sub">${esc(say("sumNights", { n: s.logged }))}</p>`}${s.logged || q ? tiles([...(s.logged ? [[say("sumMean"), fmtSleep(Math.round(s.mean * 60))], [say("sumEnough"), `${inWin.filter(([, v]) => v >= SLEEP_MIN / 60).length} / ${inWin.length}`]] : []), ...(q ? [[say("slq"), qWord(q.mean), `${q.mean.toFixed(1)}/5`]] : [])]) : ""}`;
  }
  const wins = Object.keys(SUMMARY_WINDOWS).map((k) => `<button type="button" class="ghost sumWin${k === win ? " on" : ""}" data-win="${k}" aria-pressed="${k === win}">${esc(tr("sumWin_" + k))}</button>`).join("");
  return `<div class="daybox" id="sumBox"><div style="font-weight:600">${esc(tr("sumTitle"))}</div>
    <div class="sumIcons" role="group" aria-label="${esc(tr("sumTitle"))}">${PROGRESS.map(([k, ic, c]) => `<button type="button" class="${c}" data-chart="${k}" aria-pressed="${k === chart}"><i>${svgIc(HI[ic])}</i><span>${esc(say("sumIc_" + k))}</span></button>`).join("")}</div>
    <div class="seg" role="group" style="margin:0 0 4px">${wins}</div>
    ${body}</div>`;
}

/**
 * Badges per movement at 10, 100, 500 and 1000 reps (achievements.js).
 * One row per task the athlete has done, four medals, and how far to the next.
 * `list` is null when the page did not compute it (tests of other sections).
 */
export function achievementsHTML(list) {
  if (!list) return "";
  const head = `<div style="font-weight:600">${esc(tr("achievements"))}</div>`;
  if (!list.length) {
    return `<div class="daybox" id="achBox">${head}
      <p class="sub" style="margin:6px 0 0">${esc(tr("achEmpty"))}</p></div>`;
  }
  const date = (iso) => new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
  const label = (n) => (n >= 1000 ? `${n / 1000}k` : String(n));
  const rows = list.map((a) => {
    const medals = a.tiers.map((t, i) => `<span class="ach t${i + 1}${t.at ? " on" : ""}" title="${
      esc(t.at ? tr("achEarned", { date: date(t.at) }) : repUnit(t.n, a.activity, tr))}">${label(t.n)}</span>`).join("");
    // Progress is measured from the last milestone passed, so the bar fills
    // from empty again after each badge instead of creeping along a 0-1000 line.
    const prev = [0, ...MILESTONES].filter((n) => n <= a.total && (a.next === null || n < a.next)).pop() || 0;
    const pct = a.next === null ? 100 : Math.round((100 * (a.total - prev)) / (a.next - prev));
    const nextTxt = a.next === null ? tr("achAll") : tr("achNext", { left: a.next - a.total, next: a.next });
    return `<div class="achRow">
      <div class="achName"><b>${esc(tr(a.activity))}</b><span class="sub">${
        esc(repUnit(a.total, a.activity, tr))}</span></div>
      <div class="achMedals">${medals}</div>
      <div class="achBar" title="${esc(nextTxt)}"><i style="width:${pct}%"></i></div>
      <div class="sub achNextTxt">${esc(nextTxt)}</div>
    </div>`;
  }).join("");
  return `<div class="daybox" id="achBox">${head}
    <p class="sub" style="margin:2px 0 8px">${esc(tr("achBadges", {
      n: badgeCount(list), max: list.length * MILESTONES.length }))}</p>
    ${rows}
    <p class="note" style="margin:8px 0 0">${esc(tr("achNote"))}</p></div>`;
}

/* ---- training plans -------------------------------------------------------
 * The day's plans (plans.js) with, for today and earlier, what was done of
 * them. Days after today can only be planned: dayHTML swaps the record
 * buttons for "Plan a session". */
function planHTML(progress, key, todayKey) {
  const future = key > todayKey, today = key === todayKey;
  const cards = progress.map((p) => {
    const rows = p.items.map((it) => {
      const load = it.kg ? ` <span class="sub">+${it.kg} kg</span>` : "";
      const got = future ? "" : `<span class="planGot${it.complete ? " ok" : ""}">${
        it.complete ? "\u2713 " : ""}${esc(tr("planDoneSets", { done: it.doneSets, n: it.sets }))}${
        it.doneReps ? " \u00b7 " + esc(tr(it.doneReps === 1 ? "nRep" : "nRepsCount", { n: it.doneReps })) : ""}</span>`;
      return `<div class="planRow"><span class="planAct">${esc(tr(it.activity))}</span>
        <span class="planSR">${it.sets} \u00d7 ${it.reps}${load}</span>${got}</div>`;
    }).join("");
    const head = `${p.sport ? esc(tr("sport_" + p.sport)) : esc(tr("planTitle"))}${
      !future && p.planned ? ` <span class="sub">\u00b7 ${esc(tr("planDoneSets", { done: p.done, n: p.planned }))}</span>` : ""}`;
    return `<div class="planCard${p.complete ? " done" : ""}">
      <div class="planHead"><b>${head}</b>
        <button type="button" class="ghost planEdit" data-plan="${esc(p.id)}">${esc(tr("planEdit"))}</button></div>
      ${rows}
      ${p.note ? `<p class="sub" style="margin:4px 0 0">${esc(p.note)}</p>` : ""}
      ${today && !p.complete && p.items.length ? `<button type="button" class="planStart" data-plan="${esc(p.id)}"
        style="margin:8px 0 0">${esc(tr("planStart"))}</button>` : ""}
    </div>`;
  }).join("");
  return `${progress.length ? `<div style="font-weight:600;margin-top:12px">${esc(tr("planTitle"))}</div>${cards}` : ""}`;
}

const TRASH = '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>';
function dayHTML(day, key, reactionLines = "", { plans = [], todayKey = key, canEdit = false } = {}) {
  const future = key > todayKey;
  const planBtn = `<button type="button" class="ghost" id="planAddBtn" style="margin:${future ? "10px" : "8px"} 0 0">${
    esc(tr("planAdd"))}</button>`;
  const plansBlock = planHTML(plans, key, todayKey);
  if (future) {
    /* Nothing can be recorded on a day that has not happened: no New session,
     * no import, no test. Only a plan. */
    return `<div class="daybox"><div style="font-weight:600">${esc(tr("modeTraining"))}</div>
      <p class="sub" style="margin:6px 0 0">${esc(tr("planFutureNote"))}</p>
      ${plansBlock}${planBtn}</div>`;
  }
  /* New session, Import, Plan and Physical assessment are the quick actions
   * beside the monthly summary now (quickActsHTML); the day only lists its plans. */
  const btns = plansBlock;
  if (!day) {
    return `<div class="daybox"><div style="font-weight:600">${esc(tr("modeTraining"))}</div>
      ${reactionLines || `<p class="sub" style="margin:6px 0 0">${esc(tr("noTrainingThatDay"))}</p>`}${btns}</div>`;
  }
  const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  // One row per SESSION, not per set: a set is a trial inside a session and
  // every trial of one session used to open the same summary page. Sets are
  // folded onto their session's `started` timestamp -- the session's identity.
  const bySession = new Map();
  for (const s of day.sets) {
    if (!bySession.has(s.session)) {
      bySession.set(s.session, { started: s.session, sets: 0, reps: 0, acts: new Set(), assess: 0,
                                 sport: s.sport || null });
    }
    const g = bySession.get(s.session);
    g.sets++; g.reps += s.reps; g.acts.add(s.activity);
    if (s.assess) g.assess++;
  }
  /* An assessment reads differently from training and should look different.
   * The sets are tagged, so the row can say what it was rather than presenting
   * a screening as an ordinary session that happens to contain a walk. */
  const rows = [...bySession.values()].map((g) =>
    `<tr class="sessionRow${g.assess ? " assessRow" : ""}" data-session="${esc(g.started)}">
      <td>${esc(time(g.started))}${g.assess
        ? ` <span class="tagAssess">${esc(tr("assessTag"))}</span>` : ""}</td>
      <td>${g.sport ? `<b>${esc(tr("sport_" + g.sport))}</b><br>` : ""}${
        [...g.acts].map((a) => esc(tr(a))).join(", ")}</td><td>${g.sets}</td><td>${g.reps}</td>${canEdit ? `<td class="rmCell"><button type="button" class="rmSess" data-rmsess="${esc(g.started)}" aria-label="${esc(say("dsBtn"))}, ${esc(time(g.started))}">${svgIc(TRASH)}</button></td>` : ""}</tr>`).join("");
  const acts = [...day.activities].map((a) => esc(tr(a))).join(", ");

  const hasSets = day.sets.length > 0;
  const cardio = day.cardio || [];
  const cardioRows = cardio.map((c) => {
    // Pace goes in the title rather than a column: it is meaningless for a
    // rowing machine or a gym class, and an empty sixth column on every such
    // row is worse than a tooltip on the rows that have one.
    const p = pace(c.seconds, c.metres);
    return `<tr><td>${esc(time(c.at))}</td><td>${c.route || c.src === "gps" ? `<button type="button" class="pfText cardioOpen" data-cardio="${esc(c.id)}">${esc(kindName(c))}</button>` : esc(kindName(c))}</td>
      <td>${esc(fmtDuration(c.seconds))}</td>
      <td${p ? ` title="${esc(tr("paceLabel", { pace: p }))}"` : ""}>${
        esc(fmtDistance(c.metres) || "—")}</td>
      <td>${c.avgHr ? Math.round(c.avgHr) : "—"}</td></tr>`;
  }).join("");
  const cardioBlock = cardio.length ? `
    <div style="font-weight:600;margin-top:${hasSets ? "14px" : "0"}">${esc(tr("cardio"))}</div>
    <p class="sub" style="margin:2px 0 8px">${esc(nActs(cardio.length))} · ${
      esc(fmtDuration(day.cardioSeconds))}${
      day.cardioMetres ? " · " + esc(fmtDistance(day.cardioMetres)) : ""}</p>
    <table><thead><tr><th>${esc(tr("time"))}</th><th>${esc(tr("sport"))}</th>
      <th>${esc(tr("duration"))}</th><th>${esc(tr("distance"))}</th>
      <th>${esc(tr("avgHrCol"))}</th></tr></thead>
      <tbody>${cardioRows}</tbody></table>
    ${cardio.some((c) => !c.src) ? `<p class="note" style="margin:8px 0 0">${esc(tr("cardioSource"))}</p>` : ""}` : "";

  /* Sets and cardio get separate summaries. Reps-and-load and
   * time-and-distance do not average into one sentence, and a day with only a
   * run would otherwise open with "0 sets, 0 reps" over an empty table. */
  return `<div class="daybox">
    <div style="font-weight:600">${esc(tr("modeTraining"))}</div>
    ${hasSets ? `
    <p class="sub" style="margin:2px 0 8px">${esc(tr("daySub", {
      sets: nSets(day.sets.length), reps: nReps(day.reps),
    }))}${day.sessions.size > 1 ? " · " + esc(tr("nSessionsOnDay", { n: day.sessions.size })) : ""
    }${acts ? " · " + acts : ""}</p>
    <table><thead><tr><th>${esc(tr("time"))}</th><th>${esc(tr("movement"))}</th>
      <th>${esc(tr("sets"))}</th><th>${esc(tr("reps"))}</th>${canEdit ? "<th></th>" : ""}</tr></thead>
      <tbody>${rows}</tbody></table>
    <p class="note" style="margin:8px 0 0">${esc(tr("tapSessionHint"))}</p>` : ""}${cardioBlock}${reactionLines}${btns}
  </div>`;
}



/** The selected day's meals, and the form to add one to it. */
/* One glass or cup, drawn: the outline always, the drink only when it was
 * had. Drawn rather than an emoji so an empty one reads as empty on every phone. */
const glassSVG = (full) => `<svg class="glass${full ? " full" : ""}" viewBox="0 0 24 32" aria-hidden="true">
    <path class="fill" d="M5.4 11 H18.6 L17.3 28.2 H6.7 Z"/>
    <path class="rim" d="M3.5 3 H20.5 L18.4 29 H5.6 Z"/></svg>`;
const cupSVG = (full) => `<svg class="glass cup${full ? " full" : ""}" viewBox="0 0 24 32" aria-hidden="true">
    <path class="fill" d="M3.3 14 H16.7 L16 25 Q15.6 27.5 13 27.5 H7 Q4.4 27.5 4 25 Z"/>
    <path class="rim" d="M2 10 H18 L17 25.5 Q16.6 29 13 29 H7 Q3.4 29 3 25.5 Z"/>
    <path class="rim" d="M17.6 13.5 H19.5 Q22.5 13.5 22.2 17.5 Q21.9 21.5 17.2 21.5"/>
    <path class="steam" d="M7 7 Q5.8 5 7 3 M11 7 Q9.8 5 11 3 M15 7 Q13.8 5 15 3"/></svg>`;

/** Something counted by the tap: its name and amount, - and +, and under them the row of icons. An icon can be
 *  tapped too: the fourth glass sets four. Saved on the spot (index.html), because a counter that also wants a
 *  Save button is one nobody keeps. */
function countHTML({ id, name, value, icons, minus, plus, less, more, kind, note = "" }) {
  const btn = (dir, off, label, sign) => `<button type="button" class="${kind}Btn" data-id="${esc(id)}" data-dir="${dir}"${
    off ? " disabled" : ""} aria-label="${esc(label)}">${sign}</button>`;
  return `<div class="pfLine pfCount" data-sec="${esc(id)}">
    <div class="pfCountTop">${name}<span class="pfVal">${esc(value)}</span>
      <span class="pfStep">${btn(-1, minus, less, "−")}${btn(1, plus, more, "+")}</span></div>
    ${icons}${note}</div>`;
}

/** Ten glasses of water (0.5 L) or cups of coffee (100 mL), filled from the left. */
function drinkHTML(kind, hit) {
  const d = DRINKS[kind], n = hit ? hit.n : 0, coffee = kind === "coffee";
  const label = tr(coffee ? "coffeeCups" : "waterGlasses", { n, max: d.max, l: fmtVolume(n, kind) });
  const each = coffee ? `${Math.round(d.cupL * 1000)} mL`
    : `${d.cupL.toLocaleString([], { minimumFractionDigits: 1 })} L`;
  const icons = Array.from({ length: d.max }, (_, i) => `<span data-n="${i + 1}">${(coffee ? cupSVG : glassSVG)(i < n)}</span>`).join("");
  return countHTML({ id: kind, kind: "drink", name: `<span class="pfName">${esc(tr(kind))}</span>`, value: n ? fmtVolume(n, kind) : "",
    minus: n <= 0, plus: n >= d.max, less: tr(coffee ? "coffeeLess" : "waterLess"), more: tr(coffee ? "coffeeMore" : "waterMore"),
    icons: `<div class="glasses" data-kind="${kind}" role="img" aria-label="${esc(label)}" title="${esc(tr(coffee ? "coffeeEach" : "waterEach", { l: each }))}">${icons}</div>` });
}

/** One of the athlete's own metrics (metrics.js). Its name opens the setup. More icons than fit become a bar. */
function metricHTML(m, v) {
  const s = slots(m, v), text = v ? fmtMetric(m, v) : "", aim = m.goal ? `${fmtMetric({ ...m, unit: "" }, v)} / ${fmtMetric(m, m.goal)}` : text;
  const icons = s ? `<div class="glasses own" data-m="${esc(m.id)}" role="img" aria-label="${esc(`${m.name}: ${aim || 0}`)}">${
      Array.from({ length: s.n }, (_, i) => `<span data-n="${i + 1}">${iconSVG(m, i < s.filled)}</span>`).join("")}</div>`
    : `<div class="mBar" role="img" aria-label="${esc(`${m.name}: ${aim}`)}">${iconSVG(m, v > 0)}<i><b style="width:${
      Math.min(100, Math.round((100 * v) / m.goal))}%;background:${esc(m.colour)}"></b></i></div>`;
  return countHTML({ id: "m-" + m.id, kind: "metric", minus: v <= 0, plus: v >= 1000000, value: aim,
    name: `<button type="button" class="pfName metricEdit" data-m="${esc(m.id)}" title="${esc(say("mEdit"))}">${esc(m.name)}</button>`,
    less: `${m.name} −${m.step}`, more: `${m.name} +${m.step}`, icons });
}

/** One line of the day: its name, what is logged, and the whole section when it is tapped open.
 *  `open` is the set of sections this athlete left open (index.html keeps it). */
function line(id, label, value, body, open, extra = "") {
  return `<details class="pfLine" data-sec="${id}"${open?.has(id) ? " open" : ""}>
    <summary><span class="pfName">${esc(label)}</span><span class="pfVal${value ? "" : " none"}">${
      esc(value || (extra ? "" : say("none")))}</span>${extra}</summary>
    <div class="pfBody">${body}</div></details>`;
}

/** What a new athlete still has to do, until it is done. */
function startHTML(steps) {
  const left = (steps || []).filter((s) => !s.done);
  if (!left.length) return "";
  return `<div class="pfStart"><h2>${esc(say("start"))}</h2>
    <p class="sub">${esc(say("startSub", { n: steps.length - left.length, m: steps.length }))}</p>
    <ol>${left.map((s) => `<li><button type="button" data-start="${s.id}">${esc(say(s.id))}</button></li>`).join("")}</ol></div>`;
}

/** The last seven days in the numbers this kind of profile is about (levels.js). */
function weekHTML(level, days, sleepDays, vitalsDays, today) {
  const list = weekNumbers(level, days, sleepDays, vitalsDays, pace, today).filter(([k]) => !["sleep", "hr", "steps"].includes(k));
  return `<div class="pfWeek${level === "casual" ? " few" : ""}"><h3>${esc(say("wk"))}</h3>
    <dl>${list.map(([k, v]) => `<div><dt>${esc(say("wk_" + k))}</dt><dd${v == null ? ' class="none"' : ""}>${esc(v ?? "\u2013")}</dd></div>`).join("")}</dl></div>`;
}
/** One activity with its map: the picture opens it. */
function activityHTML(c, title) {
  if (!c) return "";
  return `<div class="pfAct">${title ? `<h2>${esc(title)}</h2>` : ""}<button type="button" class="actCard" data-cardio="${esc(c.id)}">
      ${c.route ? mapSVG(unpackRoute(c.route), { w: 400, h: 220, label: esc(say("tMap")) }) : ""}
      <span class="actText"><b>${esc(kindName(c))}</b><span>${esc([c.metres ? kmText(c.metres) + " km" : "", c.seconds ? clock(c.seconds) : "", paceText(c.kind, c.seconds, c.metres)].filter((x) => x && x !== "\u2013").join(", "))}</span>
      <span class="sub">${esc(new Date(c.at).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }))}</span></span></button>${c.route ? osm() : ""}</div>`;
}


/**
 * The energy box: what the day's training cost and what the day's intake
 * should therefore look like.
 *
 * Everything here arrives pre-computed in `e` (index.html does the sums with
 * energy.js), because the estimate needs the athlete -- mass, height, age, the
 * effort answers -- and none of that belongs in a render function. What this
 * does own is saying which rung of the ladder the number came from, every
 * time: a figure from a heart rate and a figure from a table of METs are the
 * same size on screen and are not the same claim.
 */
function energyHTML(e, key) {
  if (!e) return "";
  const rows = (e.sessions || []).map((x) => `<tr>
      <td>${esc(x.time)}</td><td>${esc(x.what)}</td>
      <td>${esc(fmtDuration(x.seconds))}</td>
      <td style="text-align:right">${esc(x.kcal)}</td>
      <td>${esc(tr("energyFrom_" + x.method))}${x.mixed ? "*" : ""}</td></tr>`).join("");
  const m = e.macros;
  const macroBlock = m ? `
    <div style="font-weight:600;margin-top:14px">${esc(tr("macroTitle"))}</div>
    <p class="sub" style="margin:2px 0 8px">${esc(tr("macroSub", {
      kcal: m.kcalText ?? m.kcal, goal: tr("goal_" + m.goal) }))}</p>
    <table><thead><tr><th>${esc(tr("macro"))}</th>
      <th style="text-align:right">${esc(tr("grams"))}</th>
      <th style="text-align:right">${esc(tr("kcal"))}</th></tr></thead><tbody>
      <tr><td>${esc(tr("macroProtein"))}</td><td style="text-align:right">${m.protein_g} g</td>
        <td style="text-align:right">${Math.round(m.protein_g * 4)}</td></tr>
      <tr><td>${esc(tr("macroCarb"))}</td><td style="text-align:right">${m.carb_g} g</td>
        <td style="text-align:right">${Math.round(m.carb_g * 4)}</td></tr>
      <tr><td>${esc(tr("macroFat"))}</td><td style="text-align:right">${m.fat_g} g</td>
        <td style="text-align:right">${Math.round(m.fat_g * 9)}</td></tr>
    </tbody></table>
    ${e.eaten != null ? `<p class="sub" style="margin:6px 0 0">${esc(tr("macroVsEaten", {
        eaten: e.eaten, left: m.leftText ?? Math.max(0, m.kcal - e.eaten) }))}</p>` : ""}` : "";

  return `<div class="daybox" id="energyBox">
    <div style="font-weight:600">${esc(tr("energyTitle"))}</div>
    ${rows ? `
      <p class="sub" style="margin:2px 0 8px">${esc(tr("energyDaySub", {
        kcal: e.trainingKcal, net: e.trainingNet ?? "—" }))}</p>
      <table><thead><tr><th>${esc(tr("time"))}</th><th>${esc(tr("movement"))}</th>
        <th>${esc(tr("duration"))}</th><th style="text-align:right">${esc(tr("kcal"))}</th>
        <th>${esc(tr("energyBasis"))}</th></tr></thead><tbody>${rows}</tbody></table>`
      : `<p class="sub" style="margin:6px 0 0">${esc(tr("energyNoTraining"))}</p>`}
    ${e.needs ? `<p class="sub" style="margin:6px 0 0">${esc(tr("energyNeeds"))}</p>` : ""}
    ${e.dayTotal != null ? `<p class="note" style="margin:6px 0 0">${esc(tr("energyDayTotal", {
        kcal: e.dayTotal, bmr: e.bmr, base: e.base }))}</p>` : ""}
    ${e.goalText ? `<p class="sub" style="margin:6px 0 0"><b>${esc(tr("goalTitle"))}:</b> ${esc(e.goalText)}</p>` : ""}
    ${macroBlock}
    <button type="button" class="ghost" id="energySetupBtn" style="margin-top:10px">${esc(tr("energySetup"))}</button>
    <p class="note">${esc(tr("energyNote"))}</p>
  </div>`;
}

/** Meals the planner suggested for this day; a tap opens one in the meal window to change and log. Logged ones are ticked. */
function menuHTML(menu, key, todayKey, lang) {
  if (!menu?.length) return "";
  return `<div class="menuBox"><h4>${esc(say("pgMenu"))}</h4><ul class="pgMeals">${menu.map((m, i) => `<li${m.done ? ' class="done"' : ""}><span class="pgName">${esc(say("pgS_" + m.s))}: ${esc(mealName(m.m, lang))}<small>${esc(menuText(m, lang))}</small><small>${Math.round(menuKcal(m)).toLocaleString()} kcal</small></span>${m.done ? `<em>\u2713 ${esc(say("pgLogged"))}</em>` : key > todayKey ? "" : `<button type="button" data-menu="${i}">${esc(say("pgLog"))}</button>`}</li>`).join("")}</ul></div>`;
}
function mealsHTML(day, key, todayKey, canEdit) {
  const rows = (day?.meals || []).map((m) => {
    const t = new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const shot = m.photo
      ? `<img class="mealShot" data-at="${esc(m.at)}" alt="" width="44" height="44">`
      : "";
    // A meal put together by tapping has a name of its own ("Burger, large"); a typed one is its foods.
    const foods = m.items && m.items.length ? describe(m.items) : "", what = m.text && !foods.startsWith(m.text) ? m.text : foods || m.text;
    const sum = m.items && m.items.length ? mealKcal(m.items) : null;
    const kcal = sum ? sum.kcal : m.kcal;
    // A total that could not cover every item is marked, not rounded up into
    // a claim about the whole meal.
    const mark = sum && sum.kcal !== null && !sum.complete ? "+" : "";
    return `<tr><td>${esc(t)}</td><td>${shot}${canEdit ? `<button type="button" class="mealEdit" data-at="${esc(m.at)}"><span>${esc(what)}</span><small>${esc(say("mbEdit"))}</small></button>` : esc(what)}</td>
      <td style="text-align:right">${kcal ?? "—"}${mark}</td>
      <td style="width:1%"><button type="button" class="linky mealDel"
        data-at="${esc(m.at)}" aria-label="${esc(tr("delete"))}">×</button></td></tr>`;
  }).join("");

  // Only over the meals that carry a figure, and it says so. A total that
  // quietly ignores three untyped meals is a wrong number, not a partial one.
  const sum = day && day.counted
    ? `<p class="note" style="margin:6px 0 0">${esc(tr("kcalFromN", {
        kcal: day.kcal, n: day.counted, total: day.meals.length }))}</p>`
    : "";

  return `<div class="daybox">
    <div style="font-weight:600">${esc(tr("meals"))}</div>
    ${rows
      ? `<table><thead><tr><th>${esc(tr("time"))}</th><th>${esc(tr("meal"))}</th>
           <th style="text-align:right">${esc(tr("kcal"))}</th><th></th></tr></thead>
         <tbody>${rows}</tbody></table>${sum}`
      : `<p class="sub" style="margin:6px 0 0">${esc(tr("noMealsThatDay"))}</p>`}
    <button type="button" class="ghost" id="addMealBtn" style="margin-top:8px">${esc(tr("addMeal"))}</button>
  </div>`;
}

/**
 * The cycle section: where today sits, what the history says, and what is
 * predicted -- with the evidence attached to every number.
 */
function cycleHTML(cycleDays, key, todayKey) {
  const starts = cycleStarts(cycleDays);
  if (!starts.length) return "";              // nothing logged: no section at all

  const stats = lengthStats(cycleLengths(starts));
  const pred = predictNext(starts, localeDay(todayKey));
  const hit = cycleDays.get(key);
  const n = dayOfCycle(starts, key);

  const flow = hit && hit.flow ? tr(FLOWS.find((f) => f.v === hit.flow).key) : null;
  const dayLine = n
    ? `<p class="sub" style="margin:2px 0 0">${esc(tr("cycleDayN", { n }))}${
        flow ? " · " + esc(flow) : ""}${
        hit && hit.symptoms.length ? " · " + hit.symptoms.map((s) => esc(tr(s) || s)).join(", ") : ""}</p>`
    : "";

  /* Every figure says what it rests on. "28 days" from three cycles and
   * "28 days" from thirty look identical otherwise, and the first is a guess
   * wearing the second's clothes. */
  const histLine = stats
    ? `<p class="sub" style="margin:2px 0 0">${esc(tr("cycleHistory", {
        mean: stats.mean.toFixed(1), n: stats.n, min: stats.min, max: stats.max }))}</p>`
    : `<p class="sub" style="margin:2px 0 0">${esc(tr("cycleNotEnough", {
        n: tr(starts.length === 1 ? "nPeriod" : "nPeriods", { n: starts.length }) }))}</p>`;

  const predLine = pred
    ? `<p class="sub" style="margin:2px 0 0">${esc(tr("cycleDue", {
        date: shortDay(pred.due), spread: nDays(pred.spread), n: pred.stats.n }))}</p>`
    : "";

  const model = phaseModel(cycleDays);
  const ring = model ? ringHTML(model, cycleDays, todayKey) : "";
  const legend = !model ? "" : `<div class="ringKey">
      <span><i class="kPeriod"></i>${esc(tr("phasePeriod"))}</span>
      ${model.fertile ? `<span><i class="kFertile"></i>${esc(tr("phaseFertile"))}</span>` : ""}
      ${model.ovulation ? `<span><i class="kOvu"></i>${esc(tr("phaseOvulation"))}</span>` : ""}
      <span><i class="kLogged"></i>${esc(tr("phaseLogged"))}</span>
    </div>
    <p class="note" style="margin:6px 0 0">${esc(model.provisional
      ? tr("phaseNoteProvisional", { n: model.cycle })
      : tr("phaseNote", { luteal: LUTEAL_DAYS }))}</p>`;

  return `<div class="daybox cycleSub">
    <div style="font-weight:600">${esc(tr("cycle"))}</div>
    ${ring}${legend}
    ${dayLine}${histLine}${predLine}
    <button type="button" class="ghost" id="openCycleBtn" style="margin-top:10px">${
      esc(tr("openCycle"))}</button>
  </div>`;
}

/* ---- the ring ---------------------------------------------------------- */

const R = 74, CX = 100, CY = 100, W = 20;

/** Polar to cartesian, with day 1 at the top and the cycle running clockwise. */
function pt(day, cycle, r = R) {
  const a = ((day - 1) / cycle) * 2 * Math.PI - Math.PI / 2;
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
}

/** An arc from day `a` to day `b` inclusive, as an SVG path. */
function arc(a, b, cycle) {
  const [x1, y1] = pt(a, cycle);
  // b + 1 so a single-day segment has width: day 5 spans 5 to 6, not 5 to 5.
  const [x2, y2] = pt(b + 1, cycle);
  const big = (b + 1 - a) / cycle > 0.5 ? 1 : 0;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${R} ${R} 0 ${big} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/**
 * The cycle as a ring: where today sits, and what is estimated around it.
 *
 * Two kinds of thing are drawn and they must not look alike. Days actually
 * logged are solid. Everything derived -- the expected period, the fertile
 * window, ovulation -- is dashed, because it is arithmetic from an average
 * and not a record of anything. A ring that renders both the same way is how
 * these apps end up being trusted for things they cannot do.
 */
function ringHTML(model, cycleDays, todayKey) {
  const { cycle, period, ovulation, fertile } = model;
  const starts = model.starts;
  const day = dayOfCycle(starts, todayKey);

  const seg = (a, b, cls) => (b >= a
    ? `<path class="${cls}" d="${arc(a, b, cycle)}" fill="none" stroke-width="${W}"/>` : "");

  // Logged days of the current cycle, drawn over the estimate as short solid
  // ticks: the difference between "you bled on the 3rd" and "a period is due
  // around the 3rd" is the whole point of the picture.
  const last = starts[starts.length - 1];
  const logged = [...cycleDays.keys()].filter((k) => k >= last)
    .map((k) => dayOfCycle(starts, k)).filter((n) => n && n <= cycle);
  const ticks = logged.map((n) =>
    `<path class="ringLogged" d="${arc(n, n, cycle)}" fill="none" stroke-width="${W}"/>`).join("");

  const marker = day && day <= cycle ? (() => {
    const [x, y] = pt(day + 0.5, cycle);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6" class="ringToday"/>`;
  })() : "";

  const ofLine = model.provisional ? tr("ofNAssumed", { n: cycle }) : tr("ofNDays", { n: cycle });
  const centre = day
    ? `<tspan x="${CX}" dy="-4" class="ringBig">${day}</tspan>
       <tspan x="${CX}" dy="17" class="ringSmall">${esc(ofLine)}</tspan>`
    : `<tspan x="${CX}" dy="4" class="ringSmall">${esc(tr("cycleNoToday"))}</tspan>`;

  return `<svg viewBox="0 0 200 200" class="ring" role="img"
    aria-label="${esc(tr("cycleRingLabel", { day: day ?? "—", n: cycle }))}">
    <circle cx="${CX}" cy="${CY}" r="${R}" class="ringBase" fill="none" stroke-width="${W}"/>
    ${seg(1, period, "ringPeriod")}
    ${fertile ? seg(fertile.from, fertile.to, "ringFertile") : ""}
    ${ovulation ? seg(ovulation, ovulation, "ringOvu") : ""}
    ${ticks}${marker}
    <text x="${CX}" y="${CY}" text-anchor="middle" class="ringText">${centre}</text>
  </svg>`;
}

/** The night that ended on this day, and the form to record it. */
function sleepHTML(sleepDays, key, todayKey, trend) {
  const hit = sleepDays.get(key);
  const line = hit && (hit.bed || hit.wake)
    ? (hit.minutes === null
        ? `<p class="sub" style="margin:6px 0 0">${esc(tr("sleepUnclear", { bed: hit.bed, wake: hit.wake }))}</p>`
        : `<p class="sub" style="margin:6px 0 0">${esc(tr("sleepLine", {
            dur: fmtSleep(hit.minutes), bed: hit.bed, wake: hit.wake }))}</p>`)
    : hit?.q ? "" : `<p class="sub" style="margin:6px 0 0">${esc(tr("noSleepThatDay"))}</p>`;

  /* Said with the number of nights behind it. "7 h 20" from three nights and
   * from fourteen are different claims, and most fortnights have gaps. */
  const trendLine = trend
    ? `<p class="sub" style="margin:2px 0 0">${esc(tr("sleepMean", {
        dur: fmtSleep(trend.mean), n: trend.nights }))}</p>`
    : "";

  return `<div class="daybox">
    <div style="font-weight:600">${esc(tr("sleep"))}</div>
    ${trendLine}
    <div class="slq"><div><b>${esc(say("slqAsk"))}</b><span>${hit?.q ? esc(qWord(hit.q)) : ""}</span></div>${qualityFacesHTML(hit?.q ?? null)}</div>
    ${line}
    <div class="row" style="margin-top:8px">
      <div>
        <label for="sleepBed">${esc(tr("toBed"))}</label>
        <input id="sleepBed" type="time" value="${esc(hit?.bed || "")}">
      </div>
      <div>
        <label for="sleepWake">${esc(tr("gotUp"))}</label>
        <input id="sleepWake" type="time" value="${esc(hit?.wake || "")}">
      </div>
    </div>
    <div class="row" style="margin-top:8px">
      <button type="button" class="ghost" id="sleepSave" style="margin:0;padding:9px">${
        esc(key === todayKey ? tr("saveToday") : tr("saveToDay", { date: shortDay(key) }))}</button>
      <button type="button" class="ghost" id="sleepImport" style="margin:0;padding:9px">${esc(tr("import"))}${importInfo()}</button>
    </div>
  </div>`;
}

/* The "i" beside every Import button.
 *
 * There is exactly one import format and no way to guess it from the button,
 * so people hand it their watch's own export and get a refusal that tells them
 * nothing. A hover says what the file has to be; the link goes to the page that
 * says it properly, including the formats that do NOT work, which is the half
 * the refusal never covers. It is a link and not a tooltip alone because a
 * tooltip cannot be read on a phone at all. */
export function importInfo() {
  return `<a class="infoDot" href="formats.html" target="_blank" rel="noopener"
     title="${esc(tr("importAcceptsTip"))}"
     aria-label="${esc(tr("importAcceptsTip"))}">i</a>`;
}

/** Steps, resting heart rate and blood pressure for the day, typed in (or, for
 *  the heart rate, counted with the guide in index.html's #hrDlg) -- see
 *  vitals.js for why a blank day is not carried forward from the last one. */
function vitalsHTML(vitalsDays, key, todayKey, trend) {
  const hit = vitalsDays.get(key);
  const line = hit
    ? `<p class="sub" style="margin:6px 0 0">${esc(vitalsInfo(hit))}</p>`
    : `<p class="sub" style="margin:6px 0 0">${esc(tr("noVitalsThatDay"))}</p>`;

  const trendLine = trend
    ? `<p class="sub" style="margin:2px 0 0">${esc(tr("vitalsMean", {
        n: trend.mean.toLocaleString(), days: trend.days }))}</p>`
    : "";

  return `<div class="daybox">
    <div style="font-weight:600">${esc(tr("vitals"))}</div>
    ${trendLine}${line}
    <div class="row" style="margin-top:8px">
      <div>
        <label for="vitalsSteps">${esc(tr("steps"))}</label>
        <input id="vitalsSteps" type="number" min="0" step="1" inputmode="numeric"
               value="${hit?.steps ?? ""}">
      </div>
      <div>
        <label for="vitalsHr">${esc(tr("restingHr"))}</label>
        <input id="vitalsHr" type="number" min="1" step="1" inputmode="numeric"
               value="${hit?.restingHr ?? ""}">
      </div>
    </div>
    <button type="button" class="ghost" id="hrMeasureBtn" style="margin:8px 0 0;padding:9px">${
      esc(tr("hrMeasure"))}</button>
    <div style="font-weight:600;font-size:13.5px;margin-top:10px">${esc(tr("bloodPressure"))}</div>
    <div class="row" style="margin-top:4px">
      <div>
        <label for="vitalsSys">${esc(tr("bpSys"))}</label>
        <input id="vitalsSys" type="number" min="60" max="260" step="1" inputmode="numeric"
               placeholder="120" value="${hit?.sys ?? ""}">
      </div>
      <div>
        <label for="vitalsDia">${esc(tr("bpDia"))}</label>
        <input id="vitalsDia" type="number" min="30" max="160" step="1" inputmode="numeric"
               placeholder="80" value="${hit?.dia ?? ""}">
      </div>
    </div>
    <div class="row" style="margin-top:8px">
      <button type="button" class="ghost" id="vitalsSave" style="margin:0;padding:9px">${
        esc(key === todayKey ? tr("saveToday") : tr("saveToDay", { date: shortDay(key) }))}</button>
      <button type="button" class="ghost" id="vitalsImport" style="margin:0;padding:9px">${esc(tr("import"))}${importInfo()}</button>
    </div>
  </div>`;
}

/** The day's reaction-time tests, as lines under the day's training: each
 *  test's game and median, and the usual time for the latest game on the
 *  same input. The games themselves are their own screen (#viewReaction). */
function reactionLinesHTML(entries, key, today) {
  const list = collectReaction(entries).get(key) || [];
  if (!list.length) return "";
  const inputOf = (i) => i ? tr("rtInput_" + i) : "";
  const rows = list.map((t) => {
    const time = new Date(t.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return `<p class="sub" style="margin:3px 0 0"><b>${esc(time)}</b> · ${esc(tr("rtGame_" + t.game))}
      · ${esc(tr("rtMedianMs", { ms: t.median }))} · ${esc(tr("rtBestMs", { ms: t.best }))}${
      t.game !== "simple" ? " · " + esc(tr("rtErrorsN", { n: t.errors || 0 })) : ""}${
      t.input ? " · " + esc(inputOf(t.input)) : ""}</p>`;
  }).join("");
  const last = list[list.length - 1];
  const trend = reactionTrend(entries, last.input, 30, today, last.game);
  const trendLine = trend && trend.tests > 1
    ? `<p class="sub" style="margin:3px 0 0">${esc(tr("rtUsualGame", { game: tr("rtGame_" + last.game),
        ms: trend.median, n: trend.tests, input: inputOf(last.input) }))}</p>` : "";
  return `<div style="font-weight:600;margin-top:12px">${esc(tr("rtTitle"))}</div>${rows}${trendLine}`;
}

/* ---- the cycle view ---------------------------------------------------- */

/**
 * A dot per day of the cycle, coloured by phase.
 *
 * Same rule as the ring it replaces: a day that was LOGGED is filled solid,
 * and a day that is merely expected is hollow. The colours say which phase the
 * arithmetic puts a day in; the fill says whether anyone actually recorded
 * anything. Confusing the two is how a calendar of estimates comes to be read
 * as a calendar of facts.
 */
export function cycleDotsHTML(model, cycleDays, todayKey, selected) {
  const { cycle, period, ovulation, fertile, pms, starts } = model;
  const today = dayOfCycle(starts, todayKey);
  const rDot = cycle > 34 ? 5.5 : 6.5;

  const phaseOf = (n) => {
    if (n <= period) return "dPeriod";
    if (ovulation && n === ovulation) return "dOvu";
    if (fertile && n >= fertile.from && n <= fertile.to) return "dFertile";
    if (pms && n >= pms.from && n <= pms.to) return "dPms";
    return "dPlain";
  };

  const dots = [];
  for (let n = 1; n <= cycle; n++) {
    const key = cycleDayKey(starts, n);
    const [x, y] = pt(n, cycle, R + 2);
    const cls = ["dot", phaseOf(n)];
    if (cycleDays.has(key)) cls.push("logged");
    if (n === today) cls.push("isToday");
    if (key === selected) cls.push("isSel");
    dots.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rDot}"
      class="${cls.join(" ")}" data-cday="${n}" data-key="${key}">
      <title>${esc(tr("cycleDotLabel", { n, date: shortDay(key) }))}</title></circle>`);
  }

  const centre = today
    ? `<tspan x="${CX}" dy="-6" class="ringBig">${today}</tspan>
       <tspan x="${CX}" dy="18" class="ringSmall">${esc(model.provisional
         ? tr("ofNAssumed", { n: cycle }) : tr("ofNDays", { n: cycle }))}</tspan>`
    : `<tspan x="${CX}" dy="4" class="ringSmall">${esc(tr("cycleNoToday"))}</tspan>`;

  // Phase names sit on the ring rather than in a key underneath, so a day and
  // its label are read together instead of by cross-reference.
  const label = (from, to, cls, text) => {
    const mid = (from + to) / 2;
    const [x, y] = pt(mid, cycle, R - 26);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="dotLabel ${cls}"
      text-anchor="middle">${esc(text)}</text>`;
  };

  return `<svg viewBox="0 0 200 200" class="dotRing" role="img"
    aria-label="${esc(tr("cycleRingLabel", { day: today ?? "—", n: cycle }))}">
    ${dots.join("")}
    ${label(1, period, "lPeriod", tr("phasePeriod"))}
    ${fertile ? label(fertile.from, fertile.to, "lFertile", tr("phaseFertile")) : ""}
    ${pms ? label(pms.from, pms.to, "lPms", tr("phasePms")) : ""}
    <text x="${CX}" y="${CY}" text-anchor="middle" class="ringText">${centre}</text>
  </svg>`;
}

/** The whole cycle screen: the wheel, the day being looked at, and its form. */
export function cycleViewHTML(model, cycleDays, todayKey, selected, symptoms, draft) {
  if (!model) {
    return `<p class="sub" style="margin:0 0 10px">${esc(tr("cycleNothingYet"))}</p>
      ${cycleFormHTML(todayKey, null, symptoms)}`;
  }
  const n = dayOfCycle(model.starts, selected);
  const hit = cycleDays.get(selected);
  const future = selected > todayKey;

  const stats = lengthStats(cycleLengths(model.starts));
  const pred = predictNext(model.starts, localeDay(todayKey));

  return `
    ${cycleDotsHTML(model, cycleDays, todayKey, selected)}
    <p class="note" style="margin:2px 0 10px;text-align:center">${esc(model.provisional
      ? tr("phaseNoteProvisional", { n: model.cycle })
      : tr("phaseNote", { luteal: LUTEAL_DAYS }))}</p>
    <div class="daybox">
      <div style="font-weight:600">${esc(localeDay(selected)
        .toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }))}${
        n ? ` · ${esc(tr("cycleDayN", { n }))}` : ""}</div>
      ${future
        ? `<p class="sub" style="margin:6px 0 0">${esc(tr("cycleFutureDay"))}</p>`
        : cycleFormHTML(selected, hit || null, symptoms, draft)}
    </div>
    ${stats ? `<p class="sub" style="margin:10px 0 0">${esc(tr("cycleHistory", {
        mean: stats.mean.toFixed(1), n: stats.n, min: stats.min, max: stats.max }))}</p>` : ""}
    ${pred ? `<p class="sub" style="margin:2px 0 0">${esc(tr("cycleDue", {
        date: shortDay(pred.due), spread: nDays(pred.spread), n: pred.stats.n }))}</p>` : ""}
    <p class="note" style="margin:6px 0 0">${esc(tr("cycleCaveat"))}</p>`;
}

/** The cycle form, for the Add dialog. */
export function cycleFormHTML(key, current, symptoms, draft = null) {
  const on = draft || { flow: current?.flow ?? null, symptoms: current?.symptoms ?? [] };
  const flows = FLOWS.map((f) =>
    `<button type="button" class="chip flowBtn${on.flow === f.v ? " on" : ""}"
       data-flow="${f.v}">${esc(tr(f.key))}</button>`).join("");
  const chips = symptoms.map((s) =>
    `<button type="button" class="chip symBtn${(on.symptoms || []).includes(s) ? " on" : ""}"
       data-sym="${esc(s)}">${esc(tr(s) || s)}</button>`).join("");
  return `
    <p class="sub" style="margin:0 0 8px">${esc(tr("cycleFormFor", { date: shortDay(key) }))}</p>
    <div class="chips">${flows}</div>
    <div class="chips" style="margin-top:8px">${chips}</div>
    <div class="row" style="margin-top:10px">
      <button type="button" class="ghost" id="cycleSave" style="margin:0;padding:9px">${
        esc(tr("saveToDay", { date: shortDay(key) }))}</button>
      ${current ? `<button type="button" class="ghost" id="cycleClear" style="margin:0;padding:9px">${
        esc(tr("clearDay"))}</button>` : ""}
    </div>
    <p class="note" style="margin:8px 0 0">${esc(tr("cycleCaveat"))}</p>`;
}

/** The meal form on its own, for the Add dialog. */
export function mealFormHTML(key, todayKey, draft = { items: [] }, names = []) {
  const rows = (draft.items || []).map((it, i) => {
    const k = itemKcal(it);
    const unit = it.unit || "g";
    // The amount on screen is whatever was typed (`qty`), in `unit`; `grams`
    // stays the canonical figure the calorie arithmetic runs on. Older items
    // saved before units existed have only `grams`, which IS the amount once
    // the unit defaults to "g" -- so this falls back to it.
    const amt = it.qty ?? it.grams;
    const decimalUnit = unit === "Kg" || unit === "L";
    return `<div class="itemRow">
      <input class="itemName" data-i="${i}" list="foodList" value="${esc(it.name || "")}"
             placeholder="${esc(tr("foodName"))}" autocomplete="off">
      <select class="itemUnit" data-i="${i}" aria-label="${esc(tr("unit"))}">
        ${UNITS.map((u) => `<option value="${u}"${u === unit ? " selected" : ""}>${u}</option>`).join("")}
      </select>
      <button type="button" class="stepBtn gramStep" data-i="${i}" data-dir="-1">−</button>
      <input class="itemGrams" data-i="${i}" type="number" inputmode="decimal" min="0"
             step="${decimalUnit ? "0.1" : "1"}"
             value="${amt ?? ""}" aria-label="${esc(tr("grams"))}">
      <button type="button" class="stepBtn gramStep" data-i="${i}" data-dir="1">+</button>
      <span class="itemKcal">${k === null ? "—" : k}</span>
      <button type="button" class="linky itemDel" data-i="${i}"
              aria-label="${esc(tr("delete"))}">×</button>
    </div>`;
  }).join("");

  const sum = mealKcal(draft.items);
  const totalLine = sum.kcal === null
    ? `<p class="sub" style="margin:6px 0 0">${esc(tr("noKcalYet"))}</p>`
    : `<p class="sub" style="margin:6px 0 0">${esc(sum.complete
        ? tr("mealTotal", { kcal: sum.kcal })
        : tr("mealTotalPartial", { kcal: sum.kcal, n: sum.counted, total: sum.items }))}</p>`;

  return `
    <datalist id="foodList">${names.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
    <div class="items">${rows}</div>
    <button type="button" class="ghost" id="itemAdd" style="margin-top:8px;padding:9px">${
      esc(tr("addItem"))}</button>
    ${totalLine}
    <p class="note" style="margin:4px 0 0">${esc(tr("foodsApproximate"))}</p>
    <div class="row" style="margin-top:10px">
      <button type="button" class="ghost" id="mealShotBtn" style="margin:0;padding:9px">${
        esc(tr("addPhoto"))}</button>
      <span class="sub" id="mealShotName"></span>
    </div>
    <div class="row" style="margin-top:8px">
      <button type="button" class="ghost" id="mealAddDay" style="margin:0;padding:9px">${
        esc(key === todayKey ? tr("addMealToday") : tr("addMealToDay", { date: shortDay(key) }))}</button>
      ${key === todayKey ? "" :
        `<button type="button" class="ghost" id="mealAddNow" style="margin:0;padding:9px">${esc(tr("logNow"))}</button>`}
    </div>`;
}

/** The diary form on its own, for the Add dialog. */
/** The selected day's diary, and the form to write one. */
/* Five faces, red to green, for the day's overall mood -- one tap, no entry
 * to open. Mouths from a deep frown to an open smile, so the scale reads
 * without the colours too. */
const FACE_COLOURS = ["#d0463b", "#e0873a", "#d8b43a", "#86b84f", "#3e9d5b"];
const FACE_MOUTHS = [
  "M8 18 Q12 13.5 16 18",          // 1 awful
  "M8.5 17 Q12 14.8 15.5 17",      // 2 bad
  "M8.5 16 L15.5 16",              // 3 ok
  "M8.5 15 Q12 17.6 15.5 15",      // 4 good
  "M7.5 14 Q12 20 16.5 14 Z",      // 5 great (open)
];
const moodFacesHTML = (current) => facesHTML(current, "mood", tr("moodToday"), (m) => tr(m.key));
const qWord = (q) => say("slq" + Math.max(1, Math.min(5, Math.round(q))));
const qualityFacesHTML = (current) => facesHTML(current, "sleepq", say("slqAsk"), (m) => qWord(m.v));
function facesHTML(current, attr, label, word) {
  return `<div class="faces" role="radiogroup" aria-label="${esc(label)}">${MOODS.map((m, i) => {
    const on = current === m.v;
    const c = FACE_COLOURS[i];
    return `<button type="button" class="faceBtn${on ? " on" : ""}" data-${attr}="${m.v}" role="radio"
        aria-checked="${on}" aria-label="${esc(word(m))}" title="${esc(word(m))}" style="--fc:${c}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle class="fc" cx="12" cy="12" r="10.2"/>
        <circle class="eye" cx="8.8" cy="9.6" r="1.3"/><circle class="eye" cx="15.2" cy="9.6" r="1.3"/>
        <path class="mouth${i === 4 ? " open" : ""}" d="${FACE_MOUTHS[i]}"/></svg></button>`;
  }).join("")}</div>`;
}

function diaryHTML(day, key, todayKey, trend) {
  const rows = (day?.entries || []).map((e) => {
    const t = new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const m = MOODS.find((x) => x.v === e.mood);
    const chips = tagLevels(e).map(({ tag, n }) =>
      `<span class="chip on">${esc(tr(tag) || tag)}${n > 1 ? " " + n : ""}</span>`).join("");
    return `<div class="entry">
      <div class="erow"><b>${esc(t)}</b>
        <span class="mood m${e.mood || 0}">${m ? esc(tr(m.key)) : "·"}</span>
        <span style="flex:1"></span>
        <button type="button" class="linky diaryDel" data-at="${esc(e.at)}"
          aria-label="${esc(tr("delete"))}">×</button></div>
      ${chips ? `<div class="chips">${chips}</div>` : ""}
      ${e.note ? `<p class="sub" style="margin:4px 0 0;white-space:pre-wrap">${esc(e.note)}</p>` : ""}
    </div>`;
  }).join("");

  /* Said only when there is something to say it from. "3.8 over 12 days" is a
   * claim about twelve days; a bare 3.8 would be read as a claim about the
   * month, and most months have blanks in them. */
  const trendLine = trend
    ? `<p class="sub" style="margin:2px 0 0">${esc(tr("moodOverDays", {
        mean: trend.mean.toFixed(1), n: trend.days }))}</p>`
    : "";

  return `<div class="daybox">
    <div style="font-weight:600">${esc(tr("diary"))}</div>
    ${trendLine}
    <p class="sub" style="margin:6px 0 0">${esc(tr(key === todayKey ? "moodToday" : "moodThatDay"))}</p>
    ${moodFacesHTML(day?.quick ?? null)}
    ${rows || `<p class="sub" style="margin:6px 0 0">${esc(tr("noDiaryThatDay"))}</p>`}
    <button type="button" class="ghost" id="addDiaryBtn" style="margin-top:8px">${esc(tr("addEntry"))}</button>
  </div>`;
}

/* No mood picker here any more (Bas, 2026-09-10): the day's mood is the row of
 * faces on the Diary card itself, one tap and no entry. An entry is tags and a
 * note. Older entries that carry a mood still count toward the day's mood. */
export function diaryFormHTML(key, todayKey, tags, draft = { tags: [], levels: {} }) {

  // Unchosen tags stay chips. Chosen ones get a stepper, on their own row
  // where the − and + are big enough to hit and the number is readable --
  // both crammed into a chip is a 24px target on a phone.
  const chosen = draft.tags || [];
  const chips = tags.filter((t) => !chosen.includes(t)).map((t) =>
    `<button type="button" class="chip tagBtn" data-tag="${esc(t)}">${esc(tr(t) || t)}</button>`).join("");
  const steppers = chosen.map((t) => {
    const n = Number.isFinite(draft.levels?.[t]) ? draft.levels[t] : 1;
    return `<div class="stepRow">
      <span class="stepName">${esc(tr(t) || t)}</span>
      <button type="button" class="stepBtn" data-step-tag="${esc(t)}" data-d="-1"
        aria-label="−">−</button>
      <span class="stepN">${n}</span>
      <button type="button" class="stepBtn" data-step-tag="${esc(t)}" data-d="1"
        aria-label="+" ${n >= LEVEL_MAX ? "disabled" : ""}>+</button>
    </div>`;
  }).join("");

  return `
    ${steppers ? `<div class="steps">${steppers}</div>` : ""}
    <div class="chips" style="margin-top:8px">${chips}
      <button type="button" class="chip addTag" id="tagAdd">+</button></div>
    <p class="note" style="margin:6px 0 0">${esc(tr("levelHint", { max: LEVEL_MAX }))}</p>
    <label for="diaryNote" style="margin-top:8px">${esc(tr("note"))}</label>
    <textarea id="diaryNote" rows="2" placeholder="${esc(tr("notePlaceholder"))}"></textarea>
    <div class="row" style="margin-top:8px">
      <button type="button" class="ghost" id="diaryAddDay" style="margin:0;padding:9px">${
        esc(key === todayKey ? tr("saveToday") : tr("saveToDay", { date: shortDay(key) }))}</button>
      ${key === todayKey ? "" :
        `<button type="button" class="ghost" id="diaryAddNow" style="margin:0;padding:9px">${esc(tr("logNow"))}</button>`}
    </div>`;
}

/** The weight form, for the Add dialog. */
/* ---- weight: the day's figure, a stepper, and the timeline --------------- */

/** A number field with - and + either side, 0.1 kg a tap (held: repeats).
 *  The buttons exist so a weight can be nudged from the last one without the
 *  phone's keyboard coming up at all. Wired by wireSteppers() in index.html.
 *  Called with id="weightKg" (the pre-session dialog) and id="weightDayKg"
 *  (the day view) -- named here so test_dom_ids can see them created. */
export function weightStepperHTML(id, kg) {
  return `<div class="stepper" data-step="0.1" data-min="20" data-max="500">
      <button type="button" class="ghost stepBtn" data-dir="-1" aria-label="${esc(tr("minusTenth"))}">−</button>
      <input id="${esc(id)}" type="number" step="0.1" min="20" max="500" inputmode="decimal"
             value="${kg != null ? (+kg).toFixed(1) : ""}" aria-label="${esc(tr("weightKg"))}">
      <button type="button" class="ghost stepBtn" data-dir="1" aria-label="${esc(tr("plusTenth"))}">+</button>
    </div>`;
}

/** Where a default weight came from, in words: this day, or n days either
 *  side of it. */
export function weightSourceText(near) {
  if (!near) return tr("noWeightYet");
  const kg = near.kg.toFixed(1);
  if (near.offset === 0) return tr("weightOnThisDay", { kg });
  return tr(near.offset < 0 ? "weightFromEarlier" : "weightFromLater",
            { kg, date: shortDay(near.day), n: nDays(Math.abs(near.offset)) });
}


/**
 * The timeline, as an inline SVG: a step line (a weight holds until the next
 * one -- see weight.js) with a dot on every actual weigh-in. Colours are
 * the page's own variables, so it follows the light and dark themes.
 */
/** `as`: another measure drawn the same way, { unit, none, label, colour }. */
export function weightChartSVG(win, as = {}) {
  const unit = as.unit || "kg", ink = as.colour || "var(--accent)";
  const W = 320, H = 130, L = 34, R = 8, T = 10, B = 22;
  const curve = smoothWeights(win), span = win.days - 1 || 1, N = Math.max(2, win.days - 1) * (win.days > 60 ? 1 : 8), xs = Array.from({ length: N + 1 }, (_, i) => (i * span) / N);
  const vals = [...win.points.map((p) => p.kg), ...[0, span].map(curve.value).filter((v) => v != null)];
  if (!vals.length) {
    return `<p class="sub" style="margin:8px 0 0">${esc(as.none || tr("noWeightInRange"))}</p>`;
  }
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1) { const m = (hi + lo) / 2; lo = m - 0.5; hi = m + 0.5; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const xAt = (i) => L + (W - L - R) * (i / span), x = (day) => xAt(daysFrom(win.start, day));
  const y = (kg) => T + (H - T - B) * (1 - (kg - lo) / (hi - lo));
  const xEnd = W - R;
  // The curve as far as the last measurement; after it the value only stands, which is drawn dashed.
  const until = Math.max(0, Math.min(span, curve.last)), seg = [...xs.filter((v) => v < until && curve.value(v) != null), until].filter((v) => curve.value(v) != null);
  const d = curve.last > 0 ? seg.map((v, i) => `${i ? "L" : "M"}${xAt(v).toFixed(1)},${y(curve.value(v)).toFixed(1)}`).join("") : "";
  const stay = until < span ? `<path d="M${xAt(until).toFixed(1)},${y(curve.value(until)).toFixed(1)}H${xEnd}" fill="none" stroke="${ink}" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round" opacity=".7"/>` : "";
  const dots = win.points.map((p) =>
    `<circle cx="${x(p.day).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="${win.days > 60 ? 2 : 3}"
       fill="${ink}"><title>${esc(shortDay(p.day))} · ${p.kg.toFixed(1)} ${unit}</title></circle>`).join("");
  // What a tap tells (index.html wireCurve): for every day the value and whether it was measured, lies between, or still stands.
  const days = Array.from({ length: win.days }, (_, i) => { const k = curve.kind(i); return k ? [+curve.value(i).toFixed(1), k[0], +y(curve.value(i)).toFixed(1)] : 0; }), lastI = days.findLastIndex((v) => v && v[1] === "s"), from = lastI >= 0 ? lastI : days.length - 1;
  const fmt = (v) => v.toFixed(1);
  const lbl = (day) => esc(win.days > 60
    ? localeDay(day).toLocaleDateString([], { month: "short", year: "numeric" })
    : shortDay(day));
  return `<div class="wcBox" tabindex="0" role="slider" aria-label="${esc(as.label || tr("weightTimeline"))}" aria-valuemin="0" aria-valuemax="${win.days - 1}" aria-valuenow="${from}" data-start="${win.start}" data-unit="${unit}" data-days="${esc(JSON.stringify(days))}" data-at="${from}"><p class="wcRead" aria-live="polite"></p><svg class="wchart" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="${esc(as.label || tr("weightTimeline"))}" style="width:100%;height:auto;display:block;margin-top:8px">
    <line x1="${L}" y1="${T}" x2="${xEnd}" y2="${T}" stroke="var(--line)"/>
    <line x1="${L}" y1="${H - B}" x2="${xEnd}" y2="${H - B}" stroke="var(--line)"/>
    <text x="${L - 4}" y="${T + 4}" text-anchor="end" font-size="10" fill="var(--muted)">${fmt(hi)}</text>
    <text x="${L - 4}" y="${H - B + 3}" text-anchor="end" font-size="10" fill="var(--muted)">${fmt(lo)}</text>
    <text x="${L}" y="${H - 6}" font-size="10" fill="var(--muted)">${lbl(win.start)}</text>
    <text x="${xEnd}" y="${H - 6}" text-anchor="end" font-size="10" fill="var(--muted)">${lbl(win.end)}</text>
    <path class="wcCur" d="" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 3"/>
    <path d="${d}" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>${stay}
    ${dots}<circle class="wcDot" r="5.5" cx="-20" cy="0" fill="var(--hc, var(--card))" stroke="${ink}" stroke-width="2.5"/>
  </svg></div>`;
}

const daysFrom = (a, b) => {
  const t = (k) => { const [yy, mm, dd] = k.split("-").map(Number); return Date.UTC(yy, mm - 1, dd, 12); };
  return Math.round((t(b) - t(a)) / 86400000);
};

/** The weight section of the day view: what was logged that day (or what is
 *  standing from before) and a stepper to log it. The timeline is one of the
 *  charts in the trends box just above it (summaryHTML). */
function weightDayHTML(wts, key, todayKey) {
  const near = weightNear(wts, key);
  const on = near && near.offset === 0;
  const line = on ? tr("weightOnThisDay", { kg: near.kg.toFixed(1) })
    : near ? `${tr("noWeightThatDay")} · ${weightSourceText(near)}`
    : tr("noWeightYet");
  /* One compact line under the health rating: "Weight [- 83.4 +] Save". */
  return `<div id="weightBox" title="${esc(line)}">
    <div class="row" style="align-items:center;gap:8px;margin:0;flex-wrap:wrap">
      <span style="font-weight:600;flex:0 0 auto">${esc(tr("weightTitle"))}</span>
      ${weightStepperHTML("weightDayKg", near ? near.kg : null)}
      <button type="button" class="ghost" id="weightDaySave" style="margin:0;padding:7px 10px;font-size:13px;flex:0 0 auto;width:auto">${
        esc(key === todayKey ? tr("saveToday") : tr("saveToDay", { date: shortDay(key) }))}</button>
    </div>
  </div>`;
}

/** The quick actions right of the monthly summary: New training session as the
 *  one bold tile, Import / Plan / Physical assessment as three icon tiles. A
 *  future day gets none (it can only be planned, from its own box), and Plan is
 *  offered for today only -- the same rules the buttons had in the day box. */
const ROUTE = '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>';
function quickActsHTML(key, todayKey, level) {
  if (key > todayKey) return "";
  const ic = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const tile = (id, d, label) => `<button type="button" class="qaTile" ${id}>${ic(d)}<span>${esc(label)}</span></button>`;
  if (level === "casual") {
    return `<div class="quickActs"><button type="button" class="qaMain" id="newTrainingBtn">${esc(tr("newTrainingSession"))}</button>
      <div class="qaRow">${tile('id="trackBtn"', ROUTE, say("tRoute"))}${key === todayKey ? tile('id="planAddBtn"', '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>', tr("planAdd")) : ""}${tile('id="trainImport"', '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', say("tImport"))}</div></div>`;
  }
  return `<div class="quickActs">
    <button type="button" class="qaMain" id="newTrainingBtn">${esc(tr("newTrainingSession"))}</button>
    <div class="qaRow">
      ${tile('id="trainImport"', '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', tr("import"))}
      ${key === todayKey ? tile('id="planAddBtn"', '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>', tr("planAdd")) : ""}
      ${tile('id="assessBtn"', '<path d="M9 4h6v3H9zM7 6H5v14h14V6h-2M8 14l2.5 2.5L16 11"/>', tr("assess"))}
      ${tile('id="trackBtn"', ROUTE, say("tRoute"))}
    </div>
  </div>`;
}

/* ---- the home page (build 407) --------------------------------------------
 * A bar with the day, four sections, and in each one ring and a few cards (Bas, 2026-12-31). Little text on the page:
 * a <p class="note"> becomes the balloon of the (i) on its card's heading (infotips.js). */
export const HOME_TABS = ["overview", "training", "nutrition", "sleep"];
const TRAIN_FULL = 7, SLEEP_FULL = 480;             // days a week, minutes a night: where the band is full
const svgIc = (d) => `<svg class="hIc" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const HI = {
  cal: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  train: '<path d="M4 9v6M7 6.5v11M17 6.5v11M20 9v6M7 12h10"/>', food: '<path d="M7 3v7a2.5 2.5 0 0 0 5 0V3M9.5 3v18M17 21V3c-2 1.5-3 4-3 7.5h3"/>',
  sleep: '<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/>', goal: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6"/>',
  scale: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 10a5.5 5.5 0 0 1 8 0l-2 2h-4z"/>',
  spider: '<path d="M12 3l8.5 6.200-3.200 10H6.700L3.500 9.200z"/><path d="M12 7.500l4 3-2 5.500H9.500l-2-4.500z"/>',
  body: '<circle cx="12" cy="5" r="2.3"/><path d="M6.5 9.500h11M9 9.500l.6 6-1 5M15 9.500l-.6 6 1 5M9.600 15.500h4.800"/>',
  water: '<path d="M12 3.5c3.5 4.200 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2-5.800 5.5-10z"/>',
};
/** The day in the bar: Today, Yesterday, or its date. */
function dayName(key, todayKey) {
  const off = Math.round((localeDay(key) - localeDay(todayKey)) / 864e5);
  return off === 0 ? say("today") : off === -1 ? say("yday") : localeDay(key).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}
function homeBarHTML(sel, todayKey, tab) {
  const ch = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  return `<div class="hTop"><div class="hBar"><span></span>
      <div class="hDay"><button type="button" id="dayPrev" aria-label="${esc(say("prevDay"))}">${ch("M14.5 5l-7 7 7 7")}</button>
        <button type="button" id="dayPick" aria-haspopup="dialog" aria-label="${esc(say("pickDay") + ": " + localeDay(sel).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }))}"><span>${esc(dayName(sel, todayKey))}</span>${svgIc(HI.cal)}</button>
        <button type="button" id="dayNext" aria-label="${esc(say("nextDay"))}">${ch("M9.5 5l7 7-7 7")}</button></div>
      <button type="button" id="menuBtn" aria-label="${esc(say("profileH"))}"></button></div>
    <div class="hTabs" role="tablist">${HOME_TABS.map((t) => `<button type="button" role="tab" data-tab="${t}" aria-selected="${t === tab}">${esc(say("tab_" + t))}</button>`).join("")}</div></div>`;
}
const faceSVG = (v) => { const i = Math.max(0, Math.min(4, Math.round(v) - 1));
  return `<svg class="cFace" viewBox="0 0 24 24" style="--fc:${FACE_COLOURS[i]}" aria-hidden="true"><circle class="fc" cx="12" cy="12" r="10.2"/><circle class="eye" cx="8.8" cy="9.6" r="1.3"/><circle class="eye" cx="15.2" cy="9.6" r="1.3"/><path class="mouth${i === 4 ? " open" : ""}" d="${FACE_MOUTHS[i]}"/></svg>`; };
/** What the calendar can show one at a time. Each: id, label, of(day) -> {v, icon, text} or null, and mean(v) as text
 *  for the month's average (none for training and mood words). */
export function homeTracks(sessions, meals, diary, weights, cycle, sleep, vitals, cardio, water, coffee, view) {
  const days = collectDays(sessions, cardio), md = collectMeals(meals), dd = collectDiary(diary), wt = collectWeights(weights), sl = collectSleep(sleep),
        vt = collectVitals(vitals), wa = collectWater(water), co = collectCoffee(coffee), own = collectMetrics(view.metricLog), on = (id) => shows(view.level || null, id);
  const ic = (cls, k) => `<i class="${cls}">${svgIc(HI[k])}</i>`, mi = (icon, colour) => iconSVG({ icon, colour }), whole = (v) => Math.round(v).toLocaleString();
  const k = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v < 9950 ? 1 : 0)}k` : v.toLocaleString([], { maximumFractionDigits: v < 100 ? 1 : 0 })), hm = (v) => `${Math.floor(v / 60)}:${String(Math.round(v) % 60).padStart(2, "0")}`;
  const T = (id, label, get, icon, text, mean) => ({ id, label, mean, of: (key) => { const v = get(key); return v ? { v, icon: icon(v), text: text(v) } : null; } });
  return [
    { id: "train", label: tr("modeTraining"), of: (key) => { const d = days.get(key), min = Math.round((d?.cardioSeconds || 0) / 60);
      return d && (d.sets.length || min) ? { v: 1, icon: ic("t", "train"), text: d.sets.length ? nSets(d.sets.length) : `${min} min` } : null; } },
    on("mood") && T("mood", say("mood"), (x) => dd.get(x)?.mood, faceSVG, () => "", null),
    T("sleep", tr("sleep"), (x) => sl.get(x)?.minutes, () => ic("s", "sleep"), hm, (v) => fmtSleep(Math.round(v))),
    T("sleepq", say("slq"), (x) => sl.get(x)?.q, faceSVG, () => "", (v) => `${qWord(v)} (${v.toFixed(1)}/5)`),
    T("weight", tr("weightTitle"), (x) => { const w = weightNear(wt, x); return w && w.offset === 0 ? w.kg : null; }, () => ic("g", "scale"), (v) => v.toFixed(1), (v) => `${v.toFixed(1)} kg`),
    T("water", tr("water"), (x) => wa.get(x)?.n, () => glassSVG(true), (v) => fmtVolume(v, "water"), (v) => fmtVolume(v, "water")),
    on("coffee") && T("coffee", tr("coffee"), (x) => co.get(x)?.n, () => cupSVG(true), (v) => fmtVolume(v, "coffee"), (v) => fmtVolume(Math.round(v * 10) / 10, "coffee")),
    on("meals") && T("meals", tr("meals"), (x) => (md.get(x)?.counted ? md.get(x).kcal : null), () => ic("n", "food"), whole, (v) => `${whole(v)} kcal`),
    on("vitals") && T("steps", tr("steps"), (x) => vt.get(x)?.steps, () => mi("shoe", "#1fae6b"), k, whole),
    on("vitals") && T("hr", tr("restingHr"), (x) => vt.get(x)?.restingHr, () => mi("heart", "#e9584c"), whole, whole),
    ...(view.metrics || []).map((m) => T("m-" + m.id, m.name, (x) => own.get(m.id)?.get(x), () => iconSVG(m), (v) => k(v), (v) => fmtMetric(m, Math.round(v * 10) / 10))),
  ].filter(Boolean);
}
/** The month over the page. A day closes it (index.html). `tracks` and `pick`: the list on top, and what it is set to;
 *  with one picked, a day carries that thing's icon and amount, and nothing when it was not logged. */
export function homeCalendarHTML(logs, year, month, sel, plans, today = new Date(), tracks = [], pick = "all") {
  const one = tracks.find((x) => x.id === pick), foot = (mid) => `<div class="calFoot"><button type="button" class="pfText" id="calToday">${esc(say("today"))}</button><span>${esc(mid)}</span><button type="button" class="pfText" id="calClose">${esc(tr("close"))}</button></div>`;
  const list = tracks.length ? `<select id="calPick" aria-label="${esc(say("calShow"))}"><option value="all">${esc(say("calAll"))}</option>${tracks.map((x) => `<option value="${esc(x.id)}"${x === one ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select>` : "";
  const html = list + calendarHTML(one ? new Map() : logs, year, month, sel, dayKey(today), "all", one && one.id !== "train" ? new Set() : plannedDays(plans || []), true);
  if (!one) return html + foot("");
  const vals = [];
  const out = html.replace('<div class="cal">', '<div class="cal calOne">').replace(/<button type="button" class="day([^"]*)" data-day="([^"]+)"[^>]*>[\s\S]*?<\/button>/g, (_, cls, key) => {
    const x = one.of(key), out = / out\b/.test(cls); if (x && !out) vals.push(x.v);
    const name = localeDay(key).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }) + ", " + one.label + ": " + (x ? (one.id === "mood" ? tr(MOODS.find((m) => m.v === Math.round(x.v))?.key) : one.id === "sleepq" ? qWord(x.v) : x.text) : say("none"));
    return `<button type="button" class="day${cls}" data-day="${key}" aria-label="${esc(name)}"><span>${+key.slice(8)}</span>${x ? `<em>${x.icon}</em>${x.text ? `<small>${esc(x.text)}</small>` : ""}` : ""}</button>`;
  });
  return out + foot(!vals.length ? say("none") : nDays(vals.length) + (one.mean ? " \u00b7 \u2300 " + one.mean(vals.reduce((p, q) => p + q, 0) / vals.length) : ""));
}
/** A closed ring with a number in it: value 0 to 1, null for not known. */
function bigRing(v, text, sub, colour, label) {
  const C = 2 * Math.PI * 62, x = v == null ? 0 : Math.max(0, Math.min(1, v));
  return `<div class="hRing" style="--rc:${colour}"><svg viewBox="0 0 150 150" role="img" aria-label="${esc(label)}">
      <circle class="tr" cx="75" cy="75" r="62"/>${x > 0 ? `<circle class="va" cx="75" cy="75" r="62" stroke-dasharray="${(C * x).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 75 75)"/>` : ""}</svg>
    <div class="hNum"><b>${esc(text)}</b><span>${esc(sub)}</span></div></div>`;
}
/** Protein, carbs and fat eaten on a day against the day's targets: what the wheel and the Nutrition tab show. */
function macroParts(meal, target, own) {
  const x = dayMacros(meal?.meals, own);
  return { unknown: Math.round(x.unknown), g: x.g, part: x.part, parts: [["p", "macroProtein", x.g[0], target?.protein_g], ["c", "macroCarb", x.g[1], target?.carb_g], ["f", "macroFat", x.g[2], target?.fat_g]]
    .map(([id, key, g, aim]) => ({ id, label: tr(key), g: Math.round(g), aim: aim > 0 ? aim : null })) };
}
/** A number in the middle with its own ring, and around it three parts, a third of the circle each, that fill up; under it
 *  what the parts say. parts: { id (colour class), label, text, unit, v (0 to 1, null for not known), tab }; a part with a
 *  tab is a button; `at` is its third of the circle (0 top right, 1 bottom, 2 top left), else their order. `mid`: { v, text, sub, colour, go }. */
function wheelHTML(mid, parts, notes, corner = "") {
  const CX = 120, CY = 120, R = 80, C = 2 * Math.PI * R, at = (deg, r) => { const t = deg * Math.PI / 180; return `${(CX + r * Math.sin(t)).toFixed(1)} ${(CY - r * Math.cos(t)).toFixed(1)}`; };   // degrees from the top, clockwise
  const arc = (i, v, cls) => {
    const r = 109, from = 120 * i + 6, seg = (x) => `M${at(from, r)}A${r} ${r} 0 0 1 ${at(from + 108 * x, r)}`;
    return `<path class="tr ${cls}" d="${seg(1)}"/>${v > 0 ? `<path class="va ${cls}" d="${seg(Math.max(0.02, Math.min(1, v)))}"/>` : ""}`;
  };
  const num = `<b>${esc(mid.text)}</b><span>${esc(mid.sub)}</span>`, x = mid.v == null ? 0 : Math.max(0, Math.min(1, mid.v));
  const cell = (p) => `<span><i></i>${esc(p.label)}</span><b>${esc(p.text)}<small>${esc(p.unit)}</small></b>`;
  return `<div class="hWheel" style="--rc:${mid.colour}"><div class="hInfo"><span data-ihead></span></div>
    <svg viewBox="0 0 240 240" aria-hidden="true">${parts.map((p, i) => arc(p.at ?? i, p.v, "m" + p.id)).join("")}
      <circle class="tr" cx="${CX}" cy="${CY}" r="${R}"/>${x > 0 ? `<circle class="va" cx="${CX}" cy="${CY}" r="${R}" stroke-dasharray="${(C * x).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 ${CX} ${CY})"/>` : ""}</svg>
    ${mid.go ? `<button type="button" class="rH" data-go="${mid.go}">${num}</button>` : `<div class="rH">${num}</div>`}
    ${notes.map((n) => `<p class="note">${esc(n)}</p>`).join("")}${corner}</div>
    <div class="hMac">${parts.map((p) => (p.tab ? `<button type="button" class="m${p.id}" data-tab="${p.tab}">${cell(p)}</button>` : `<div class="m${p.id}">${cell(p)}</div>`)).join("")}</div>`;
}
/** The day's goals as a line that opens: how many are done, and inside the tick list (dailygoals.js). */
function dailyHTML(list, ticks, day, aims, future, open) {
  const n = (v, d = 0) => v.toLocaleString([], { maximumFractionDigits: d }), text = { train: () => say("dgTrain"), kcal: () => `${n(aims.kcal)} kcal`, protein: () => `${tr("macroProtein")} ${n(aims.protein)} g`, water: () => `${tr("water")} ${n(aims.litres, 1)} L`, sleep: () => `${tr("sleep")} ${SLEEP_MIN / 60} h` };
  const state = dailyState(list, ticks, day, aims);
  return line("daily", say("dgH"), list.length ? `${state.filter((g) => g.done).length} / ${list.length}` : "", `<div class="hGoals">${list.length ? `<ul>${state.map((g) => `<li><label><input type="checkbox" data-daily="${esc(g.id)}"${g.log ? ' data-log="1"' : ""}${g.miss ? ` data-miss="1" aria-description="${esc(say("dgMiss"))}"` : ""}${g.done ? " checked" : ""}${future ? " disabled" : ""}><span>${esc(g.text || text[g.id]())}</span></label></li>`).join("")}</ul>` : `<p>${esc(say("dgNone"))}</p>`}
    <button type="button" class="pfText" data-go="daily">${esc(say("dgEdit"))}</button></div>`, open);
}
/** An average adult's day, shown until there is a weight, a height and an age to work out one's own: the EU reference
 *  intakes (Regulation 1169/2011, Annex XIII). */
const GENERAL_DAY = { kcal: 2000, protein_g: 50, carb_g: 260, fat_g: 70 };
/** What the day holds against what the person needs, as boxes: a tap on one opens its scale (index.html wires it).
 *  lo, hi: where the good part of the scale starts and ends; either may be missing. Calories, protein, carbs and fat
 *  come from macroTargets; fibre 25 g (EFSA), saturated fat under 10 % of energy and salt under 5 g (WHO), sugars 90 g
 *  at 2000 kcal (EU reference intake, all sugars), water 2.0 L for women and 2.5 L for men with a fifth from food (EFSA). */
export function nutrientNeeds(m, sex) {
  const k = m?.kcal || null, by = (v, lo, hi) => (v > 0 ? { aim: v, lo: v * lo, hi: v * hi } : {});
  return { kcal: by(k, 0.9, 1.1), protein: by(m?.protein_g, 0.9, 1.5), carbs: by(m?.carb_g, 0.8, 1.2), fat: by(m?.fat_g, 0.8, 1.2), fibre: { aim: 25, lo: 25 },
    sugar: k ? { aim: 90 * k / 2000, hi: 90 * k / 2000, max: true } : {}, sat: k ? { aim: k * 0.1 / 9, hi: k * 0.1 / 9, max: true } : {}, salt: { aim: 5, hi: 5, max: true },
    water: { aim: sex === "F" ? 1.6 : 2, lo: sex === "F" ? 1.6 : 2 } };
}
function nutrientsHTML(eaten, mac, needs, litres, isToday, openId, general) {
  const nf = (v, unit) => v.toLocaleString([], { maximumFractionDigits: unit === "L" || (unit === "g" && v < 10) ? 1 : 0 });
  const L = [["kcal", say("nuKcal"), eaten ?? 0, "kcal", false], ["protein", tr("macroProtein"), mac.g[0], "g", mac.part[0]], ["carbs", tr("macroCarb"), mac.g[1], "g", mac.part[1]], ["fat", tr("macroFat"), mac.g[2], "g", mac.part[2]],
    ["fibre", say("nuFibre"), mac.g[3], "g", mac.part[3]], ["sugar", say("nuSugar"), mac.g[4], "g", mac.part[4]], ["sat", say("nuSat"), mac.g[5], "g", mac.part[5]], ["salt", say("nuSalt"), mac.g[6], "g", mac.part[6]], ["water", tr("water"), litres, "L", false]]
    .map(([id, label, v, unit, part]) => { const n = needs[id]; return { id, label, v, unit, part, ...n, zone: n.aim == null ? "" : n.lo != null && v < n.lo ? "low" : n.hi != null && v > n.hi ? "high" : "ok" }; });
  const box = (x) => `<button type="button" class="nuBox z${x.zone}" data-nut="${x.id}" aria-expanded="${x.id === openId}" aria-controls="nu-${x.id}"><b>${x.part && x.v > 0 ? "\u2265 " : ""}${nf(x.v, x.unit)}<small> ${x.unit}</small></b><span>${esc(x.label)}</span><em>${x.aim == null ? "" : esc(say(x.max ? "nuMax" : "nuOf", { n: `${nf(x.aim, x.unit)} ${x.unit}` }))}</em></button>`;
  const scale = (x) => {
    if (x.aim == null) return `<p>${esc(tr("energyNeeds"))}</p>`;
    const top = Math.max(x.max ? x.hi * 2 : (x.hi ?? x.lo) * 1.45, x.v * 1.08), pc = (v) => Math.max(0, Math.min(100, 100 * v / top)), cuts = [x.lo, x.hi].filter((v) => v != null);
    const zones = [x.lo != null && ["low", 0, x.lo, "nuLow"], ["ok", x.lo ?? 0, x.hi ?? top, x.max ? "nuIn" : "nuGood"], x.hi != null && ["high", x.hi, top, x.max ? "nuOver" : "nuHigh"]].filter(Boolean);
    const gap = x.zone === "low" ? x.lo - x.v : x.zone === "high" ? x.v - x.hi : 0, amount = (v) => `${nf(v, x.unit)} ${x.unit}`;
    return `<div class="nuScale" role="img" aria-label="${esc(`${x.label}: ${amount(x.v)}, ${say(zones.find((z) => z[0] === x.zone)[3])}`)}"><div class="nuCuts">${cuts.map((v) => `<span style="left:${pc(v).toFixed(1)}%">${esc(x.id === "kcal" ? nf(v, "kcal") : amount(v))}</span>`).join("")}</div>
      <div class="nuBar">${zones.map(([z, a, b]) => `<i class="z${z}" style="width:${(pc(b) - pc(a)).toFixed(2)}%"></i>`).join("")}<u class="z${x.zone}" style="left:${pc(x.v).toFixed(1)}%"></u></div>
      <div class="nuNames">${zones.map(([z, a, b, k]) => `<span style="left:${((pc(a) + pc(b)) / 2).toFixed(1)}%">${esc(say(k))}</span>`).join("")}</div></div>
      <p><b>${esc(x.zone === "low" ? say(isToday ? "nuToGo" : "nuUnder", { n: amount(gap) }) : x.zone === "high" ? say("nuAbove", { n: amount(gap) }) : say(x.max ? "nuFine" : "nuThere"))}</b> ${esc(say(general && ["kcal", "protein", "carbs", "fat"].includes(x.id) ? "genDay" : "nuW_" + x.id))}${x.part ? ` ${esc(say("nuPart"))}` : ""}</p>`;
  };
  let out = "";
  for (let i = 0; i < L.length; i += 3) out += `<div class="nuRow">${L.slice(i, i + 3).map(box).join("")}</div>${L.slice(i, i + 3).map((x) => `<div class="nuOpen" id="nu-${x.id}"${x.id === openId ? "" : " hidden"}>${scale(x)}</div>`).join("")}`;
  return `<div class="nuGrid">${out}</div><p class="note">${esc(say("iNut"))}</p>`;
}
/** How close the weight is to the goal: `left` in kg (0 when reached) and `v`, 0 to 1. The band is empty 5 kg away, or at
 *  the starting weight when that was further, so 0.4 kg to go is nearly full and a long way down still moves. Keeping
 *  the weight counts as reached within 1 kg. Null without a target or a weight. */
export function goalProgress(g, kg) {
  if (!g?.set || kg == null) return null;
  const aim = g.kind === "lose" || g.kind === "gain", ref = g.to ?? (aim ? null : g.start);
  if (ref == null) return null;
  const off = g.kind === "lose" ? kg - ref : g.kind === "gain" ? ref - kg : Math.abs(kg - ref);
  if (off < (aim ? 0.05 : 1.001)) return { v: 1, left: 0 };
  const room = Math.max(5, aim && g.start != null ? Math.abs(g.start - ref) : 0);
  return { v: Math.max(0, 1 - off / room), left: off };
}
/** Days with training in the seven days up to `key`. */
export function trainedDays(days, key) {
  return windowDays(days, 7, localeDay(key)).filter((d) => d.sets.length || (d.cardio || []).length).length;
}
/* Sets a week per muscle group and what colour that is: grey for none, green from 12 to 20 (the range that came out best for
 * muscle growth, Baz-Valle et al. 2022), then yellow, then red from 32 on. The upper end is a rule of thumb. */
const TRAIN_WINDOWS = { day: 1, ...SUMMARY_WINDOWS };
const trainWin = (view) => (TRAIN_WINDOWS[view.trainWin] ? view.trainWin : "week");
const trainWinName = (view, w = trainWin(view)) => (w === "day" ? say("winDay") : tr("sumWin_" + w));
const LOAD = [[0, "var(--b0)"], [12, "var(--b1)"], [20, "var(--b1)"], [26, "var(--b2)"], [32, "var(--b3)"]], LOAD_TOP = 36;
export function loadColour(n) {
  const i = LOAD.findIndex(([at]) => at > n); if (i < 0) return LOAD.at(-1)[1]; if (i === 0) return LOAD[0][1];
  const [a, ca] = LOAD[i - 1], [b, cb] = LOAD[i]; return ca === cb ? ca : `color-mix(in srgb, ${cb} ${Math.round(100 * (n - a) / (b - a))}%, ${ca})`;
}
/** Training at a glance: the muscle groups used, the days trained, over the
 *  day, or the last week, month or year. One day is read on half the week's scale: 12 to 20 sets a week is 6 to 10 a
 *  session when a group is trained twice. A tap on the figure lists the groups. */
function trainTopHTML(days, upTo, view) {
  const win = trainWin(view), n = TRAIN_WINDOWS[win], one = win === "day", share = one ? 0.5 : 1, unit = say(one ? "ldUnitDay" : "ldUnit"), today = localeDay(upTo), list = windowDays(days, n, today);
  const groups = weeklySets(list, weeksIn(days, n, today)), of = new Map(groups.map((x) => [x.region, x.sets]));
  const trained = list.filter((d) => d.sets.length || (d.cardio || []).length).length, sets = list.reduce((a, d) => a + d.sets.length, 0), mins = Math.round(list.reduce((a, d) => a + (d.cardioSeconds || 0), 0) / 60), num = (v) => v.toLocaleString([], { maximumFractionDigits: v < 10 ? 1 : 0 });
  const colour = (v) => loadColour(v / share), word = (w, v = w / share) => say(v < 0.05 ? "ldNone" : v < 12 ? "ldLow" : v <= 20 ? "ldGood" : v < 32 ? "ldMuch" : "ldOver"), grad = LOAD.map(([at, c]) => `${c} ${(100 * at / LOAD_TOP).toFixed(1)}%`).join(", ");
  const used = groups.filter((x) => x.sets >= 0.05), open = !!view.loadOpen;
  return `<div class="tTop"><div class="tWin" role="group" aria-label="${esc(say("tPeriod"))}">${Object.keys(TRAIN_WINDOWS).map((w) => `<button type="button" data-twin="${w}" aria-pressed="${w === win}">${esc(trainWinName(view, w))}</button>`).join("")}</div>
    <div class="tCols"><button type="button" class="tBody" id="loadBtn" aria-expanded="${open}" aria-controls="loadList" aria-label="${esc(`${say("ldH")}: ${used.length ? used.slice(0, 3).map((x) => `${tr("bm_" + x.region)} ${num(x.sets)}`).join(", ") : say("ldNone")}`)}"><span class="tFig">${bodyHeatHTML((r) => (of.has(r) ? colour(of.get(r)) : null), view.sex === "F")}</span>
      <span class="tScale"><i style="background:linear-gradient(90deg, ${grad})"></i><span>${[0, 12, 20, 32].map((v) => `<em style="left:${(100 * v / LOAD_TOP).toFixed(1)}%">${v * share}</em>`).join("")}</span></span><small>${esc(unit)}</small></button>
      ${one ? bigRing(trained, String(sets || mins), sets || !mins ? nSets(sets).replace(/^[\d.,\s]+/, "") : "min", "var(--hT)", `${say("tab_training")}: ${sets || !mins ? nSets(sets) : `${mins} min`}`)
        : bigRing(trained / n, `${trained}/${n}`, say("daysN", { n }), "var(--hT)", `${say("tab_training")}: ${trained}/${n}`)}</div>
    <div class="tLoads hc" id="loadList"${open ? "" : " hidden"}><div class="hInfoRow"><b>${esc(say("ldH"))}</b><span>${esc(unit)}</span></div>${groups.map((x) => `<div class="tLoad"><span>${esc(tr("bm_" + x.region))}</span><i><u style="width:${Math.min(100, 100 * x.sets / share / LOAD_TOP).toFixed(1)}%;background:${colour(x.sets)}"></u></i><b>${num(x.sets)}</b><em>${esc(word(x.sets))}</em></div>`).join("")}<p>${esc(say("iLoad"))}</p></div></div>`;
}
/** The exercises of the period by volume (muscle work), each with its picture and a bar. A tap opens where the muscles it
 *  trains stand: sets a week of the whole group on the scale from low to overload, and how many of them are this exercise. */
function exercisesHTML(days, upTo, view, massKg) {
  const win = trainWin(view), n = TRAIN_WINDOWS[win], one = win === "day", share = one ? 0.5 : 1, today = localeDay(upTo), list = windowDays(days, n, today), weeks = weeksIn(days, n, today);
  const top = topExercises(list, 12, { massKg, heightM: view.heightM }), max = Math.max(1, ...top.map((x) => x.work)), groups = new Map(weeklySets(list, weeks).map((x) => [x.region, x.sets]));
  if (!top.length) return `<p class="sub">${esc(say("none"))}</p>`;
  const num = (v, d = v < 10 ? 1 : 0) => v.toLocaleString([], { maximumFractionDigits: d }), kj = (j) => `${num(j / 1000, j < 9950 ? 1 : 0)} kJ`, pc = (v) => (100 * Math.min(v, LOAD_TOP + 4) / (LOAD_TOP + 4)).toFixed(1);
  const Z = [["ldLow", 0, 12, "--b0"], ["ldGood", 12, 20, "--b1"], ["ldMuch", 20, 32, "--b2"], ["ldOver", 32, LOAD_TOP + 4, "--b3"]];
  const scale = (r, mine) => { const all = groups.get(r) || 0, v = all / share, z = Z.find(([, , hi]) => v < hi || (hi === 20 && v <= 20)) || Z[3], name = tr("bm_" + r), w = say(z[0]), unit = say(one ? "ldUnitDay" : "ldUnit");
    return `<div class="exScale"><p><b>${esc(name)}</b> <span>${esc(`${num(all, 1)} ${unit}, ${w}`)}</span></p><div class="nuScale" role="img" aria-label="${esc(`${name}: ${num(all, 1)} ${unit}, ${w}`)}"><div class="nuCuts">${[12, 20, 32].map((c) => `<span style="left:${pc(c)}%">${num(c * share)}</span>`).join("")}</div>
      <div class="nuBar">${Z.map(([, a, b, c]) => `<i style="width:${(pc(b) - pc(a)).toFixed(2)}%;background:var(${c})"></i>`).join("")}<u style="left:${pc(v)}%;border-color:var(${z[3]})"></u></div>
      <div class="nuNames">${Z.map(([k, a, b]) => `<span style="left:${((+pc(a) + +pc(b)) / 2).toFixed(1)}%">${esc(say(k))}</span>`).join("")}</div></div><p class="exMine">${esc(all - mine < 0.05 ? say("exAll") : say("exPart", { n: num(mine) }))}</p></div>`; };
  return `<div class="exList">${top.map((x) => { const on = view.exOpen === x.activity, id = esc(x.activity), name = tr(x.activity);
    return `<button type="button" class="exRow" data-ex="${id}" aria-expanded="${on}" aria-controls="ex-${id}"><span class="exPic">${MOVES[x.activity] ? drawMove(x.activity, Math.floor(frameCount(x.activity) / 2)) : svgIc(HI.train)}</span><span class="exName">${esc(name)}<small>${esc(`${nSets(x.sets)} \u00b7 ${/\.$/.test(say("rReps")) ? `${num(x.reps, 0)} ${say("rReps")}` : nReps(x.reps)}`)}</small></span><b>${x.work ? kj(x.work) : "\u2013"}</b><i><u style="width:${(100 * x.work / max).toFixed(1)}%"></u></i></button>
      <div class="nuOpen exOpen" id="ex-${id}"${on ? "" : " hidden"}>${regionsFor(x.activity).map((r) => scale(r, x.sets / weeks)).join("")}</div>`; }).join("")}</div><p class="note">${esc(say("iEx"))}</p>`;
}
const hCard = (id, title, body, cls = "") => `<section class="hc ${cls}" data-sec="${id}">${title ? `<h3>${esc(title)}</h3>` : ""}<div class="pfBody">${body}</div></section>`;
const hRow = (attr, icon, cls, label, value) => `<button type="button" class="hRow" ${attr}><i class="${cls}">${svgIc(HI[icon])}</i><span class="pfName">${esc(label)}</span><span class="pfVal${value ? "" : " none"}">${esc(value || "\u2013")}</span></button>`;

function weekSleepHTML(sleepDays, sel) {
  const list = Array.from({ length: 7 }, (_, i) => { const d = localeDay(sel); d.setDate(d.getDate() - 6 + i); const n = sleepDays.get(dayKey(d)); return { d, m: n?.minutes ?? null, q: n?.q ?? null }; });
  if (!list.some((x) => x.m || x.q)) return `<p class="sub">${esc(say("none"))}</p>`;
  const top = Math.max(600, ...list.map((x) => x.m || 0)), pc = (m) => (100 * m / top).toFixed(1);
  return `<div class="hNights"><i class="ref" style="bottom:${pc(420)}%;height:${pc(120)}%"></i>${list.map((x) => `<div><i class="b${x.m >= 420 && x.m <= 540 ? " ok" : ""}" style="height:${x.m ? pc(x.m) : 0}%"></i></div>`).join("")}</div>
    <div class="hNightsL">${list.map((x) => `<div><b>${x.m ? `${Math.floor(x.m / 60)}:${String(x.m % 60).padStart(2, "0")}` : "\u2013"}</b>${esc(x.d.toLocaleDateString([], { weekday: "narrow" }))}${list.some((y) => y.q) ? `<em${x.q ? ` role="img" aria-label="${esc(qWord(x.q))}"` : ""}>${x.q ? faceSVG(x.q) : ""}</em>` : ""}</div>`).join("")}</div>`;
}

/**
 * The whole dashboard as one HTML string.
 *
 * `view` is {year, month, selected}; the caller owns it so that paging months
 * does not lose the selected day, and re-rendering after a new set does not
 * throw the athlete back to today.
 */
export function renderDashboard(sessions, meals, diary, weights, cycle, sleep, vitals, cardio, water,
                                coffee, view, today = new Date()) {
  const days = collectDays(sessions, cardio);
  const mealDays = collectMeals(meals);
  const diaryDays = collectDiary(diary);
  const wts = collectWeights(weights);
  const cycleDays = collectCycle(cycle);
  const sleepDays = collectSleep(sleep);
  const vitalsDays = collectVitals(vitals);
  const waterDays = collectWater(water);
  const coffeeDays = collectCoffee(coffee);
  const todayKey = dayKey(today);
  const nowW = weightOn(wts, todayKey);
  const sel = view.selected, open = view.openLines || new Set();
  const day = days.get(sel), meal = mealDays.get(sel), mood = diaryDays.get(sel), night = sleepDays.get(sel),
        vit = vitalsDays.get(sel), near = weightNear(wts, sel);
  const plans = planProgress(plansOn(view.plans || [], sel), day?.sets || []);
  const nextPlan = sel === todayKey ? plans.find((p) => p.items.length && !p.complete) : null;   // today's plan, until it is done
  const reactionLines = reactionLinesHTML(view.reaction || [], sel, today);
  const health = { heightM: view.heightM, weightKg: (weightOn(wts, sel) || nowW)?.kg ?? null, sex: view.sex, ageY: view.ageY };
  const trained = day ? [day.sets.length ? nSets(day.sets.length) : "", day.cardioSeconds ? fmtDuration(day.cardioSeconds) : ""]
    .filter(Boolean).join(", ") : plans.length ? say("planned") : "";
  const metrics = view.metrics || [], mDays = collectMetrics(view.metricLog);
  const level = view.level || null, on = (id) => shows(level, id), casual = level === "casual";
  const tab = HOME_TABS.includes(view.tab) ? view.tab : "overview", upTo = sel > todayKey ? todayKey : sel;
  const g = view.goal, kgSel = health.weightKg, gp = goalProgress(g, kgSel), e = view.energy || null;
  const nTrain = trainedDays(days, upTo), eaten = meal?.counted ? Math.round(meal.kcal) : null, own = e?.macros?.kcal ? e.macros : null, needed = own || GENERAL_DAY, target = Math.round(needed.kcal / 10) * 10;
  const kcal = (x) => x.toLocaleString([], { maximumFractionDigits: 0 });
  const draft = view.draft ? `<div class="pfStart"><p class="sub">${esc(say("tDraft", view.draft))}</p><button type="button" class="ghost" id="draftBtn">${esc(say("tOpen"))}</button></div>` : "";
  const week = weekHTML(level, days, sleepDays, vitalsDays, localeDay(upTo));
  let body = "";
  if (tab === "overview") {
    const cycleBox = cycleHTML(cycleDays, sel, todayKey), last = casual ? day?.cardio?.at(-1) || (sel === todayKey && !day ? [...(cardio || [])].pop() : null) : null;
    const gText = g?.set ? (kgSel != null && g.to != null && Math.abs(kgSel - g.to) >= 0.05 ? `${(+kgSel).toFixed(1)} \u2192 ${(+g.to).toFixed(1)} kg` : tr("goal_" + g.kind)) : "";
    const fatSel = weightOn(fatList(view.bodyFat), sel);
    const score = rate(health).score, slept = night?.minutes ?? null, drunk = waterDays.get(sel)?.n || 0;
    body = `${wheelHTML({ v: score, text: score == null ? "\u2013" : String(Math.round(score * 100)), sub: say("health"), colour: scoreColour(score), go: score == null ? "body" : "summary" }, [
      { id: "t", at: 2, label: say("tab_training"), v: nTrain / TRAIN_FULL, text: String(nTrain), unit: ` / ${TRAIN_FULL} ${say("whDays")}`, tab: "training" },
      casual ? { id: "w", at: 1, label: tr("water"), v: drunk / DRINKS.water.max, text: fmtVolume(drunk, "water"), unit: "", tab: "nutrition" }
        : { id: "n", at: 1, label: say("tab_nutrition"), v: eaten != null && target ? eaten / target : null, text: eaten == null ? "\u2013" : kcal(eaten), unit: target ? ` / ${kcal(target)}` : eaten == null ? "" : " kcal", tab: "nutrition" },
      { id: "s", at: 0, label: tr("sleep"), v: slept == null ? null : slept / SLEEP_FULL, text: slept == null ? "\u2013" : `${Math.floor(slept / 60)}:${String(slept % 60).padStart(2, "0")}`, unit: slept == null ? "" : ` / ${SLEEP_FULL / 60} h`, tab: "sleep" }],
      [say("iHealth"), say("iTrain", { n: TRAIN_FULL }), casual ? "" : say("whFood"), say("whSleep", { n: SLEEP_FULL / 60 })].filter(Boolean))}
      ${draft}${startHTML(view.start)}
      ${sel > todayKey && !view.canEdit ? "" : `<div class="quickActs${view.canEdit && sel <= todayKey ? " two" : ""}">${sel > todayKey ? "" : `<button type="button" class="qaMain" id="newTrainingBtn">${esc(tr("newTrainingSession"))}</button>`}${view.canEdit ? `<button type="button" class="qaMain planAll" id="planAllBtn">${esc(say("pgBtn"))}</button>` : ""}${
        nextPlan ? `<button type="button" class="qaMain planGo" id="planGoBtn" data-plan="${esc(nextPlan.id)}">${esc(say(nextPlan.done ? "planOn" : "planGo"))}</button>` : ""}</div>`}
      <div class="hGrid"><section class="hc hRows">
        ${hRow('data-tab="training"', "train", "t", tr("modeTraining"), trained)}
        ${hRow('data-tab="nutrition"', "food", "n", say("tab_nutrition"), eaten != null ? (target ? `${kcal(eaten)} / ${kcal(target)} kcal` : `${kcal(eaten)} kcal`) : waterDays.get(sel)?.n ? fmtVolume(waterDays.get(sel).n, "water") : "")}
        ${hRow('data-tab="sleep"', "sleep", "s", tr("sleep"), [night?.minutes != null ? fmtSleep(night.minutes) : "", night?.q ? qWord(night.q) : ""].filter(Boolean).join(" \u00b7 "))}
        ${view.canEdit ? hRow('data-go="bodycomp"', "body", "b", say("bcH"), [kgSel != null ? `${(+kgSel).toFixed(1)} kg` : "", fatSel ? `${fatSel.kg.toFixed(1)} %` : ""].filter(Boolean).join(" \u00b7 ")) : ""}
        ${hRow('data-go="goal"', "goal", "g", g?.set ? tr("goal_" + g.kind) : say("goal"), gText !== tr("goal_" + g?.kind) ? gText : gp && !gp.left ? "\u2713" : g?.to != null ? `\u2192 ${(+g.to).toFixed(1)} kg` : "")}
      </section>
      ${last ? `<section class="hc">${activityHTML(last, day ? "" : say("tLast"))}</section>` : ""}
      <section class="hc hLines">${drinkHTML("water", waterDays.get(sel))}${on("coffee") ? drinkHTML("coffee", coffeeDays.get(sel)) : ""}
        ${metrics.map((m) => metricHTML(m, mDays.get(m.id)?.get(sel) || 0)).join("")}
        <div class="pfLine pfAdd"><button type="button" class="pfText" id="metricAdd">${esc(say("mAdd"))}</button></div></section>
      <section class="hc hLines">
        ${line("weight", tr("weightTitle"), near && near.offset === 0 ? `${near.kg.toFixed(1)} kg` : "", weightDayHTML(wts, sel, todayKey), open)}
        ${dailyHTML(view.daily || [], view.dailyTicks, {
        trained: !!(day?.sets.length || day?.cardio?.length), kcal: eaten || 0, protein: macroParts(meal, needed, view.foodMacros).g[0] || 0, litres: drunk * DRINKS.water.cupL, sleepMin: slept },
        { kcal: target, protein: needed.protein_g, litres: nutrientNeeds(needed, view.sex).water.aim }, sel > todayKey, open)}
        ${!on("mood") ? "" : line("mood", say("mood"), "", diaryHTML(mood, sel, todayKey, moodTrend(diaryDays, 30, today)), open, moodFacesHTML(mood?.quick ?? null))}
        ${!on("vitals") ? "" : line("vitals", tr("vitals"), vit ? vitalsInfo(vit) : "", vitalsHTML(vitalsDays, sel, todayKey, meanSteps(vitalsDays, 14, today)), open)}
        ${cycleBox && !casual ? line("cycle", tr("cycle"), "", cycleBox, open, "<span></span>") : ""}
      </section>
      ${casual ? "" : hCard("progress", say("progress"), summaryHTML(days, wts, { ...view, mDays, massKg: kgSel, nights: sleepDays, food: { days: mealDays, needed, target, water: waterDays } }))}</div>`;
  } else if (tab === "training") {
    const items = casual ? day?.cardio || [] : [];
    body = `${casual ? bigRing(nTrain / TRAIN_FULL, `${nTrain}/${TRAIN_FULL}`, say("daysWk"), "var(--hT)", `${say("tab_training")}: ${nTrain}/${TRAIN_FULL}`) : trainTopHTML(days, upTo, view)}
      ${draft}${quickActsHTML(sel, todayKey, level)}
      <div class="hGrid">${items.length ? `<section class="hc">${[...items].reverse().map((c) => activityHTML(c, "")).join("")}</section>` : ""}
      ${items.length && !day.sets.length && !plans.length ? "" : hCard("train", dayName(sel, todayKey), dayHTML(casual && day ? { ...day, cardio: [] } : day, sel, reactionLines, { todayKey, plans, canEdit: view.canEdit }))}
      ${casual ? "" : hCard("balance", `${tr("sumChart_balance")}: ${trainWinName(view)}`, balanceHTML(windowDays(days, TRAIN_WINDOWS[trainWin(view)], localeDay(upTo))) || `<p class="sub">${esc(say("none"))}</p>`)}
      ${casual ? "" : hCard("exvol", `${say("exH")}: ${trainWinName(view)}`, exercisesHTML(days, upTo, view, kgSel))}
      <section class="hc hWeek">${week}</section>
      ${casual ? "" : hCard("volume", tr("weeklyVolume"), volumeHTML(days, today) || `<p class="sub">${esc(say("none"))}</p>`)}
      ${view.achievements && on("ach") ? `<section class="hc hLines">${line("ach", tr("achievements"), `${badgeCount(view.achievements)} / ${Math.max(1, view.achievements.length) * MILESTONES.length}`, achievementsHTML(view.achievements), open)}</section>` : ""}</div>`;
  } else if (tab === "nutrition") {
    const w = waterDays.get(sel)?.n || 0, m = needed, mac = macroParts(meal, m, view.foodMacros);
    body = `${wheelHTML({ v: eaten != null && target ? eaten / target : null, text: eaten != null ? kcal(eaten) : "\u2013", sub: `/ ${kcal(target)} kcal`, colour: "var(--hN)" },
          mac.parts.map((x) => ({ id: x.id, label: x.label, v: x.aim ? x.g / x.aim : null, text: String(x.g), unit: `${x.aim ? ` / ${x.aim}` : ""} g` })), [say("iMac"), own ? tr("energyNote") : ""].filter(Boolean), view.canEdit ? fridgeIconHTML(esc(say("frH"))) : "")
          + (own ? "" : `<button type="button" class="hGeneral" data-go="body">${esc(say("genDay"))}${e?.missing?.length ? ` <u>${esc(say("genAdd", { what: e.missing.map((x) => say("gen_" + x)).join(", ") }))}</u>` : ""}</button>`)
          + (mac.unknown ? `<p class="hMacNote">${esc(say("mcMiss", { n: kcal(mac.unknown) }))}</p>` : "")}
      <div class="hGrid">${hCard("meals", tr("meals"), menuHTML(view.menu, sel, todayKey, view.lang) + mealsHTML(meal, sel, todayKey, view.canEdit))}${hCard("nutri", say("nuH"), nutrientsHTML(eaten, mac, nutrientNeeds(m, view.sex), w * DRINKS.water.cupL, sel === todayKey, view.nut, !own))}
      <section class="hc hLines">${drinkHTML("water", waterDays.get(sel))}${on("coffee") ? drinkHTML("coffee", coffeeDays.get(sel)) : ""}</section>
      ${on("energy") ? `<section class="hc hLines">${line("energy", tr("energyTitle"), e?.dayTotal != null ? String(e.dayTotal) : "", energyHTML({ ...e, macros: null }, sel), open)}</section>` : ""}</div>`;
  } else {
    const mean = meanSleep(sleepDays, 14, localeDay(upTo)), mq = meanQuality(sleepDays, 14, localeDay(upTo)), min = night?.minutes ?? null;
    body = `${bigRing(min == null ? null : min / SLEEP_FULL, min == null ? "\u2013" : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`, say("hoursN"), "var(--hS)", tr("sleep"))}
      <div class="hGrid">${hCard("sleep", dayName(sel, todayKey), sleepHTML(sleepDays, sel, todayKey, null))}
      ${hCard("nights", say("nights7"), `${weekSleepHTML(sleepDays, upTo)}${mean ? `<p class="hFoot"><span>${esc(say("nights14"))}</span><b>${esc(fmtSleep(mean.mean))}</b></p>` : ""}${mq ? `<p class="hFoot"><span>${esc(say("slq14"))}</span><b>${esc(`${qWord(mq.mean)} (${mq.mean.toFixed(1)}/5)`)}</b></p>` : ""}<p class="note">${esc(say("iSleep"))}</p>`)}</div>`;
  }
  return `${homeBarHTML(sel, todayKey, tab)}<div class="hTab" data-on="${tab}">${body}</div>`;
}

/** Every day with something logged, for the calendar. */
export function homeLogs(sessions, meals, diary, weights, cycle, sleep, vitals, cardio, water, coffee, view) {
  const days = collectDays(sessions, cardio), own = new Map();
  for (const m of view.metrics || []) for (const k of (collectMetrics(view.metricLog).get(m.id) || new Map()).keys()) own.set(k, true);
  return anyLogDays([days, collectMeals(meals), collectDiary(diary), collectSleep(sleep), collectVitals(vitals), collectCycle(cycle), collectWater(water), collectCoffee(coffee), own], collectWeights(weights), days);
}

/**
 * A percentile of a list of numbers, by linear interpolation between the two
 * neighbouring order statistics (the same definition numpy uses by default).
 *
 * Exported and tested rather than written inline in the chart, because the
 * off-by-one in `q * n` versus `q * (n - 1)` is invisible on a plot: it shifts
 * every value by one rep's worth and still draws a perfectly plausible
 * whisker. With fewer than three values a percentile is a restatement of the
 * extremes, so it is not offered -- the caller draws the range alone.
 */
export function percentile(values, q) {
  const v = values.filter((x) => typeof x === "number" && Number.isFinite(x))
                  .sort((a, b) => a - b);
  if (v.length < 3) return null;
  const i = q * (v.length - 1);
  const lo = Math.floor(i), hi = Math.ceil(i);
  return lo === hi ? v[lo] : v[lo] + (v[hi] - v[lo]) * (i - lo);
}
