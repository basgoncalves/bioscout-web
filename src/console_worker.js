/* console_worker.js -- Pyodide behind console.html (developer console).
 * In:  {id, line} -> runs bioscout_console.main(line);  {id, put:{path: ArrayBuffer}} -> writes files;
 *      {id, sync:true} -> flushes /drive to IndexedDB;  {id, get:path} -> returns file bytes.
 *      {id, mount:[{name, data: File}]} -> the files read-only under /project (WORKERFS; Process > Terminal);
 *      {id, getAll: dir} -> every file under dir as {relative path: ArrayBuffer}; {home} -> cwd on first boot.
 * Out: {id, log}, then {id, done, cwd} or {id, error}. /drive persists between visits (IDBFS). */
/* global importScripts, loadPyodide */
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";
const PY_FILES = ["__init__.py", "model.py", "io.py", "ik.py", "scale.py", "id.py", "muscles.py", "so.py", "ma.py", "jra.py",
  "ceinms.py", "millard.py", "cmc.py", "iaa.py", "upgrade.py", "moco.py"];
let ready = null, cur = null;
const send = (m) => self.postMessage(m);
const syncfs = (py, populate) => new Promise((ok, no) => py.FS.syncfs(populate, (e) => (e ? no(e) : ok())));

function walk(py, dir, rel, out) {
  for (const n of py.FS.readdir(dir)) {
    if (n === "." || n === "..") continue;
    const p = dir + "/" + n, st = py.FS.stat(p);
    if (py.FS.isDir(st.mode)) walk(py, p, rel + n + "/", out); else out[rel + n] = py.FS.readFile(p).buffer;
  }
  return out;
}
function boot(base, home) {
  if (ready) return ready;
  ready = (async () => {
    importScripts(PYODIDE + "pyodide.js");
    const py = await loadPyodide({ indexURL: PYODIDE });
    await py.loadPackage(["numpy", "scipy"]);
    py.FS.mkdirTree("/lib/pyosim");
    const get = async (p) => { const r = await fetch(base + p, { cache: "no-cache" }); if (!r.ok) throw new Error("missing " + p); return r.text(); };
    for (const f of PY_FILES) { try { py.FS.writeFile("/lib/pyosim/" + f, await get("py/pyosim/" + f)); } catch (e) { if (f === "__init__.py") throw e; } }
    py.FS.writeFile("/lib/bioscout_console.py", await get("py/bioscout_console.py"));
    py.FS.mkdirTree("/drive");
    py.FS.mount(py.FS.filesystems.IDBFS, {}, "/drive");
    await syncfs(py, true);
    py.globals.set("js_log", (s) => cur !== null && send({ id: cur, log: String(s) }));
    if (home) py.FS.mkdirTree(home);
    py.runPython("import sys, os; sys.path.insert(0, '/lib'); import bioscout_console as bc; bc.LOG = js_log; os.chdir(" + JSON.stringify(home || "/drive") + ")");
    if (home) py.runPython("bc.HOME = " + JSON.stringify(home));
    return py;
  })();
  ready.catch(() => { ready = null; });
  return ready;
}

self.onmessage = async (e) => {
  const { id, line, put, sync, get, base, home, mount, getAll } = e.data;
  cur = id;
  try {
    if (!ready) send({ id, log: "loading Python (first time ~30 MB, then cached)..." });
    const py = await boot(base, home);
    if (mount) {
      try { py.FS.unmount("/project"); } catch { /* not mounted yet */ }
      py.FS.mkdirTree("/project");
      if (py.FS.filesystems.WORKERFS) py.FS.mount(py.FS.filesystems.WORKERFS, { blobs: mount }, "/project");
      else {                                       // no WORKERFS in this Pyodide: copy what fits (200 MB)
        let total = 0;
        for (const f of mount) {
          total += f.data.size; if (total > 2e8) { send({ id, log: "project larger than 200 MB: the rest is not copied" }); break; }
          const dir = ("/project/" + f.name).split("/").slice(0, -1).join("/"); py.FS.mkdirTree(dir);
          py.FS.writeFile("/project/" + f.name, new Uint8Array(await f.data.arrayBuffer()));
        }
      }
    } else if (getAll) {
      const files = walk(py, getAll, "", {});
      send({ id, files }, Object.values(files)); return;
    } else if (put) {
      for (const [p, buf] of Object.entries(put)) {
        const dir = p.split("/").slice(0, -1).join("/");
        if (dir) py.FS.mkdirTree(dir);
        py.FS.writeFile(p, new Uint8Array(buf));
      }
      await syncfs(py, false);
    } else if (get) {
      const b = py.FS.readFile(get);
      send({ id, file: b.buffer }, [b.buffer]);
    } else if (line !== undefined) {
      await py.runPythonAsync("bc.main(" + JSON.stringify(line) + ")");
      await syncfs(py, false);
    } else if (sync) await syncfs(py, false);
    send({ id, done: true, cwd: py.runPython("import os; os.getcwd()") });
  } catch (err) {
    send({ id, error: String((err && err.message) || err).split("\n").filter(Boolean).slice(-8).join("\n") });
  }
};
