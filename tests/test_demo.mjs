// The demo athlete: complete, never in the future, the same every time, and accepted by the app's own import.
const box = new Map(); globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) };
const { demoData, DEMO_NAME } = await import("../src/demoathlete.js");
const P = await import("../src/profiles.js"), { assessReport, listAssessments } = await import("../src/assess.js"), { dayMacros } = await import("../src/macros.js");
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
for (const now of [new Date(2027, 0, 1, 23, 50), new Date(2027, 2, 29, 0, 5), new Date(2028, 1, 29, 6, 30), new Date(2027, 9, 31, 12, 0)]) {
  box.clear(); const { data } = demoData(now, "en"), t = now.toISOString();
  ok(JSON.stringify(data) === JSON.stringify(demoData(now, "en").data), "the same every time");
  ok(!/NaN|undefined|Infinity/.test(JSON.stringify(data)), "no broken numbers");
  ok(data.archive.every((s) => s.started < t && s.sets.every((x) => x.at < t)) && data.meals.every((m) => m.at <= t) && data.diary.every((m) => m.at <= t), "nothing has happened later than now", t);
  ok(new Set(data.archive.map((s) => s.started)).size === data.archive.length, "each session starts at its own time");
  const r = P.importAll(data);
  ok(r.profilesAdded === 1 && r.sessionsAdded > 60 && P.listArchive().length === 50 && P.listLedger().length > 10, "sessions", JSON.stringify(r));
  for (const k of ["mealsAdded", "diaryAdded", "weightsAdded", "cycleAdded", "sleepAdded", "vitalsAdded", "waterAdded", "coffeeAdded", "metricsAdded", "metriclogAdded", "reactionAdded", "plansAdded", "cardioAdded", "assessmentsAdded"]) ok(r[k] > 0, k);
  const a = listAssessments(DEMO_NAME); ok(a.length === 2 && a[1].score > a[0].score && a.every((x) => assessReport(x.tests).missing.length === 0), "two assessments, the second better", a.map((x) => x.score).join());
  const d = dayMacros(data.meals.filter((m) => m.at.slice(0, 10) === data.meals.at(-20).at.slice(0, 10))); ok(d.unknown === 0 && d.g[0] > 40, "the meals' nutrients are known");
  const size = [...box.values()].reduce((n, v) => n + v.length, 0); ok(size < 1.5e6, "small enough for a tab", size);
}
for (const l of ["pt", "de"]) ok(!/Burger, large|Mobility"/.test(JSON.stringify(demoData(new Date(2027, 0, 1, 20), l).data)), "in the person's language: " + l);
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("demo: ok");
