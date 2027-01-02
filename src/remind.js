/**
 * remind.js -- one reminder a day to log something, with no server behind it.
 *
 * On an app installed from Chrome or Edge the browser wakes the service worker by itself once in a while (Periodic Background
 * Sync, at most every 12 hours); sw.js then shows a notification if nothing was logged that day. What it needs to know is kept in
 * a cache on the phone: { on, last (the last day with an entry), shown, title, body, lang }. The browser picks the moment, so a
 * fixed time, and every other browser (iPhone), goes through the calendar instead. Nothing is sent anywhere.
 */
export const CACHE = "bioscout-remind", KEY = "./__remind", TAG = "daily-reminder", LS = "bioscout.remind.v1";
const MIN_GAP = 12 * 3600e3;

export const localKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** The day an entry of any log belongs to: a day as it is written, a time as the local day it falls on. */
export function entryDay(x) {
  const v = x?.day || x?.at || x?.key || x?.date; if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v); return Number.isNaN(+d) ? "" : localKey(d);
}
/** The latest day, up to today, with an entry in any of the lists. */
export function lastLogged(lists, now = new Date()) {
  const today = localKey(now); let best = "";
  for (const l of lists) for (const x of l || []) { const k = entryDay(x); if (k > best && k <= today) best = k; }
  return best;
}
export const isOn = () => { try { return localStorage.getItem(LS) === "1"; } catch { return false; } };

async function read() { try { const r = await (await caches.open(CACHE)).match(KEY); return r ? await r.json() : {}; } catch { return {}; } }
async function write(patch) { const c = await caches.open(CACHE), next = { ...(await read()), ...patch }; await c.put(KEY, new Response(JSON.stringify(next), { headers: { "content-type": "application/json" } })); }

const worker = async () => (navigator.serviceWorker ? (await navigator.serviceWorker.getRegistration()) || null : null);
/** "ok", or why this browser cannot do it: "install" (could, once installed), "none". */
export async function support() {
  if (!("Notification" in window) || !("caches" in window)) return "none";
  const reg = await worker(); if (!reg || !("periodicSync" in reg)) return "none";
  try { return (await navigator.permissions.query({ name: "periodic-background-sync" })).state === "granted" ? "ok" : "install"; } catch { return "none"; }
}
/** Turn it on: "ok", "denied" (notifications refused), or what support() says. */
export async function turnOn(info) {
  const s = await support(); if (s !== "ok") return s;
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  try { await (await worker()).periodicSync.register(TAG, { minInterval: MIN_GAP }); } catch { return "install"; }
  await write({ ...info, on: true }); localStorage.setItem(LS, "1"); return "ok";
}
export async function turnOff() {
  try { localStorage.removeItem(LS); } catch { /* none kept */ }
  await write({ on: false }); try { await (await worker()).periodicSync.unregister(TAG); } catch { /* not registered */ }
}
/** Keep the worker's copy up to date: called after each redraw. Takes back a reminder still showing once something is logged. */
let lastInfo = "";
export async function keep(info) {
  const s = JSON.stringify(info); if (!isOn() || s === lastInfo) return; lastInfo = s;
  try {
    await write(info);
    if (info.last === localKey(new Date())) for (const n of (await (await worker())?.getNotifications?.({ tag: TAG })) || []) n.close();
  } catch { lastInfo = ""; }
}
export async function tryNow({ title, body, lang }) { const reg = await worker(); if (reg) await reg.showNotification(title, { body, lang, tag: TAG, icon: "./assets/icons/icon-192.png" }); }

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d, hm) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${hm.replace(":", "")}00`;
/** A daily calendar entry at a fixed local time, with an alert at that time. */
export function icsText({ title, body, time, now = new Date() }) {
  const esc = (s) => String(s).replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n"), st = stamp(now, time);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BioScout//Daily reminder//EN", "BEGIN:VEVENT", "UID:daily-reminder@bioscout", `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, "")}`,
    `DTSTART:${st}`, "DURATION:PT5M", "RRULE:FREQ=DAILY", `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(body)}`, "TRANSP:TRANSPARENT", "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(title)}`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
}
/** The same entry as a Google Calendar page: Android has no good way to open a calendar file. Its alert is the calendar's own default. */
export function googleUrl({ title, body, time, now = new Date() }) {
  const [h, m] = time.split(":").map(Number), a = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m), b = new Date(+a + 3e5), f = (d) => stamp(d, `${pad(d.getHours())}:${pad(d.getMinutes())}`);
  return "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: title, details: body, dates: `${f(a)}/${f(b)}`, recur: "RRULE:FREQ=DAILY" });
}
