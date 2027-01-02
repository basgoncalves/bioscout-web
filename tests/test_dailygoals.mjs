// Daily goals: what may be on the list, what the log ticks, and a tick by hand.
import { cleanDaily, dailyOf, metByLog, dailyState, setTick } from "../src/dailygoals.js";
let bad = 0; const ok = (c, m, x = "") => { if (!c) { bad++; console.error("FAIL", m, x); } };
const c = cleanDaily([{ id: "train" }, { id: "train" }, { id: "oab1", text: "  Stretch   10 min " }, { id: "ocd", text: " " }, { id: "__proto__", text: "x" }, null]);
ok(JSON.stringify(c) === '[{"id":"train"},{"id":"oab1","text":"Stretch 10 min"}]', "clean list", JSON.stringify(c));
ok(dailyOf({}, "casual").length === 3 && dailyOf(null).length === 4 && dailyOf({ daily: [] }).length === 0, "defaults, and an emptied list stays empty");
const aims = { kcal: 2000, protein: 100, litres: 2 };
ok(metByLog("kcal", { kcal: 1850 }, aims) && !metByLog("kcal", { kcal: 2300 }, aims) && !metByLog("kcal", { kcal: 0 }, aims), "calories within a tenth");
ok(metByLog("sleep", { sleepMin: 420 }, aims) && !metByLog("sleep", { sleepMin: null }, aims) && metByLog("water", { litres: 2 }, aims) && !metByLog("protein", { protein: 0 }, {}), "sleep, water, no target");
const L = [{ id: "train" }, { id: "oa", text: "Read" }], s = (t) => dailyState(L, t, { trained: true }, aims).map((x) => +x.done).join("");
ok(s() === "10" && s({ train: -1, oa: 1 }) === "01" && s({ train: 0 }) === "10", "a tick by hand wins");
let d = {}; for (let i = 0; i < 450; i++) d = setTick(d, `2026-${String(i).padStart(4, "0")}`, "oa", true); ok(Object.keys(d).length === 400 && d["2026-0449"].oa === 1 && !("oa" in setTick(d, "2026-0449", "oa", false)["2026-0449"]) && setTick({}, "x", "train", false, true).x.train === -1 && !("train" in setTick({}, "x", "train", true, true).x), "days kept");
const night = (m) => dailyState([{ id: "sleep" }], {}, { sleepMin: m }, aims)[0]; ok(night(510).done && !night(510).miss && night(360).miss && !night(360).done && !night(null).miss, "a short night is missed, no night is open");
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("dailygoals: ok");
