/**
 * session.yaml -> the current format (build 308), the same rules as the Python bioscout's
 * Session.migrate() / normalise_iterations() (bioscout/session/config.py, recording.py), done on the
 * TEXT so comments and the order of the file stay:
 *   - `models:` is now `iterations:`
 *   - old iteration keys renamed: generic / generic_model -> model_generic;
 *     so_model / ceinms_model / model_ceinms / model / session_model -> model_scaled
 *     (dropped when model_scaled is already set; two different models are an error, nothing changed)
 *   - `mvic_scaling` is kept (it is the current key); `prescaled` is gone (reported, not changed)
 *   - a session-wide `markerset:` moves into every iteration that has none
 *   - `project_dir:` added after `session:` when missing (only when the caller knows it)
 * Not done here (reported): gait `events:` / `scale_measurements` written as lists -- bioscout's
 * session.migrate() rewrites those.
 * Nothing is saved: the editor gets the new text and the user saves it.
 */
const RENAME = { generic: "model_generic", generic_model: "model_generic" };
const TO_SCALED = ["so_model", "model", "ceinms_model", "model_ceinms", "session_model"];

const indentOf = (ln) => ln.match(/^\s*/)[0].length;
const keyOf = (ln) => { const m = ln.match(/^\s*([A-Za-z_][\w-]*)\s*:/); return m ? m[1] : null; };
const valOf = (ln) => ln.replace(/^\s*[\w-]+\s*:\s*/, "").replace(/\s+#.*$/, "").trim().replace(/^['"]|['"]$/g, "");
const blank = (ln) => !ln.trim() || /^\s*#/.test(ln);

/** @returns {{ text: string, changes: string[], notes: string[] }} */
export function migrateSessionYaml(text, { projectDir = null } = {}) {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  let L = text.replace(/\r\n/g, "\n").split("\n");
  const changes = [], notes = [];

  // models: -> iterations:
  const mi = L.findIndex((ln) => /^models\s*:/.test(ln));
  if (mi >= 0 && !L.some((ln) => /^iterations\s*:/.test(ln))) { L[mi] = L[mi].replace(/^models/, "iterations"); changes.push("models: → iterations:"); }

  // the iteration blocks
  const ii = L.findIndex((ln) => /^iterations\s*:/.test(ln));
  const blocks = [];                                     // {name, start, end, keyInd}
  if (ii >= 0) {
    let end = L.length; for (let i = ii + 1; i < L.length; i++) if (!blank(L[i]) && indentOf(L[i]) === 0) { end = i; break; }
    let nameInd = null;
    for (let i = ii + 1; i < end; i++) {
      if (blank(L[i])) continue;
      if (/^\s*-\s/.test(L[i])) { notes.push("iterations written as a list: bioscout's session.migrate() rewrites it"); break; }
      if (nameInd === null) nameInd = indentOf(L[i]);
      if (indentOf(L[i]) === nameInd && keyOf(L[i])) blocks.push({ name: keyOf(L[i]), start: i, end });
    }
    blocks.forEach((b, k) => { b.end = k + 1 < blocks.length ? blocks[k + 1].start : end; });
  }
  // a session-wide markerset goes into every iteration without one
  const ti = blocks.length ? L.findIndex((ln) => /^markerset\s*:/.test(ln)) : -1, msVal = ti >= 0 ? L[ti].replace(/^markerset\s*:\s*/, "") : null, msInto = [];
  // rewrite from the last block up, so the line numbers above stay right
  for (const b of [...blocks].reverse()) {
    const rows = []; for (let i = b.start + 1; i < b.end; i++) if (!blank(L[i])) rows.push(i);
    if (!rows.length) continue;
    const kInd = Math.min(...rows.map((i) => indentOf(L[i])));
    const at = rows.filter((i) => indentOf(L[i]) === kInd), key = (k) => at.find((i) => keyOf(L[i]) === k);
    const drop = new Set();
    for (const [old, now] of Object.entries(RENAME)) {
      const i = key(old); if (i === undefined) continue;
      if (key(now) !== undefined) { drop.add(i); changes.push(`${b.name}: ${old} dropped (${now} is set)`); }
      else { L[i] = L[i].replace(new RegExp(`^(\\s*)${old}(\\s*:)`), `$1${now}$2`); changes.push(`${b.name}: ${old} → ${now}`); }
    }
    const olds = TO_SCALED.map((k) => key(k)).filter((i) => i !== undefined);
    if (olds.length) {
      const vals = [...new Set(olds.map((i) => valOf(L[i])))];
      if (key("model_scaled") !== undefined) { olds.forEach((i) => drop.add(i)); changes.push(`${b.name}: ${olds.map((i) => keyOf(L[i])).join(", ")} dropped (model_scaled is set)`); }
      else if (vals.length > 1) notes.push(`${b.name}: ${olds.map((i) => keyOf(L[i])).join(" and ")} name different models (${vals.join(" / ")}): one iteration is one model -- add another iteration; left as it is`);
      else { const [i0, ...rest] = olds; changes.push(`${b.name}: ${olds.map((i) => keyOf(L[i])).join(", ")} → model_scaled`); L[i0] = L[i0].replace(/^(\s*)[\w-]+(\s*:)/, "$1model_scaled$2"); rest.forEach((i) => drop.add(i)); }
    }
    if (key("prescaled") !== undefined) notes.push(`${b.name}: prescaled is gone -- leave out model_generic and set model_scaled to the model`);
    if (msVal !== null && key("markerset") === undefined) { L.splice(rows[rows.length - 1] + 1, 0, " ".repeat(kInd) + "markerset: " + msVal); msInto.unshift(b.name); }
    for (const i of [...drop].sort((x, y) => y - x)) {                 // a dropped key takes its nested lines with it
      let j = i + 1; while (j < L.length && !blank(L[j]) && indentOf(L[j]) > kInd) j++;
      L.splice(i, j - i);
    }
  }
  if (msVal !== null) {
    const tj = L.findIndex((ln) => /^markerset\s*:/.test(ln)); if (tj >= 0) L.splice(tj, 1);
    changes.push(`markerset moved into ${msInto.length ? msInto.join(", ") : "the iterations (each has its own; the session one is dropped)"}`);
  }

  // project_dir
  if (!L.some((ln) => /^project_dir\s*:/.test(ln))) {
    if (projectDir) { const at = L.findIndex((ln) => /^session\s*:/.test(ln)); L.splice(at + 1, 0, `project_dir: ${projectDir}`); changes.push(`project_dir: ${projectDir} added`); }
    else notes.push("no project_dir: (bioscout adds it with session.migrate())");
  }
  // lists bioscout rewrites itself
  const listAfter = (k) => { const i = L.findIndex((ln) => new RegExp(`^\\s*${k}\\s*:\\s*(#.*)?$`).test(ln)); if (i < 0) return false; for (let j = i + 1; j < L.length; j++) { if (blank(L[j])) continue; return /^\s*-\s/.test(L[j]); } return false; };
  const ev = migrateEvents(L); L = ev.lines; if (ev.n) changes.push(`gait events: ${ev.n} trial(s) rewritten one line per event (foot_contact_1_l: {time: …})`);
  if (ev.left) notes.push("some gait events are in a shape this page does not rewrite: bioscout's session.migrate() does");
  if (listAfter("scale_measurements")) notes.push("scale_measurements written as a list: bioscout's session.migrate() rewrites them");
  return { text: L.join(nl), changes, notes };
}

/* gait events: a list of {name, time, source, on_plate, at_record_edge} -> {<event>_<n>_<side>: {time, …}}
   (bioscout/session/gait_events.py normalise / migrate_text) */
const SIDES = { right: "r", left: "l", r: "r", l: "l" };
const snake = (x) => String(x).toLowerCase().replace(/[^0-9a-z]+/g, "_").replace(/^_+|_+$/g, "");
function splitName(name, side) {
  const s = snake(name), m = s.match(/^(.*?)(?:_(\d+))?_(r|l)$/);
  if (m) return [m[1], m[3]];
  const i = s.indexOf("_"), first = i < 0 ? s : s.slice(0, i), rest = i < 0 ? "" : s.slice(i + 1);
  if (SIDES[first] && rest) return [rest, SIDES[first]];
  return [s, SIDES[String(side || "").toLowerCase()] || ""];
}
const scalar = (v) => { v = v.replace(/\s+#.*$/, "").trim(); if (/^(true|false)$/i.test(v)) return /^true$/i.test(v); if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v)) return +v; return v.replace(/^['"]|['"]$/g, ""); };
const flow = (o) => "{" + Object.entries(o).map(([k, v]) => `${k}: ${typeof v === "string" && /[:#{}\[\],&*!|>'"%@`]|^\s|\s$/.test(v) ? JSON.stringify(v) : v}`).join(", ") + "}";
function migrateEvents(L) {
  const out = []; let n = 0, left = false;
  for (let i = 0; i < L.length; i++) {
    const m = L[i].match(/^(\s*)events:\s*(#.*)?$/);
    if (!m) { out.push(L[i]); continue; }
    const ind = m[1].length; let j = i + 1;
    while (j < L.length && (!L[j].trim() || indentOf(L[j]) > ind || (indentOf(L[j]) === ind && /^\s*-\s/.test(L[j])))) j++;
    while (j > i + 1 && !L[j - 1].trim()) j--;
    const body = L.slice(i + 1, j).filter((x) => x.trim() && !/^\s*#/.test(x));
    if (!body.length || !/^\s*-\s/.test(body[0])) { out.push(...L.slice(i, j)); i = j - 1; continue; }   // already a mapping
    const items = []; let cur = null, ok = true;
    for (const ln of body) {
      const d = ln.match(/^\s*-\s+(.*)$/), kv = (d ? d[1] : ln.trim()).match(/^([\w-]+)\s*:\s*(.*)$/);
      if (d) { cur = {}; items.push(cur); }
      if (!kv || !cur) { ok = false; break; }
      cur[kv[1]] = scalar(kv[2]);
    }
    if (!ok || items.some((e) => e.time === undefined || typeof e.time !== "number")) { left = true; out.push(...L.slice(i, j)); i = j - 1; continue; }
    items.sort((a, b) => a.time - b.time);
    const count = {}; out.push(" ".repeat(ind) + "events:" + (m[2] ? "  " + m[2] : ""));
    for (const e of items) {
      const [kind, side] = splitName(e.name || "event", e.side), c = (count[kind + "|" + side] = (count[kind + "|" + side] || 0) + 1);
      const v = { time: Math.round(e.time * 1e4) / 1e4 };
      for (const k of ["source", "on_plate", "at_record_edge"]) if (e[k] !== undefined && e[k] !== false && e[k] !== "") v[k] = e[k];
      for (const [k, x] of Object.entries(e)) if (!(k in v) && !["name", "side", "contact", "time"].includes(k) && x !== false && x !== "") v[k] = x;
      out.push(" ".repeat(ind + 2) + `${side ? `${kind}_${c}_${side}` : `${kind}_${c}`}: ${flow(v)}`);
    }
    n++; i = j - 1;
  }
  return { lines: out, n, left };
}

/** "Update session.yaml" next to an editor's textarea: shown only when the text is not in the current format. */
export function yamlUpdateUI(textarea, t, opts = {}) {
  if (!textarea) return;
  const host = textarea.parentElement; let bar = host.querySelector(".yamlUpd");
  const paint = () => {
    const r = migrateSessionYaml(textarea.value, opts);
    if (!r.changes.length && !r.notes.length) { if (bar) bar.remove(); bar = null; return; }
    if (!bar) { bar = document.createElement("div"); bar.className = "yamlUpd"; bar.style.cssText = "margin:6px 0;padding:8px 10px;border-radius:10px;border:1px solid var(--warn,#e0a040)"; textarea.before(bar); }
    bar.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:13px">${t("yu_old")}</b>
        ${r.changes.length ? `<button type="button" class="ghost" style="width:auto;margin:0;padding:4px 12px;font-size:13px" data-yamlupd>${t("yu_update")}</button>` : ""}</div>
      <ul class="note" style="margin:4px 0 0;padding-left:18px;font-size:12px">${[...r.changes, ...r.notes.map((n) => "⚠ " + n)].map((x) => `<li>${x.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</li>`).join("")}</ul>
      ${r.changes.length ? `<p class="note" style="margin:4px 0 0;font-size:12px">${t("yu_note")}</p>` : ""}`;
    const b = bar.querySelector("[data-yamlupd]");
    if (b) b.onclick = () => { textarea.value = r.text; textarea.dispatchEvent(new Event("input", { bubbles: true })); paint(); };
  };
  textarea.addEventListener("input", () => { clearTimeout(textarea._yu); textarea._yu = setTimeout(paint, 300); });
  paint();
}
