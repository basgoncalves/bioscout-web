/* The training videos of one day: found in the phone's camera folder, or picked from the gallery and sorted by the
 * day they were filmed.
 *
 * A web page cannot look through the gallery. What it can do, in Chrome on Android and on computers, is keep the
 * folder the person chose once (its handle is kept in IndexedDB) and list it again later. Everywhere else (iPhone,
 * Firefox) the person picks in the gallery and the date only sorts what was picked. Nothing leaves the device. */
const VID = /\.(mp4|mov|m4v|webm|mkv|3gp|avi|mpe?g)$/i;
const p2 = (n) => String(n).padStart(2, "0");
export const localDay = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
/** When a file name says it was filmed: {t, time} or null. Pixel names (PXL_) are in UTC, the others in local time;
 *  WhatsApp names (VID-20261207-WA0001) carry the day only. */
export function nameDate(name) {
  const m = String(name).match(/(?:^|\D)(20\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_. T]*(?:at )?([01]\d|2[0-3])[-_.:h]?([0-5]\d)[-_.:m]?([0-5]\d)?)?/);
  if (!m) return null;
  const a = [+m[1], +m[2] - 1, +m[3], +(m[4] ?? 12), +(m[5] ?? 0), +(m[6] ?? 0)];
  const d = /^PXL_/i.test(name) && m[4] != null ? new Date(Date.UTC(...a)) : new Date(...a);
  return Number.isNaN(+d) ? null : { t: +d, time: m[4] != null };
}
/** The recording time an MP4 or MOV carries (mvhd, seconds since 1904 in UTC), or null. Reads headers only. */
export async function movieDate(file) {
  try {
    const at = async (o, n) => new DataView(await file.slice(o, o + n).arrayBuffer());
    const walk = async (o, end, want) => {
      for (let k = 0; o + 8 <= end && k < 64; k++) {
        const v = await at(o, 16); if (v.byteLength < 8) return null;
        let size = v.getUint32(0), head = 8; const type = String.fromCharCode(v.getUint8(4), v.getUint8(5), v.getUint8(6), v.getUint8(7));
        if (size === 1) { if (v.byteLength < 16) return null; size = Number(v.getBigUint64(8)); head = 16; } else if (size === 0) size = end - o;
        if (size < head) return null;
        if (type === want) return [o + head, o + size];
        o += size;
      }
      return null;
    };
    const moov = await walk(0, file.size, "moov"); if (!moov) return null;
    /* iPhone: the filming time with its time zone is a text beside a named key. The gallery hands over a fresh copy whose
     * mvhd is the moment of copying, so this one goes first. */
    if (moov[1] - moov[0] < 16e6) {
      const t = new TextDecoder("latin1").decode(await file.slice(moov[0], moov[1]).arrayBuffer());
      const a = t.includes("com.apple.quicktime.creationdate") && t.match(/(20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?(Z|[+-]\d\d):?(\d\d)?/);
      const d = a ? Date.parse(a[1] + (a[2] === "Z" ? "Z" : `${a[2]}:${a[3] || "00"}`)) : NaN; if (d) return d;
    }
    const h = await walk(moov[0], moov[1], "mvhd"); if (!h) return null;
    const v = await at(h[0], 12), s = v.getUint8(0) === 1 ? Number(v.getBigUint64(4)) : v.getUint32(4), t = (s - 2082844800) * 1000;
    return t > Date.UTC(2005, 0, 1) && t < Date.now() + 864e5 ? t : null;
  } catch { return null; }
}
/** When a video was filmed: written in it, else in its name, else when the file was last saved. */
export async function filmedAt(file) {
  const n = nameDate(file.name), m = await movieDate(file);
  if (m && !(n && !n.time && localDay(new Date(m)) !== localDay(new Date(n.t)))) return m;
  return n ? n.t : file.lastModified || null;
}

/* --- the folder chosen once ----------------------------------------------------------------------------------- */
const db = (mode, fn) => new Promise((res, rej) => {
  const o = indexedDB.open("bioscout-folder", 1);
  o.onupgradeneeded = () => o.result.createObjectStore("f"); o.onerror = () => rej(o.error);
  o.onsuccess = () => { const t = o.result.transaction("f", mode), q = fn(t.objectStore("f")); t.oncomplete = () => { res(q.result); o.result.close(); }; t.onerror = () => rej(t.error); };
});
const hasPicker = () => typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
/* Without it, a file input that takes a folder does the same for one visit (Firefox and Samsung Internet on Android).
 * Not on iPhone: its folders are the Files app, and the videos are not in there. */
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const canFolder = () => typeof window !== "undefined" && !isIOS() && (hasPicker() || "webkitdirectory" in document.createElement("input"));
export const savedFolder = () => db("readonly", (s) => s.get("videos")).catch(() => null);
const keepFolder = (h) => db("readwrite", (s) => s.put(h, "videos")).catch(() => {});
export const forgetFolder = () => db("readwrite", (s) => s.delete("videos")).catch(() => {});
/** {file, t} when a video was filmed on `day`, else null. */
async function ofDay(name, get, day) {
  const n = nameDate(name);
  if (n && localDay(new Date(n.t)) !== day) return null;
  try {
    const f = await get(), t = n?.time ? n.t : n || Math.abs(f.lastModified - new Date(day + "T12:00")) < 2 * 864e5 ? await filmedAt(f) : null;
    return t && localDay(new Date(t)) === day ? { file: f, t } : null;
  } catch (e) { if (e?.name === "NotAllowedError") throw e; return null; }   // moved meanwhile
}
/** The same for a list of files (a folder taken by a file input). */
export async function filesOn(files, day) {
  const out = []; for (const f of files) if (VID.test(f.name)) { const h = await ofDay(f.name, async () => f, day); if (h) out.push(h); }
  return out.sort((a, b) => a.t - b.t);
}
/** The videos of `day` in a folder and the folders inside it. A name that carries another day is skipped unopened. */
export async function videosOn(dir, day, { onCount, stop } = {}) {
  const out = []; let seen = 0;
  const go = async (d, depth) => {
    for await (const h of d.values()) {
      if (stop?.()) return;
      if (h.kind === "directory") { if (depth < 2 && !h.name.startsWith(".")) await go(h, depth + 1); continue; }
      if (!VID.test(h.name)) continue;
      if (++seen % 25 === 0) onCount?.(seen);
      const hit = await ofDay(h.name, () => h.getFile(), day); if (hit) out.push(hit);
    }
  };
  await go(dir, 0);
  return out.sort((a, b) => a.t - b.t);
}

/* --- the window -------------------------------------------------------------------------------------------------- */
/** makeDayVideos(dialog, {pt, esc, moves, dayName, locale, analyse}) -> {open(day)}. `moves()` lists [value, label];
 *  `analyse(items)` gets [{file, t, move, kg}] in the order they were filmed. */
export function makeDayVideos(dlg, { pt, esc, moves, dayName, locale, analyse }) {
  let day = "", items = [], state = "ask", folder = null, count = 0, run = 0;
  const pick = document.createElement("input"); pick.type = "file"; pick.accept = "video/*"; pick.multiple = true; pick.hidden = true; pick.id = "dayVidFile";
  const box = document.createElement("div"); box.className = "dvBody"; dlg.replaceChildren(box, pick);   // inside: a modal window makes the rest of the page inert
  const dirIn = document.createElement("input"); dirIn.type = "file"; dirIn.multiple = true; dirIn.webkitdirectory = true; dirIn.hidden = true; dirIn.id = "dayVidDir"; dlg.append(dirIn);
  let denied = false;
  /* What was allowed once stays in use until the app is closed: no second question for another day, and none right after
   * choosing. {dir} from the folder window, or {files} from the folder input. */
  let live = null, noPicker = false; try { noPicker = localStorage.getItem("bioscout.nodirpicker") === "1"; } catch { /* private mode */ }
  const hm = (t) => new Date(t).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  const free = () => { for (const it of items) if (it.url) URL.revokeObjectURL(it.url); items = []; };
  const btn = (id, key, cls = "") => `<button type="button" id="${id}" class="${cls}">${esc(pt(key))}</button>`;
  function rowHTML(it, k) {
    const other = localDay(new Date(it.t)) !== day;
    return `<li data-k="${k}" class="${it.on ? "on" : ""}"><label class="dvRow"><input type="checkbox"${it.on ? " checked" : ""}><span class="dvPic">${it.pic ? `<img src="${it.pic}" alt="">` : ""}</span>
      <span class="dvTxt"><b>${esc(it.unk ? pt("dvVideo", { n: k + 1 }) : hm(it.t))}</b><small>${esc([other ? new Date(it.t).toLocaleDateString(locale(), { day: "numeric", month: "long" }) : "", it.unk ? pt("dvNoTime") : "", it.len ? `${Math.round(it.len)} s` : it.bad ? pt("dvBad") : ""].filter(Boolean).join(" · "))}</small></span></label>
      <div class="dvSet"${it.on ? "" : " hidden"}><label><span>${esc(pt("dvMove"))}</span><select>${moves().map(([v, l]) => `<option value="${esc(v)}"${v === it.move ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label><span>${esc(pt("dvKg"))}</span><input type="number" inputmode="decimal" min="0" max="500" step="0.5" value="${it.kg || ""}" placeholder="0"></label></div></li>`;
  }
  function paint() {
    const n = items.filter((x) => x.on).length, mine = items.filter((x) => localDay(new Date(x.t)) === day), rest = items.filter((x) => !mine.includes(x)), row = (x) => rowHTML(x, items.indexOf(x));
    const body = state === "scan" ? `<p class="dvLead" role="status">${esc(pt("dvScan"))}${count ? ` ${count}` : ""}</p>`
      : state === "list" ? `${mine.length ? `<ul class="dvList">${mine.map(row).join("")}</ul>` : `<p class="dvLead" role="status">${esc(pt("dvNone"))}</p>`}
        ${rest.length ? `<h3>${esc(pt("dvOther"))}</h3><ul class="dvList">${rest.map(row).join("")}</ul>` : ""}
        ${items.length ? `<button type="button" id="dvGo" class="dvMain"${n ? "" : " disabled"}>${esc(!n ? pt("dvTick") : n === 1 ? pt("dvGo1") : pt("dvGo", { n }))}</button>` : ""}`
      : `<p class="dvLead">${denied ? `<b>${esc(pt("dvDenied"))}</b> ` : ""}${esc(canFolder() ? pt(folder ? "dvAgain" : "dvAsk") : pt("dvAskPick", { day: dayName(day) }))}</p>`;
    const src = state === "scan" ? "" : canFolder()
      ? (state === "ask" ? (folder ? btn("dvLook", "dvLook", "dvMain") : btn("dvFolder", "dvFolder", "dvMain")) : btn("dvFolder", "dvFolder2")) + btn("dvPick", "dvAll", "dvText dvSmall")
      : btn("dvPick", "dvPick", state === "ask" ? "dvMain" : "");
    const top = dlg.scrollTop;
    box.innerHTML = `<h2 tabindex="-1">${esc(pt("dvTitle", { day: dayName(day) }))}</h2>${body}${src}${btn("dvSkip", state === "list" && items.length ? "dvClose" : "dvSkip", "dvText")}`;
    dlg.scrollTop = top; wire();
  }
  function wire() {
    const on = (id, fn) => { const b = dlg.querySelector("#" + id); if (b) b.onclick = fn; };
    on("dvSkip", close); on("dvPick", () => pick.click()); on("dvFolder", choose); on("dvLook", () => look(true));
    on("dvGo", () => { const list = items.filter((x) => x.on).sort((a, b) => a.t - b.t).map(({ file, t, move, kg }) => ({ file, t, move, kg })); close(); analyse(list); });
    dlg.querySelectorAll("li[data-k]").forEach((li) => {
      const it = items[+li.dataset.k], box = li.querySelector("input[type=checkbox]");
      box.onchange = () => { it.on = box.checked; if (it.on && !it.move) it.move = "auto"; const k = li.dataset.k; paint(); dlg.querySelector(`li[data-k="${k}"] input`)?.focus({ preventScroll: true }); };
      li.querySelector("select").onchange = (e) => { it.move = e.target.value; };
      li.querySelector("input[type=number]").oninput = (e) => { const v = parseFloat(String(e.target.value).replace(",", ".")); it.kg = v > 0 && v <= 500 ? v : 0; };
    });
  }
  /* A small picture and the length of each clip, one at a time; a clip the browser cannot read says so. */
  async function pictures(me) {
    for (const it of items.slice()) {
      if (me !== run || !dlg.open) return;
      if (it.pic || it.bad) continue;
      const v = document.createElement("video"), url = URL.createObjectURL(it.file); v.muted = true; v.playsInline = true; v.preload = "auto";
      const ev = (n, ms) => new Promise((r) => { const t = setTimeout(() => r(false), ms); v.addEventListener(n, () => { clearTimeout(t); r(true); }, { once: true }); v.addEventListener("error", () => { clearTimeout(t); r(false); }, { once: true }); });
      /* An iPhone loads no frame until the video plays, so it is played for a moment. "Cannot be read" is only said when
       * the browser says so: a slow one keeps an empty picture and can still be analysed. */
      let err = false; v.addEventListener("error", () => { err = true; }, { once: true });
      const md = ev("loadedmetadata", 8000); v.src = url; v.load();
      if (await md) {
        if (Number.isFinite(v.duration)) it.len = v.duration;
        if (v.readyState < 2) { const ld = ev("loadeddata", 4000); try { await Promise.race([v.play(), ld]); } catch { /* not allowed to play */ } await ld; v.pause(); }
        const s = ev("seeked", 3000); v.currentTime = Math.min(1, (it.len || 2) / 2); await s;
        const w = 128, h = 96, r = Math.max(w / v.videoWidth, h / v.videoHeight), c = document.createElement("canvas"); c.width = w; c.height = h;
        try { c.getContext("2d").drawImage(v, (w - v.videoWidth * r) / 2, (h - v.videoHeight * r) / 2, v.videoWidth * r, v.videoHeight * r); it.pic = c.toDataURL("image/jpeg", 0.7); } catch { /* no picture */ }
      } else { it.bad = err; if (err) it.on = false; }
      v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url);
      if (me !== run) return;
      if (it.bad) { paint(); continue; }      // not ticked any more, and the button counts again
      const li = dlg.querySelector(`li[data-k="${items.indexOf(it)}"]`);
      if (li) { const t = document.createElement("template"); t.innerHTML = rowHTML(it, items.indexOf(it)); li.querySelector(".dvPic").replaceWith(t.content.querySelector(".dvPic")); li.querySelector("small").replaceWith(t.content.querySelector("small")); }
    }
  }
  const show = (list, on) => { const me = ++run; free(); items = list.map((x) => ({ ...x, on: on(x), move: "auto", kg: 0 })); state = "list"; paint(); pictures(me); };
  async function scan() {
    const me = ++run; state = "scan"; count = 0; paint();
    try {
      const list = live.files ? await filesOn(live.files, day) : await videosOn(live.dir, day, { stop: () => me !== run, onCount: (n) => { count = n; if (me === run) paint(); } });
      if (me === run) show(list, () => false);
    } catch (e) {                                // the permission ended, or the folder is gone
      live = null; if (e?.name !== "NotAllowedError") { await forgetFolder(); folder = null; }
      if (me === run) { state = "ask"; paint(); }
    }
  }
  /* The folder kept from an earlier visit: one question at most. Android may answer "no" without showing any (it does
   * not keep folders between visits); then a tap goes straight to the folder window. */
  async function look(tapped) {
    if (live) { scan(); return; }
    if (!folder) return;
    const t0 = performance.now(); let ok = "", threw = false;
    try { ok = await folder.queryPermission({ mode: "read" }); if (ok !== "granted") ok = await folder.requestPermission({ mode: "read" }); } catch { threw = true; }
    if (ok === "granted") { live = { dir: folder }; scan(); return; }
    const silent = threw || performance.now() - t0 < 400;
    if (silent && tapped) { folder = null; choose(); return; }
    if (!silent) folder = null;
    state = "ask"; paint();
  }
  async function choose() {
    denied = false;
    if (!hasPicker() || noPicker) { dirIn.click(); return; }
    let h;
    try { h = await window.showDirectoryPicker({ id: "bioscout-videos", mode: "read", startIn: "pictures" }); }
    catch (e) {
      // This browser has the function and refuses it: use the folder input, now and from now on, not one after the other.
      if (e?.name !== "AbortError") { noPicker = true; try { localStorage.setItem("bioscout.nodirpicker", "1"); } catch { /* private mode */ } dirIn.click(); return; }
      denied = true; state = "ask"; paint(); return;
    }
    folder = h; live = { dir: h }; keepFolder(h); scan();      // chosen is allowed: do not ask again
  }
  dirIn.onchange = () => { const f = [...dirIn.files]; dirIn.value = ""; if (!f.length) return; live = { files: f.filter((x) => VID.test(x.name)) }; scan(); };
  dirIn.addEventListener("cancel", () => { denied = true; state = "ask"; paint(); });
  /* Picked by hand in the gallery: all ticked, added to what is listed. A time of just now is when the phone made the copy,
   * not when it was filmed: the video goes to the chosen day without a time. */
  pick.onchange = async () => {
    const f = [...pick.files]; pick.value = ""; if (!f.length) return;
    const had = dlg.open && state === "list" ? items.filter((x) => x.on || x.hand) : [], me = ++run; state = "scan"; count = 0; paint();
    if (!dlg.open) dlg.showModal();
    const list = had.slice();
    for (const file of f) {
      if (list.some((x) => x.file.name === file.name && x.file.size === file.size)) continue;
      const t = await filmedAt(file), unk = !t || (Date.now() - t < 9e5 && day !== localDay(new Date()));
      list.push({ file, unk, hand: true, t: unk ? +new Date(day + "T12:00") + list.length * 180000 : t, on: true, move: "auto", kg: 0 });
    }
    if (me !== run) return;
    items = list.sort((a, b) => a.t - b.t); state = "list"; paint(); pictures(me);
  };
  function close() { run++; if (dlg.open) dlg.close(); }
  dlg.addEventListener("close", () => { if (!dlg.open) run++; });     // the event comes late: it may be open again
  return { open: async (d) => {
    if (!live && !canFolder()) { if (d !== day) { free(); state = "ask"; } day = d; pick.click(); return; }   // iPhone: straight to the gallery, in the same tap
    day = d; free(); state = "ask"; folder = null; denied = false; paint(); if (!dlg.open) dlg.showModal(); dlg.querySelector("h2").focus({ preventScroll: true });
    if (live) scan();
    else if (hasPicker() && canFolder() && !noPicker) { folder = await savedFolder(); if (folder) await look(false); }
  } };
}
