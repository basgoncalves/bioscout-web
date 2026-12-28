/* The full-screen page that records a walk, run or ride, and the one that shows a finished one. The numbers are
 * track.js's. What is being recorded is kept on this device every few seconds, so a reload or a closed tab comes
 * back paused, with everything up to then. */
import { pt } from "./profiletext.js";
import { KINDS, newTrack, seconds, pauseTrack, resumeTrack, addFix, toCardio, unpackRoute, mapSVG } from "./track.js";
import { pace } from "./cardio.js";

const KEY = "bioscout.track.v1";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const clock = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = (n) => String(n).padStart(2, "0"); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`; };
export const kmText = (m) => (m / 1000).toFixed(m < 1e5 ? 2 : 1);
/** Minutes per kilometre on foot, kilometres per hour on a bike. */
export function paceText(kind, sec, metres) {
  if (kind === "ride") return sec > 0 && metres >= 100 ? `${(metres / sec * 3.6).toFixed(1)} km/h` : "–";
  const p = pace(sec, metres); return p ? `${p} /km` : "–";
}
export const kindName = (c) => (KINDS.includes(c.kind) ? pt("k_" + c.kind) : c.sport || "");
export const osm = () => `<p class="osm">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></p>`;
const cells = (sec, metres, kind) => [[kmText(metres), pt("tKm")], [clock(sec), pt("tTime")], [paceText(kind, sec, metres), pt(kind === "ride" ? "tSpeed" : "tPace")]]
  .map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("");

export function draftOf(who) {
  try { const d = JSON.parse(localStorage.getItem(KEY)); return d && d.who === who && d.t && Array.isArray(d.t.segs) ? d : null; } catch { return null; }
}

export function makeTracker({ dlg, who, save, remove, changed }) {
  let t = null, watch = null, tick = null, lock = null, kind = "walk", owner = null, kept = 0, drawn = 0, acc = null, trouble = "";
  const keep = (force) => {
    if (!t || (!force && Date.now() - kept < 4000)) return; kept = Date.now();
    // Filed as paused now: if the page dies, the minutes after it are not training.
    const c = pauseTrack(structuredClone(t)); try { localStorage.setItem(KEY, JSON.stringify({ who: owner, t: c })); } catch { /* full */ }
  };
  const drop = () => { try { localStorage.removeItem(KEY); } catch { /* none */ } };
  const awake = async () => { try { if (t?.since != null && !lock && document.visibilityState === "visible") { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } } catch { /* not offered */ } };
  const listen = () => {
    if (watch != null) return;
    if (!navigator.geolocation) { trouble = "tNoGps"; return; }
    watch = navigator.geolocation.watchPosition((g) => {
      acc = g.coords.accuracy; trouble = acc > 40 ? "tWeak" : "";
      if (t && addFix(t, { lat: g.coords.latitude, lon: g.coords.longitude, acc, time: Date.now() })) keep();
      paint();
    }, (e) => {
      trouble = e.code === 1 ? "tDenied" : "tWeak";
      if (e.code === 1) { quiet(); if (t && !t.segs.flat().length) { t = null; drop(); clearInterval(tick); choose(); return; } if (t) { pauseTrack(t); live(); } }
      paint();
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  };
  const quiet = () => { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; };
  const stop = () => { quiet(); clearInterval(tick); tick = null; lock?.release().catch(() => {}); lock = null; };
  const $ = (s) => dlg.querySelector(s);
  const close = () => { stop(); t = null; if (dlg.open) dlg.close(); changed(); };

  function choose() {
    dlg.innerHTML = `<div class="tkHead"><h2>${esc(pt("tNew"))}</h2><button type="button" class="pfText" data-do="close">${esc(pt("tClose"))}</button></div>
      <div class="tkKinds" role="group" aria-label="${esc(pt("tNew"))}">${KINDS.map((k) => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${esc(pt("k_" + k))}</button>`).join("")}</div>
      ${trouble ? `<p class="tkWarn" role="alert">${esc(pt(trouble))}</p>` : ""}
      <button type="button" class="tkMain" data-do="start">${esc(pt("tStart"))}</button>
      <p class="sub">${esc(pt("tKeep"))}</p><p class="sub">${esc(pt("tPriv"))}</p>`;
  }
  function live() {
    const on = t.since != null;
    dlg.innerHTML = `<div class="tkHead"><h2>${esc(pt("k_" + t.kind))}</h2><span class="sub" id="tkState"></span>${on ? "" : `<button type="button" class="pfText" data-do="close">${esc(pt("tClose"))}</button>`}</div>
      <div class="tkNums"></div><div class="tkMap"></div>${osm()}
      <div class="tkBtns">${on ? `<button type="button" class="tkMain" data-do="pause">${esc(pt("tPause"))}</button>`
        : `<button type="button" class="tkMain" data-do="resume">${esc(pt("tResume"))}</button><button type="button" class="tkSide" data-do="finish">${esc(pt("tFinish"))}</button>`}</div>`;
    drawn = 0; paint();
  }
  function paint() {
    if (!t || !$(".tkNums") || !$("#tkState")) return;
    $(".tkNums").innerHTML = cells(seconds(t), t.metres, t.kind);
    $("#tkState").textContent = trouble && t.since != null ? pt(trouble) : t.since == null ? pt("tPaused") : t.segs.flat().length ? pt("tOn") : pt("tSearch");
    const pts = t.segs.flat().length;
    if (pts && (Date.now() - drawn > 5000 || !drawn)) { drawn = Date.now(); $(".tkMap").innerHTML = mapSVG(t.segs, { w: 400, h: 340, label: esc(pt("tMap")), live: true }); }
  }
  function done() {
    const c = toCardio(t, owner);
    dlg.innerHTML = `<div class="tkHead"><h2>${esc(pt("k_" + t.kind))}</h2></div><div class="tkNums">${cells(c.seconds, c.metres, c.kind)}</div>
      ${c.route ? `<div class="tkMap">${mapSVG(unpackRoute(c.route), { w: 400, h: 340, label: esc(pt("tMap")) })}</div>${osm()}` : `<p class="sub">${esc(pt("tNoRoute"))}</p>`}
      <div class="tkBtns"><button type="button" class="tkMain" data-do="save">${esc(pt("tSave"))}</button><button type="button" class="tkSide" data-do="resume">${esc(pt("tGoOn"))}</button></div>
      <button type="button" class="pfText tkDel" data-do="discard">${esc(pt("tDiscard"))}</button>`;
  }
  /** A finished one, from the log. */
  function show(c) {
    dlg._c = c;
    dlg.innerHTML = `<div class="tkHead"><h2>${esc(kindName(c))}</h2><button type="button" class="pfText" data-do="close">${esc(pt("tClose"))}</button></div>
      <p class="sub">${esc(new Date(c.at).toLocaleString([], { dateStyle: "full", timeStyle: "short" }))}</p>
      <div class="tkNums">${cells(c.seconds || 0, c.metres || 0, c.kind)}</div>
      ${c.route ? `<div class="tkMap">${mapSVG(unpackRoute(c.route), { w: 400, h: 400, label: esc(pt("tMap")) })}</div>${osm()}` : ""}
      <button type="button" class="pfText tkDel" data-do="delete">${esc(pt("tDelete"))}</button>`;
    dlg.showModal();
  }
  dlg.addEventListener("cancel", (e) => { if (t) e.preventDefault(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") keep(true); else { awake(); paint(); } });
  dlg.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.kind) { kind = b.dataset.kind; choose(); $(`[data-kind="${kind}"]`).focus(); return; }
    const go = { close, start: () => { trouble = ""; owner = who(); t = newTrack(kind); live(); listen(); tick = setInterval(paint, 1000); awake(); if (trouble) { t = null; stop(); choose(); } },
      pause: () => { pauseTrack(t); quiet(); keep(true); lock?.release().catch(() => {}); live(); },
      resume: () => { trouble = ""; resumeTrack(t); live(); listen(); clearInterval(tick); tick = setInterval(paint, 1000); awake(); },
      finish: done,
      save: () => { if (save(toCardio(t, owner))) { drop(); close(); } else b.insertAdjacentHTML("afterend", `<p class="tkWarn" role="alert">${esc(pt("rFull"))}</p>`); },
      // Two taps for what cannot be undone.
      discard: () => { if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = pt("tSure"); return; } drop(); close(); },
      delete: () => { if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = pt("tSure"); return; } remove(dlg._c); close(); } }[b.dataset.do];
    if (go) go();
  });
  return {
    open() {
      const d = draftOf(who()); trouble = "";
      if (d) { owner = d.who; t = d.t; kind = t.kind; live(); } else choose();
      dlg.showModal();
    }, show,
  };
}
