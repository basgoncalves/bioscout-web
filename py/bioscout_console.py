"""bioscout_console -- the browser twin of the `bioscout` CLI for BioScout Web's developer console.

Every line typed in console.html is already a bioscout command ("simulate so ..." == "bioscout simulate so ...").
Runs in Pyodide with py/pyosim (pure Python), so only the tools pyosim has are here:
    simulate ik|scale|id|so|ma|jra|cmc|ceinms   key=value arguments, paths relative to the current folder
plus shell helpers: ls, cd, pwd, cat, head, py <python>, help.  Drive files arrive under /drive (see `drive` in JS).
"""
import os, shlex, sys, time, traceback

HOME = "/drive"
LOG = print

SIM_HELP = {
    "ik": "model= trc= [tasks=] [markerset=] [t0= t1=] [out=ik.mot]",
    "scale": "model= trc= setup= out= [mass=] [markerset=]",
    "id": "model= ik= [grf=] [loads=] [t0= t1=] [cutoff=6] [out=inverse_dynamics.sto]",
    "so": "model= ik= id= [actuators=] [t0= t1=] [strength=1] [out=so]",
    "ma": "model= ik= [forces=] [out=ma]",
    "jra": "model= ik= forces= (grf= | loads=) [out=jra.sto]",
    "cmc": "model= ik= loads= [grf=] [actuators=] [tasks=] [t0= t1=] [window=0.01] [passive=false] [out=cmc]",
    "ceinms": "model= ik= id= [emg=] [mode=execution|calibration] [approach=hybrid] [calibration=] [t0= t1=] [out=ceinms]",
}


def _kv(args):
    d = {}
    for a in args:
        a = a.lstrip("-")
        if "=" not in a:
            raise SystemExit(f"expected key=value, got '{a}'")
        k, v = a.split("=", 1)
        d[k.replace("-", "_")] = v
    return d


def _p(d, k, req=True):
    v = d.get(k)
    if v in (None, ""):
        if req:
            raise SystemExit(f"missing {k}=")
        return None
    return os.path.abspath(v)


def _tr(d):
    return (float(d["t0"]), float(d["t1"])) if d.get("t0") and d.get("t1") else None


def simulate(argv):
    if not argv or argv[0] in ("-h", "--help", "help"):
        LOG("simulate TOOL key=value ...   (browser engine: pyosim)")
        for k, v in SIM_HELP.items():
            LOG(f"  simulate {k:<7} {v}")
        return
    tool, d = argv[0], _kv(argv[1:])
    if tool not in SIM_HELP:
        raise SystemExit(f"simulate {tool}: not available in the browser (pyosim has: {', '.join(SIM_HELP)})")
    from pyosim.model import Model
    t = time.time()
    if tool == "ik":
        from pyosim import ik
        ik.run(_p(d, "model"), _p(d, "trc"), _p(d, "tasks", False), os.path.abspath(d.get("out", "ik.mot")), _tr(d),
               log=LOG, markerset=_p(d, "markerset", False))
    elif tool == "scale":
        from pyosim import scale
        scale.run(_p(d, "model"), _p(d, "trc"), _p(d, "out"), setup_path=_p(d, "setup"),
                  mass=float(d["mass"]) if d.get("mass") else None, markerset=_p(d, "markerset", False), log=LOG)
    elif tool == "id":
        from pyosim import id as idt
        m = Model(_p(d, "model")); loads = _p(d, "loads", False)
        if not loads and d.get("grf"):
            loads = idt.make_grf_xml(m, _p(d, "grf"), _p(d, "ik"), os.path.abspath("GRF.xml"), log=LOG)
        idt.run(m, _p(d, "ik"), loads, os.path.abspath(d.get("out", "inverse_dynamics.sto")), loads_mot=_p(d, "grf", False),
                keep=_tr(d), cutoff=float(d.get("cutoff", 6)), log=LOG)
    elif tool == "so":
        from pyosim import so
        so.run(Model(_p(d, "model")), _p(d, "ik"), _p(d, "id"), os.path.abspath(d.get("out", "so")),
               actuators=_p(d, "actuators", False), t_range=_tr(d), log=LOG, strength=float(d.get("strength", 1)))
    elif tool == "ma":
        from pyosim import ma
        ma.run(Model(_p(d, "model")), _p(d, "ik"), os.path.abspath(d.get("out", "ma")), forces_sto=_p(d, "forces", False), log=LOG)
    elif tool == "jra":
        from pyosim import jra, id as idt
        loads = _p(d, "loads", False) or idt.make_grf_xml(Model(_p(d, "model")), _p(d, "grf"), _p(d, "ik"), os.path.abspath("GRF.xml"), log=LOG)
        jra.run(_p(d, "model"), _p(d, "ik"), _p(d, "forces"), loads, os.path.abspath(d.get("out", "jra.sto")),
                loads_mot=_p(d, "grf", False), log=LOG)
    elif tool == "cmc":
        from pyosim import cmc
        cmc.run(_p(d, "model"), _p(d, "ik"), _p(d, "loads"), os.path.abspath(d.get("out", "cmc")), actuators=_p(d, "actuators", False),
                tasks=_p(d, "tasks", False), t_range=_tr(d), window=float(d.get("window", 0.01)),
                passive=str(d.get("passive", "false")).lower() in ("1", "true", "yes"), loads_mot=_p(d, "grf", False), log=LOG)
    elif tool == "ceinms":
        from pyosim import ceinms
        out = os.path.abspath(d.get("out", "ceinms"))
        if d.get("mode", "execution") == "calibration":
            ceinms.calibrate(_p(d, "model"), _p(d, "ik"), _p(d, "id"), _p(d, "emg", False), out,
                             approach=d.get("approach", "hybrid"), t_range=_tr(d), log=LOG)
        else:
            ceinms.execute(_p(d, "model"), _p(d, "ik"), _p(d, "id"), out, emg_mot=_p(d, "emg", False), approach=d.get("approach", "hybrid"),
                           mode=d.get("mode", "execution"), calibration=_p(d, "calibration", False), t_range=_tr(d), log=LOG)
    else:
        raise SystemExit(f"simulate {tool}: not available in the browser (pyosim has: {', '.join(SIM_HELP)})")
    LOG(f"[simulate {tool}] done in {time.time() - t:.1f} s")


COMMANDS = {"help", "-h", "--help", "simulate", "ls", "cd", "pwd", "cat", "head", "py", "bioscout"}
_NS = {"__name__": "__console__"}     # the Python prompt's own variables, kept between lines


def python(code):
    """Anything that is not a bioscout command is Python, like a normal Python prompt: 1+1 -> 2."""
    try:
        r = eval(compile(code, "<console>", "eval"), _NS)
        if r is not None: LOG(repr(r))
    except SyntaxError:
        exec(compile(code, "<console>", "exec"), _NS)


def main(line):
    """Run one console line. Returns nothing; output goes through LOG."""
    first = line.strip().split(None, 1)[0] if line.strip() else ""
    if first and first not in COMMANDS:
        try: python(line.strip())
        except Exception: LOG(traceback.format_exc(limit=2).rstrip())
        return
    argv = shlex.split(line.strip())
    if argv and argv[0] == "bioscout":
        argv = argv[1:]
    if not argv:
        return
    cmd, rest = argv[0], argv[1:]
    try:
        if cmd in ("help", "-h", "--help"):
            LOG(__doc__.strip()); LOG(""); simulate([])
        elif cmd == "simulate":
            simulate(rest)
        elif cmd == "ls":
            p = rest[0] if rest else "."
            for n in sorted(os.listdir(p)):
                f = os.path.join(p, n)
                LOG(n + "/" if os.path.isdir(f) else f"{n}  ({os.path.getsize(f):,} B)")
        elif cmd == "cd":
            os.chdir(rest[0] if rest else HOME)
        elif cmd == "pwd":
            LOG(os.getcwd())
        elif cmd in ("cat", "head"):
            n = 20 if cmd == "head" else 10 ** 9
            with open(rest[0], errors="replace") as fh:
                for i, l in enumerate(fh):
                    if i >= n: break
                    LOG(l.rstrip("\n"))
        elif cmd == "py":
            python(line.split("py", 1)[1].strip())
        else:
            LOG(f"'{cmd}' is not available in the browser console. Try: help")
    except SystemExit as e:
        LOG(f"error: {e}")
    except Exception:
        LOG(traceback.format_exc(limit=3).rstrip())
