/**
 * demo.js -- fills the demo's own storage before the app reads it, and opens and leaves the demo.
 *
 * Imported first by index.html, so the goal, the meals and the sessions are there when the page's own code starts.
 * `window.BS_DEMO` and the separate storage come from the first script in index.html.
 */
import { importAll, listProfiles } from "./profiles.js";
import { getLang } from "./i18n.js";
import { demoData, DEMO_NAME } from "./demoathlete.js";
export { DEMO_NAME };
export const IN_DEMO = !!window.BS_DEMO;
const FLAG = "bioscout.demo.v1", OWN = "bsdemo:", today = () => new Date().toDateString();

function empty() {
  for (const k of Object.keys(sessionStorage)) if (k.startsWith(OWN)) sessionStorage.removeItem(k);
  try { indexedDB.deleteDatabase("bioscout.media.v1"); } catch { /* none */ }        // the demo's own: the name is changed on the way
}
function go(view) { history.replaceState({ view }, "", location.pathname + "#viewLogin"); location.reload(); }
export function openDemo() { try { empty(); sessionStorage.setItem(FLAG, "1"); } catch { return false; } go("viewLogin"); return true; }
export function leaveDemo() { empty(); sessionStorage.removeItem(FLAG); go("viewLogin"); }

// A demo left open overnight starts again, so that it always ends today.
if (IN_DEMO && (!listProfiles().profiles.length || localStorage.getItem("bioscout.demoday") !== today())) {
  empty();
  const { data, goal } = demoData(new Date(), getLang());
  localStorage.setItem("bioscout.energy.v1", JSON.stringify(goal)); localStorage.setItem("bioscout.goalset.v1", "1"); localStorage.setItem("bioscout.demoday", today());
  importAll(data);
}
