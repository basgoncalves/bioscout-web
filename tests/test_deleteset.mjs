/* Deleting a set: from the open session and a filed one, its curves with it, no index used twice. */
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const P = await import("../src/profiles.js"); let bad = 0; const ok = (c, t, x = "") => { console.log(`  [${c ? "OK  " : "FAIL"}] ${t}${c ? "" : "  " + x}`); if (!c) bad++; };
P.saveProfile({ name: "Ann" }); const s = P.newSession("Ann"); for (let i = 0; i < 3; i++) P.addManualSet("squat", 5);
const id = P.getSession().started, ix = () => P.getSession().sets.map((x) => x.index).join();
ok(P.deleteSet(id, 2) && ix() === "1,3", "a set goes", ix()); P.addManualSet("squat", 4); ok(ix() === "1,3,4", "the next one gets a new number", ix());
ok(!P.deleteSet(id, 2) && !P.deleteSet("nope", 1), "a set that is not there changes nothing");
const before = structuredClone(P.getSession()); before.u = "2000-01-01T00:00:00.000Z"; P.archiveSession();
const f = () => P.listArchive().find((x) => x.started === id);
ok(P.deleteSet(id, 1) && f().sets.length === 2, "from a filed session too");
P.importAll({ ...P.exportAll(), session: null, archive: [before] }); ok(f().sets.length === 2, "an older copy does not bring it back");
P.deleteSet(id, 3); P.deleteSet(id, 4); ok(f() && f().sets.length === 0, "the emptied session stays as an empty record");
process.exit(bad ? 1 : 0);
