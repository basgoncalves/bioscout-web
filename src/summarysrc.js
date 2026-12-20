/**
 * summarysrc.js -- where the trial summary page code comes from.
 *
 * summaryhtml.js lives in the Python bioscout package (bioscout/plot/summary_web/), the single
 * source shared with bioscout's own summary.html and live results page. It is loaded from jsDelivr
 * (GitHub, public repo) the first time a summary is drawn, at the bioscout commit pinned below.
 *
 * After pushing a change to summaryhtml.js in bioscout, set BIOSCOUT_REF to that commit (git rev-parse
 * HEAD in C:\Git\bioscout). A pinned commit never changes under the app; "main" would follow every push
 * but jsDelivr caches a branch for up to ~12 h.
 */
export const BIOSCOUT_REF = "main";
export const SUMMARY_URL =
  `https://cdn.jsdelivr.net/gh/basgoncalves/bioscout@${BIOSCOUT_REF}/bioscout/plot/summary_web/summaryhtml.js`;

/** The session summary page (sessionPage(data, root)) and the Plotly it draws with, from the same folder and commit. */
export const SESSION_URL = SUMMARY_URL.replace(/summaryhtml\.js$/, "sessionhtml.js");
// the app's own copy (assets/vendor, cached by the service worker): the 4.6 MB file from the bioscout
// repo on jsDelivr did not load (2026-12-01: "Plotly could not be loaded from https://cdn.jsdelivr.net/...")
export const PLOTLY_URL = new URL("../assets/vendor/plotly-2.35.2.min.js", import.meta.url).href;

export const LOCAL_SUMMARY_URL = new URL("../assets/vendor/summary_web/summaryhtml.js", import.meta.url).href;
let mod = null;
/** -> the summaryhtml.js module ({summaryData, summaryHtml, plotlyInline, METHODS}); cached. */
export function summaryModule() {
  /* build 387: offline, or jsDelivr unreachable -> the app's own copy (assets/vendor/summary_web, a snapshot of
   * bioscout's summary_web folder kept by the service worker; refresh it with tools/vendor_offline.sh) */
  if (!mod) mod = import(/* @vite-ignore */ SUMMARY_URL).catch(() => import(/* @vite-ignore */ LOCAL_SUMMARY_URL))
    .catch((e) => { mod = null; throw new Error(`summary page code could not be loaded (${SUMMARY_URL}, nor the app's copy): ${e.message || e}`); });
  return mod;
}
