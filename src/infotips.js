/* Explanations behind an (i), in the profile interface.
 *
 * The pages write their explanations as <p class="note"> under the thing they explain. Here each one is hidden and
 * its text opens from an (i) next to the nearest heading, in a balloon that points at it. A tap anywhere closes it.
 * The notes stay in the page, so a language change still reaches them. What a person must see stays in sight:
 * warnings (.banner, .bad), a note that is the only content (.keep), alerts, and the account deletion text. */
const SKIP = ".keep, .banner, .bad, .warn, .inTip, [id], [role=alert]", OUT = ".dangerBox, [data-sec=cycle], .iTipBody, #addDlg, #infoDlg";
const HEAD = "h1, h2, h3, h4, legend, .iHead";
const shown = (e) => getComputedStyle(e).display !== "none";

function hostOf(n, root) {
  for (let cur = n; cur && cur !== root; cur = cur.parentElement) {
    for (let p = cur.previousElementSibling; p; p = p.previousElementSibling) {
      const own = p.querySelector("[data-ihead]"); if (own) return own;
      if (p.matches("summary")) return p.querySelector(".pfName, b, h4") || p;
      if ((p.matches(HEAD) || p.style.fontWeight === "600") && shown(p) && !p.classList.contains("inTip")) return p;
    }
  }
  return null;
}
function button(host, label) {
  let b = host.querySelector(":scope > .iBtn");
  if (!b) {
    b = document.createElement("button"); b.type = "button"; b.className = "iBtn"; b.textContent = "i"; b._n = [];
    b.setAttribute("aria-label", label()); host.append(" ", b);
  }
  return b;
}
export function tidyNotes(root, label) {
  for (const d of root.querySelectorAll("details.iTip:not(.inTip)")) {
    const b = button(d.parentElement, label); b._n.push(d.querySelector(".iTipBody")); d.classList.add("inTip");
  }
  for (const n of root.querySelectorAll(".note")) {
    if (n.matches(SKIP) || n.closest(OUT) || !n.textContent.trim() || n.querySelector("button, input, select")) continue;
    const host = hostOf(n, root); if (!host) continue;
    button(host, label)._n.push(n); n.classList.add("inTip");
  }
}
/** Keep these parts of the page tidy as they are redrawn (before the browser paints). */
export function watchNotes(roots, on, label) {
  for (const r of roots.filter(Boolean)) {
    const go = () => { if (on()) tidyNotes(r, label); };
    new MutationObserver(go).observe(r, { childList: true, subtree: true }); go();
  }
}
export function wireInfo(dlg, close) {
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.(".iBtn"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const box = document.createElement("div");
    // A section can be redrawn under a heading that stays: only what is on the page now, and each text once.
    b._n = b._n.filter((n) => n.isConnected); const seen = new Set();
    for (const n of b._n) { const k = n.textContent.trim(); if (seen.has(k)) continue; seen.add(k); const c = n.cloneNode(true); c.classList.remove("inTip", "note"); c.removeAttribute("style"); for (const x of [c, ...c.querySelectorAll("[id]")]) x.removeAttribute("id"); box.append(c); }
    const x = document.createElement("button"); x.type = "button"; x.className = "ghost"; x.textContent = close(); x.onclick = () => dlg.close();
    box.className = "infoText";
    dlg.replaceChildren(box, x); dlg.showModal(); box.scrollTop = 0;
    // Under the (i) when there is room, else above it; never past the edge of the screen.
    const at = b.getBoundingClientRect(), w = dlg.offsetWidth, W = document.documentElement.clientWidth, H = window.innerHeight, mid = at.left + at.width / 2;
    const left = Math.max(12, Math.min(W - w - 12, mid - w / 2)), under = H - at.bottom, below = under >= dlg.offsetHeight + 24 || under >= at.top;
    dlg.classList.toggle("above", !below);
    dlg.style.setProperty("--tip", `${Math.max(18, Math.min(w - 18, mid - left))}px`); dlg.style.setProperty("--room", `${Math.max(120, (below ? under : at.top) - 40)}px`);
    dlg.style.left = `${left}px`; dlg.style.top = below ? `${at.bottom + 12}px` : "auto"; dlg.style.bottom = below ? "auto" : `${H - at.top + 12}px`;
  }, true);
  dlg.addEventListener("click", (e) => { if (!e.target.closest("a")) dlg.close(); });
}
