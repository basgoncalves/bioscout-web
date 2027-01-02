/**
 * demoathlete.js -- a made-up athlete with half a year behind her, to show what the app does.
 *
 * demoData() is pure: a moment and a language in, an export-shaped object out (profiles.js importAll). Every day is
 * counted back from `now`, so the demo always ends today. The numbers are invented, from one fixed seed. The
 * squats and jumps marked as measured carry what the app's own analysis made of a computer-made stick figure
 * (MEASURED, build 431); nobody was filmed.
 *
 * Where it is kept: see the first script in index.html. In the demo every "bioscout." record is read from and written
 * to this tab's sessionStorage under "bsdemo:", so the real profiles on the device are never touched.
 */
import { grocery, put } from "./fridge.js";
import { foodName } from "./mealbuild.js";
import { newBuild, buildItems, mealName } from "./mealbuild.js";
import { mealKcal } from "./foods.js";
import { healthResult } from "./healthq.js";
import { assessReport } from "./assess.js";
import { profileWord } from "./profiletext.js";

const MEASURED = {"squat":{"rep":{"rep":2,"duration_s":2.1,"peak_hip_Nm":71.2,"peak_knee_Nm":48.2,"peak_ankle_Nm":30.1,"peak_grf_bw":1.18,"peak_hip_ext_Nm":71.2,"peak_hip_flex_Nm":0,"peak_knee_ext_Nm":48.2,"peak_knee_flex_Nm":18.4,"peak_ankle_pf_Nm":30.1,"peak_ankle_df_Nm":0,"peak_grf_prop_bw":0.06,"peak_grf_brake_bw":0.04,"peak_hip_ext_N":289,"peak_hip_flex_N":211,"peak_knee_ext_N":2295,"peak_knee_flex_N":146,"peak_ankle_pf_N":1152,"knee_flex_max_deg":105.84,"hip_flex_max_deg":102.9,"depth_m":0.359,"down_s":1.13,"up_s":0.97},"wave":{"knee_angle":[7.4,10.4,13.8,17.5,21.6,26.1,30.8,35.7,40.8,46,51.3,56.6,61.9,67.1,72.1,76.9,81.5,85.8,89.8,93.3,96.5,99.2,101.5,103.2,104.4,105.2,105.4,105.4,105.4,105,104,102.2,99.6,96.4,92.5,88,83,77.6,71.8,65.6,59.3,52.9,46.5,40.2,34.1,28.2,22.8,17.7,13.2,9.3,5.9],"hip_angle":[7.2,10.1,13.4,17,21,25.4,29.9,34.7,39.7,44.8,49.9,55.1,60.2,65.2,70.1,74.8,79.2,83.4,87.3,90.7,93.8,96.5,98.6,100.3,101.5,102.2,102.5,102.5,102.5,102.1,101.1,99.4,96.9,93.7,89.9,85.6,80.7,75.4,69.8,63.8,57.7,51.5,45.2,39.1,33.2,27.5,22.1,17.2,12.8,9,5.8],"ankle_angle":[-14.1,-13.2,-12.2,-11,-9.8,-8.4,-7,-5.5,-3.9,-2.3,-0.7,0.9,2.5,4.1,5.6,7.1,8.5,9.8,11,12.1,13.1,13.9,14.6,15.1,15.5,15.7,15.8,15.8,15.8,15.7,15.4,14.8,14.1,13.1,11.9,10.5,9,7.3,5.5,3.7,1.7,-0.2,-2.2,-4.1,-6,-7.8,-9.4,-11,-12.4,-13.6,-14.6],"hip_moment":[25.3,23.6,23.4,26.8,32.9,37.4,41.1,44.8,48.5,52.1,55.4,58.5,61.1,63.3,64.9,66.1,66.9,67.2,67.2,67,66.6,66,65.4,64.5,63.5,62.9,63,63.3,63.8,64.6,65.8,67.3,68.6,69.5,70,70.2,70,69,67.4,64.9,61.7,57.7,53.2,48.3,43.2,38.1,32.1,24.9,20.8,21.1,23.3],"knee_moment":[-18.5,-15,-12,-10.6,-10.3,-9.1,-7.3,-5.4,-3.3,-1.1,1.3,4.1,7.1,10.5,14.1,18,22,26,30,33.9,37.4,40.6,43.1,44.4,44.6,44.9,45.7,46.5,46.9,47,46.9,46.1,43.6,39.4,34.2,28.6,22.9,17.3,12,7.4,3.4,0,-2.7,-4.9,-6.8,-8.4,-9.5,-9.7,-11.3,-14.7,-18.8],"ankle_moment":[24.9,24.2,23.6,23.4,23.5,23.5,23.5,23.5,23.7,23.9,24.2,24.5,25,25.4,25.9,26.3,26.8,27.2,27.6,27.9,28.2,28.5,28.6,28.5,28.2,28.1,28.2,28.4,28.6,28.9,29.2,29.6,29.7,29.4,28.8,28.2,27.5,26.7,25.9,25.1,24.4,23.7,23.2,22.8,22.6,22.5,22.5,22.6,22.9,23.7,24.6]}},"cmj":{"rep":{"rep":1,"duration_s":1.65,"peak_hip_Nm":85,"peak_knee_Nm":110.6,"peak_ankle_Nm":15.7,"peak_grf_bw":2.48,"peak_hip_ext_Nm":85,"peak_hip_flex_Nm":51.6,"peak_knee_ext_Nm":110.6,"peak_knee_flex_Nm":71.4,"peak_ankle_pf_Nm":15.7,"peak_ankle_df_Nm":0.7,"peak_grf_prop_bw":0.13,"peak_grf_brake_bw":0.09,"peak_hip_ext_N":121,"peak_hip_flex_N":427,"peak_knee_ext_N":1712,"peak_knee_flex_N":94,"peak_ankle_pf_N":1358,"height_flight_m":0.27,"height_com_m":0.29,"flight_s":0.469,"countermovement_m":0.25,"push_s":0.75,"free_fall_accel_ms2":10.46,"knee_flex_max_deg":70.038},"wave":{"knee_angle":[4.3,8.7,13.2,17.9,22.8,27.7,32.9,38.1,43.6,49.1,54.8,60.5,66.4,66.8,58,49.5,41.2,33.2,25.6,18.3,11.3,4.6,4.6,19.2,31.1,40.3,47,51.5,54,54.6,53.4,50.2,45,37.4,27.4,14.5,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"hip_angle":[1.2,1.6,2.6,3.8,5.1,6.7,8.4,10.4,12.5,14.9,17.4,20.1,23,23.2,18.9,15.1,11.6,8.6,6,3.9,2.1,1.2,1.2,2.9,4.7,6,6.9,7.5,7.8,7.9,7.8,7.4,6.6,5.6,4.1,2.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2,1.2],"ankle_angle":[-8.9,-6.6,-4.3,-2,0.3,2.5,4.7,6.8,8.9,10.9,12.9,14.8,16.7,16.8,14,11.1,8,4.8,1.5,-1.9,-5.3,-8.8,-13.8,-22,-28.6,-33.6,-37.2,-39.2,-39.3,-39.3,-39.4,-39,-36.1,-32,-26.5,-19.4,-11.8,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3,-11.3],"hip_moment":[-5.5,-16.6,-12.2,2.1,1.6,0.7,-0.1,-0.9,-1.6,-2.4,5.6,36.1,36.1,35.8,38.9,14.8,-2.1,-0.9,0.3,8.6,42,39.6,31.4,23.5,-17.2,-51.6,-51.6,-51.6,-51.5,-51.5,-51.5,-51.6,-51.6,-44.2,28.8,60.4,68.1,80.3,63,9,6.2,6.2,6.2,6.2,6.2,6.2,6.2,6.2,6.2,6.2,6.2],"knee_moment":[2.2,8.7,11.6,15.1,20.4,25.7,31,36.3,41.6,46.9,58.7,92.3,104.3,105,89.9,58.7,39.4,31.4,23.4,15.6,2.5,-10.5,-24.6,-43,-16.4,19.5,20.4,21,21.4,21.5,21.3,20.8,20.1,11.1,-57.4,-60.3,-32.4,-34.5,-27.9,-7.3,-6.2,-6.2,-6.2,-6.2,-6.2,-6.2,-6.2,-6.2,-6.2,-6.2,-6.2],"ankle_moment":[5.1,4,4.5,6.2,6.2,6.2,6.2,6.2,6.2,6.2,7.3,11.5,11.8,11.8,11.8,8.4,6.2,6.2,6.2,7.3,12,11.3,9.8,8.3,3.2,-0.7,-0.7,-0.7,-0.7,-0.7,-0.7,-0.7,-0.7,0.1,8.1,12.1,13.6,15.2,13.1,6.5,6.2,6.2,6.2,6.2,6.2,6.2,6.2,6.2,6.2,6.2,6.2]}}};

export const DEMO_NAME = "Perry (Demo)";
const DAYS = 182;
const pad = (n) => String(n).padStart(2, "0");
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const round = (v, dp) => +v.toFixed(dp);
/** The same "random" numbers every time. */
function dice(seed) { let a = seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* The training week, by days before today: what was done, and the load at the start and now. */
const A = [["squat", 4, 8, 20, 42.5], ["pushup", 3, 10, 0, 0], ["row", 3, 10, 20, 35], ["plank", 2, 1, 0, 0]];
const B = [["deadlift", 4, 6, 40, 72.5], ["ohpress", 3, 8, 10, 22.5], ["pullup", 3, 5, 0, 0], ["curl", 3, 12, 6, 10]];
const C = [["lunge", 3, 10, 8, 20], ["bridge", 3, 12, 20, 50], ["squat", 3, 8, 20, 40], ["raise", 3, 12, 4, 7], ["heelraise", 3, 15, 0, 10], ["sideplank", 2, 1, 0, 0]];
const WEEK = { 1: A, 3: B, 5: C };                     // k % 7
const EATEN = [["breakfast", "bowl", "pasta", "smoothie", "eggs"], ["eggs", "burger", "plate", "breakfast"], ["breakfast", "wrap", "bowl", "smoothie", "sandwich"], ["breakfast", "salad", "pizza", "smoothie"], ["smoothie", "pasta", "plate", "sandwich", "soup"]];

export function demoData(now = new Date(), lang = "en") {
  const rnd = dice(20270101), jig = (v, part) => v * (1 + (rnd() - 0.5) * 2 * part), profile = DEMO_NAME, u = now.toISOString();
  const at = (k, h, m = 0, s = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - k, h, m, s);
  const iso = (...a) => at(...a).toISOString(), past = (d) => d <= now, born = `${now.getFullYear() - 30}-04-12`, by = keyOf(at(-56, 12));
  const out = { format: "bioscout-profile-export", version: 1, exported: u, archive: [], meals: [], diary: [], weights: [], cycle: [], sleep: [], vitals: [],
    water: [], coffee: [], metrics: [], metriclog: [], reaction: [], plans: [], cardio: [], assessments: [], ledger: [], deleted: [] };
  const kgAt = (k) => round(61 + 2.2 * (1 - k / DAYS) + Math.sin(k / 3) * 0.25, 1);
  out.profiles = { lastUsed: profile, profiles: [{ name: profile, level: "elite", sex: "F", dob: born, ageY: 30 - (keyOf(now).slice(5) < "04-12" ? 1 : 0), heightM: 1.68, massKg: kgAt(0), u }] };
  { let fridge = [], shopping = []; const buy = (k, shop) => ({ ...grocery(k, lang, (x) => foodName(x, lang)), shop });      // some food at home, some still to buy
    for (const [k, shop] of [["oats", "hofer"], ["banana", "hofer"], ["chicken", "billa"], ["rice", "hofer"], ["egg", "billa"], ["greek", "billa"], ["milk", "hofer"], ["broccoli", "billa"]]) fridge = put(fridge, buy(k, shop)); for (const [k, shop] of [["salmon", "billa"], ["tomato", "billa"], ["potatoes", "hofer"]]) shopping = put(shopping, buy(k, shop));
    Object.assign(out.profiles.profiles[0], { fridge: fridge.map((x, i) => ({ ...x, id: "fdemo" + i })), shopping: shopping.map((x, i) => ({ ...x, id: "sdemo" + i })), shopAt: "billa", bodyFat: Object.fromEntries([168, 140, 112, 84, 56, 28, 3].map((ago, i) => { const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago); return [keyOf(t), [25.1, 24.6, 24.4, 23.8, 23.5, 23.1, 22.8][i]]; })) }); }

  /* ---- training ---- */
  const measured = (activity, n, done, side) => Array.from({ length: n }, (_, i) => {
    const t = MEASURED[activity].rep, o = { ...t, rep: i + 1 };
    for (const [k, v] of Object.entries(t)) if (k !== "rep" && typeof v === "number") o[k] = round(jig(v, 0.03), Math.abs(v) < 10 ? 3 : 1);
    if (activity === "squat") { o.knee_flex_max_deg = round(jig(92 + 16 * done, 0.03), 1); o.depth_m = round(jig(0.3 + 0.06 * done, 0.03), 3); for (const k of Object.keys(o)) if (/_(Nm|N)$/.test(k)) o[k] = round(o[k] * (1 + 0.35 * done), 1); }
    else { o.height_flight_m = round(jig(0.235 + 0.04 * done, 0.03), 3); o.height_com_m = round(o.height_flight_m + 0.02, 3); o.flight_s = round(2 * Math.sqrt(2 * o.height_flight_m / 9.81), 3); }
    return side ? { ...o, stance_side: side } : o;
  });
  const setOf = (k, t, activity, reps, kg, perRep, extra = {}) => ({ index: 0, at: t.toISOString(), activity, fps: perRep ? 30 : null, reps, massKg: kgAt(k), addedKg: kg, assistKg: 0, loadDir: "down", ageY: 30, view: perRep ? "side" : null, detected: null, assess: null,
    ...(perRep ? { perRep, ...(MEASURED[activity] ? { wave: MEASURED[activity].wave } : {}) } : { manual: true, perRep: [] }), ...extra });
  const file = (start, sets) => { sets.forEach((s, i) => { s.index = i + 1; }); out.archive.push({ started: start.toISOString(), profile, sport: "strength", sets, u }); };
  const session = (k, h, plan) => {
    const done = 1 - k / DAYS, sets = []; let t = at(k, h, 5);
    const next = () => { const x = t; t = new Date(+t + 150000); return x; };
    if (plan === A) { const p = measured("cmj", 3, done); sets.push(setOf(k, next(), "cmj", 3, 0, p)); }
    for (const [activity, n, reps, from, to] of plan) for (let i = 0; i < n; i++) {
      const r = reps === 1 ? 1 : Math.max(3, reps + (i === n - 1 ? -1 : 0) + Math.round(rnd() * 2 - 0.6)), kg = Math.round((from + (to - from) * done) * 2) / 2, film = activity === "squat" && i === 0;
      const hold = reps === 1 ? [{ rep: 1, duration_s: Math.round(35 + 30 * done - i * 5), hold_s: Math.round(35 + 30 * done - i * 5) }] : null;
      sets.push(setOf(k, next(), activity, r, kg, film ? measured("squat", r, done) : hold, { effort: { rpe: Math.min(9, 6 + i) } }));
    }
    file(at(k, h), sets);
  };

  /* ---- two assessments, ten weeks apart ---- */
  const checkup = (k, done) => {
    const reps = (n, f) => Array.from({ length: n }, (_, i) => ({ rep: i + 1, ...f(i) })), side = (i) => (i % 2 ? "r" : "l"), lag = 0.09 * (1 - done);
    const tests = { gait: ["walk", reps(20, (i) => { const c = jig(0.68 * (i % 2 ? 1 : 1 + lag), 0.01), s = jig(1.1, 0.01); return { duration_s: round(s, 2), stance_side: side(i), stride_s: round(s, 2), contact_s: round(c, 2), swing_s: round(s - c, 2), flight_s: 0, duty_factor: round(c / s, 2), cadence_spm: Math.round(120 / s), stride_length_m: round(jig(1.36, 0.02), 2), knee_flex_max_deg: round(jig(62, 0.03), 1), hip_flex_max_deg: round(jig(31, 0.04), 1), knee_asymmetry_deg: round(1 + 3 * (1 - done), 1) }; })],
      squat: ["squat", measured("squat", 3, done)], cmj: ["cmj", measured("cmj", 2, done)],
      tiptoe: ["heelraise", reps(40 + Math.round(8 * done), (i) => ({ duration_s: round(jig(1.9, 0.05), 2), stance_side: side(i), heel_lift: round(jig(0.09, 0.05), 3), up_s: 0.8, down_s: 1.1 }))],
      neck: ["neck", reps(6, () => ({ duration_s: 3, flex_ext_deg: round(jig(112 + 8 * done, 0.03), 1), bend_deg: round(jig(78, 0.03), 1), rotation_deg: round(jig(138, 0.03), 1) }))] };
    let i = 0; const sets = Object.entries(tests).map(([id, [activity, p]]) => setOf(k, at(k, 17, 10 + 4 * i++), activity, p.length, 0, p, { assess: id }));
    file(at(k, 17), sets);
    const byId = Object.fromEntries(sets.map((s) => [s.assess, s])), r = assessReport(byId, {});
    out.assessments.push({ profile, started: iso(k, 17), finished: iso(k, 17, 40), tests: byId, targets: {}, note: "", recorded: r.done.map((d) => d.id), missing: r.missing.map((d) => d.id), short: r.short.map((x) => ({ id: x.id, had: x.count.counted, target: x.target })), score: r.score, attendanceOnly: false,
      health: healthResult({ p: done > 0.8 ? [2, 2, 1, 1, 2, 2, 2, 2, 2] : [1, 1, 1, 1, 1, 1, 1, 1, 1], x: [[2], [3], []] }, +at(k, 17, 40), lang), u });
  };

  for (let k = DAYS - 1; k >= 0; k--) {
    const done = 1 - k / DAYS, day = k % 7, week = Math.floor(k / 7), noon = iso(k, 12), off = week % 9 === 5;      // now and then an easy week
    if (WEEK[day] && !(off && day !== 1)) session(k, 18, WEEK[day]);
    if (k === 79) checkup(k, 0.45); if (k === 9) checkup(k, 1);
    if ((day === 2 || (day === 6 && week % 2 === 0)) && !off) {
      const km = jig(day === 2 ? 4.5 + 2.5 * done : 7 + 3 * done, 0.08), pace = jig(372 - 42 * done, 0.03);
      out.cardio.push({ id: `demo-${k}`, profile, at: iso(k, 7, 15), kind: "run", sport: profileWord("demoRun", lang), seconds: Math.round(km * pace), metres: Math.round(km * 1000), avgHr: Math.round(jig(158 - 8 * done, 0.02)), source: "demo", u });
    }
    if (k % 3 === 0) out.weights.push({ at: iso(k, 7, k === 0 ? 0 : 5), profile, kg: kgAt(k), u });
    const late = day === 4 || day === 5, bed = (late ? 23 * 60 + 40 : 22 * 60 + 45) + Math.round(rnd() * 40), wake = (late ? 7 * 60 + 20 : 6 * 60 + 35) + Math.round(rnd() * 30), hrs = (wake + 1440 - bed) / 60;
    if (rnd() > 0.06 || k < 8) out.sleep.push({ at: noon, profile, bed: `${pad(Math.floor(bed / 60) % 24)}:${pad(bed % 60)}`, wake: `${pad(Math.floor(wake / 60))}:${pad(wake % 60)}`, q: Math.max(2, Math.min(5, Math.round(hrs - 4 + rnd() * 0.9))), u });
    const share = k ? 1 : Math.max(0.1, Math.min(1, (now.getHours() - 7) / 14));
    out.vitals.push({ at: noon, profile, steps: Math.round(jig(6500 + 2200 * done + (day === 2 ? 3500 : 0), 0.18) * share), restingHr: Math.round(jig(62 - 6 * done, 0.02)), sys: k % 7 === 0 ? Math.round(jig(117, 0.02)) : null, dia: k % 7 === 0 ? Math.round(jig(75, 0.02)) : null, u });
    if (k < 90) {
      const g = Math.round((6 + rnd() * 3) * share), c = Math.min(Math.round(1 + rnd() * 1.4), k ? 3 : now.getHours() > 7 ? 1 : 0);
      if (g) out.water.push({ at: noon, profile, glasses: g, u }); if (c) out.coffee.push({ at: noon, profile, cups: c, u });
      if (k % 4 !== 3 && (k || now.getHours() > 7)) out.metriclog.push({ at: noon, profile, m: "demo-mobility", v: [5, 10, 10, 15][Math.floor(rnd() * 4)], u });
      if (k % 2 === 0 && past(at(k, 21))) out.diary.push({ at: iso(k, 21), profile, mood: Math.max(2, Math.min(5, Math.round(3.1 + done + rnd() * 1.2 - 0.6))), tags: day === 4 ? ["sore"] : day === 0 ? ["restDay"] : hrs > 7.7 ? ["sleptWell"] : [], levels: day === 4 ? { sore: 4 } : {}, note: "", u });
    }
    if (k % 7 === 4 && k < 100) out.reaction.push({ at: iso(k, 17, 30), profile, trials: Array.from({ length: 8 }, () => Math.round(jig(288 - 38 * done, 0.1))), falseStarts: 0, misses: 0, errors: 0, input: "touch", game: "simple", session: null, u });
    const turn = (((17 - k) % 28) + 28) % 28;                 // the last period began 17 days ago
    if (turn < 5) out.cycle.push({ at: noon, profile, flow: [3, 4, 3, 2, 1][turn], symptoms: turn < 2 ? ["cramps", "fatigue"] : [], u });
    if (k < 60) EATEN[k % EATEN.length].forEach((id, i) => {
      const t = at(k, [7, 12, 19, 16, 10][i], 30 + Math.round(rnd() * 20)); if (!past(t)) return;
      const b = newBuild(id); b.size = i === 1 || rnd() > 0.6 ? "l" : "m";
      const items = buildItems(b, lang); out.meals.push({ at: t.toISOString(), profile, items, text: `${mealName(id, lang)}, ${profileWord("mbSize_" + b.size, lang).toLowerCase()}`, kcal: mealKcal(items).kcal, photo: false, form: `${id}:${b.size}`, u });
    });
  }
  out.metrics.push({ id: "demo-mobility", profile, name: profileWord("demoMob", lang), unit: "min", step: 5, goal: 15, icon: "star", colour: "#9a6be0", img: null, at: iso(90, 12), u });
  const plan = (k, list) => out.plans.push({ id: `demo${k}`, profile, day: keyOf(at(-k, 12)), at: `${keyOf(at(-k, 12))}T12:00:00.000Z`, sport: "strength", items: list.map(([activity, sets, reps, , kg]) => ({ activity, sets, reps: reps === 1 ? 1 : reps, kg })), note: "", u });
  plan(1, B); plan(3, C);
  return { data: out, goal: { goal: "gain", plan: { goal: "gain", targetKg: 64.5, fromKg: 61, by } } };
}
