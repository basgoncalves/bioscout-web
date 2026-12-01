/* docx.js -- read a Word .docx on this device and turn it into a PDF.
 *
 * The browser has no Word engine, so this is a small reader of the parts most
 * forms and letters use: paragraphs (alignment, indents, spacing, Title/Heading
 * styles), runs (bold, italic, underline, size, colour, super/subscript), tabs and
 * breaks, numbered/bulleted lists, tables, images (body and header/footer, e.g.
 * logos), hyperlinks, and form fields. Legacy text fields (FORMTEXT), legacy check
 * boxes (FORMCHECKBOX), content controls and their check boxes become real boxes
 * you can type into / tick in the preview before saving.
 *
 * "Save as PDF" prints the preview through the browser's print dialog (pick
 * "Save as PDF" there). What you typed is printed; the PDF itself is not a
 * fillable form -- browsers cannot write PDF form fields.
 * Nothing is uploaded: the file is read on this device.
 */
import { unzip } from "./proc_io.js";

const EMU_PX = 96 / 914400;          // EMU -> CSS px
const TW_PX = 96 / 1440;             // twips -> CSS px
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const kids = (el, name) => (el ? [...el.childNodes].filter((n) => n.nodeType === 1 && (!name || n.nodeName === name)) : []);
const kid = (el, name) => kids(el, name)[0] || null;
const att = (el, name) => (el ? el.getAttribute(name) : null);
const on = (el) => !!el && !/^(0|false|off|none)$/i.test(att(el, "w:val") || "");
function find(el, name) { // first descendant with this tag
  if (!el) return null;
  const l = el.getElementsByTagName(name);
  return l && l.length ? l[0] : null;
}

/** Parse a .docx (ArrayBuffer) into { html, css, title, fields } using `parseXml(text)`. */
export async function docxToHtml(buf, { parseXml = (t) => new DOMParser().parseFromString(t, "application/xml") } = {}) {
  const z = await unzip(buf);
  const xml = async (p) => { const t = await z.text(p); return t ? parseXml(t) : null; };
  const doc = await xml("word/document.xml");
  if (!doc) throw new Error("not a Word .docx (no word/document.xml)");

  // relationships -> images / links, per part
  async function rels(part) {
    const p = part.replace(/([^/]+)$/, "_rels/$1.rels");
    const r = await xml(p), map = {};
    if (r) for (const e of [...r.getElementsByTagName("Relationship")]) map[att(e, "Id")] = { target: att(e, "Target"), mode: att(e, "TargetMode") };
    return map;
  }
  const imgCache = {};
  async function imgSrc(target) {
    const path = target.startsWith("/") ? target.slice(1) : "word/" + target.replace(/^\.\//, "");
    if (imgCache[path]) return imgCache[path];
    const b = await z.bytes(path); if (!b) return "";
    const ext = path.split(".").pop().toLowerCase();
    const mime = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", svg: "image/svg+xml", webp: "image/webp" }[ext];
    if (!mime) return "";   // emf/wmf: browsers cannot draw them
    let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return (imgCache[path] = `data:${mime};base64,${btoa(s)}`);
  }

  // styles: paragraph style -> run/para props (one level of basedOn), plus doc defaults
  const styles = {}, stDoc = await xml("word/styles.xml");
  let defRPr = null;
  if (stDoc) {
    defRPr = find(find(stDoc, "w:rPrDefault"), "w:rPr");
    for (const s of [...stDoc.getElementsByTagName("w:style")]) {
      styles[att(s, "w:styleId")] = { name: att(kid(s, "w:name"), "w:val") || "", based: att(kid(s, "w:basedOn"), "w:val"), pPr: kid(s, "w:pPr"), rPr: kid(s, "w:rPr") };
    }
  }
  const styleChain = (id) => { const out = []; let g = 0; while (id && styles[id] && g++ < 6) { out.unshift(styles[id]); id = styles[id].based; } return out; };

  // numbering: numId -> ilvl -> { fmt, text, start }
  const num = {}, nDoc = await xml("word/numbering.xml");
  if (nDoc) {
    const abs = {};
    for (const a of [...nDoc.getElementsByTagName("w:abstractNum")]) {
      abs[att(a, "w:abstractNumId")] = Object.fromEntries(kids(a, "w:lvl").map((l) => [att(l, "w:ilvl"), {
        fmt: att(kid(l, "w:numFmt"), "w:val") || "decimal", text: att(kid(l, "w:lvlText"), "w:val") || "", start: +(att(kid(l, "w:start"), "w:val") || 1) }]));
    }
    for (const n of [...nDoc.getElementsByTagName("w:num")]) num[att(n, "w:numId")] = abs[att(kid(n, "w:abstractNumId"), "w:val")] || {};
  }
  const counters = {};
  const roman = (n) => { const r = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]; let s = ""; for (const [v, c] of r) while (n >= v) { s += c; n -= v; } return s; };
  function listLabel(numId, ilvl) {
    const def = num[numId]?.[ilvl]; if (!def || numId === "0") return null;
    const c = (counters[numId] ||= {});
    c[ilvl] = (c[ilvl] ?? def.start - 1) + 1;
    for (const k of Object.keys(c)) if (+k > +ilvl) delete c[k];
    if (def.fmt === "bullet") return /[]/.test(def.text) || !def.text ? "•" : def.text.replace(//g, "▪").replace(//g, "➢");
    return def.text.replace(/%(\d)/g, (_, d) => {
      const lv = String(+d - 1), v = c[lv] ?? num[numId][lv]?.start ?? 1, f = num[numId][lv]?.fmt || "decimal";
      return f === "lowerLetter" ? String.fromCharCode(96 + v) : f === "upperLetter" ? String.fromCharCode(64 + v)
        : f === "lowerRoman" ? roman(v) : f === "upperRoman" ? roman(v).toUpperCase() : String(v);
    });
  }

  const fields = [];
  let fieldN = 0;

  function runCss(rPrs) {
    const st = {};
    for (const r of rPrs) {
      if (!r) continue;
      for (const [tag, set] of [["w:b", (e) => (st["font-weight"] = on(e) ? "bold" : "normal")],
        ["w:i", (e) => (st["font-style"] = on(e) ? "italic" : "normal")],
        ["w:u", (e) => (st["text-decoration"] = on(e) ? "underline" : "none")],
        ["w:strike", (e) => on(e) && (st["text-decoration"] = "line-through")],
        ["w:caps", (e) => on(e) && (st["text-transform"] = "uppercase")],
        ["w:sz", (e) => (st["font-size"] = `${+att(e, "w:val") / 2}pt`)],
        ["w:color", (e) => { const v = att(e, "w:val"); if (v && v !== "auto") st.color = "#" + v; }],
        ["w:highlight", (e) => { const v = att(e, "w:val"); if (v && v !== "none") st.background = v; }],
        ["w:rFonts", (e) => { const f = att(e, "w:ascii") || att(e, "w:hAnsi"); if (f) st["font-family"] = `'${f.replace(/'/g, "")}', serif`; }],
        ["w:vertAlign", (e) => { const v = att(e, "w:val"); if (v === "superscript") st["vertical-align"] = "super"; else if (v === "subscript") st["vertical-align"] = "sub"; if (v !== "baseline") st["font-size"] = "0.7em"; }]]) {
        const e = kid(r, tag); if (e) set(e);
      }
    }
    return Object.entries(st).map(([k, v]) => `${k}:${v}`).join(";");
  }

  /* Paragraph content, walking runs and keeping complex-field state (FORMTEXT). */
  async function inline(nodes, ctx, R) {
    let h = "";
    for (const n of nodes) {
      const tag = n.nodeName;
      if (tag === "w:r") h += await run(n, ctx, R);
      else if (tag === "w:hyperlink") {
        const rel = R[att(n, "r:id")], inner = await inline(kids(n), ctx, R);
        h += rel ? `<a href="${esc(rel.target)}">${inner}</a>` : inner;
      } else if (tag === "w:sdt") h += await sdt(n, ctx, R, true);
      else if (tag === "w:fldSimple") h += await inline(kids(n), ctx, R);
      else if (["w:ins", "w:smartTag", "w:customXml", "w:dir", "w:bdo"].includes(tag)) h += await inline(kids(n), ctx, R);
    }
    return h;
  }

  async function run(r, ctx, R) {
    const rPr = kid(r, "w:rPr");
    const rs = kid(rPr, "w:rStyle"), rsChain = rs ? styleChain(att(rs, "w:val")).map((s) => s.rPr) : [];
    const css = runCss([...ctx.rPrs, ...rsChain, rPr]);
    let h = "";
    for (const c of kids(r)) {
      const t = c.nodeName;
      if (t === "w:fldChar") {
        const ty = att(c, "w:fldCharType");
        if (ty === "begin") {
          const ff = kid(c, "w:ffData");
          ctx.fld = { code: "", ff, shown: "", phase: "code" };
        } else if (ty === "separate" && ctx.fld) ctx.fld.phase = "result";
        else if (ty === "end" && ctx.fld) { h += fieldHtml(ctx.fld, css); ctx.fld = null; }
        continue;
      }
      if (t === "w:instrText") { if (ctx.fld) ctx.fld.code += c.textContent; continue; }
      let piece = "";
      if (t === "w:t") piece = esc(c.textContent).replace(/ {2}/g, " &nbsp;");
      else if (t === "w:tab") piece = `<span class="dxTab"></span>`;
      else if (t === "w:br") piece = att(c, "w:type") === "page" ? `<span class="dxPage"></span>` : "<br>";
      else if (t === "w:cr") piece = "<br>";
      else if (t === "w:noBreakHyphen") piece = "‑";
      else if (t === "w:sym") piece = symChar(att(c, "w:char"));
      else if (t === "w:drawing") piece = await drawing(c, R);
      else if (t === "w:pict" || t === "w:object") piece = await vml(c, R);
      if (!piece) continue;
      if (ctx.fld) { if (ctx.fld.phase === "result") ctx.fld.shown += piece; continue; }  // field result: replaced by the box
      h += piece;
    }
    return h && css ? `<span style="${css}">${h}</span>` : h;
  }

  const symChar = (hex) => { const c = parseInt(hex || "0", 16); return { 0xF0A8: "☐", 0xF0FE: "☒", 0xF06F: "☐", 0xF078: "☒", 0xF0FC: "✓" }[c] || (c >= 0xF000 ? String.fromCharCode(c - 0xF000) : String.fromCharCode(c)); };

  function fieldHtml(f, css) {
    const code = f.code.trim().split(/\s+/)[0].toUpperCase();
    const shownText = f.shown.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
    if (code === "FORMTEXT") {
      const id = `dxf${++fieldN}`, name = att(kid(f.ff, "w:name"), "w:val") || id;
      fields.push({ id, kind: "text", name, hint: shownText });
      const w = Math.max(8, Math.min(60, shownText.trim().length + 4));
      return `<input class="dxField" id="${id}" name="${esc(name)}" placeholder="${esc(shownText.trim())}" style="${css};width:${w}ch">`;
    }
    if (code === "FORMCHECKBOX") {
      const id = `dxf${++fieldN}`, cb = kid(f.ff, "w:checkBox");
      const checked = on(kid(cb, "w:checked")) || on(kid(cb, "w:default"));
      fields.push({ id, kind: "check", name: att(kid(f.ff, "w:name"), "w:val") || id });
      return `<input type="checkbox" class="dxCheck" id="${id}"${checked ? " checked" : ""}>`;
    }
    if (code === "FORMDROPDOWN") {
      const id = `dxf${++fieldN}`, dd = kid(f.ff, "w:ddList");
      const opts = kids(dd, "w:listEntry").map((e) => att(e, "w:val"));
      fields.push({ id, kind: "select", name: id });
      return `<select class="dxField" id="${id}">${opts.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`;
    }
    return f.shown;   // PAGE, DATE, HYPERLINK, ... : keep what Word last showed
  }

  /* Content controls: check box -> tickable box; plain/rich text showing placeholder -> text box. */
  async function sdt(n, ctx, R, isInline) {
    const pr = kid(n, "w:sdtPr"), content = kid(n, "w:sdtContent");
    const cb = pr && [...pr.childNodes].find((c) => c.nodeName === "w14:checkbox");
    if (cb) {
      const id = `dxf${++fieldN}`; fields.push({ id, kind: "check", name: id });
      return `<input type="checkbox" class="dxCheck" id="${id}"${on(kid(cb, "w14:checked")) ? " checked" : ""}>`;
    }
    if (isInline && kid(pr, "w:showingPlcHdr") && (kid(pr, "w:text") || kid(pr, "w:richText") || !kid(pr, "w:date"))) {
      const id = `dxf${++fieldN}`, hint = content ? content.textContent : "";
      fields.push({ id, kind: "text", name: att(kid(pr, "w:alias"), "w:val") || id, hint });
      return `<input class="dxField" id="${id}" placeholder="${esc(hint.trim())}" style="width:${Math.max(10, Math.min(60, hint.length + 4))}ch">`;
    }
    return isInline ? inline(kids(content), ctx, R) : blocks(kids(content), R);
  }

  async function drawing(d, R) {
    const blip = find(d, "a:blip"), ext = find(d, "wp:extent");
    if (!blip) return "";
    const rel = R[att(blip, "r:embed")]; if (!rel) return "";
    const src = await imgSrc(rel.target); if (!src) return "";
    const w = ext ? +att(ext, "cx") * EMU_PX : null, h = ext ? +att(ext, "cy") * EMU_PX : null;
    const anchor = find(d, "wp:anchor");
    let style = w ? `width:${w.toFixed(1)}px;height:${h.toFixed(1)}px` : "max-width:100%";
    if (anchor) {
      const ph = kid(anchor, "wp:positionH"), al = att(kid(ph, "wp:align"), "w:val") || (kid(ph, "wp:align")?.textContent);
      style += al === "right" ? ";float:right;margin-left:8px" : al === "center" ? ";display:block;margin:0 auto" : ";float:left;margin-right:8px";
    }
    return `<img src="${src}" alt="" style="${style}">`;
  }
  async function vml(c, R) {
    const im = find(c, "v:imagedata"); if (!im) return "";
    const rel = R[att(im, "r:id")]; if (!rel) return "";
    const src = await imgSrc(rel.target); if (!src) return "";
    const shape = find(c, "v:shape"), st = att(shape, "style") || "";
    const w = st.match(/width:([\d.]+)pt/), h = st.match(/height:([\d.]+)pt/);
    return `<img src="${src}" alt="" style="${w ? `width:${w[1]}pt;` : ""}${h ? `height:${h[1]}pt` : ""}">`;
  }

  async function paragraph(p, R) {
    const pPr = kid(p, "w:pPr");
    const sid = att(kid(pPr, "w:pStyle"), "w:val") || "Normal";
    const chain = styleChain(sid), sname = (chain.at(-1)?.name || sid).toLowerCase();
    const pPrs = [...chain.map((s) => s.pPr), pPr];
    const ctx = { rPrs: [defRPr, ...chain.map((s) => s.rPr)], fld: null };
    const css = [];
    let numPr = null, jc = null, ind = null, sp = null;
    for (const x of pPrs) {
      if (!x) continue;
      numPr = kid(x, "w:numPr") || numPr; jc = kid(x, "w:jc") || jc;
      const i = kid(x, "w:ind"); if (i) ind = { ...ind, ...Object.fromEntries([...i.attributes].map((a) => [a.name, +a.value])) };
      const s = kid(x, "w:spacing"); if (s) sp = { ...sp, ...Object.fromEntries([...s.attributes].map((a) => [a.name, a.value])) };
    }
    const j = att(jc, "w:val");
    if (j) css.push(`text-align:${{ both: "justify", distribute: "justify", center: "center", right: "right", end: "right" }[j] || "left"}`);
    let label = null;
    if (numPr) {
      const nid = att(kid(numPr, "w:numId"), "w:val"), lvl = att(kid(numPr, "w:ilvl"), "w:val") || "0";
      label = listLabel(nid, lvl);
    }
    if (ind) {
      const left = ind["w:left"] ?? ind["w:start"] ?? 0, hang = ind["w:hanging"] ?? 0, first = ind["w:firstLine"] ?? 0;
      if (left) css.push(`margin-left:${(left * TW_PX).toFixed(1)}px`);
      if (ind["w:right"]) css.push(`margin-right:${(ind["w:right"] * TW_PX).toFixed(1)}px`);
      if (label && hang) css.push(`text-indent:${(-hang * TW_PX).toFixed(1)}px`);
      else if (hang) css.push(`text-indent:${(-hang * TW_PX).toFixed(1)}px`);
      else if (first) css.push(`text-indent:${(first * TW_PX).toFixed(1)}px`);
      if (label) ctx.hang = hang * TW_PX;
    }
    if (sp) {
      if (sp["w:before"] != null) css.push(`margin-top:${(+sp["w:before"] * TW_PX).toFixed(1)}px`);
      if (sp["w:after"] != null) css.push(`margin-bottom:${(+sp["w:after"] * TW_PX).toFixed(1)}px`);
      if (sp["w:line"] && (!sp["w:lineRule"] || sp["w:lineRule"] === "auto")) css.push(`line-height:${(+sp["w:line"] / 240 * 1.15).toFixed(2)}`);
    }
    if (kid(pPr, "w:pageBreakBefore")) css.push("break-before:page");
    const body = await inline(kids(p).filter((n) => n.nodeName !== "w:pPr"), ctx, R);
    const lab = label ? `<span class="dxNum" style="${ctx.hang ? `display:inline-block;min-width:${ctx.hang.toFixed(1)}px;text-indent:0` : "margin-right:.5em"};${runCss(ctx.rPrs)}">${esc(label)}</span>` : "";
    const tagN = /^title$/.test(sname) ? "h1" : (/^heading (\d)/.exec(sname) || [])[1] ? `h${Math.min(6, +/^heading (\d)/.exec(sname)[1] + 1)}` : "p";
    return `<${tagN} class="dxP" style="${css.join(";")}">${lab}${body || "&#8203;"}</${tagN}>`;
  }

  async function table(tbl, R) {
    const tblPr = kid(tbl, "w:tblPr");
    const borders = !!find(tblPr, "w:tblBorders") && [...(find(tblPr, "w:tblBorders")?.childNodes || [])].some((b) => b.nodeType === 1 && att(b, "w:val") !== "nil" && att(b, "w:val") !== "none");
    const grid = kids(kid(tbl, "w:tblGrid"), "w:gridCol").map((g) => +att(g, "w:w") * TW_PX);
    let h = `<table class="dxTable${borders ? " dxBorders" : ""}">`;
    if (grid.length) h += `<colgroup>${grid.map((w) => `<col style="width:${w.toFixed(0)}px">`).join("")}</colgroup>`;
    for (const tr of kids(tbl, "w:tr")) {
      h += "<tr>";
      for (const tc of kids(tr, "w:tc")) {
        const tcPr = kid(tc, "w:tcPr"), span = +(att(kid(tcPr, "w:gridSpan"), "w:val") || 1);
        const vm = kid(tcPr, "w:vMerge"); if (vm && att(vm, "w:val") !== "restart") { h += `<td class="dxMerged"${span > 1 ? ` colspan="${span}"` : ""}></td>`; continue; }
        const shd = att(kid(tcPr, "w:shd"), "w:fill");
        const cb = kid(tcPr, "w:tcBorders"), cellBorder = cb && [...cb.childNodes].some((b) => b.nodeType === 1 && att(b, "w:val") && !/nil|none/.test(att(b, "w:val")));
        h += `<td${span > 1 ? ` colspan="${span}"` : ""} style="${shd && shd !== "auto" ? `background:#${shd};` : ""}${cellBorder ? "border:1px solid #000" : ""}">${await blocks(kids(tc), R)}</td>`;
      }
      h += "</tr>";
    }
    return h + "</table>";
  }

  async function blocks(nodes, R) {
    let h = "";
    for (const n of nodes) {
      if (n.nodeName === "w:p") h += await paragraph(n, R);
      else if (n.nodeName === "w:tbl") h += await table(n, R);
      else if (n.nodeName === "w:sdt") h += await sdt(n, { rPrs: [defRPr], fld: null }, R, false);
      else if (["w:ins", "w:customXml"].includes(n.nodeName)) h += await blocks(kids(n), R);
    }
    return h;
  }

  const body = kid(kid(doc, "w:document") || doc.documentElement, "w:body");
  const R = await rels("word/document.xml");
  const sect = kid(body, "w:sectPr") || find(body, "w:sectPr");

  // page size / margins (A4 default)
  const pg = kid(sect, "w:pgSz"), mar = kid(sect, "w:pgMar");
  const W = pg ? +att(pg, "w:w") : 11906, H = pg ? +att(pg, "w:h") : 16838;
  const m = (k, d) => (mar && att(mar, k) != null ? +att(mar, k) : d);
  const mm = (tw) => `${(tw / 1440 * 25.4).toFixed(1)}mm`;

  async function hf(kind) {   // default (or first) header/footer part
    const refs = kids(sect, `w:${kind}Reference`);
    const ref = refs.find((r) => att(r, "w:type") === "default") || refs.find((r) => att(r, "w:type") === "first") || refs[0];
    if (!ref || !R[att(ref, "r:id")]) return "";
    const part = "word/" + R[att(ref, "r:id")].target.replace(/^\.\//, "");
    const x = await xml(part); if (!x) return "";
    return blocks(kids(x.documentElement), await rels(part));
  }
  const header = await hf("header"), content = await blocks(kids(body).filter((n) => n.nodeName !== "w:sectPr"), R), footer = await hf("footer");

  const font = defRPr ? runCss([defRPr]) : "";
  // As in Word, the header and footer sit INSIDE the page margins (w:header / w:footer = their distance from
  // the paper edge) and only push the text when they are taller than the margin. Putting them in the text
  // flow instead made a one-page form run onto a second page (2026-12-01).
  const mT = mm(m("w:top", 1440)), mR = mm(m("w:right", 1440)), mB = mm(m("w:bottom", 1440)), mL = mm(m("w:left", 1440)), hD = mm(m("w:header", 708)), fD = mm(m("w:footer", 708));
  const css = `/*dxpage ${mm(W)} ${mm(H)} ${mT} ${mR} ${mB} ${mL} ${hD} ${fD}*/
@page { size: ${mm(W)} ${mm(H)}; margin: ${mT} ${mR} ${mB} ${mL}; }
.dxDoc { font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: 11pt; color: #000; background: #fff; line-height: 1.15; ${font} }
.dxSheet { width: ${mm(W)}; min-height: ${mm(H)}; box-sizing: border-box; padding: 0 ${mR} 0 ${mL}; margin: 0 auto; background:#fff; display: flex; flex-direction: column; }
.dxDoc .dxHead { flex: none; display: flow-root; box-sizing: border-box; min-height: ${mT}; padding-top: ${hD}; }
.dxDoc .dxBody { flex: 1 0 auto; }
.dxDoc .dxFoot { flex: none; box-sizing: border-box; min-height: ${mB}; padding-bottom: ${fD}; display: flex; flex-direction: column; justify-content: flex-end; }
.dxDoc .dxFoot > div { display: flow-root; }
.dxDoc .dxHead > :last-child, .dxDoc .dxFoot > div > :last-child { margin-bottom: 0; }
.dxDoc p, .dxDoc h1, .dxDoc h2, .dxDoc h3, .dxDoc h4, .dxDoc h5, .dxDoc h6 { margin: 0 0 8px; font-size: inherit; }
.dxDoc h1 { font-size: 1.6em; } .dxDoc h2 { font-size: 1.3em; } .dxDoc h3 { font-size: 1.15em; }
.dxDoc .dxTab { display: inline-block; width: 4em; }
.dxDoc .dxPage { display: block; break-after: page; }
.dxDoc table.dxTable { border-collapse: collapse; width: 100%; margin: 0 0 8px; }
.dxDoc table.dxBorders td { border: 1px solid #000; }
.dxDoc td { vertical-align: top; padding: 2px 5px; }
.dxDoc td p:last-child { margin-bottom: 0; }
.dxDoc img { max-width: 100%; }
.dxDoc a { color: #0563c1; }
.dxDoc input.dxField, .dxDoc select.dxField { font: inherit; color: #000; background: #eef3ff; border: 0; border-bottom: 1px solid #667; padding: 0 3px; min-width: 6ch; max-width: 100%; box-sizing: border-box; }
.dxDoc input.dxField::placeholder { color: #8a8fa0; }
.dxDoc input.dxCheck { width: 1em; height: 1em; margin: 0 .25em; vertical-align: -0.1em; }
@media print {
  .dxSheet { display: block; width: auto; min-height: 0; padding: 0; margin: 0; }
  .dxDoc input.dxField { background: transparent; border-bottom: 0; }
  .dxDoc input.dxField:placeholder-shown { border-bottom: 1px dotted #999; }
  .dxDoc input.dxField::placeholder { color: transparent; }
}`;
  const html = `<div class="dxDoc"><div class="dxSheet"><div class="dxHead">${header}</div><div class="dxBody">${content}</div><div class="dxFoot"><div>${footer}</div></div></div></div>`;
  return { html, css, fields };
}

/** Print the rendered document (with what was typed into its boxes) -> the browser's "Save as PDF". */
export function printDocx(container, css, title) {
  const clone = container.cloneNode(true);
  // typed values live in properties, not attributes: copy them over so the printed copy keeps them
  const src = container.querySelectorAll("input,select"), dst = clone.querySelectorAll("input,select");
  src.forEach((el, i) => {
    const d = dst[i];
    if (el.type === "checkbox") { if (el.checked) d.setAttribute("checked", ""); else d.removeAttribute("checked"); }
    else if (el.tagName === "SELECT") [...d.options].forEach((o, k) => o.toggleAttribute("selected", k === el.selectedIndex));
    else { d.setAttribute("value", el.value); if (el.value) d.setAttribute("size", Math.max(4, el.value.length + 1)); }
  });
  const fr = document.createElement("iframe");
  fr.setAttribute("aria-hidden", "true");
  fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(fr);
  const d = fr.contentDocument;
  d.open();
  // A page margin of 0 leaves the browser no room for its own print header / footer (date, title, the
  // app's address, page number). The page is rebuilt as in Word instead: a table whose head row (the
  // document's header, inside the top margin) repeats on every printed page, the text in its one body
  // cell, and the footer fixed to the bottom of every page, with a foot row keeping the text clear of it.
  const pm = css.match(/\/\*dxpage (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+)\*\//);
  let body = clone.outerHTML;
  if (pm) {
    const [, pW, pH, , pR, pB, pL] = pm, head = clone.querySelector(".dxHead"), foot = clone.querySelector(".dxFoot");
    if (head) head.remove(); if (foot) foot.remove();
    css = css.replace(/@page[^}]*}/, `@page { size: ${pW} ${pH}; margin: 0; }`)
      + `\ntable.dxPg { border-collapse: collapse; width: ${pW}; } table.dxPg > * > tr > td { padding: 0 ${pR} 0 ${pL}; } td.dxPgB { height: ${pB}; }`
      + `\n.dxPgFoot { position: fixed; left: 0; bottom: 0; width: ${pW}; box-sizing: border-box; padding: 0 ${pR} 0 ${pL}; }`
      + `\n.dxPg .dxSheet { display: block; width: auto; min-height: 0; padding: 0; margin: 0; }`;
    body = `<table class="dxPg"><thead><tr><td><div class="dxDoc">${head ? head.outerHTML : ""}</div></td></tr></thead><tbody><tr><td>${clone.outerHTML}</td></tr></tbody><tfoot><tr><td class="dxPgB"></td></tr></tfoot></table>`
      + (foot ? `<div class="dxDoc dxPgFoot">${foot.outerHTML}</div>` : "");
    fr.style.cssText = `position:fixed;left:-20000px;top:0;width:${pW};height:${pH};border:0`;   // real page width, so the footer can be measured
  }
  d.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>html,body{margin:0;background:#fff}${css}</style></head><body>${body}</body></html>`);
  d.close();
  const go = () => {
    const pf = d.querySelector(".dxPgFoot"), sp = d.querySelector("td.dxPgB");
    if (pf && sp && pf.offsetHeight > sp.offsetHeight) sp.style.height = pf.offsetHeight + "px";   // a footer taller than the bottom margin pushes the text up, as in Word
    try { fr.contentWindow.focus(); fr.contentWindow.print(); } finally { setTimeout(() => fr.remove(), 60000); } };
  const imgs = [...d.images].filter((i) => !i.complete);
  if (!imgs.length) setTimeout(go, 50);
  else Promise.all(imgs.map((i) => new Promise((r) => { i.onload = i.onerror = r; }))).then(go);
}
