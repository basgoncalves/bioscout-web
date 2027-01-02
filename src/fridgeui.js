/* The fridge on the Nutrition page (fridgeCardHTML) and its window: what is in it, the shopping list, adding to either.
 * The logic is fridge.js. `c` in openFridge is what the page lends: { dlg, lang, word, esc, close, get, save, done, meal }. */
import { SHOPS, GROCERY, shopName, grocery, put, drop, setAmount, unpackBag, amountText, productsURL, readProducts } from "./fridge.js";
import { drawFood, foodName } from "./mealbuild.js";

const PACK = '<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M11 15L16 7H28L33 15V37H11z" fill="#9fb6c9" stroke="#1d232c" stroke-width="1.6" stroke-linejoin="round"/><path d="M11 15H33M15 22H29V30H15z" fill="#ffffffb0" stroke="#1d232c" stroke-width="1.4" stroke-linejoin="round"/></svg>';
export const foodPic = (x) => (x.key ? drawFood(x.key) : PACK);

export function fridgeCardHTML(fridge, shopping, word, esc) {
  const shelves = [0, 1, 2].map((i) => fridge.slice(i * 3, i * 3 + 3)), left = shopping.length, n = fridge.length;
  return `<div class="frCard"><button type="button" class="frBox" data-fridge="in" aria-label="${esc(`${word("frH")}: ${word(n === 1 ? "frN1" : "frN", { n })}`)}"><span class="frIn">${shelves.map((s) => `<span>${s.map(foodPic).join("")}</span>`).join("")}</span><i></i></button>
    <div class="frSide"><p>${esc(n ? word(n === 1 ? "frN1" : "frN", { n }) : word("frEmpty"))}</p>
      <button type="button" data-fridge="in">${esc(word("frOpen"))}</button><button type="button" data-fridge="buy">${esc(word("frBuy"))}${left ? ` <b>${left}</b>` : ""}</button>${n ? `<button type="button" class="frCook" data-fridge="meal">${esc(word("frCook"))}</button>` : ""}</div></div>`;
}

const FOUND = new Map();                   // searches of this visit, so that the same one is not asked twice
async function findProducts(q, shop) {
  const k = shop + "|" + q.toLowerCase(); if (FOUND.has(k)) return FOUND.get(k);
  let none = null;
  for (const url of productsURL(q, shop)) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 12000);
    try { const r = await fetch(url, { signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" }); if (!r.ok) continue; const L = readProducts(await r.json(), shop); if (L.length) { FOUND.set(k, L); return L; } none = L; } catch { /* the next one */ } finally { clearTimeout(t); }
  }
  if (!none) throw new Error("no answer"); FOUND.set(k, none); return none;
}

export function openFridge(c, tab = "in") {
  const { dlg: d, lang, word, esc } = c, plate = (k) => foodName(k, lang), me = () => c.get() || {}, lists = () => ({ fridge: me().fridge || [], shopping: me().shopping || [] });
  let shop = SHOPS.some(([s]) => s === me().shopAt) ? me().shopAt : "billa", cat = "veg", q = "", found = null, busy = false, asked = "", note = "";
  const add = (item) => { const L = lists(), one = { ...item, shop, g: item.pack || 100 }, key = tab === "in" ? "fridge" : "shopping"; c.save({ [key]: put(L[key], one), shopAt: shop }); note = word(tab === "in" ? "frAddedIn" : "frAddedBuy", { name: item.name }); };
  const shopText = (s) => shopName(s) || word("frOther");
  const row = (x, buy) => `<li data-id="${esc(x.id)}">${buy ? `<input type="checkbox"${x.got ? " checked" : ""} aria-label="${esc(x.name)}">` : ""}<span class="frPic">${foodPic(x)}</span><span class="frName">${esc(x.name)}${buy ? "" : `<small>${esc(shopText(x.shop))}</small>`}</span>
    <label class="frG"><input type="number" inputmode="numeric" min="1" max="20000" value="${x.g}" aria-label="${esc(`${x.name}, ${word("frAmount")}`)}"><u>${x.ml ? "ml" : "g"}</u></label><button type="button" class="frX" aria-label="${esc(word("frDrop", { name: x.name }))}">\u00d7</button></li>`;
  const listHTML = () => {
    const { fridge, shopping } = lists();
    if (tab === "in") return fridge.length ? `<ul class="frList">${fridge.map((x) => row(x)).join("")}</ul>` : `<p class="frNone">${esc(word("frNoneIn"))}</p>`;
    return shopping.length ? SHOPS.map(([s]) => [s, shopping.filter((x) => x.shop === s)]).filter(([, L]) => L.length).map(([s, L]) => `<h3>${esc(shopText(s))}</h3><ul class="frList buy">${L.map((x) => row(x, true)).join("")}</ul>`).join("") : `<p class="frNone">${esc(word("frNoneBuy"))}</p>`;
  };
  const addHTML = () => {
    const low = q.trim().toLowerCase(), L = (low ? Object.values(GROCERY).flat() : GROCERY[cat]).map(([k]) => grocery(k, lang, plate)).filter((x) => !low || ["en", "pt", "de"].some((l) => `${grocery(x.key, l, (k) => foodName(k, l)).name} ${foodName(x.key, l)}`.toLowerCase().includes(low))), own = lists()[tab === "in" ? "fridge" : "shopping"], has = (x) => own.find((y) => y.key === x.key && y.shop === shop && !y.got), name = shopName(shop);
    return `${low ? "" : `<div class="frCats" role="group" aria-label="${esc(word("frUsual"))}">${Object.keys(GROCERY).map((g) => `<button type="button" data-cat="${g}" aria-pressed="${g === cat}">${esc(word("frG_" + g))}</button>`).join("")}</div>`}
      ${L.length ? `<div class="frGrid">${L.map((x) => { const h = has(x); return `<button type="button" data-key="${x.key}"${h ? ' class="on"' : ""}>${drawFood(x.key)}<span>${esc(x.name)}</span><small>${h ? "\u2713 " : "+ "}${esc(amountText(h ? h.g : x.pack, x.ml, lang))}</small></button>`; }).join("")}</div>` : ""}
      ${low ? `<button type="button" class="frOwn">+ ${esc(word("frOwn", { name: q.trim() }))}</button>` : ""}
      ${name ? `<div class="frWeb">${low.length > 1 && asked !== shop + low ? `<button type="button" class="frAsk"${busy ? " disabled" : ""}>${esc(word(busy ? "frBusy" : "frAsk", { shop: name }))}</button>` : ""}
        ${asked === shop + low && found ? (found.length ? `<h3>${esc(word("frFound", { shop: name }))}</h3><ul class="frList web">${found.map((x, i) => `<li><span class="frPic">${PACK}</span><span class="frName">${esc(x.name)}<small>${esc([x.pack ? amountText(x.pack, x.ml, lang) : word("frNoPack"), x.kcal100 == null ? word("frNoKcal") : `${Math.round(x.kcal100)} kcal / 100 ${x.ml ? "ml" : "g"}`].join(", "))}</small></span><button type="button" class="frPlus" data-web="${i}" aria-label="${esc(word("frAdd", { name: x.name }))}">+</button></li>`).join("")}</ul>` : `<p>${esc(word("frNoFound", { shop: name }))}</p>`) : asked === shop + low && !busy ? `<p>${esc(word("frFail"))}</p><button type="button" class="frAsk">${esc(word("frAgain"))}</button>` : ""}
        <p class="frSrc">${esc(word("frSrc", { shop: name }))} <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener noreferrer">Open Food Facts</a> (ODbL)</p></div>` : ""}`;
  };
  const paintAdd = () => { d.querySelector(".frMore").innerHTML = addHTML(); wireAdd(); };
  const foot = () => { const { fridge, shopping } = lists(), n = shopping.filter((x) => x.got).length, f = d.querySelector(".frFoot");
    f.innerHTML = `<p role="status">${esc(note)}</p>${tab === "in" ? (fridge.length ? `<button type="button">${esc(word("frCook"))}</button>` : "") : shopping.length ? `<button type="button"${n ? "" : " disabled"}>${esc(n ? word(n === 1 ? "frMove1" : "frMove", { n }) : word("frTick"))}</button>` : ""}`;
    const b = f.querySelector("button"); if (b) b.onclick = () => { if (tab === "in") { d.close(); c.meal(); return; } const r = unpackBag(fridge, shopping); c.save({ fridge: r.fridge, shopping: r.shopping }); note = word("frMoved", { n: r.n }); tab = "in"; q = ""; build(); }; };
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
    for (const b of d.querySelectorAll("[data-key]")) b.onclick = () => { const k = b.dataset.key; put1(grocery(k, lang, plate)); d.querySelector(`[data-key="${k}"]`)?.focus({ preventScroll: true }); };
    for (const b of d.querySelectorAll("[data-web]")) b.onclick = () => { const i = b.dataset.web; put1(found[i]); d.querySelector(`[data-web="${i}"]`)?.focus({ preventScroll: true }); };
    const own = d.querySelector(".frOwn"); if (own) own.onclick = () => put1({ name: q.trim(), pack: 100 });
    for (const b of d.querySelectorAll(".frAsk")) b.onclick = async () => { const s = shop, w = q.trim(), k = s + w.toLowerCase(); busy = true; found = null; asked = ""; paintAdd(); let got = null; try { got = await findProducts(w, s); } catch { /* said below */ } busy = false; if (!d.open) return; if (shop + q.trim().toLowerCase() === k) { found = got; asked = k; } paintAdd(); };
  };
  function build() {
    d.innerHTML = `<div class="frScroll"><div class="gHead"><h2 id="frTitle">${esc(word("frH"))}</h2><button type="button" class="frClose" aria-label="${esc(c.close)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="frTabs" role="group">${[["in", "frTabIn"], ["buy", "frBuy"]].map(([k, w]) => `<button type="button" data-ft="${k}" aria-pressed="${k === tab}">${esc(word(w))} <b></b></button>`).join("")}</div>
      <div class="frHave"></div>
      <h3 class="frAddH">${esc(word(tab === "in" ? "frAddIn" : "frAddBuy"))}</h3><p class="frLab">${esc(word("frWhere"))}</p><div class="frShops" role="group" aria-label="${esc(word("frWhere"))}">${SHOPS.map(([s]) => `<button type="button" data-shop="${s}" aria-pressed="${s === shop}">${esc(shopText(s))}</button>`).join("")}</div>
      <form class="frFind"><input type="search" maxlength="60" autocomplete="off" enterkeyhint="search" placeholder="${esc(word("frFind"))}" aria-label="${esc(word("frFind"))}"></form><div class="frMore"></div></div><div class="frFoot"></div>`;
    const box = d.querySelector(".frFind input"); box.value = q;
    box.oninput = () => { q = box.value; paintAdd(); }; d.querySelector(".frFind").onsubmit = (e) => { e.preventDefault(); box.blur(); d.querySelector(".frAsk")?.click(); };
    d.querySelector(".frClose").onclick = () => d.close();
    for (const b of d.querySelectorAll("[data-ft]")) b.onclick = () => { if (tab === b.dataset.ft) return; tab = b.dataset.ft; note = q = ""; build(); d.querySelector(`[data-ft="${tab}"]`).focus({ preventScroll: true }); };
    for (const b of d.querySelectorAll("[data-shop]")) b.onclick = () => { shop = b.dataset.shop; for (const x of d.querySelectorAll("[data-shop]")) x.setAttribute("aria-pressed", String(x === b)); paintAdd(); };
    paintList(); paintAdd();
  }
  d.onclose = () => c.done(); d.onclick = (e) => { if (e.target === d) d.close(); };
  build(); if (!d.open) d.showModal(); d.querySelector(".frClose").focus({ preventScroll: true });
}
