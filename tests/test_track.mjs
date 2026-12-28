/* Recorded and imported routes: distance, noise, pauses, the packed route, GPX, the map. */
import * as T from "../src/track.js";
let bad = 0; const ok = (c, t, x = "") => { console.log(`  [${c ? "OK  " : "FAIL"}] ${t}${c ? "" : "  " + x}`); if (!c) bad++; };
const t0 = Date.UTC(2026, 11, 28, 9), M = 1 / 111195;               // one metre north, in degrees
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
ok(Math.abs(T.distance([38.7, -9.1], [39.7, -9.1]) - 111195) < 5, "a degree north is 111.2 km");
const run = T.newTrack("run", t0);
for (let s = 0; s <= 1000; s++) T.addFix(run, { lat: 38.7 + (3 * s + rnd() * 4) * M, lon: -9.1 + rnd() * 4 * M, acc: 8, time: t0 + s * 1000 });
ok(Math.abs(run.metres - 3000) < 90, "a noisy 3 km run is 3 km", run.metres.toFixed(0));
ok(T.seconds(run, t0 + 1e6) === 1000, "in 1000 s");
const still = T.newTrack("walk", t0);
for (let s = 0; s < 600; s++) T.addFix(still, { lat: 38.7 + rnd() * 6 * M, lon: -9.1 + rnd() * 6 * M, acc: 12, time: t0 + s * 1000 });
ok(still.metres < 10, "standing still for ten minutes is not a walk", still.metres.toFixed(0));
const j = T.newTrack("walk", t0); const f = (m, s, acc = 5) => T.addFix(j, { lat: 38.7 + m * M, lon: -9.1, acc, time: t0 + s * 1000 });
f(0, 0); f(20, 15); f(900, 16); f(40, 30); f(60, 45, 200);
ok(Math.abs(j.metres - 40) < 1, "a jump and an uncertain fix are left out", j.metres);
T.pauseTrack(j, t0 + 60e3); f(300, 100); T.resumeTrack(j, t0 + 300e3); f(500, 301); f(520, 316);
ok(Math.abs(j.metres - 60) < 1 && T.seconds(j, t0 + 330e3) === 90 && j.segs.length === 2, "nothing counts across a pause", JSON.stringify([j.metres, T.seconds(j, t0 + 330e3)]));
const c = T.toCardio(run, "Ann", t0 + 1e6), back = T.unpackRoute(c.route);
ok(back.length === 1 && T.distance(back[0][0], run.segs[0][0]) < 2 && T.distance(back[0].at(-1), run.segs[0].at(-1)) < 2 && c.route.length < 6000, "the route survives packing", c.route.length);
ok(T.packRoute([[[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]]) === "_p~iF~ps|U_ulLnnqC_mqNvxq`@", "in the usual polyline format");
const pts = [...Array(61)].map((_, i) => `<trkpt lon="-9.1" lat="${38.7 + i * 50 * M}"><time>${new Date(t0 + i * 15e3).toISOString()}</time><extensions><gpxtpx:hr>${140 + i % 3}</gpxtpx:hr></extensions></trkpt>`).join("");
const g = T.parseGpx(`<?xml version="1.0"?><gpx version="1.1"><trk><name>x</name><type>running</type><trkseg>${pts}</trkseg></trk></gpx>`, "Ann");
ok(g && g.kind === "run" && Math.abs(g.metres - 3000) < 3 && g.seconds === 900 && g.avgHr === 141, "a GPX file becomes an activity", JSON.stringify(g));
ok(T.parseGpx("<gpx><trk><trkseg></trkseg></trk></gpx>") === null && T.parseGpx("{}") === null, "a file with nothing in it is refused");
const svg = T.mapSVG(back); ok(/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png/.test(svg) && !/NaN/.test(svg) && (svg.match(/<image/g) || []).length <= 9, "the map draws, with few squares");
process.exit(bad ? 1 : 0);
