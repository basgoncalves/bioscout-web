/* procterm.js -- Process > Terminal (Bas, build 301): a bioscout project folder, its file tree and a `bioscout`
 * command line, all in the browser.
 *
 * The folder is mounted read-only at /project/<folder name> in the console's Pyodide worker (console_worker.js,
 * WORKERFS: files are read only when a command opens them). Commands run in /work, which is writable; what they
 * write there can be downloaded as a zip or one file at a time. The engine is pyosim (py/pyosim), so `simulate`
 * runs the steps pyosim has (ik, scale, id, so, ma, jra, cmc, ceinms), not OpenSim; see `help`.
 * The left stage shows the file picked in the tree. */
import { makeZip } from "./zip.js";

const DOCS = "https://github.com/basgoncalves/bioscout#readme";
const KEY_HIST = "bioscout.term.history.v1";

export function mountTerminal(root, stage, { t, esc, download }) {
  const st = { files: null, name: "", worker: null, seq: 0, pending: new Map(), cwd: "/work", busy: false, hist: [], hpos: 0, open: new Set([""]), pick: "" };
  try { st.hist = JSON.parse(localStorage.getItem(KEY_HIST) || "[]"); } catch { /* private mode */ }
  st.hpos = st.hist.length;

  root.innerHTML = `
    <div class="card termCard"><div class="labHead"><b>${t("pt_project")}</b>
        <label class="ghost anSmall anFileBtn" style="margin:0"><input type="file" id="ptDir" webkitdirectory multiple hidden>${t("pt_open")}</label></div>
      <p class="note" id="ptPath">${t("pt_none")}</p></div>
    <details class="card termCard" id="ptTreeBox" open><summary><b>${t("pt_tree")}</b> <span class="note" id="ptCount"></span></summary>
      <div class="ptTree" id="ptTree"><p class="note">${t("pt_treeEmpty")}</p></div></details>
    <div class="card termCard"><div class="labHead"><b>${t("pt_terminal")}</b>
        <span class="anBtns" style="margin:0"><a class="ghost anSmall ptDocs" href="${DOCS}" target="_blank" rel="noopener">${t("pt_docs")}</a>
        <button type="button" class="ghost anSmall" id="ptHelp">help</button><button type="button" class="ghost anSmall" id="ptZip">${t("pt_zip")}</button><button type="button" class="ghost anSmall" id="ptReset" title="${esc(t("pt_resetTip"))}">${t("pt_reset")}</button></span></div>
      <p class="note ptEnv">${t("pt_env")}</p>
      <pre class="ptOut" id="ptOut" aria-live="polite"></pre>
      <form class="ptLine" id="ptForm"><span class="ptPrompt" id="ptPrompt">/work $</span><input id="ptIn" autocomplete="off" spellcheck="false" placeholder="simulate so model=… ik=… id=…"><button type="submit" style="width:auto">${t("pt_run")}</button></form>
      <p class="note">${t("pt_note")}</p></div>`;
  const $ = (id) => root.querySelector("#" + id), out = $("ptOut");
  const print = (s, cls) => { const sp = document.createElement("span"); if (cls) sp.className = cls; sp.textContent = s + "\n"; out.appendChild(sp); out.scrollTop = out.scrollHeight; };
  print(t("pt_hello"), "dim");

  /* ------------------------------------------------------------ the worker */
  function worker() {
    if (st.worker) return st.worker;
    st.worker = new Worker(new URL("./console_worker.js", import.meta.url));
    st.worker.onmessage = (e) => {
      const m = e.data, p = st.pending.get(m.id);
      if (m.log !== undefined) print(m.log);
      if (!p) return;
      if (m.error) { print(m.error, "err"); st.pending.delete(m.id); p.reject(Object.assign(new Error(m.error), { printed: true })); }
      else if (m.file || m.files) { st.pending.delete(m.id); p.resolve(m.file || m.files); }
      else if (m.done) { st.cwd = m.cwd || st.cwd; $("ptPrompt").textContent = st.cwd + " $"; st.pending.delete(m.id); p.resolve(m); }
    };
    return st.worker;
  }
  const call = (msg) => new Promise((resolve, reject) => {
    const id = ++st.seq; st.pending.set(id, { resolve, reject });
    worker().postMessage({ id, base: new URL("./", location.href).href, home: "/work", ...msg });
  });

  /* ---------------------------------------------------------------- the tree */
  function treeOf(files) {
    const rootN = { dirs: new Map(), files: [] };
    for (const f of files) {
      const parts = (f.webkitRelativePath || f.name).split("/"); let n = rootN;
      for (const d of parts.slice(0, -1)) { if (!n.dirs.has(d)) n.dirs.set(d, { dirs: new Map(), files: [] }); n = n.dirs.get(d); }
      n.files.push({ name: parts[parts.length - 1], path: parts.join("/"), size: f.size });
    }
    return rootN;
  }
  const kb = (b) => (b > 1e6 ? (b / 1e6).toFixed(1) + " MB" : b > 1e3 ? Math.round(b / 1e3) + " kB" : b + " B");
  function treeHTML(n, path, depth) {
    const dirs = [...n.dirs.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
    const files = n.files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const shown = files.slice(0, 400);
    return `<ul>${dirs.map(([d, c]) => { const p = path ? path + "/" + d : d;
        return `<li><details data-ptdir="${esc(p)}"${st.open.has(p) ? " open" : ""}><summary>${esc(d)}/</summary>${st.open.has(p) ? treeHTML(c, p, depth + 1) : ""}</details></li>`; }).join("")}
      ${shown.map((f) => `<li><button type="button" class="ptFile${f.path === st.pick ? " on" : ""}" data-ptfile="${esc(f.path)}" title="${esc(t("pt_fileTip"))}">${esc(f.name)}</button> <span class="note">${kb(f.size)}</span></li>`).join("")}
      ${files.length > shown.length ? `<li class="note">… ${files.length - shown.length} ${t("pt_more")}</li>` : ""}</ul>`;
  }
  let tree = null;
  const paintTree = () => { if (tree) $("ptTree").innerHTML = treeHTML(tree, "", 0); };

  /* -------------------------------------------------------------- the stage */
  async function preview(path) {
    st.pick = path; paintTree();
    const f = st.files.find((x) => (x.webkitRelativePath || x.name) === path); if (!f || !stage) return;
    const name = esc(path.split("/").pop());
    if (/\.(png|jpe?g|gif|svg)$/i.test(f.name)) { stage.innerHTML = `<div class="ptStage"><b>${name}</b><img src="${URL.createObjectURL(f)}" alt=""></div>`; return; }
    if (f.size > 8e6 || /\.(c3d|osim\.bak|zip|mp4|mov|vtp)$/i.test(f.name)) { stage.innerHTML = `<div class="ptStage"><b>${name}</b><p class="note">${kb(f.size)} · ${t("pt_noPreview")}</p></div>`; return; }
    const txt = (await f.slice(0, 200000).text()).split(/\r?\n/).slice(0, 400).join("\n");
    stage.innerHTML = `<div class="ptStage"><b>${name}</b> <span class="note">${kb(f.size)}</span><pre>${esc(txt)}</pre></div>`;
  }

  /* -------------------------------------------------------------- commands */
  async function openFolder(list) {
    st.files = [...list]; if (!st.files.length) return;
    st.name = (st.files[0].webkitRelativePath || "").split("/")[0] || "project";
    tree = treeOf(st.files); st.open = new Set([st.name]); paintTree();
    $("ptCount").textContent = `${st.files.length.toLocaleString()} ${t("pt_files")}`;
    $("ptPath").innerHTML = `<b>/project/${esc(st.name)}</b> · ${st.files.length.toLocaleString()} ${t("pt_files")} · ${t("pt_readOnly")}`;
    print(`mounting ${st.name} at /project/${st.name} …`, "dim");
    try {
      await call({ mount: st.files.map((f) => ({ name: f.webkitRelativePath || f.name, data: f })) });
      print(`/project/${st.name} (${st.files.length} files). cd /project/${st.name}   or keep working in /work`, "dim");
    } catch (e) { if (!e.printed) print(e.message, "err"); }
  }
  async function run(text) {
    const s = text.trim(); if (!s) return;
    print(`${st.cwd} $ ${s}`, "cmd");
    st.hist = st.hist.filter((h) => h !== s).concat(s).slice(-200); st.hpos = st.hist.length;
    try { localStorage.setItem(KEY_HIST, JSON.stringify(st.hist)); } catch { /* */ }
    const w = s.replace(/^bioscout\s+/, "").split(/\s+/);
    try {
      if (w[0] === "clear") { out.textContent = ""; return; }
      if (w[0] === "get") { const buf = await call({ get: w[1].startsWith("/") ? w[1] : st.cwd + "/" + w[1] }); download(w[1].split("/").pop(), new Blob([buf])); return; }
      st.busy = true; await call({ line: s });
      if (w[0] === "help") print(t("pt_helpJs"));
    } catch (err) { if (!err.printed) print(err.message, "err"); } finally { st.busy = false; }
  }

  root.addEventListener("change", (e) => { if (e.target.id === "ptDir") openFolder(e.target.files); });
  root.addEventListener("toggle", (e) => {
    const d = e.target.closest && e.target.closest("details[data-ptdir]"); if (!d || e.target !== d) return;
    const p = d.dataset.ptdir; if (d.open) st.open.add(p); else st.open.delete(p);
    if (d.open && !d.querySelector("ul")) paintTree();
  }, true);
  root.addEventListener("click", (e) => {
    const f = e.target.closest("[data-ptfile]");
    if (f) { const p = "/project/" + f.dataset.ptfile, inp = $("ptIn"); inp.value = (inp.value && !/\s$/.test(inp.value) ? inp.value + " " : inp.value) + p; inp.focus(); preview(f.dataset.ptfile); return; }
    if (e.target.id === "ptHelp") run("help");
    if (e.target.id === "ptReset") {          // a new, empty environment: the worker (Python, pip installs, /work) is thrown away
      if (st.worker) st.worker.terminate(); st.worker = null;
      for (const p of st.pending.values()) p.reject(Object.assign(new Error("reset"), { printed: true })); st.pending.clear();
      st.cwd = "/work"; $("ptPrompt").textContent = "/work $"; out.textContent = ""; print(t("pt_resetDone"), "dim");
      if (st.files) call({ mount: st.files.map((f) => ({ name: f.webkitRelativePath || f.name, data: f })) }).catch(() => {});
      return;
    }
    if (e.target.id === "ptZip") call({ getAll: "/work" }).then((files) => {
      const list = Object.entries(files || {}).map(([name, data]) => ({ name: "work/" + name, data: new Uint8Array(data) }));
      if (!list.length) { print(t("pt_zipEmpty"), "dim"); return; }
      download(`bioscout_work_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.zip`, makeZip(list));
    }).catch((err) => { if (!err.printed) print(err.message, "err"); });
  });
  $("ptForm").onsubmit = (e) => { e.preventDefault(); const s = $("ptIn").value; $("ptIn").value = ""; run(s); };
  $("ptIn").onkeydown = (e) => {
    if (e.key === "ArrowUp" && st.hpos > 0) { $("ptIn").value = st.hist[--st.hpos]; e.preventDefault(); }
    if (e.key === "ArrowDown") { st.hpos = Math.min(st.hist.length, st.hpos + 1); $("ptIn").value = st.hist[st.hpos] || ""; e.preventDefault(); }
  };
  return { openFolder };
}
