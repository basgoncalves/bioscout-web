/* secinfo.js -- one look for the title card of every lab section.
 *
 * In each lab view (Lab demo, Process, Simulate, Visualise, Analysis, BioFeedback,
 * Physics) the first card with a .labHead gets:
 *   - an (i) next to its title; the intro text that used to sit under the title
 *     (the <p class="note"> right after .labHead, or any element marked
 *     [data-secinfo]) moves into a tooltip shown on hover / focus / tap;
 *   - a "Data protection" section at the bottom of the card, always folded.
 * Views that re-render their HTML (Process, Visualise, Analysis) are picked up
 * again by a MutationObserver; a title that already has its (i) is left alone,
 * and an intro that renders later (Visualise) still gets one.
 */
import { t } from "./i18n.js";

const VIEWS = ["viewRecord", "viewProcess", "viewSimulate", "viewVisualise", "viewAnalysis", "viewBiofeedback", "viewPhysics"];

function enhance(section) {
  const card = [...section.querySelectorAll(".card")].find((c) => c.querySelector(".labHead"));
  if (!card) return;
  const head = card.querySelector(".labHead");
  if (head.querySelector(".secInfo")) { addDp(card); return; }
  const title = head.querySelector("b");
  let intro = card.querySelector("[data-secinfo]");
  const next = head.nextElementSibling;
  if (!intro && next && next.matches("p.note") && !next.classList.contains("hidden") && !next.classList.contains("bad") && !next.id) intro = next;
  if (title && intro) {
    const wrap = document.createElement("span");
    wrap.className = "secTitle";
    title.replaceWith(wrap);
    wrap.appendChild(title);
    const i = document.createElement("span");
    i.className = "secInfo"; i.tabIndex = 0; i.setAttribute("role", "button");
    i.setAttribute("aria-label", intro.textContent.trim());
    i.textContent = "i";
    const tip = document.createElement("span");
    tip.className = "secInfoTip"; tip.setAttribute("role", "tooltip");
    intro.removeAttribute("hidden"); intro.classList.remove("note"); intro.removeAttribute("style");
    tip.appendChild(intro);          // keeps its data-i18n, so a language change still reaches it
    i.appendChild(tip);
    wrap.appendChild(i);
  }
  addDp(card);
}

function addDp(card) {
  if (!card.querySelector(":scope > details.dpBox")) {
    const d = document.createElement("details");
    d.className = "note dpBox";      // folded: no "open" attribute, ever
    d.innerHTML = `<summary data-i18n="dp_title">${t("dp_title")}</summary><p data-i18n="dp_text" style="margin:6px 0 0">${t("dp_text")}</p>`;
    card.appendChild(d);
  }
}

export function mountSecInfo() {
  for (const id of VIEWS) {
    const s = document.getElementById(id);
    if (!s) continue;
    enhance(s);
    new MutationObserver(() => enhance(s)).observe(s, { childList: true, subtree: true });
  }
}
