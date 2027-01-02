/* The fridge on the Nutrition page (fridgeIconHTML) and its window: what is in it, the shopping list, adding to either.
 * The logic is fridge.js. `c` in openFridge is what the page lends: { dlg, lang, word, esc, close, get, save, done, meal }. */
import { SHOPS, GROCERY, shopName, grocery, put, drop, setAmount, unpackBag, amountText, productsURL, readProducts, shelfURLs, filedAs, sortProducts } from "./fridge.js";
import { drawFood, foodName } from "./mealbuild.js";

const PACK = '<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M11 15L16 7H28L33 15V37H11z" fill="#9fb6c9" stroke="#1d232c" stroke-width="1.6" stroke-linejoin="round"/><path d="M11 15H33M15 22H29V30H15z" fill="#ffffffb0" stroke="#1d232c" stroke-width="1.4" stroke-linejoin="round"/></svg>';
/* A shop's sign: its initial on a colour of this app, not its logo. */
const SHOP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5"/></svg>';
export const shopBadge = (s) => `<span class="shB sh-${SHOPS.some(([k]) => k === s) ? s : "other"}" aria-hidden="true">${shopName(s) ? shopName(s)[0] : SHOP_ICON}</span>`;
export const foodPic = (x) => (x.key || x.pic ? drawFood(x.key || x.pic) : PACK);
/** The picture with the sign of the shop it is from. */
export const foodPicAt = (x) => `<span class="frAt">${foodPic(x)}${shopBadge(x.shop)}</span>`;

/** The small fridge right of the circles; a tap opens the window. */
export const fridgeIconHTML = (label) => `<button type="button" class="frIcon" data-fridge="in" aria-label="${label}"><svg viewBox="0 0 40 56" aria-hidden="true"><rect x="3" y="2" width="34" height="49" rx="7" fill="#c3ced8"/><path d="M3 20H37" stroke="#7f8b97" stroke-width="2.4"/><path d="M10 9.5V15M10 26V36" stroke="#55616d" stroke-width="3.2" stroke-linecap="round"/><path d="M9 52.5H14M26 52.5H31" stroke="#7f8b97" stroke-width="3.4" stroke-linecap="round"/></svg></button>`;

/* Answers are kept on the device for a month: quicker, they work without a connection, and the database is asked less. */
const KEEP = "bioscout.products.v1", MONTH = 30 * 864e5;
const kept = () => { try { return JSON.parse(localStorage.getItem(KEEP) || "{}") || {}; } catch { return {}; } };
function keep(k, list) { try { const all = kept(); all[k] = { at: Date.now(), list }; const old = Object.keys(all).sort((a, b) => all[a].at - all[b].at); for (const x of old.slice(0, Math.max(0, old.length - 40))) delete all[x]; localStorage.setItem(KEEP, JSON.stringify(all)); } catch { /* full: asked again next time */ } }
async function ask(url, shop) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 15000);
  try { const r = await fetch(url, { signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" }); return r.ok ? readProducts(await r.json(), shop) : null; } catch { return null; } finally { clearTimeout(t); }
}
/** Products of a shop: by a word, or for a usual food (`key`) by how it is filed, then by its German word when that gives little. */
async function findProducts(q, shop, key = null) {
  const k = `${shop}|${key || q.toLowerCase()}`, had = kept()[k]; if (had && Date.now() - had.at < MONTH) return had.list;
  let list = [], answered = false; const got = (L) => { if (L) { answered = true; list = list.concat(L); } return !!L?.length; };
  if (key) (await Promise.all(shelfURLs(key, shop).map((u) => ask(u, shop)))).forEach(got);
  if (list.length < 3) for (const u of productsURL(key ? filedAs(key)[1] : q, shop)) if (got(await ask(u, shop))) break;
  if (!answered) { if (had) return had.list; throw new Error("no answer"); }
  list = sortProducts(list); if (list.length) keep(k, list); return list;
}

export function openFridge(c, tab = "in") {
  const { dlg: d, lang, word, esc } = c, plate = (k) => foodName(k, lang), me = () => c.get() || {}, lists = () => ({ fridge: me().fridge || [], shopping: me().shopping || [] });
  let shop = SHOPS.some(([s]) => s === me().shopAt) ? me().shopAt : "billa", cat = "veg", q = "", found = null, busy = false, asked = "", note = "", food = null;      // food: the usual food whose brands are shown
  const add = (item) => { const L = lists(), one = { ...item, shop, g: item.pack || 100 }, key = tab === "in" ? "fridge" : "shopping"; c.save({ [key]: put(L[key], one), shopAt: shop }); note = word(tab === "in" ? "frAddedIn" : "frAddedBuy", { name: item.name }); };
  const shopText = (s) => shopName(s) || word("frOther");
  const num = (v) => v.toLocaleString(lang, { maximumFractionDigits: v < 0.1 ? 2 : 1 });
  const facts = (x) => { const u = `100 ${x.ml ? "ml" : "g"}`, m = x.m100 || [], L = [["nuFibre", 3], ["nuSugar", 4], ["nuSat", 5], ["nuSalt", 6]].filter(([, i]) => m[i] != null);
    return `<small>${esc([x.pack ? amountText(x.pack, x.ml, lang) : word("frNoPack"), x.kcal100 == null ? word("frNoKcal") : `${Math.round(x.kcal100)} kcal / ${u}`].join(" \u00b7 "))}</small>${x.m100 ? `<small>${esc(`${c.macro[0]} ${num(m[0])}\u00a0g \u00b7 ${c.macro[1]} ${num(m[1])}\u00a0g \u00b7 ${c.macro[2]} ${num(m[2])}\u00a0g`)}</small>${L.length ? `<small>${esc(L.map(([w, i]) => `${word(w)} ${num(m[i])}\u00a0g`).join(" \u00b7 "))}</small>` : ""}` : ""}`; };
  const foundHTML = () => `<ul class="frList web">${found.map((x, i) => `<li><span class="frPic">${foodPicAt({ ...x, pic: food })}</span><span class="frName">${x.brand ? `<em>${esc(x.brand)}</em>` : ""}${esc(x.brand && x.name.endsWith(`, ${x.brand}`) ? x.name.slice(0, -x.brand.length - 2) : x.name)}${facts(x)}</span><button type="button" class="frPlus" data-web="${i}" aria-label="${esc(word("frAdd", { name: x.name }))}">+</button></li>`).join("")}</ul>`;
  const srcHTML = () => `<p class="frSrc">${esc(word("frSrc", { shop: shopName(shop) }))} <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener noreferrer">Open Food Facts</a> (ODbL)</p>`;
  const row = (x, buy) => `<li data-id="${esc(x.id)}">${buy ? `<input type="checkbox"${x.got ? " checked" : ""} aria-label="${esc(x.name)}">` : ""}<span class="frPic">${foodPicAt(x)}</span><span class="frName">${esc(x.name)}${buy ? "" : `<small>${esc(shopText(x.shop))}</small>`}</span>
    <label class="frG"><input type="number" inputmode="numeric" min="1" max="20000" value="${x.g}" aria-label="${esc(`${x.name}, ${word("frAmount")}`)}"><u>${x.ml ? "ml" : "g"}</u></label><button type="button" class="frX" aria-label="${esc(word("frDrop", { name: x.name }))}">\u00d7</button></li>`;
  const listHTML = () => {
    const { fridge, shopping } = lists();
    if (tab === "in") return fridge.length ? `<ul class="frList">${fridge.map((x) => row(x)).join("")}</ul>` : `<p class="frNone">${esc(word("frNoneIn"))}</p>`;
    return shopping.length ? SHOPS.map(([s]) => [s, shopping.filter((x) => x.shop === s)]).filter(([, L]) => L.length).map(([s, L]) => `<h3>${shopBadge(s)}${esc(shopText(s))}</h3><ul class="frList buy">${L.map((x) => row(x, true)).join("")}</ul>`).join("") : `<p class="frNone">${esc(word("frNoneBuy"))}</p>`;
  };
  const addHTML = () => {
    if (food) { const g = grocery(food, lang, plate), name = shopName(shop);      // one food: what this shop has of it
      return `<button type="button" class="frBack"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>${esc(word("frBackTo"))}</button><h3>${shopBadge(shop)}${esc(word("frAtShop", { name: g.name, shop: name }))}</h3>
        ${busy ? `<p class="frWait" role="status">${esc(word("frBusy"))}</p>` : found?.length ? foundHTML() : `<p class="frWait">${esc(word(found ? "frNoneAt" : "frFail", { shop: name }))}</p>${found ? "" : `<button type="button" class="frAgain">${esc(word("frAgain"))}</button>`}`}
        <button type="button" class="frUsualOne">+ ${esc(word("frUsualOne", { name: g.name }))}</button><div class="frWeb">${srcHTML()}</div>`; }
    const low = q.trim().toLowerCase(), L = (low ? Object.values(GROCERY).flat() : GROCERY[cat]).map(([k]) => grocery(k, lang, plate)).filter((x) => !low || ["en", "pt", "de"].some((l) => `${grocery(x.key, l, (k) => foodName(k, l)).name} ${foodName(x.key, l)}`.toLowerCase().includes(low))), own = lists()[tab === "in" ? "fridge" : "shopping"], has = (x) => own.find((y) => (y.key || y.pic) === x.key && y.shop === shop && !y.got), name = shopName(shop);
    return `${low ? "" : `<div class="frCats" role="group" aria-label="${esc(word("frUsual"))}">${Object.keys(GROCERY).map((g) => `<button type="button" data-cat="${g}" aria-pressed="${g === cat}">${esc(word("frG_" + g))}</button>`).join("")}</div>`}
      ${L.length ? `<div class="frGrid">${L.map((x) => { const h = has(x); return `<button type="button" data-key="${x.key}"${h ? ' class="on"' : ""}>${drawFood(x.key)}<span>${esc(x.name)}</span><small>${h ? `\u2713 ${esc(amountText(h.g, x.ml, lang))}` : name ? `${esc(word("frBrands"))} \u203a` : `+ ${esc(amountText(x.pack, x.ml, lang))}`}</small></button>`; }).join("")}</div>` : ""}
      ${low ? `<button type="button" class="frOwn">+ ${esc(word("frOwn", { name: q.trim() }))}</button>` : ""}
      ${name ? `<div class="frWeb">${low.length > 1 && asked !== shop + low ? `<button type="button" class="frAsk"${busy ? " disabled" : ""}>${esc(word(busy ? "frBusy" : "frAsk", { shop: name }))}</button>` : ""}
        ${asked === shop + low && found ? (found.length ? `<h3>${esc(word("frFound", { shop: name }))}</h3>${foundHTML()}` : `<p>${esc(word("frNoFound", { shop: name }))}</p>`) : asked === shop + low && !busy ? `<p>${esc(word("frFail"))}</p><button type="button" class="frAsk">${esc(word("frAgain"))}</button>` : ""}
        ${srcHTML()}</div>` : ""}`;
  };
  const paintAdd = () => { d.querySelector(".frMore").innerHTML = addHTML(); wireAdd(); };
  const foot = () => { const { fridge, shopping } = lists(), n = shopping.filter((x) => x.got).length, f = d.querySelector(".frFoot");
    f.innerHTML = `<p role="status">${esc(note)}</p>${tab === "in" ? (fridge.length ? `<button type="button">${esc(word("frCook"))}</button>` : "") : shopping.length ? `<button type="button"${n ? "" : " disabled"}>${esc(n ? word(n === 1 ? "frMove1" : "frMove", { n }) : word("frTick"))}</button>` : ""}`;
    const b = f.querySelector("button"); if (b) b.onclick = () => { if (tab === "in") { d.close(); c.meal(); return; } const r = unpackBag(fridge, shopping); c.save({ fridge: r.fridge, shopping: r.shopping }); note = word("frMoved", { n: r.n }); tab = "in"; q = ""; food = null; build(); }; };
  const counts = () => { const L = lists(); d.querySelectorAll("[data-ft] b").forEach((b, i) => { b.textContent = [L.fridge, L.shopping][i].length || ""; }); };
  const paintList = () => { d.querySelector(".frHave").innerHTML = listHTML(); wireList(); foot(); counts(); };
  const wireList = () => { for (const li of d.querySelectorAll(".frHave li")) {
    const id = li.dataset.id, key = tab === "in" ? "fridge" : "shopping", box = li.querySelector(".frG input"), tick = li.querySelector('input[type="checkbox"]');
    box.onchange = () => { c.save({ [key]: setAmount(lists()[key], id, box.value) }); box.value = lists()[key].find((x) => x.id === id)?.g ?? box.value; paintAdd(); }; box.onfocus = () => box.select();
    li.querySelector(".frX").onclick = () => { c.save({ [key]: drop(lists()[key], id) }); note = ""; paintList(); paintAdd(); };
    if (tick) tick.onchange = () => { c.save({ shopping: lists().shopping.map((x) => { if (x.id !== id) return x; const { got: _, ...y } = x; return tick.checked ? { ...y, got: 1 } : y; }) }); note = ""; foot(); };
  } };
  const put1 = (item) => { const sc = d.querySelector(".frScroll"), y = d.querySelector(".frMore").getBoundingClientRect().top; add(item); paintList(); paintAdd(); sc.scrollTop += d.querySelector(".frMore").getBoundingClientRect().top - y; };      // what is under the finger stays there
  const wireAdd = () => {
    for (const b of d.querySelectorAll("[data-cat]")) b.onclick = () => { cat = b.dataset.cat; paintAdd(); d.querySelector(`[data-cat="${cat}"]`).focus({ preventScroll: true }); };
    for (const b of d.querySelectorAll("[data-key]")) b.onclick = () => { const k = b.dataset.key; if (shopName(shop)) { showFood(k); return; } put1(grocery(k, lang, plate)); d.querySelector(`[data-key="${k}"]`)?.focus({ preventScroll: true }); };
    for (const b of d.querySelectorAll("[data-web]")) b.onclick = () => { const i = b.dataset.web; put1(food ? { ...found[i], pic: food } : found[i]); d.querySelector(`[data-web="${i}"]`)?.focus({ preventScroll: true }); };
    if (food) { d.querySelector(".frBack").onclick = () => { const k = food; food = null; found = null; busy = false; paintAdd(); d.querySelector(`[data-key="${k}"]`)?.focus({ preventScroll: true }); }; d.querySelector(".frUsualOne").onclick = () => put1(grocery(food, lang, plate)); const again = d.querySelector(".frAgain"); if (again) again.onclick = () => showFood(food); }
    const own = d.querySelector(".frOwn"); if (own) own.onclick = () => put1({ name: q.trim(), pack: 100 });
    for (const b of d.querySelectorAll(".frAsk")) b.onclick = async () => { const s = shop, w = q.trim(), k = s + w.toLowerCase(); busy = true; found = null; asked = ""; paintAdd(); let got = null; try { got = await findProducts(w, s); } catch { /* said below */ } busy = false; if (!d.open) return; if (shop + q.trim().toLowerCase() === k) { found = got; asked = k; } paintAdd(); };
  };
  async function showFood(k) {
    const s = shop; food = k; found = null; busy = true; asked = ""; paintAdd(); d.querySelector(".frBack").focus({ preventScroll: true }); d.querySelector(".frAddH").scrollIntoView({ block: "start" });
    let got = null; try { got = await findProducts("", s, k); } catch { /* said in the list */ }
    if (!d.open || food !== k || shop !== s) return; busy = false; found = got; paintAdd();
  }
  const pickHTML = () => `<button type="button" class="frPick" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(`${word("frWhere")} ${shopText(shop)}`)}">${shopBadge(shop)}<span>${esc(shopText(shop))}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><div class="frMenu" role="listbox" aria-label="${esc(word("frWhere"))}" hidden>${SHOPS.map(([s]) => `<button type="button" role="option" data-shop="${s}" aria-selected="${s === shop}">${shopBadge(s)}<span>${esc(shopText(s))}</span></button>`).join("")}</div>`;
  function paintPick() {
    const box = d.querySelector(".frShop"); box.innerHTML = pickHTML(); const b = box.querySelector(".frPick"), m = box.querySelector(".frMenu"), L = [...m.children];
    const open = (on) => { m.hidden = !on; b.setAttribute("aria-expanded", String(on)); if (on) { (L.find((x) => x.dataset.shop === shop) || L[0]).focus({ preventScroll: true }); m.scrollIntoView({ block: "nearest" }); } };
    b.onclick = () => open(m.hidden);
    box.onkeydown = (e) => { if (m.hidden) return; const i = L.indexOf(document.activeElement); if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); open(false); b.focus(); } else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); L[(i + (e.key === "ArrowDown" ? 1 : L.length - 1)) % L.length].focus(); } };
    box.onfocusout = (e) => { if (!m.hidden && !box.contains(e.relatedTarget)) open(false); };
    for (const x of L) x.onclick = () => { shop = x.dataset.shop; c.save({ shopAt: shop }); paintPick(); d.querySelector(".frPick").focus({ preventScroll: true }); found = null; asked = ""; if (food && shopName(shop)) showFood(food); else { food = null; busy = false; paintAdd(); } };
  }
  function build() {
    d.innerHTML = `<div class="frScroll"><div class="gHead"><h2 id="frTitle">${esc(word("frH"))}</h2><button type="button" class="frClose" aria-label="${esc(c.close)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="frTabs" role="group">${[["in", "frTabIn"], ["buy", "frBuy"]].map(([k, w]) => `<button type="button" data-ft="${k}" aria-pressed="${k === tab}">${esc(word(w))} <b></b></button>`).join("")}</div>
      <div class="frHave"></div>
      <h3 class="frAddH">${esc(word(tab === "in" ? "frAddIn" : "frAddBuy"))}</h3><p class="frLab">${esc(word("frWhere"))}</p><div class="frShop"></div>
      <form class="frFind"><input type="search" maxlength="60" autocomplete="off" enterkeyhint="search" placeholder="${esc(word("frFind"))}" aria-label="${esc(word("frFind"))}"></form><div class="frMore"></div></div><div class="frFoot"></div>`;
    const box = d.querySelector(".frFind input"); box.value = q;
    box.oninput = () => { q = box.value; food = null; busy = false; paintAdd(); }; d.querySelector(".frFind").onsubmit = (e) => { e.preventDefault(); box.blur(); d.querySelector(".frAsk")?.click(); };
    d.querySelector(".frClose").onclick = () => d.close();
    for (const b of d.querySelectorAll("[data-ft]")) b.onclick = () => { if (tab === b.dataset.ft) return; tab = b.dataset.ft; note = q = ""; food = null; build(); d.querySelector(`[data-ft="${tab}"]`).focus({ preventScroll: true }); };
    paintPick();
    paintList(); paintAdd();
  }
  d.onclose = () => c.done(); d.onclick = (e) => { if (e.target === d) d.close(); };
  build(); if (!d.open) d.showModal(); d.querySelector(".frClose").focus({ preventScroll: true });
}
