/* devconsole.js -- console.html: a `bioscout` command line in the browser (developer mode only).
 * Lines go to console_worker.js (Pyodide + py/pyosim + py/bioscout_console.py); the first word is
 * already a bioscout verb ("simulate so ..." == "bioscout simulate so ...").
 * Handled here, not in Python:
 *   drive client <OAuth client id>   once: a Google Cloud "Web" OAuth client whose JS origin is this site
 *   drive pull <folder id or link>   copies that Drive folder (recursively) to /drive/<folder name>
 *   drive push <file>                uploads a result back into the last pulled folder
 *   get <file>                       downloads a file from the console to the phone
 *   clear
 * /drive is kept in IndexedDB, so pulled sessions survive a reload. */
const $ = (id) => document.getElementById(id);
const out = $("out"), line = $("line");
const base = new URL("./", location.href).href;
const worker = new Worker(new URL("./console_worker.js", import.meta.url));
const KEY_CLIENT = "bioscout.console.driveClient.v1", KEY_HIST = "bioscout.console.history.v1";
let seq = 0, cwd = "/drive", token = null, lastFolder = null;
const pending = new Map();
let hist = []; try { hist = JSON.parse(localStorage.getItem(KEY_HIST) || "[]"); } catch { /* */ }
let hpos = hist.length;

function print(s, cls) {
  const sp = document.createElement("span");
  if (cls) sp.className = cls;
  sp.textContent = s + "\n";
  out.appendChild(sp); out.scrollTop = out.scrollHeight;
}
worker.onmessage = (e) => {
  const m = e.data, p = pending.get(m.id);
  if (m.log !== undefined) print(m.log);
  if (!p) return;
  if (m.error) { print(m.error, "err"); pending.delete(m.id); p.reject(Object.assign(new Error(m.error), { printed: true })); }
  else if (m.file) { pending.delete(m.id); p.resolve(m.file); }
  else if (m.done) { cwd = m.cwd || cwd; $("prompt").textContent = cwd + " $"; pending.delete(m.id); p.resolve(); }
};
const call = (msg, transfer) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, { resolve, reject }); worker.postMessage({ id, base, ...msg }, transfer || []);
});
const abs = (p) => (p.startsWith("/") ? p : cwd.replace(/\/$/, "") + "/" + p);

// ---------------------------------------------------------------- Google Drive (Google Identity Services token)
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.onload = ok; s.onerror = () => no(new Error("could not load Google sign-in")); document.head.appendChild(s); });
}
async function driveToken() {
  if (token && token.exp > Date.now()) return token.v;
  const client = localStorage.getItem(KEY_CLIENT);
  if (!client) throw new Error("no Drive client yet: drive client <OAuth client id>  (see help)");
  await loadGis();
  return new Promise((ok, no) => {
    const tc = google.accounts.oauth2.initTokenClient({ client_id: client, scope: "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly",
      callback: (r) => { if (r.error) return no(new Error(r.error)); token = { v: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 }; ok(token.v); } });
    tc.requestAccessToken();
  });
}
async function gapi(path, opt = {}) {
  const r = await fetch("https://www.googleapis.com/" + path, { ...opt, headers: { Authorization: "Bearer " + await driveToken(), ...(opt.headers || {}) } });
  if (!r.ok) throw new Error("Drive " + r.status + ": " + (await r.text()).slice(0, 200));
  return r;
}
const folderId = (s) => (s.match(/folders\/([\w-]+)/) || s.match(/id=([\w-]+)/) || [null, s])[1];
async function pull(id, dest) {
  let pageToken = "", n = 0;
  do {
    const q = encodeURIComponent(`'${id}' in parents and trashed=false`);
    const r = await (await gapi(`drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? "&pageToken=" + pageToken : ""}`)).json();
    for (const f of r.files) {
      const p = dest + "/" + f.name;
      if (f.mimeType === "application/vnd.google-apps.folder") n += await pull(f.id, p);
      else if (f.mimeType.startsWith("application/vnd.google-apps")) print("  skip (Google doc) " + p, "dim");
      else {
        print(`  ${p}  (${Number(f.size || 0).toLocaleString()} B)`, "dim");
        const buf = await (await gapi(`drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`)).arrayBuffer();
        await call({ put: { [p]: buf } }, [buf]); n++;
      }
    }
    pageToken = r.nextPageToken || "";
  } while (pageToken);
  return n;
}
async function drive(args) {
  const [sub, arg] = args;
  if (sub === "client") { localStorage.setItem(KEY_CLIENT, arg || ""); token = null; print("Drive client saved."); return; }
  if (sub === "pull") {
    const id = folderId(arg || "");
    const meta = await (await gapi(`drive/v3/files/${id}?fields=name&supportsAllDrives=true`)).json();
    lastFolder = id;
    print(`pulling ${meta.name} -> /drive/${meta.name}`);
    const n = await pull(id, "/drive/" + meta.name);
    print(`${n} files. cd "${meta.name}"`); return;
  }
  if (sub === "push") {
    if (!lastFolder) throw new Error("drive pull a folder first");
    const buf = await call({ get: abs(arg) }), name = arg.split("/").pop();
    const fd = new FormData();
    fd.append("metadata", new Blob([JSON.stringify({ name, parents: [lastFolder] })], { type: "application/json" }));
    fd.append("file", new Blob([buf]));
    await gapi("upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true", { method: "POST", body: fd });
    print("uploaded " + name); return;
  }
  print("drive client <id> | drive pull <folder link or id> | drive push <file>");
}

// ---------------------------------------------------------------- the prompt
const HELP_JS = `Browser-side commands:
  drive client <OAuth client id>    once (Google Cloud > Credentials > OAuth client "Web", JS origin = this site)
  drive pull <folder link or id>    copy a Drive folder here (kept between visits)
  drive push <file>                 upload a result to the last pulled folder
  get <file>                        download a file to this device
  clear`;
async function run(text) {
  const s = text.trim(); if (!s) return;
  print((cwd + " $ ") + s, "cmd");
  hist = hist.filter((h) => h !== s).concat(s).slice(-200); hpos = hist.length;
  try { localStorage.setItem(KEY_HIST, JSON.stringify(hist)); } catch { /* */ }
  const words = s.replace(/^bioscout\s+/, "").split(/\s+/);
  try {
    if (words[0] === "clear") { out.textContent = ""; return; }
    if (words[0] === "drive") return await drive(words.slice(1));
    if (words[0] === "get") {
      const buf = await call({ get: abs(words[1]) }), a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf])); a.download = words[1].split("/").pop(); a.click(); return;
    }
    await call({ line: s });
    if (words[0] === "help") print(HELP_JS);
  } catch (err) { if (!err.printed) print(err.message, "err"); }
}
$("form").onsubmit = (e) => { e.preventDefault(); const s = line.value; line.value = ""; run(s); };
line.onkeydown = (e) => {
  if (e.key === "ArrowUp" && hpos > 0) { line.value = hist[--hpos]; e.preventDefault(); }
  if (e.key === "ArrowDown") { hpos = Math.min(hist.length, hpos + 1); line.value = hist[hpos] || ""; e.preventDefault(); }
};
$("btnHelp").onclick = () => run("help");
$("btnFiles").onclick = () => $("files").click();
$("files").onchange = async () => {
  const put = {}, tr = [];
  for (const f of $("files").files) { const b = await f.arrayBuffer(); put[abs(f.name)] = b; tr.push(b); }
  await call({ put }, tr); print(`uploaded ${tr.length} file(s) to ${cwd}`); $("files").value = "";
};
print("BioScout console — type bioscout commands without 'bioscout' (e.g. simulate so …). 'help' for the list.", "dim");
call({ line: "pwd" }).catch(() => {});
