"""Build data/opensim/models/Hand_DA.osim -- a right-hand OpenSim model made from the Digital Athlete's hand_r.

The carpals and metacarpals 2-5 stay on the 'hand' body; metacarpal 1 and the two thumb phalanges come from the
Digital Athlete as they are. Digital Athlete has no phalanges for fingers 2-5, so each is made here from the
Digital Athlete thumb phalanx meshes, placed along its metacarpal and scaled to typical phalanx/metacarpal length
ratios (Buryanov & Kotiuk 2010). Every joint is a PinJoint whose parent and child frames sit at the same point
in the hand's frame, so at zero all bodies coincide with the hand and every mesh stays where it is.
Coordinates are named as bioscout_web's hand tracker names its angles (index_mcp, thumb_cmc, ...), flexion +.

Run:  python tools/make_hand_model.py
"""
import os, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); M = os.path.join(HERE, "..", "data", "opensim", "models"); G = os.path.join(M, "Geometry")
S = 0.85                                                        # Digital Athlete's mesh scale on hand_r

def vtp(f):
    s = open(os.path.join(G, f)).read()
    def arr(after, name=None):
        a = s.split(after, 1)[1]; i = a.index("<DataArray") if name is None else a.index('Name="%s"' % name)
        a = a[a.index(">", i) + 1:]; return a[:a.index("</DataArray>")].split()
    P = np.array(arr("<Points>"), float).reshape(-1, 3)
    con = np.array(arr("<Polys>", "connectivity"), int); off = np.array(arr("<Polys>", "offsets"), int)
    return P, con, off

def write_vtp(f, P, con, off):
    fmt = lambda a, n: "\n".join(" ".join(str(x) for x in a[i:i + n]) for i in range(0, len(a), n))
    open(os.path.join(G, f), "w").write(f'''<?xml version="1.0"?>
<VTKFile type="PolyData" version="0.1" byte_order="LittleEndian">
\t<PolyData>
\t\t<Piece NumberOfPoints="{len(P)}" NumberOfVerts="0" NumberOfLines="0" NumberOfStrips="0" NumberOfPolys="{len(off)}">
\t\t<Points>
\t\t<DataArray type="Float32" NumberOfComponents="3" format="ascii">
{fmt(["%.6f" % v for v in P.ravel()], 3)}
\t\t</DataArray>
\t\t</Points>
\t\t<Polys>
\t\t<DataArray type="Int32" Name="connectivity" format="ascii">
{fmt(list(con), 12)}
\t\t</DataArray>
\t\t<DataArray type="Int32" Name="offsets" format="ascii">
{fmt(list(off), 12)}
\t\t</DataArray>
\t\t</Polys>
\t\t</Piece>
\t</PolyData>
</VTKFile>
''')

def axis(P, distal=np.array([0, -1.0, 0])):
    c = P.mean(0); u = np.linalg.svd(P - c)[2][0]; u = u if u @ distal > 0 else -u; t = (P - c) @ u
    return c, u, c + u * t.min(), c + u * t.max()               # centre, distal axis, proximal end, distal end

unit = lambda v: v / np.linalg.norm(v)
mc = {k: axis(vtp("metacarpal%d_rvs.vtp" % k)[0] * S) for k in range(1, 6)}
heads = np.array([mc[k][3] for k in range(2, 6)])
n = np.linalg.svd(heads - heads.mean(0))[2][2]; n = n if n[0] > 0 else -n   # palm normal, palmar (+x)

tp, tp_c, tp_o = vtp("thumb_proximal_rvs.vtp"); td, td_c, td_o = vtp("thumb_distal_rvs.vtp")
tpa, tda = axis(tp * S), axis(td * S)

def place(T, Tax, base, u, nrm, L, wid):
    """Template mesh points T (scaled) moved so its proximal end sits at base, its axis along u, length L."""
    c, ut, p0, p1 = Tax; Lt = np.linalg.norm(p1 - p0)
    vt = unit(np.cross(ut, np.cross(nrm, ut))) if abs(nrm @ ut) < 0.99 else unit(np.linalg.svd(T - c)[2][1])
    wt = np.cross(ut, vt); v = unit(nrm - (nrm @ u) * u); w = np.cross(u, v)
    D = T - p0; a, b, cc = D @ ut, D @ vt, D @ wt
    return base + np.outer(a * L / Lt, u) + np.outer(b * wid, v) + np.outer(cc * wid, w)

RATIO = {2: (.59, .34, .25), 3: (.70, .42, .28), 4: (.72, .45, .31), 5: (.62, .34, .30)}
WID = {2: .80, 3: .82, 4: .76, 5: .66}
NAME = {2: "index", 3: "middle", 4: "ring", 5: "little"}
bodies, joints = [], []        # (name, [(mesh, scale)]) ; (name, parent, child, centre, axis, coord, range)

def frame_euler(z, x_hint):
    z = unit(z); x = unit(x_hint - (x_hint @ z) * z); y = np.cross(z, x); R = np.column_stack([x, y, z])
    b = np.arcsin(np.clip(R[0, 2], -1, 1)); a = np.arctan2(-R[1, 2], R[2, 2]); c = np.arctan2(-R[0, 1], R[0, 0])
    return np.array([a, b, c])

carpals = ["pisiform", "lunate", "scaphoid", "triquetrum", "hamate", "capitate", "trapezoid", "trapezium"]
bodies.append(("hand", [(c + "_rvs.vtp", S) for c in carpals] + [("metacarpal%d_rvs.vtp" % k, S) for k in range(2, 6)]))
for k in range(2, 6):
    _, u, _, head = mc[k]; f = NAME[k]; L = np.linalg.norm(mc[k][3] - mc[k][2]); r1, r2, r3 = RATIO[k]
    j_mcp = head - 0.006 * u; j_pip = j_mcp + r1 * L * u; j_dip = j_pip + r2 * L * u
    z = unit(np.cross(u, n))
    for seg, base, Ls, T, Tax, con, off, wid, par, jn, rg in [
        ("p1", j_mcp, r1 * L, tp, tpa, tp_c, tp_o, WID[k], "hand", "mcp", (-30, 100)),
        ("p2", j_pip, r2 * L, tp, tpa, tp_c, tp_o, WID[k] * .85, f + "_p1", "pip", (0, 115)),
        ("p3", j_dip, r3 * L, td, tda, td_c, td_o, WID[k] * .9, f + "_p2", "dip", (-10, 90))]:
        mesh = "%s_%s_rvs.vtp" % (f, seg)
        write_vtp(mesh, place(T * S, Tax, base, u, n, Ls, wid), con, off)
        bodies.append((f + "_" + seg, [(mesh, 1.0)]))
        joints.append((f + "_" + jn, par, f + "_" + seg, base, z, n, rg))
# thumb: Digital Athlete's own bones
_, u1, cmc0, mc1d = mc[1]; mcp = (mc1d + tpa[2]) / 2; ip = (tpa[3] + tda[2]) / 2
nt = unit(mc[3][0] - mc[1][0]); nt = unit(nt - (nt @ u1) * u1)
bodies += [("thumb_mc", [("metacarpal1_rvs.vtp", S)]), ("thumb_p1", [("thumb_proximal_rvs.vtp", S)]), ("thumb_p2", [("thumb_distal_rvs.vtp", S)])]
for jn, par, ch, c, uu, rg in [("cmc", "hand", "thumb_mc", cmc0 + 0.003 * u1, u1, (-20, 60)), ("mcp", "thumb_mc", "thumb_p1", mcp, tpa[1], (-20, 80)),
                               ("ip", "thumb_p1", "thumb_p2", ip, tda[1], (-20, 90))]:
    ntj = unit(nt - (nt @ uu) * uu); joints.append(("thumb_" + jn, par, ch, c, unit(np.cross(uu, ntj)), ntj, rg))

V = lambda a: " ".join("%.6f" % x for x in a)
def body_xml(name, meshes):
    g = "".join(f'''
\t\t\t\t\t\t<Mesh name="{name}_geom_{i + 1}"><socket_frame>..</socket_frame><scale_factors>{s} {s} {s}</scale_factors><mesh_file>{m}</mesh_file></Mesh>''' for i, (m, s) in enumerate(meshes))
    mass = 0.4 if name == "hand" else 0.01
    return f'''
\t\t\t\t<Body name="{name}">
\t\t\t\t\t<attached_geometry>{g}
\t\t\t\t\t</attached_geometry>
\t\t\t\t\t<mass>{mass}</mass><mass_center>0 0 0</mass_center><inertia>1e-05 1e-05 1e-05 0 0 0</inertia>
\t\t\t\t</Body>'''
def frames(name, par, ch, c, e):
    return f'''<frames>
\t\t\t\t\t\t<PhysicalOffsetFrame name="{par}_offset"><socket_parent>/bodyset/{par}</socket_parent><translation>{V(c)}</translation><orientation>{V(e)}</orientation></PhysicalOffsetFrame>
\t\t\t\t\t\t<PhysicalOffsetFrame name="{ch}_offset"><socket_parent>/bodyset/{ch}</socket_parent><translation>{V(c)}</translation><orientation>{V(e)}</orientation></PhysicalOffsetFrame>
\t\t\t\t\t</frames>'''
J = [f'''
\t\t\t\t<WeldJoint name="ground_hand"><socket_parent_frame>ground_offset</socket_parent_frame><socket_child_frame>hand_offset</socket_child_frame>
\t\t\t\t\t<frames>
\t\t\t\t\t\t<PhysicalOffsetFrame name="ground_offset"><socket_parent>/ground</socket_parent><translation>0 1 0</translation><orientation>0 0 0</orientation></PhysicalOffsetFrame>
\t\t\t\t\t\t<PhysicalOffsetFrame name="hand_offset"><socket_parent>/bodyset/hand</socket_parent><translation>0 0 0</translation><orientation>0 0 0</orientation></PhysicalOffsetFrame>
\t\t\t\t\t</frames>
\t\t\t\t</WeldJoint>''']
for name, par, ch, c, z, xh, rg in joints:
    e = frame_euler(z, xh)
    J.append(f'''
\t\t\t\t<PinJoint name="{name}"><socket_parent_frame>{par}_offset</socket_parent_frame><socket_child_frame>{ch}_offset</socket_child_frame>
\t\t\t\t\t<coordinates><Coordinate name="{name}"><default_value>0</default_value><range>{np.radians(rg[0]):.4f} {np.radians(rg[1]):.4f}</range><clamped>true</clamped></Coordinate></coordinates>
\t\t\t\t\t{frames(name, par, ch, c, e)}
\t\t\t\t</PinJoint>''')
xml = f'''<?xml version="1.0" encoding="UTF-8" ?>
<OpenSimDocument Version="40000">
\t<Model name="Hand_DA">
\t\t<!-- Right hand from the Digital Athlete (hand_r); finger phalanges 2-5 built by tools/make_hand_model.py. Flexion is positive. -->
\t\t<gravity>0 -9.8066499999999994 0</gravity>
\t\t<BodySet name="bodyset">
\t\t\t<objects>{"".join(body_xml(b, m) for b, m in bodies)}
\t\t\t</objects>
\t\t</BodySet>
\t\t<JointSet name="jointset">
\t\t\t<objects>{"".join(J)}
\t\t\t</objects>
\t\t</JointSet>
\t</Model>
</OpenSimDocument>
'''
open(os.path.join(M, "Hand_DA.osim"), "w").write(xml)
print("Hand_DA.osim:", len(bodies), "bodies,", len(joints), "finger joints")
