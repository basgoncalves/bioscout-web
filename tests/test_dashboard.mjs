/**
 * The dashboard's arithmetic, with no DOM.
 *
 * What is worth testing here is not the markup, it is the bucketing: local
 * days out of UTC timestamps, month grids that have to stay rectangular across
 * leap years and Monday-start weeks, and a streak that must survive the fact
 * that today has usually not been trained yet at the time you look.
 *
 *   node test_dashboard.mjs
 *
 * TZ matters, so the timezone-sensitive checks run under an explicit one
 * rather than whatever the machine happens to be set to.
 */
process.env.TZ = process.env.TZ || "Europe/Vienna";
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
Object.defineProperty(globalThis, "navigator",
  { value: { languages: ["en"] }, configurable: true });

const { dayKey, allSessions, collectDays, collectMeals, streak, overall,
        monthMatrix, weeklyVolume } = await import("../src/dashboard.js");

let bad = 0;
const ok = (cond, label, detail = "") => {
  console.log(`  [${cond ? "OK  " : "FAIL"}] ${label}${detail ? "  " + detail : ""}`);
  if (!cond) bad++;
};

/* ---- local days, not string slices ------------------------------------ */

// Vienna is UTC+2 in August. 23:30Z is half past one the NEXT morning locally,
// and slicing the ISO string would file it a day early.
ok(dayKey("2026-08-14T23:30:00.000Z") === "2026-08-15",
   "late-evening UTC lands on the local day", dayKey("2026-08-14T23:30:00.000Z"));
ok(dayKey("2026-08-15T06:00:00.000Z") === "2026-08-15",
   "morning session lands on the same day");
ok(dayKey("nonsense") === null, "an unparseable timestamp is dropped, not guessed");

/* ---- sets, not sessions, decide the day ------------------------------- */

const session = (started, sets) => ({ started, profile: "A", sets });
const set = (i, at, activity, reps) => ({ index: i, at, activity, reps });

// One session that runs through local midnight is two days of training.
const overnight = [session("2026-08-14T21:00:00.000Z", [
  set(1, "2026-08-14T21:00:00.000Z", "squat", 5),      // 23:00 local, the 14th
  set(2, "2026-08-14T22:30:00.000Z", "squat", 5),      // 00:30 local, the 15th
])];
{
  const d = collectDays(overnight);
  ok(d.size === 2, "a session spanning midnight is two calendar days", `${d.size}`);
  ok(d.get("2026-08-14")?.reps === 5 && d.get("2026-08-15")?.reps === 5,
     "and its reps land on the day they were done");
}

/* ---- the open session is included ------------------------------------- */
{
  const archive = [session("2026-08-01T09:00:00.000Z", [set(1, "2026-08-01T09:00:00.000Z", "squat", 3)])];
  const open = session("2026-08-20T09:00:00.000Z", [set(1, "2026-08-20T09:00:00.000Z", "pullup", 4)]);
  ok(allSessions(archive, open).length === 2, "the session still open appears in history");
  ok(allSessions(archive, { started: "x", sets: [] }).length === 1,
     "an empty open session is not training that happened");
  ok(allSessions(archive, archive[0]).length === 1,
     "an open session already in the archive is not counted twice");
}

/* ---- scoping to one athlete ------------------------------------------- */
{
  const mine = session("2026-08-01T09:00:00.000Z", [set(1, "2026-08-01T09:00:00.000Z", "squat", 5)]);
  mine.profile = "Bas";
  const theirs = session("2026-08-02T09:00:00.000Z", [set(1, "2026-08-02T09:00:00.000Z", "squat", 9)]);
  theirs.profile = "Someone else";
  const orphan = session("2026-08-03T09:00:00.000Z", [set(1, "2026-08-03T09:00:00.000Z", "squat", 7)]);
  orphan.profile = null;
  const all = [mine, theirs, orphan];

  ok(allSessions(all, null, "Bas").length === 1, "a named athlete sees only their own sessions");
  ok(allSessions(all, null, "Bas")[0].started === mine.started, "and it is the right one");
  ok(allSessions(all, null, null).length === 3, "with no athlete chosen, nothing is filtered out");
  // A session recorded before anyone logged in is nobody's, not everybody's.
  ok(!allSessions(all, null, "Bas").includes(orphan),
     "a session with no profile does not pad someone else's history");

  const openMine = session("2026-08-04T09:00:00.000Z", [set(1, "2026-08-04T09:00:00.000Z", "cmj", 2)]);
  openMine.profile = "Bas";
  ok(allSessions(all, openMine, "Bas").length === 2, "the open session is scoped too");
  const openTheirs = { ...openMine, profile: "Someone else" };
  ok(allSessions(all, openTheirs, "Bas").length === 1,
     "and an open session belonging to someone else stays out");
}

/* ---- totals ----------------------------------------------------------- */
{
  const s = [
    session("2026-08-01T09:00:00.000Z", [
      set(1, "2026-08-01T09:00:00.000Z", "squat", 5),
      set(2, "2026-08-01T09:20:00.000Z", "squat", 5)]),
    session("2026-08-03T09:00:00.000Z", [set(1, "2026-08-03T09:00:00.000Z", "cmj", 3)]),
  ];
  const o = overall(collectDays(s), new Date("2026-08-05T10:00:00.000Z"));
  ok(o.days === 2 && o.sessions === 2 && o.sets === 3 && o.reps === 13,
     "totals count days, sessions, sets and reps",
     `${o.days}d ${o.sessions}s ${o.sets}sets ${o.reps}reps`);
  ok(o.first === "2026-08-01" && o.last === "2026-08-03", "first and last day");
}

/* ---- streak ----------------------------------------------------------- */
{
  const mk = (...keys) => new Map(keys.map((k) => [k, { reps: 1, sets: [], sessions: new Set() }]));
  const today = new Date(2026, 7, 20, 10, 0);           // 20 Aug 2026, local

  ok(streak(mk("2026-08-18", "2026-08-19", "2026-08-20"), today) === 3,
     "three days up to and including today");
  // The common case: it is 10am and today's session has not happened yet.
  ok(streak(mk("2026-08-18", "2026-08-19"), today) === 2,
     "a streak ending yesterday still counts this morning");
  ok(streak(mk("2026-08-17"), today) === 0,
     "a gap of two days ends the streak");
  ok(streak(new Map(), today) === 0, "no training is no streak");
}

/* ---- meals ------------------------------------------------------------- */
{
  const meal = (at, text, kcal, profile = "Bas") => ({ at, text, kcal, profile });
  const all = [
    meal("2026-08-14T21:30:00.000Z", "late snack", 200),      // 23:30 local, the 14th
    meal("2026-08-14T22:30:00.000Z", "later snack", null),    // 00:30 local, the 15th
    meal("2026-08-15T07:00:00.000Z", "oats", 450),
    meal("2026-08-15T11:00:00.000Z", "someone else's lunch", 700, "Other"),
  ];

  const mine = collectMeals(all, "Bas");
  ok(mine.size === 2, "meals bucket into local days like sets do", `${mine.size}`);
  ok(mine.get("2026-08-14").meals.length === 1,
     "a late-evening meal stays on the day it was eaten, locally");

  const d15 = mine.get("2026-08-15");
  ok(d15.meals.length === 2, "the after-midnight snack lands on the next day");
  // The untyped snack must not be counted as zero: a total is only over the
  // meals that carry a figure, and the day says how many that was.
  ok(d15.kcal === 450 && d15.counted === 1 && d15.meals.length === 2,
     "calories total only the meals that have them",
     `${d15.kcal} kcal from ${d15.counted}/${d15.meals.length}`);

  ok(!collectMeals(all, "Bas").get("2026-08-15").meals.some((m) => m.profile === "Other"),
     "one athlete's log does not contain another's");
  ok(collectMeals(all).size === 2, "with no athlete given, nothing is filtered");
  ok(collectMeals(null).size === 0, "no meals at all is an empty map, not a throw");
}

/* ---- month grid ------------------------------------------------------- */
{
  // September 2026 starts on a Tuesday, so the first row has one leading day.
  const w = monthMatrix(2026, 8);
  ok(w.every((row) => row.length === 7), "every week has seven days");
  ok(w[0][0].key === "2026-08-31", "the grid is Monday-first and pads from the previous month",
     w[0][0].key);
  ok(w.flat().filter((c) => c.inMonth).length === 30, "September has 30 days in the month");

  const feb = monthMatrix(2024, 1);                     // leap year
  ok(feb.flat().filter((c) => c.inMonth).length === 29, "February 2024 has 29");

  // A month that begins on a Monday and fills its rows exactly must not get a
  // trailing empty week.
  const jun = monthMatrix(2026, 5);                     // 1 June 2026 is a Monday
  ok(jun.length === 5 && jun[0][0].key === "2026-06-01",
     "a month starting on Monday gets no phantom leading week", `${jun.length} weeks`);
}

/* ---- weekly volume ---------------------------------------------------- */
{
  const days = new Map([
    ["2026-08-17", { reps: 10, sets: [1, 2], sessions: new Set(["a"]) }],   // Monday
    ["2026-08-23", { reps: 4, sets: [1], sessions: new Set(["b"]) }],       // the Sunday after
  ]);
  const v = weeklyVolume(days, 4, new Date(2026, 7, 26, 12, 0));            // Wed 26 Aug
  ok(v.length === 4, "one bucket per week requested");
  ok(v[v.length - 1].start === "2026-08-24", "the last bucket is the current week",
     v[v.length - 1].start);
  const prev = v[v.length - 2];
  ok(prev.reps === 14 && prev.sets === 3,
     "Monday and Sunday fall in the same ISO week", `${prev.reps} reps / ${prev.sets} sets`);
}

/* --- percentiles on the set chart ---------------------------------------- */
{
  const { percentile } = await import("../src/dashboard.js");
  const okp = (c, m) => { console.log(`  [${c ? "OK  " : "FAIL"}] ${m}`); if (!c) bad++; };
  const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  okp(percentile(ten, 0.5) === 5.5, "the median of 1..10 is 5.5");
  okp(Math.abs(percentile(ten, 0.01) - 1.09) < 1e-9,
     "p1 interpolates between the order statistics (q*(n-1), not q*n)");
  okp(Math.abs(percentile(ten, 0.99) - 9.91) < 1e-9, "and so does p99");
  okp(percentile([5, 5, 5], 0.99) === 5, "a set that repeated exactly has no spread");
  okp(percentile([3, 9], 0.99) === null,
     "two reps get no percentile: it would just be the range again");
  okp(percentile([1, NaN, 3, undefined, 5], 0.5) === 3,
     "gaps are dropped, not counted as zero");
  okp(percentile([9, 1, 5], 0.5) === 5, "input order does not matter");
}

/* --- the home page's goal band and training band (build 407) --- */
{
  const { goalProgress, trainedDays } = await import("../src/dashboard.js");
  const g = { set: true, kind: "lose", start: 80, to: 76 };
  const near = (x, v, left) => x && Math.abs(x.v - v) < 1e-9 && Math.abs(x.left - left) < 1e-9;
  ok(near(goalProgress({ set: true, kind: "gain", start: 82.6, to: 83 }, 82.6), 0.92, 0.4), "82.6 of 83 kg: nearly there, not 0 (Bas, 2026-12-31)");
  ok(near(goalProgress({ ...g, start: 96 }, 86), 0.5, 10) && near(goalProgress({ ...g, start: 96 }, 97), 0, 21), "a long way: from the starting weight, never below 0");
  ok(near(goalProgress(g, 76), 1, 0) && near(goalProgress(g, 75), 1, 0), "reached, or past it");
  const keep = { set: true, kind: "maintain", start: 80, to: null };
  ok(near(goalProgress(keep, 80.8), 1, 0) && near(goalProgress(keep, 78), 0.6, 2), "keeping: within 1 kg is reached");
  ok(goalProgress({ set: true, kind: "lose", start: 80, to: null }, 79) === null && goalProgress({ set: false }, 79) === null && goalProgress(g, null) === null, "unknown is null, not 0");
  const D = (key, sets) => [key, { key, sets, reps: 0, sessions: new Set(), cardio: [] }];
  ok(trainedDays(new Map([D("2026-09-05", [1]), D("2026-09-04", [1]), D("2026-09-11", [1, 2]), D("2026-09-10", [])]), "2026-09-11") === 2, "training days: seven days, days not sets");
}

/* --- the calendar showing one thing (build 413) --- */
{
  const { homeTracks, homeCalendarHTML } = await import("../src/dashboard.js");
  const at = "2026-09-10T10:00:00", v = { metrics: [{ id: "a1", name: "Vit", unit: "", step: 0.5, icon: "pill", colour: "#9a6be0" }], metricLog: [{ m: "a1", at, v: 0.5 }] };
  const tk = homeTracks([], [], [{ at, mood: 4, quick: true }], [{ at, kg: 80 }], [], [], [], [], [], [], v), by = (id) => tk.find((x) => x.id === id);
  ok(by("m-a1").of("2026-09-10").text === (0.5).toLocaleString() && by("weight").of("2026-09-10").text === "80.0" && by("mood").of("2026-09-10").v === 4, "each thing's amount for the day, half doses too");
  ok(by("weight").of("2026-09-11") === null && by("water").of("2026-09-10") === null, "a day without it carries nothing");
  const h = homeCalendarHTML(new Map(), 2026, 8, "2026-09-11", [], new Date(2026, 8, 11), tk, "weight");
  ok((h.match(/<em>/g) || []).length === 1 && (h.match(/data-day=/g) || []).length === 35, "one icon in the month, every day still a button");
}

console.log(bad ? `\nFAIL  ${bad} check(s)` : "\nALL CHECKS PASSED");
process.exit(bad ? 1 : 0);

