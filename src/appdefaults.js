/* App defaults (build 329): one window, opened from Settings, to set the starting value of every setting the
 * app has a control for -- person, movement and load, recording options, language, Simulate's generic model.
 * Saved in localStorage (bioscout.defaults.v1) and applied when the page opens, and again whenever one of the
 * controls is created later (Simulate's model menu). A default only fills a control still at its built-in
 * value, so a profile or a choice already made is never overwritten. */
const KEY = "bioscout.defaults.v1";
export const CATALOG = [
  { group: "df_gPerson", ids: ["height", "mass", "sex", "headSize"] },
  { group: "df_gMove", ids: ["activity", "recLoadKg", "recLoadFrom"] },
  { group: "df_gRec", ids: ["saveVideo", "fileRoi", "camMoving", "gestureOn"] },
  { group: "df_gApp", ids: ["lang"] },
  { group: "df_gSim", ids: ["simModel"], late: true },
];

export function loadDefaults() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } }
function saveDefaults(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private mode */ } }

const isBox = (el) => el && el.type === "checkbox";
const atBuiltIn = (el) => isBox(el) ? el.checked === el.defaultChecked
  : el.tagName === "SELECT" ? ((o) => !o || el.value === o.value)([...el.options].find((o) => o.defaultSelected) || el.options[0])
  : el.value === el.defaultValue;

function applyOne(el, v, force) {
  if (!el || v == null || v === "") return;
  if (!force && !atBuiltIn(el)) return;
  if (isBox(el)) { if (el.checked === !!v) return; el.checked = !!v; }
  else { if (el.tagName === "SELECT" && ![...el.options].some((o) => o.value === String(v))) return; if (el.value === String(v)) return; el.value = String(v); }
  el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function applyDefaults() {
  const d = loadDefaults();
  for (const g of CATALOG) for (const id of g.ids) if (id in d) applyOne(document.getElementById(id), d[id], false);
  // controls drawn later (Simulate's model menu): fill them when they appear
  const late = CATALOG.filter((g) => g.late).flatMap((g) => g.ids).filter((id) => id in d);
  if (late.length && window.MutationObserver) new MutationObserver(() => {
    for (const id of late) { const el = document.getElementById(id); if (el && !el.dataset.dfDone) { el.dataset.dfDone = "1"; applyOne(el, loadDefaults()[id], false); } }
  }).observe(document.body, { childList: true, subtree: true });
}

function labelOf(el, tr) {
  const l = document.querySelector(`label[for="${el.id}"]`) || el.closest("label");
  const txt = l ? l.textContent.replace(/\s+/g, " ").trim() : "";
  return txt || tr("df_f_" + el.id);
}

/* The editor: every control of the catalog that exists on this page, as a copy -- same options, the saved
 * default (or the current value) filled in. */
export function openDefaults({ tr, esc }) {
  let dlg = document.getElementById("dfDlg");
  if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "dfDlg"; dlg.className = "recSetDlg"; document.body.appendChild(dlg); }
  const d = loadDefaults();
  const row = (id) => {
    const el = document.getElementById(id), saved = id in d;
    if (!el && id === "simModel") return `<label class="dfRow"><span>${esc(tr("df_f_simModel"))}</span><input type="text" data-df="${id}" value="${esc(d[id] || "")}" placeholder="GPK_v4_016.osim"></label>`;
    if (!el) return "";
    const lab = esc(labelOf(el, tr));
    if (isBox(el)) return `<label class="dfRow dfBox"><input type="checkbox" data-df="${id}"${(saved ? d[id] : el.checked) ? " checked" : ""}><span>${lab}</span></label>`;
    const cur = saved ? String(d[id]) : el.value;
    if (el.tagName === "SELECT") return `<label class="dfRow"><span>${lab}</span><select data-df="${id}">${[...el.options].filter((o) => !o.disabled || o.value === "").map((o) => `<option value="${esc(o.value)}"${o.value === cur ? " selected" : ""}>${esc(o.textContent)}</option>`).join("")}</select></label>`;
    return `<label class="dfRow"><span>${lab}</span><input type="${el.type === "number" ? "number" : "text"}" step="${esc(el.step || "any")}" data-df="${id}" value="${esc(cur)}"></label>`;
  };
  const body = CATALOG.map((g) => { const rows = g.ids.map(row).join(""); return rows ? `<fieldset class="dfGroup"><legend>${esc(tr(g.group))}</legend>${rows}</fieldset>` : ""; }).join("");
  dlg.innerHTML = `<div class="lmHead"><b>${esc(tr("df_title"))}</b><button type="button" class="ghost lmX" data-dfclose aria-label="Close">✕</button></div>
    <div class="recSetBody"><p class="note" style="margin:0 0 8px">${esc(tr("df_intro"))}</p>${body}
    <div class="dfBtns"><button type="button" class="ghost" data-dfcur>${esc(tr("df_useCurrent"))}</button><button type="button" class="ghost" data-dfreset>${esc(tr("df_reset"))}</button></div>
    <button type="button" data-dfsave style="margin-top:10px">${esc(tr("df_save"))}</button><p class="sub" data-dfmsg style="margin:6px 0 0"></p></div>`;
  const q = (s) => dlg.querySelector(s);
  q("[data-dfclose]").onclick = () => dlg.close();
  q("[data-dfcur]").onclick = () => { for (const c of dlg.querySelectorAll("[data-df]")) { const el = document.getElementById(c.dataset.df); if (!el) continue; if (isBox(c)) c.checked = el.checked; else c.value = el.value; } };
  q("[data-dfreset]").onclick = () => { saveDefaults({}); dlg.close(); openDefaults({ tr, esc }); dlg.querySelector("[data-dfmsg]").textContent = tr("df_cleared"); };
  q("[data-dfsave]").onclick = () => {
    const out = {};
    for (const c of dlg.querySelectorAll("[data-df]")) out[c.dataset.df] = isBox(c) ? c.checked : c.value;
    saveDefaults(out);
    for (const [id, v] of Object.entries(out)) applyOne(document.getElementById(id), v, true);   // and use them now
    q("[data-dfmsg]").textContent = tr("df_saved");
  };
  if (!dlg.open) dlg.showModal();
}
