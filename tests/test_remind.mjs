/** The daily reminder: which day an entry belongs to, when it is due, and the calendar entry. */
import { readFileSync } from "node:fs";
import { entryDay, lastLogged, icsText, googleUrl } from "../src/remind.js";
let fails = 0; const ok = (c, m) => { console.log(`  [${c ? "OK  " : "FAIL"}] ${m}`); if (!c) fails++; };
const now = new Date(2027, 0, 2, 12), at = (d, h) => new Date(2027, 0, d, h).toISOString();
ok(entryDay({ at: at(2, 0) }) === "2027-01-02" && entryDay({ day: "2027-01-01", at: at(2, 9) }) === "2027-01-01" && entryDay({}) === "" && entryDay({ at: "x" }) === "", "an entry's day");
ok(lastLogged([[{ at: at(1, 9) }], null, [{ day: "2027-01-02" }, { day: "2027-02-01" }]], now) === "2027-01-02" && lastLogged([[]], now) === "", "the last day with an entry, never a later one");
const src = readFileSync("sw.js", "utf8"), due = new Function(src.match(/const remindDue = [\s\S]*?\n};/)[0] + "return remindDue")();
const t = (h) => new Date(2027, 0, 2, h);
ok(due({ on: true, last: "2027-01-01" }, t(11)) === "2027-01-02" && due({ on: true, last: "" }, t(23)), "due from 11:00 when nothing is logged");
ok(!due({ on: true, last: "2027-01-01" }, t(10)) && !due({ on: true, last: "2027-01-02" }, t(15)) && !due({ on: true, last: "", shown: "2027-01-02" }, t(23)) && !due({ on: false }, t(15)) && !due(null, t(15)), "not in the morning, not after an entry, not twice, not when off");
const ics = icsText({ title: "A, b", body: "c", time: "20:05", now });
ok(ics.includes("DTSTART:20270102T200500\r\n") && ics.includes("RRULE:FREQ=DAILY") && ics.includes("TRIGGER:PT0M") && ics.includes("SUMMARY:A\\, b"), "calendar file: daily, at the time, with an alert");
ok(decodeURIComponent(googleUrl({ title: "A", body: "b", time: "23:58", now })).includes("dates=20270102T235800/20270103T000300"), "Google Calendar entry across midnight");
console.log(fails ? `${fails} failed` : "All checks passed"); process.exit(fails ? 1 : 0);
