/* The planner's window: span, goal, days, equipment, volume per muscle, food, and the plan it makes, which can be changed before
 * it is kept. The logic is program.js. `c` is what the page lends (openPlanner in index.html). */
import { SPANS, GOAL_IDS, TEMPLATES, TRAIN_REGIONS, BLOCK_MAX, SLOTS, defaults, cleanSettings, weekSessions, newItem, setsOf, exercisesFor, untrained, inWeek, dayMenu, weekPicks, mealKcalOf, mealProteinOf, sessionKcal, adjust, stepOf } from "./program.js";
import { drawMove, frameCount, MOVES } from "./movedraw.js";
import { FOODS, foodName, mealName, drawMeal, mealToBuild } from "./mealbuild.js";

export const addDays = (key, n) => { const [y, m, d] = key.split("-").map(Number), t = new Date(y, m - 1, d + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
const dateOf = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };
/** A planned meal ({ m, g }) as something the meal window can open. */
export const menuBuild = (x, lang) => mealToBuild({ form: `${x.m}:m`, items: Object.entries(x.g).map(([k, g]) => ({ name: foodName(k, lang), grams: g, kcal100: FOODS[k][1] })) });
export const menuText = (x, lang) => Object.entries(x.g).map(([k, g]) => `${foodName(k, lang)} ${g}\u00a0g`).join(", ");
export const menuKcal = mealKcalOf;

export function openProgram(c) {
  const { dlg: d, lang, word, tr, esc } = c, H = (k, v) => esc(word(k, v)), num = (v, n = 0) => v.toLocaleString(lang, { maximumFractionDigits: n });
  let s = c.settings ? cleanSettings(c.settings) : defaults("fit", "week"), week = [], picks = weekPicks(), open = 0, adding = null;
  if (s.goal === "lose" && c.noLose) s = defaults("fit", s.span, s);
  const name = (k) => word("pg_" + k), one = () => s.span === "day", offs = () => (one() ? [0] : s.days), len = () => ({ day: 1, week: 7, month: 28 })[s.span], keyAt = (i) => addDays(c.start, i), rest = (i) => !offs().includes(i);
  const step = (r, by) => { let ok = false; for (let i = 0; i < stepOf(s); i++) ok = adjust(week, r, by, s, c.dose) || ok; return ok; };
  const make = () => { week = weekSessions(s, c.dose); adding = null; for (const [r, n] of Object.entries(s.more)) for (let i = 0; i < Math.abs(n); i++) step(r, Math.sign(n)); };
  const sessionAt = (i) => (offs().includes(i) ? week[offs().indexOf(i)] || [] : []);
  const aimAt = (i) => c.energy(TEMPLATES[s.goal].food, sessionKcal(sessionAt(i), c.massKg));
  const menuAt = (i) => { const a = aimAt(i); return dayMenu(picks[i % 7], s.diet, { kcal: a.kcal, protein: a.protein_g }); };
  const dayLabel = (i) => dateOf(keyAt(i)).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  const seg = (id, list, on) => `<div class="pgSeg" role="group" style="--n:${list.length}">${list.map(([k, t]) => `<button type="button" data-${id}="${k}" aria-pressed="${k === on}">${esc(t)}</button>`).join("")}</div>`;
  const isHold = (a) => a === "plank" || a === "sideplank";

  const volHTML = () => {
    const got = setsOf(week), f = one() ? 2 : 1, cant = untrained(s.kit);
    return `<p class="pgNote">${H(one() ? "pgVolDay" : "pgVolNote")}</p><div class="pgFig volFig">${c.figure((r) => (r in got ? c.colour(got[r] * f) : null))}</div>
      <div class="volScale"><i style="background:linear-gradient(90deg, var(--b0), var(--b1) 30%, var(--b1) 50%, var(--b2) 65%, var(--b3) 80%)"></i><div>${[["Low", 12], ["Good", 8], ["Much", 12], ["Over", 8]].map(([k, n]) => `<span style="flex:${n}">${H("ld" + k)}</span>`).join("")}</div></div>
      <div class="pgVol">${TRAIN_REGIONS.map((r) => { const n = got[r], nm = tr("bm_" + r), no = cant.includes(r); return `<div><span>${esc(nm)}</span><i><u style="width:${Math.min(100, n * f / 40 * 100).toFixed(1)}%;background:${c.colour(n * f)}"></u></i><b>${no ? "\u2013" : num(n)}</b>
        <button type="button" data-less="${r}" aria-label="${H("pgLess", { what: nm })}"${no || !n ? " disabled" : ""}>\u2212</button><button type="button" data-more="${r}" aria-label="${H("pgMore", { what: nm })}"${no || n * f >= 40 ? " disabled" : ""}>+</button></div>`; }).join("")}</div>
      ${cant.length ? `<p class="pgNote">${H("pgCant", { what: cant.map((r) => tr("bm_" + r)).join(", ") })}</p>` : ""}`;
  };
  const itemHTML = (it, di, i) => `<li><span class="exPic">${MOVES[it.activity] ? drawMove(it.activity, Math.floor(frameCount(it.activity) / 2)) : ""}</span><span class="pgName">${esc(tr(it.activity))}<small>${esc(c.regions(it.activity))}</small></span>
    <span class="pgDose"><button type="button" data-set="${di},${i},-1" aria-label="${H("pgSetLess", { what: tr(it.activity) })}">\u2212</button><b>${it.sets}</b><button type="button" data-set="${di},${i},1" aria-label="${H("pgSetMore", { what: tr(it.activity) })}">+</button><em>\u00d7</em>${isHold(it.activity) ? `<em>${H("pgHold")}</em>` : `<input type="number" inputmode="numeric" min="1" max="100" value="${it.reps}" data-rep="${di},${i}" aria-label="${esc(`${tr(it.activity)}, ${tr("reps")}`)}">`}${it.kg ? `<em>${num(it.kg, 1)} kg</em>` : ""}</span><button type="button" class="pgX" data-drop="${di},${i}" aria-label="${H("plDrop", { what: tr(it.activity) })}">\u00d7</button></li>`;
  const dayHTML = (i) => {
    const on = open === i, L = sessionAt(i), di = offs().indexOf(i), t = TEMPLATES[s.goal], sets = L.reduce((a, x) => a + x.sets, 0), menu = s.food ? menuAt(i) : [], kc = menu.reduce((a, m) => a + mealKcalOf(m), 0), busy = c.own.has(keyAt(i));
    const sum = [L.length ? word("pgSum", { n: L.length, m: sets }) : rest(i) && t.move ? word("pgMove_" + t.move, { n: t.min }) : word("pgRest"), s.food ? `${num(Math.round(kc / 10) * 10)} kcal` : ""].filter(Boolean).join(" \u00b7 ");
    return `<div class="pgDay${on ? " on" : ""}"><button type="button" data-day="${i}" aria-expanded="${on}"><span><b>${esc(dayLabel(i))}</b><small>${esc(sum)}</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>${!on ? "" : `<div class="pgIn">
      ${busy ? `<p class="pgNote">${H("pgOwn")}</p>` : ""}
      ${L.length ? `<ul class="pgItems">${L.map((it, k) => itemHTML(it, di, k)).join("")}</ul>` : ""}
      ${di >= 0 && L.length < 12 ? (adding === di ? `<select id="pgAdd" aria-label="${H("pgAddEx")}"><option value="">${H("pgPick")}</option>${exercisesFor("gym").filter((a) => !L.some((x) => x.activity === a)).map((a) => `<option value="${a}">${esc(tr(a))}</option>`).join("")}</select>` : `<button type="button" class="pgLink" data-adding="${di}">+ ${H("pgAddEx")}</button>`) : ""}
      ${menu.length ? `<ul class="pgMeals">${menu.map((m) => `<li><span class="pgMeal">${drawMeal(menuBuild(m, lang))}</span><span class="pgName">${H("pgS_" + m.s)}: ${esc(mealName(m.m, lang))}<small>${esc(menuText(m, lang))}</small><small>${num(mealKcalOf(m))} kcal \u00b7 ${esc(c.macro[0])} ${num(mealProteinOf(m))} g</small></span><button type="button" class="pgSwap" data-swap="${i % 7},${m.s}" aria-label="${H("pgSwap", { what: word("pgS_" + m.s) })}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2M20 3v5h-5M4 21v-5h5"/></svg></button></li>`).join("")}</ul>` : ""}</div>`}</div>`;
  };
  const foodHTML = () => { const kind = TEMPLATES[s.goal].food, a = aimAt(offs()[0]), r = Array.from({ length: 7 }, (_, i) => i).find(rest), b = !one() && r != null ? aimAt(r) : null, line = (x) => `${num(Math.round(x.kcal / 10) * 10)} kcal \u00b7 ${c.macro[0]} ${x.protein_g} g \u00b7 ${c.macro[1]} ${x.carb_g} g \u00b7 ${c.macro[2]} ${x.fat_g} g`;
    return `<label class="pgCheck"><input type="checkbox" id="pgFood"${s.food ? " checked" : ""}><span>${H("pgFood")}</span></label>${!s.food ? "" : `${seg("diet", [["all", word("pgAll")], ["veg", word("pgVeg")]], s.diet)}
      <p class="pgKcal"><b>${H("pgTrainDay")}</b> ${esc(line(a))}</p>${b ? `<p class="pgKcal"><b>${H("pgRestDay")}</b> ${esc(line(b))}</p>` : ""}<p class="pgNote">${[a.general ? H("pgGeneral") : "", c.goalNow.set && c.goalNow.goal !== kind || !c.goalNow.set ? H("pgGoalSet", { goal: c.goalText(kind) }) : "", H("pgFoodNote")].filter(Boolean).join(" ")}</p>`}`; };
  function paint(focus) {
    const sc = d.querySelector(".pgScroll"), top = sc?.scrollTop || 0;
    d.innerHTML = `<div class="pgScroll"><div class="gHead"><h2 id="pgTitle">${H("pgH")}</h2><button type="button" class="pgClose" aria-label="${esc(c.close)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      ${seg("span", SPANS.map((k) => [k, word("pgSpan_" + k)]), s.span)}<p class="pgNote">${H("pgFrom", { from: dayLabel(0), to: dayLabel(len() - 1), n: len() })}</p>
      <h3>${H("pgGoal")}</h3><div class="pgGoals" role="group">${GOAL_IDS.map((k) => `<button type="button" data-goal="${k}" aria-pressed="${k === s.goal}"${k === "lose" && c.noLose ? " disabled" : ""}><b>${esc(name(k))}</b><small>${H("pgd_" + k)}</small></button>`).join("")}</div>${c.noLose ? `<p class="pgNote">${H("pgNoLose")}</p>` : ""}
      ${one() ? "" : `<h3>${H("pgDays")}</h3><div class="pgDays" role="group">${Array.from({ length: 7 }, (_, i) => `<button type="button" data-on="${i}" aria-pressed="${s.days.includes(i)}" aria-label="${esc(dateOf(keyAt(i)).toLocaleDateString([], { weekday: "long" }))}">${esc(dateOf(keyAt(i)).toLocaleDateString([], { weekday: "short" }).replace(".", "").slice(0, 3))}</button>`).join("")}</div>`}
      <h3>${H("pgKit")}</h3>${seg("kit", ["none", "bar", "gym"].map((k) => [k, word("pgKit_" + k)]), s.kit)}
      <h3>${H("pgVolH")}</h3>${volHTML()}
      <h3>${H("pgFoodH")}</h3>${foodHTML()}
      <h3>${H("pgPlanH")}</h3><p class="pgNote">${H(s.span === "month" ? "pgMonth" : "pgEdit")}</p>${Array.from({ length: one() ? 1 : 7 }, (_, i) => dayHTML(i)).join("")}<p class="pgNote">${H("pgSafe")}</p></div>
      <div class="pgFoot"><button type="button" id="pgSave"${week.some((x) => x.length) ? "" : " disabled"}>${H("pgSave")}</button></div>`;
    d.querySelector(".pgScroll").scrollTop = top; wire(); if (focus) d.querySelector(focus)?.focus({ preventScroll: true });
  }
  const at = (x) => x.split(",").map((v) => (/^-?\d+$/.test(v) ? +v : v));
  function wire() {
    const on = (attr, fn) => { for (const b of d.querySelectorAll(`[data-${attr}]`)) b.onclick = () => { const v = b.getAttribute("data-" + attr); fn(v); }; }, redo = (f) => { make(); paint(f); };
    d.querySelector(".pgClose").onclick = () => d.close();
    on("span", (v) => { s.span = v; open = 0; redo(`[data-span="${v}"]`); });
    on("goal", (v) => { s = { ...defaults(v, s.span, s) }; redo(`[data-goal="${v}"]`); });
    on("on", (v) => { const i = +v, L = s.days.includes(i) ? s.days.filter((x) => x !== i) : [...s.days, i].sort(); if (!L.length) return; s.days = L; redo(`[data-on="${v}"]`); });
    on("kit", (v) => { s.kit = v; redo(`[data-kit="${v}"]`); });
    on("diet", (v) => { s.diet = v; paint(`[data-diet="${v}"]`); });
    const nudge = (r, by) => { if (step(r, by)) s.more = { ...s.more, [r]: (s.more[r] || 0) + by }; };
    on("more", (r) => { nudge(r, 1); paint(`[data-more="${r}"]`); }); on("less", (r) => { nudge(r, -1); paint(`[data-less="${r}"]`); });
    for (const g of d.querySelectorAll(".pgFig g[data-region]")) if (TRAIN_REGIONS.includes(g.dataset.region) && !untrained(s.kit).includes(g.dataset.region)) { g.style.cursor = "pointer"; g.onclick = () => { nudge(g.dataset.region, 1); paint(); }; }
    $("#pgFood").onchange = (e) => { s.food = e.target.checked; paint("#pgFood"); };
    on("day", (v) => { open = open === +v ? null : +v; adding = null; paint(`[data-day="${v}"]`); });
    on("set", (v) => { const [di, i, by] = at(v), it = week[di][i]; it.sets = Math.max(1, Math.min(20, it.sets + by)); paint(`[data-set="${v}"]`); });
    for (const b of d.querySelectorAll("[data-rep]")) b.onchange = () => { const [di, i] = at(b.dataset.rep); week[di][i].reps = Math.max(1, Math.min(100, Math.round(+b.value) || 1)); b.value = week[di][i].reps; };
    on("drop", (v) => { const [di, i] = at(v); week[di].splice(i, 1); paint(`[data-day="${open}"]`); });
    on("adding", (v) => { adding = +v; paint("#pgAdd"); });
    if ($("#pgAdd")) $("#pgAdd").onchange = (e) => { if (!e.target.value) return; week[adding].push(newItem(e.target.value, s.goal, c.dose)); adding = null; paint(`[data-day="${open}"]`); };
    on("swap", (v) => { const [i, slot] = at(v); picks[i] = { ...picks[i], [slot]: picks[i][slot] + 1 }; paint(`[data-swap="${v}"]`); });
    $("#pgSave").onclick = () => {
      const days = [], t = TEMPLATES[s.goal];
      for (let i = 0; i < len(); i++) { const w = i % 7, L = one() ? week[0] : sessionAt(w), move = !one() && rest(w) && t.move;
        days.push({ key: keyAt(i), items: L.length ? (s.span === "month" ? inWeek(L, Math.floor(i / 7)) : L) : [], note: move ? word("pgMove_" + t.move, { n: t.min }) : "", meals: s.food ? menuAt(w).map(({ s: slot, m, g }) => ({ s: slot, m, g })) : null }); }
      c.save({ settings: s, days, food: s.food ? t.food : null }); d.close();
    };
  }
  const $ = (q) => d.querySelector(q);
  d.onclose = () => c.done?.(); d.onclick = (e) => { if (e.target === d) d.close(); };
  make(); paint(); if (!d.open) d.showModal(); d.querySelector(".pgClose").focus({ preventScroll: true });
}
