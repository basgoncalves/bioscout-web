/* Sets without a video take their biomechanics from the videos of the same movement in the same session.
 *
 * Nothing is written to the record: a hand-counted set stays `manual` with an empty `perRep` (so trends, records and
 * assessments never see it), and the pages that show one session ask for this copy instead. Deleting or adding a
 * video therefore changes the estimate by itself. Each video counts once, however many reps it has. Videos with the
 * same load are used when there are any; otherwise all of them, and `est.otherLoad` says so. */
const num = (v) => typeof v === "number" && Number.isFinite(v);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const net = (s) => (s.addedKg || 0) - (s.assistKg || 0);
const sameLoad = (a, b) => Math.abs(net(a) - net(b)) < 0.5 && (a.loadDir || "down") === (b.loadDir || "down");
/** The measured sets a hand-counted set of `activity` would be estimated from. */
export function sourcesFor(session, set) {
  const all = (session?.sets || []).filter((x) => !x.manual && x.activity === set.activity && (x.perRep || []).length);
  const same = all.filter((x) => sameLoad(x, set));
  return { sets: same.length ? same : all, otherLoad: !same.length && all.length > 0 };
}
/** One rep whose every number is the mean over the videos of each video's own mean. */
export function meanRep(sets) {
  const acc = {};
  for (const s of sets) {
    const by = {};
    for (const r of s.perRep) for (const [k, v] of Object.entries(r)) if (k !== "rep" && num(v)) (by[k] = by[k] || []).push(v);
    for (const [k, v] of Object.entries(by)) (acc[k] = acc[k] || []).push(mean(v));
  }
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, +mean(v).toFixed(2)]));
}
function meanWave(sets) {
  const out = {};
  for (const k of new Set(sets.flatMap((s) => Object.keys(s.wave || {})))) {
    const w = sets.map((s) => s.wave?.[k]).filter((x) => Array.isArray(x)), n = w[0]?.length;
    out[k] = Array.from({ length: n || 0 }, (_, i) => { const v = w.filter((x) => x.length === n).map((x) => x[i]).filter(num); return v.length ? +mean(v).toFixed(1) : null; });
  }
  return Object.keys(out).length ? out : null;
}
/** The session with its hand-counted sets filled in. The session itself is not changed. */
export function withEstimates(session) {
  if (!session?.sets?.some((s) => s.manual)) return session;
  return { ...session, sets: session.sets.map((s) => {
    if (!s.manual || (s.perRep || []).length) return s;
    const src = sourcesFor(session, s); if (!src.sets.length) return s;
    const one = meanRep(src.sets), wave = meanWave(src.sets);
    return { ...s, perRep: Array.from({ length: s.reps }, (_, i) => ({ rep: i + 1, ...one })), ...(wave ? { wave } : {}),
             est: { from: src.sets.map((x) => x.index), otherLoad: src.otherLoad } };
  }) };
}
