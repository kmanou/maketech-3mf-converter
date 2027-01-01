import { readZip, analyze, convert, flowInfo, interfaceFor, contactsFor, sidesFor, sizesOf, headsOf, typesFor, typeFor, filamentsOf, profileName, matOf, writeZip, put, text, bytesOf, PROBLEMS } from "./convert.js";
import { applyColors } from "./colors.js";
import { betterSide, applyTurns } from "./orient.js";
import { readStl, project, testPiece } from "./stl.js";
import { t, setLang, getLang } from "./i18n.js";
import { icons } from "./icons.js";
import { GUIDE } from "./guide.js";
import { NEWS } from "./news.js";
import { createPreview } from "./preview.js";
import { supportAreas, supportShapes, standsOnModel } from "./supports.js";

const $ = id => document.getElementById(id), root = document.documentElement, all = q => document.querySelectorAll(q);
const el = (n, x, c) => { const e = document.createElement(n); if (x != null) e.textContent = x; if (c) e.className = c; return e; };
const opts = (sel, list, value) => { sel.replaceChildren(...list.map(([v, x]) => { const e = el("option", x); e.value = v; return e; })); sel.value = value; };
const store = { get(k) { try { return JSON.parse(localStorage.getItem("mt3mf-" + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem("mt3mf-" + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const json = u => fetch(u).then(r => r.json()), tauri = window.__TAURI__?.core;
const INDEX = await json("./data/index.json"), cache = {}, NAME = Object.fromEntries(INDEX.map(p => [p.slug, p.name.replace("Bambu Lab ", "")]));
const NAME_ORDER = ["a1-mini", "a1", "a2l", "p1p", "p1s", "p2s", "x1", "x1-carbon", "x1e", "h2s", "h2d", "h2d-pro", "x2d", "h2c", "p3c", "h3c"], MATS = ["PLA", "PETG", "ABS", "ASA", "TPU"];
const KINDS = [["one", ["a1-mini", "a1", "a2l", "p1p", "p1s", "p2s", "x1", "x1-carbon", "x1e", "h2s"]], ["dual", ["h2d", "h2d-pro", "x2d"]], ["many", ["h2c", "p3c", "h3c"]]];
const HARD = /-CF|-GF|Glow|Metal|Sparkle/;

/* ---------- state: G for the whole app, one set of settings per file ---------- */
const FILE_DEF = { mat: "PLA", filament: "", mode: "smart", support: "author", swap: true, bottom: true, hotSwap: false, hotBottom: true, maxFlow: 0, iface: "", side: "auto" };
const G_DEF = { printer: "h2d", nozzle: "0.4", types: {}, verify: true, seen: false, kg: {}, kwh: 0.2, w: 200, h: 0.5, lab: 0, pro: 0 };
const pick = (o, d) => Object.fromEntries(Object.keys(d).map(k => [k, o?.[k] ?? d[k]]));
const last = store.get("last"), G = { ...pick(last, G_DEF), seen: last?.seen ?? !!last }, base = pick(last, FILE_DEF);
let D = null, items = [], cur = 0, busy = false, view = null, viewKey = "", seq = 0, V = G.seen ? "queue" : "wiz", step = 0, ret = false, pan = "", prob = 0, piece = null, testProb = "", showSup = true, copied = false, result = "";
const item = () => V === "test" ? piece : items[cur], S = () => item()?.s ?? base, info = () => item()?.view ?? item()?.info, ready = () => items.filter(i => i.info);
const load = async slug => cache[slug] ??= await json(`./data/${slug}.json`);
const types = (nz = G.nozzle) => typesFor(D, nz, G.types[G.printer]);
// ABS and ASA need their own support filament, which few people have. Their switches start off and are remembered separately.
const isHot = s => s.mat === "ABS" || s.mat === "ASA", swapOf = s => !!(isHot(s) ? s.hotSwap : s.swap), bottomOf = s => !!(isHot(s) ? s.hotBottom : s.bottom);
const setContact = p => update(isHot(S()) ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k === "swap" ? "hotSwap" : "hotBottom", v])) : p);
const optsFor = (s = S(), nz = G.nozzle) => ({ ...s, swap: swapOf(s), bottom: bottomOf(s), nozzle: nz, types: types(nz) });
const errText = e => t(e?.message ?? String(e));
const save_ = () => store.set("last", { ...base, ...G });

function fix(s) {
  const F = filamentsOf(D, G.nozzle); if (!F[s.mat]) s.mat = Object.keys(F)[0]; if (!F[s.mat].includes(s.filament)) s.filament = F[s.mat][0];
  if (!contactsFor(D, G.nozzle, s.filament).includes(s.iface)) s.iface = ""; if (!["auto", "left", "right"].includes(s.side)) s.side = "auto";
}
const everyone = () => [base, ...items.map(i => i.s), ...(piece ? [piece.s] : [])];
function clean() { result = ""; copied = false; $("msg").textContent = ""; $("verifyOut").replaceChildren(); $("checkOut").replaceChildren(); }
/** Settings of the open file. New files start from the last ones used. */
function update(p) { Object.assign(S(), p); if (V !== "test") Object.assign(base, p); everyone().forEach(fix); save_(); clean(); render(); }
function updateAll(p) { Object.assign(G, p); if (!sizesOf(D).includes(G.nozzle)) G.nozzle = "0.4"; everyone().forEach(fix); save_(); clean(); render(); }
async function setPrinter(slug, keepSwap) {
  if (!NAME[slug]) slug = G_DEF.printer; D = await load(slug); if (!keepSwap) for (const s of everyone()) { s.swap = D.toolchange; s.hotSwap &&= D.toolchange; }
  updateAll({ printer: slug }); for (const it of [...items, piece]) if (it?.turns) await derive(it); render();
}
function go(v, p = {}) { V = v; if (v !== "wiz") { ret = false; if (!G.seen) { G.seen = true; save_(); } } if ("step" in p) step = p.step; clean(); render(); scrollTo(0, 0); if (v === "test") openPiece(); }

/* ---------- drawing the page ---------- */
function seg(id, list, value, on) {
  $(id).replaceChildren(...list.map(([v, label]) => { const l = el("label"), i = el("input"); i.type = "radio"; i.name = id; i.id = `${id}-${v}`; i.value = v; i.checked = v === value; i.onchange = () => on(v); l.append(i, el("span", label)); return l; }));
}
function tiles(id, list, value, on) {
  $(id).replaceChildren(...list.map(([v, name, d, icon]) => { const b = el("button", null, "big"), x = el("span"); b.type = "button"; b.id = `${id}-${v}`; b.setAttribute("aria-pressed", v === value); if (icon) b.dataset.i = icon; x.append(el("b", name), el("br"), el("span", d, "mut")); b.append(x); b.onclick = () => on(v); return b; })); icons($(id));
}
const line = (a, b) => { const e = el("div", null, "ln"); e.append(el("span", a), el("b", b)); return e; };
const kindOf = () => KINDS.find(k => k[1].includes(G.printer))[0];
const sideName = e => t(e === 1 ? "left" : "right").toLowerCase();

function render() {
  const back = document.activeElement?.id;
  for (const e of all("[data-t]")) e.textContent = t(e.dataset.t);
  for (const e of all(".q[data-tip]")) e.setAttribute("aria-label", t("explain"));
  root.dataset.dark = isDark() ? "1" : "0"; $("theme").setAttribute("aria-label", t(isDark() ? "light" : "dark")); $("theme").title = t(isDark() ? "light" : "dark"); $("langName").textContent = getLang() === "el" ? "English" : "Ελληνικά"; $("nav").setAttribute("aria-label", t("menu"));
  for (const v of ["wiz", "queue", "test", "fix", "help"]) $("v-" + v).hidden = v !== V;
  for (const b of all("#nav [data-view]")) { if (b.dataset.view === V || V === "wiz" && b.dataset.view === "queue") b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
  for (const x of all("[data-step]")) x.hidden = +x.dataset.step !== step;
  // Shared blocks move to the place the open screen has for them.
  for (const k of ["stage", "fil", "ct", "res"]) { const host = [...all(`#v-${V} [data-slot=${k}]`)].find(h => !h.closest("[hidden]")) ?? $("shelf"), b = $("b-" + k); if (b.parentNode !== host) host.append(b); }
  const s = S(), i = info(), F = filamentsOf(D, G.nozzle), n = ready().length;
  $("filament").replaceChildren(); opts($("filament"), F[s.mat].map(f => [f, f]), s.filament);
  const iface = interfaceFor(D, G.nozzle, s.filament, s.iface), sup = s.support === "author" ? (i ? i.sup || !i.cfg.printer_model : true) : s.support !== "off", swap = sup && swapOf(s) && !!iface;
  renderContact(s, sup, swap, iface);
  if (V === "wiz") renderWizard(s, n); if (V === "queue") renderQueue(s, i, sup, swap, iface, n); if (V === "test") renderTest(s); if (V === "fix") renderFix(s); if (V === "help") renderGuide();
  for (const e of all(".goName")) e.textContent = t(busy ? "busy" : V !== "test" && !n ? "goFile" : tauri ? "openStudio" : "go1");
  for (const b of all("[data-run]")) b.disabled = busy || !item()?.info;
  $("msg").textContent = result; if (V !== "help" && V !== "fix") renderPreview();
  if (back && document.activeElement?.id !== back) $(back)?.focus({ preventScroll: true });
}
function renderContact(s, sup, swap, iface) {
  $("ctTiles").hidden = !sup || !iface; Object.assign($("swap"), { checked: swap }); Object.assign($("bottom"), { checked: swap && bottomOf(s) });
  $("ifaceRow").hidden = !sup || !iface; $("ctNeed").hidden = !sup || !iface || !isHot(s); $("ctNeed").textContent = t("ctNeed", { f: iface }); opts($("iface"), [["", t("ifaceAuto", { f: interfaceFor(D, G.nozzle, s.filament) })], ...contactsFor(D, G.nozzle, s.filament).map(f => [f, f])], s.iface);
  $("ctNote").textContent = !sup ? t("ctOff") : !iface ? t("wNoIface") : swap && !D.toolchange ? t("wPurge") : "";
}
const headText = () => { const T = types(), H = headsOf(D, G.nozzle), on = T.filter(Boolean); return `${H.length > 2 ? t("nNozzles", { n: on.length }) : H.length > 1 ? t("heads2") : t("heads1")}, ${G.nozzle} mm, ${[...new Set(on)].join(" + ") || t("empty")}`; };

/* ---------- step by step ---------- */
function renderWizard(s, n) {
  const names = ["printer", "file", "material", "goal", "readyStep"];
  $("steps").replaceChildren(...names.map((k, i) => { const e = el("li", null, i === step ? "on" : i < step ? "ok" : ""); if (i === step) e.setAttribute("aria-current", "step"); e.append(el("i", i + 1), el("span", t(k))); return e; }));
  $("steps").hidden = ret; $("skip").hidden = ret; $("back").hidden = !ret && step === 0;
  $("nextName").textContent = ret ? t("save") : step === 4 ? t(busy ? "busy" : tauri ? "openStudio" : "go1") : t("next"); $("next").disabled = busy || step > 0 && !item()?.info && !ret;
  if (step === 0) renderPrinter();
  if (step === 1) { const it = item(); $("wizFile").textContent = it ? `${it.name}: ${fileText(it)}` : ""; }
  if (step === 2) { const F = filamentsOf(D, G.nozzle); tiles("matTiles", MATS.filter(m => F[m]).map(m => [m, m, t("d" + m)]), s.mat, v => update({ mat: v, filament: "" })); }
  if (step === 3) tiles("goalTiles", [["smart", "sparkles"], ["best", "gem"], ["fast", "zap"], ["strong", "shield"]].map(([m, ic]) => [m, t(m), t(m + "D"), ic]), s.mode, v => update({ mode: v }));
  if (step === 4) { const e = est(item()); $("wizSum").replaceChildren(el("p", e ? time(e.sec) : item()?.name.replace(/\.(3mf|stl)$/i, "") ?? ""), ...(e ? [el("p", `${grams(e)} g, ${eur(price([e]).t)}`)] : []), el("p", `${s.filament}, ${t(s.mode)}, ${NAME[G.printer]} ${G.nozzle}`, "mut")); }
}
function renderPrinter() {
  $("printers").replaceChildren(...KINDS.map(([k, list]) => { const f = el("fieldset"), d = el("div", null, "seg"); d.id = "pr-" + k; f.append(el("legend", t("k_" + k)), d); return f; }));
  for (const [k, list] of KINDS) seg("pr-" + k, list.map(p => [p, NAME[p]]), G.printer, v => setPrinter(v));
  for (const x of all("#printers input")) x.name = "printer";
  const H = headsOf(D, G.nozzle), T = types(), k = kindOf(), side = sidesFor(D, G.nozzle, S().filament, null, "auto", T);
  $("headTitle").textContent = t("fitted", { p: NAME[G.printer] }); $("headNote").textContent = t(k === "one" ? "hOne" : k === "many" ? "hMany" : G.printer === "x2d" ? "hAux" : "hDual", { a: sideName(side.main), b: sideName(side.other) });
  $("sizeName").textContent = t(H.length > 1 ? "sizeAll" : "sizeOne"); seg("size", sizesOf(D).map(z => [z, z + " mm"]), G.nozzle, v => updateAll({ nozzle: v }));
  const set = (i, v) => updateAll({ types: { ...G.types, [G.printer]: T.map((x, q) => q === i ? v : x) } }), box = $("heads"); box.className = H.length > 2 ? "many" : ""; box.replaceChildren();
  const posName = i => H.length === 1 ? t("nozzleType") : D.extruders > 1 ? i === 0 ? t("headL") : H.length === 2 ? t(G.printer === "x2d" ? "headAux" : "headR") : t("posR", { n: i }) : t("pos", { n: i + 1 });
  if (H.length > 2) { box.append(el("p", t("posHelp"), "mut sm")); H.forEach((h, i) => { const l = [...h.types, ""], b = el("button", null, T[i] ? "pos" : "pos none"); b.type = "button"; b.id = "pos-" + i; b.append(el("span", posName(i), "mut sm"), el("b", T[i] || t("empty"))); b.onclick = () => set(i, l[(l.indexOf(T[i]) + 1) % l.length]); box.append(b); }); }
  else H.forEach((h, i) => { const f = el("fieldset"), d = el("div", null, "seg"); d.id = "type-" + i; f.append(el("legend", posName(i)), d); box.append(f); seg(d.id, h.types.map(x => [x, x]), T[i], v => set(i, v)); });
}

/* ---------- main screen ---------- */
function fileText(it) { const i = it.info; return it.error ? t("unread", { e: it.error === "Error" ? "" : t(it.error) }) : !i ? t("reading") : t(i.cfg.printer_model ? "fileInfo" : "fileInfoPlain", { n: i.meshes.length, v: Math.round(i.advice.vol), p: i.cfg.printer_model, m: i.types.join(", ") || t("unknown") }); }
function renderQueue(s, i, sup, swap, iface, n) {
  const o = optsFor(), it = item(), c = i?.cfg ?? {}, F = filamentsOf(D, G.nozzle);
  $("list").replaceChildren(...items.map((q, k) => {
    const li = el("li"), b = el("button", null, "job"), x = el("button", "×", "x"), th = el("span", null, "th"), tx = el("span", null, "grow"), e = est(q); b.type = x.type = "button"; b.id = "job-" + q.id; b.setAttribute("aria-pressed", k === cur); x.setAttribute("aria-label", `${t("remove")}: ${q.name}`);
    if (q.thumb) { const m = el("img"); m.src = q.thumb; m.alt = ""; m.onerror = () => { q.thumb = ""; m.remove(); }; th.append(m); } else { th.dataset.i = "file-box"; icons(Object.assign(el("div"), {}).appendChild(th).parentNode); }
    tx.append(el("b", q.name.replace(/\.(3mf|stl)$/i, "")), el("span", q.info ? `${q.s.filament}${e ? `, ${time(e.sec).replace(" ", "\u00a0")}, ${grams(e)}\u00a0g` : ""}` : fileText(q), "mut sm")); b.append(th, tx);
    b.onclick = () => { cur = k; clean(); render(); }; x.onclick = () => { if (q.thumb) URL.revokeObjectURL(q.thumb); items.splice(k, 1); cur = Math.max(0, Math.min(cur - (k < cur), items.length - 1)); clean(); render(); }; li.append(b, x); return li;
  }));
  $("copyAll").hidden = n < 2; $("copyName").textContent = t(copied ? "copied" : "copyAll");
  $("jobName").textContent = it ? it.name.replace(/\.(3mf|stl)$/i, "") : t("noFile"); $("jobInfo").textContent = it ? fileText(it) : t("noFileH");
  seg("mat", MATS.filter(m => F[m]).map(m => [m, m]), s.mat, v => update({ mat: v, filament: "" }));
  seg("mode", ["smart", "best", "fast", "strong"].map(m => [m, t(m)]), s.mode, v => update({ mode: v })); $("modeHint").textContent = t(s.mode + "H");
  seg("support", ["author", "tree", "normal", "off"].map(m => [m, t(m)]), s.support, v => update({ support: v }));
  for (const b of all("[data-pan]")) { b.setAttribute("aria-expanded", b.dataset.pan === pan); $("p-" + b.dataset.pan).hidden = b.dataset.pan !== pan; }
  const fi = flowInfo(D, o), two = D.extruders > 1, side = sidesFor(D, G.nozzle, s.filament, swap ? iface : null, s.side, o.types);
  $("flow").textContent = t(fi.cap < fi.want * 0.75 ? "flowLow" : "flowOk", { f: fi.flow, c: fi.cap, l: fi.layer });
  $("maxFlow").placeholder = t("auto"); if (document.activeElement !== $("maxFlow")) $("maxFlow").value = s.maxFlow || ""; $("prefName").placeholder = t("prefName"); $("prefName").setAttribute("aria-label", t("prefName")); $("prefs").setAttribute("aria-label", t("prefs"));
  $("sideRow").hidden = $("sideHint").hidden = !two; seg("side", ["auto", "left", "right"].map(v => [v, t(v === "auto" ? "sideAuto" : v)]), s.side, v => update({ side: v })); $("sideHint").textContent = t(side.fixed ? "sideFixedH" : "sideAutoH", { a: sideName(side.main), b: sideName(side.other) });

  const one = v => Array.isArray(v) ? [...new Set(v)].join(", ") : v, row = (...r) => { const e = el("tr"); e.append(el("td", r[0]), el("td", r[1] || "—"), el("td", r[2])); return e; };
  const rows = [row(t("printer"), c.printer_model, D.name), row(t("nozzle"), c.nozzle_diameter?.[0], `${G.nozzle}, ${[...new Set(o.types.filter(Boolean))].join(" + ")}`), row(t("filament"), i && one(i.used.map(k => c.filament_settings_id?.[k - 1]).filter(Boolean)), s.filament),
    row(t("profile"), one(c.print_settings_id), profileName(D, G.nozzle, s.mode)), row(t("layerH"), c.layer_height && `${c.layer_height} mm`, `${fi.layer} mm`), row(t("support"), i && t(!i.sup ? "no" : i.paintedSup ? "yesPaint" : "yes"), sup ? t(s.support === "author" && i && !c.printer_model ? "tree" : s.support) : t("no"))];
  if (s.mat === "PETG" || s.mode !== "fast") rows.push(row(t("firstLayer"), c.initial_layer_infill_speed && t("upTo", { v: Math.max(...[c.initial_layer_infill_speed].flat()) }), t("upTo", { v: 50 })));
  if (two) rows.push(row(t("sideRow"), "", t(side.fixed ? side.main === 1 ? "left" : "right" : "sideAuto")));
  if (swap) rows.push(row(t("contact"), "", iface), row(t("gapRow"), c.support_top_z_distance && `${c.support_top_z_distance} mm`, "0 mm"));
  const src = it?.info, turned = Object.keys(it?.turns ?? {}).map(k => src.meshes[k].name || `#${+k + 1}`);
  if (src?.used.length > 1) rows.push(row(t("colors"), String(src.used.length), String(i.used.length))); if (turned.length) rows.push(row(t("turnedRow"), "", turned.join(", ")));
  $("rows").replaceChildren(...rows);
  $("warn").replaceChildren(...(i ? warnings(it, s, o, sup, swap, iface, side) : []).map(x => el("div", x, "note")));

  $("prName").textContent = NAME[G.printer]; $("prHeads").textContent = headText();
  $("saveAll").hidden = !tauri && n < 2; $("saveAll").disabled = busy || !n; $("saveName").textContent = t(n > 1 ? "saveAll" : "saveAs");
  $("openNote").textContent = tauri ? t("openNote") : t("webNote"); $("verRow").hidden = !tauri; $("verify").checked = G.verify; $("check").disabled = busy || !i;
  renderAdvice(); renderTurns(); renderColors(); renderPrefs(); renderCost(n);
}
function warnings(it, s, o, sup, swap, iface, side) {
  const i = it.view ?? it.info, w = (it.warn ?? []).map(([k, p]) => t(k, p)), has = k => it.warn?.some(x => x[0] === k);
  if (i.types.length && !i.types.includes(s.mat)) w.push(t("wMat", { a: i.types.join(", "), b: s.mat }));
  if (swap && (s.mat === "PLA" || s.mat === "PETG")) w.push(t("wDry")); if (swap && (s.mat === "ABS" || s.mat === "ASA")) w.push(t("wAbs"));
  if (D.extruders > 1 && swap) w.push(t("wCalib"));
  if (side.refused && !has("sideNo")) w.push(t("sideNo", { f: s.filament })); if (G.printer === "x2d" && side.fixed && side.main === 2) w.push(t("wAux"));
  if (!has("typeNo")) for (const [f, e] of [[s.filament, side.main], ...(swap ? [[iface, side.other]] : [])]) if (!typeFor(D, G.nozzle, o.types, f, e)) w.push(t("typeNo", { f, t: [...new Set(o.types.filter((x, k) => x && headsOf(D, G.nozzle)[k].ext === e))].join(", ") || t("empty") }));
  if (HARD.test(s.filament)) w.push(t("wCF")); if (s.mat === "TPU") w.push(t("wTpu")); return w;
}
function renderAdvice() {
  const a = item()?.info?.advice; if (!a || a.nozzle === G.nozzle || !["0.4", "0.6"].includes(G.nozzle) && a.nozzle !== "0.4") return $("advice").replaceChildren();
  const b = el("div", null, "tip"), u = el("ul"); b.append(el("strong", t("suggest", { n: a.nozzle }))); u.append(...a.why.map(([k, p]) => el("li", t(k, p)))); b.append(u, el("p", t("swapNozzle"))); $("advice").replaceChildren(b);
}

/* ---------- colours of the model ---------- */
const slotName = s => t("colorN", { n: s }), baseHex = (i, s) => (/^#[0-9a-f]{6}/i.exec(i.cfg.filament_colour?.[s - 1] ?? "")?.[0] ?? "#8E9089").toLowerCase();
/** Applies the colour and orientation choices of a file, for the preview, the table and the conversion. */
async function derive(it) {
  const mine = it.job = Symbol(), c = await applyColors(it.files, it.info, it.colors), v = applyTurns(c.info, it.turns, D.reach[1] - D.reach[0] - 4);
  if (it.job !== mine) return; it.view = v; it.out = c.files; it.warn = null; it.rev = (it.rev ?? 0) + 1;
}
async function choose(it, p) { Object.assign(it, p); clean(); it.wait = derive(it); await it.wait; render(); }
function renderColors() {
  const it = item(), i = it?.info, on = !!i && i.used.length > 1; $("colorBtns").hidden = $("colorList").hidden = !on; $("colorsHint").textContent = t(on ? "colorsHint" : "colorsNone");
  if (!on || $("colorList").contains(document.activeElement) && document.activeElement.type === "color") return;
  const c = it.colors ?? { hex: {}, merge: {} }, set = p => choose(it, { colors: { ...c, ...p } });
  $("colFile").setAttribute("aria-pressed", !Object.keys(c.hex).length && !Object.keys(c.merge).length); $("colOne").setAttribute("aria-pressed", i.used.slice(1).every(s => c.merge[s] === i.used[0]));
  $("colFile").onclick = () => choose(it, { colors: null }); $("colOne").onclick = () => set({ merge: Object.fromEntries(i.used.slice(1).map(s => [s, i.used[0]])) });
  $("colorList").replaceChildren(...i.used.map(s => {
    const li = el("li"), pick = el("input"), txt = el("div", slotName(s)), sel = el("select"), gone = c.merge[s], names = [...new Set(i.objs.filter(o => o.slots.includes(s)).map(o => o.name).filter(Boolean))];
    pick.type = "color"; pick.value = c.hex[gone ?? s] ?? baseHex(i, gone ?? s); pick.disabled = !!gone; pick.setAttribute("aria-label", slotName(s)); pick.onchange = () => { pick.blur(); set({ hex: { ...c.hex, [s]: pick.value } }); };
    txt.append(el("small", [i.cfg.filament_type?.[s - 1], names.length ? names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "") : i.painted ? t("colPainted") : ""].filter(Boolean).join(" · ")));
    opts(sel, [["", t("colKeep")], ...i.used.filter(q => q !== s && !c.merge[q]).map(q => [q, t("colJoin", { c: slotName(q) })])], gone ?? ""); sel.id = "join-" + s; sel.setAttribute("aria-label", slotName(s));
    // A colour that others already joined has to stay.
    sel.disabled = Object.values(c.merge).includes(s); sel.onchange = () => { const m = { ...c.merge }; if (sel.value) m[s] = +sel.value; else delete m[s]; set({ merge: m }); };
    li.append(pick, txt, sel); return li;
  }));
}

/* ---------- orientation ---------- */
function renderTurns() {
  const it = item(), i = it?.info, box = $("turns"); if (!i) return box.replaceChildren();
  if (it.sidesFor !== G.printer) { it.sidesFor = G.printer; it.sides = i.custom ? {} : Object.fromEntries(i.meshes.map((m, k) => [k, m.tris.length && !m.paint.some(Boolean) ? betterSide(m, [D.reach[1] - D.reach[0] - 4, D.bed[1] - 4, D.height]) : null]).filter(q => q[1])); }
  const turns = it.turns ?? {}, list = Object.keys({ ...it.sides, ...turns }).filter(k => k in turns || S().support !== "off" && needs(i, i.meshes[k]) === "hang"); if (!list.length) return box.replaceChildren();
  const tip = el("div", null, "tip"); tip.append(el("strong", t("turnTitle")));
  for (const k of list) {
    const q = it.sides[k], on = k in turns, r = el("div", null, "turn"), b = el("button", t(on ? "turnBack" : "turnGo"), "b sm"), name = i.meshes[k].name || `#${+k + 1}`, cm = v => (v / 100).toFixed(v < 1000 ? 1 : 0); b.type = "button"; b.id = "turn-" + k; b.setAttribute("aria-label", `${b.textContent}: ${name}`);
    b.onclick = () => { const n = { ...turns }; if (on) delete n[k]; else n[k] = q.R; choose(it, { turns: n }); };
    r.append(el("span", q ? t("turnLine", { n: name, a: cm(q.before), b: cm(q.after) }) : name), b); tip.append(r);
  }
  tip.append(el("p", t("turnNote"), "mut")); box.replaceChildren(tip);
}

/* ---------- preview ---------- */
const kvIn = (i, m, k) => [i.objs.find(o => o.id === m.id)?.kv[k] ?? i.cfg[k]].flat()[0];
/** Where supports go: "hang" = steep areas, "paint" = only where the author painted, "none". */
const needs = (i, m) => S().support !== "author" || !i.cfg.printer_model ? "hang" : kvIn(i, m, "enable_support") !== "1" ? "none" : /manual/.test(kvIn(i, m, "support_type") ?? "") ? "paint" : "hang";
/** The kind of support the converted file will have. Like the conversion, a tree that would stand on the model becomes normal when its base needs the other material. */
function treeFor(i, m, area, swap) {
  const s = S(), tree = s.support === "author" && i.cfg.printer_model ? /^tree/.test(kvIn(i, m, "support_type") ?? "") : s.support !== "normal"; if (!tree) return "normal";
  return swap && bottomOf(s) && kvIn(i, m, "support_on_build_plate_only") !== "1" && standsOnModel(m, area) > 25 ? "switched" : "tree";
}
function renderPreview() {
  const i = info(), P = $("plate"), groups = i?.groups ?? [], s = S(); P.hidden = groups.length < 2;
  if (!P.hidden) { const v = +P.value || 0; opts(P, groups.map((_, k) => [k, t("plate", { p: k + 1 })]), v < groups.length ? v : 0); P.setAttribute("aria-label", t("plateLab")); }
  $("view").setAttribute("aria-label", t("preview")); $("supName").textContent = t(showSup ? "hideSup" : "showSup"); $("showSup").setAttribute("aria-pressed", showSup);
  if (!i) { $("stageMsg").textContent = item()?.error ? fileText(item()) : t(item() ? "reading" : "previewNone"); $("legend").textContent = ""; $("showSup").hidden = true; if (viewKey) view?.show([]); viewKey = ""; return; }
  if (view === null) { try { view = createPreview($("view")) ?? false; } catch { view = false; } }
  if (!view) { $("stageMsg").textContent = t("noGL"); return; }
  $("stageMsg").textContent = ""; view.colors("#7fa3d1", "#ff6600", isDark() ? "#3b4d69" : "#b9c3d2", "#d8b56a");
  const list = (groups[P.hidden ? 0 : +P.value] ?? []).map(k => i.meshes[k]), swap = swapOf(s) && !!interfaceFor(D, G.nozzle, s.filament), draw = s.support !== "off" && showSup;
  const key = [item().id, P.value, s.support, swap, bottomOf(s), draw, item().rev ?? 0].join("|");
  if (key !== viewKey) {
    const kinds = new Set(), parts = list.map(m => { const a = supportAreas(m, needs(i, m), +kvIn(i, m, "support_threshold_angle") || 30), kind = draw && a.flags.includes(1) ? treeFor(i, m, a, swap) : ""; if (kind) kinds.add(kind); return { box: m.box, ...a, extra: kind ? supportShapes(m, a, { tree: kind === "tree", swap, bottom: bottomOf(s), plateOnly: kvIn(i, m, "support_on_build_plate_only") === "1" }) : { p: [], f: [] } }; });
    const same = viewKey.split("|"); view.show(parts, same[0] === String(item().id) && same[1] === P.value); viewKey = key; $("legend").dataset.k = parts.some(a => a.flags.includes(1)) ? "1" : ""; $("legend").dataset.kinds = [...kinds].join(" ");
  }
  const sw = (cls, k) => { const e = el("span"); e.append(el("i", null, cls), t(k)); return e; }, any = $("legend").dataset.k, kinds = ($("legend").dataset.kinds ?? "").split(" "), name = !kinds.includes("tree") ? "legNormal" : kinds.length > 1 ? "legSup" : "legTree";
  $("showSup").hidden = !any || s.support === "off";
  $("legend").replaceChildren(...(!any ? [el("span", t("legNone"))] : !draw ? [sw("", "legHang")] : [sw("sup", name), sw("", swap ? "legContact" : "legHang"), ...(kinds.includes("switched") ? [el("span", t("legSwitched"))] : [])]), el("span", t("previewHelp"), "mut"));
}

/* ---------- saved settings ---------- */
let prefs = store.get("prefs") ?? {}, prefSel = "";
function renderPrefs() {
  opts($("prefs"), [["", t("prefNone")], ...Object.keys(prefs).sort().map(n => [n, n])], prefSel in prefs ? prefSel : "");
  $("prefDel").disabled = !$("prefs").value; if (!$("prefMsg").dataset.s) $("prefMsg").textContent = t("prefHint");
}
$("prefs").onchange = async e => {
  prefSel = e.target.value; const p = prefs[prefSel]; if (!p) return render();
  if (p.nozzle) G.nozzle = p.nozzle; if (p.types && p.printer) G.types = { ...G.types, [p.printer]: p.types }; const s = pick(p, FILE_DEF); Object.assign(S(), s); Object.assign(base, s); await setPrinter(p.printer ?? G.printer, true);
};
$("prefSave").onclick = () => { const n = $("prefName").value.trim() || prefSel; if (!n) return $("prefName").focus(); prefs[n] = { ...pick(S(), FILE_DEF), printer: G.printer, nozzle: G.nozzle, types: types() }; prefSel = n; $("prefName").value = ""; store.set("prefs", prefs); $("prefMsg").dataset.s = 1; $("prefMsg").textContent = t("prefSaved"); renderPrefs(); };
$("prefDel").onclick = () => { delete prefs[prefSel]; prefSel = ""; store.set("prefs", prefs); renderPrefs(); };

/* ---------- files ---------- */
async function add(list) {
  const fresh = [...list].filter(f => /\.(3mf|stl)$/i.test(f.name)).map(f => ({ id: ++seq, name: f.name, file: f, s: { ...base } })); if (!fresh.length) return;
  if (V !== "wiz") V = "queue"; cur = items.length; items.push(...fresh); clean(); render();
  for (const it of fresh) {
    await new Promise(r => setTimeout(r, 20));
    try {
      const buf = await it.file.arrayBuffer(); it.files = /\.stl$/i.test(it.name) ? await project([{ name: it.name.replace(/\.stl$/i, ""), tris: readStl(buf) }]) : await readZip(buf);
      const i = await analyze(it.files); if (!i.meshes.some(m => m.tris.length)) throw new Error("noModel"); it.info = i;
      const png = await bytesOf(it.files, "Metadata/plate_1.png").catch(() => null); if (png?.length) it.thumb = URL.createObjectURL(new Blob([png], { type: "image/png" }));
    } catch (e) { it.error = e.message; }
    render();
  }
}
$("file").onchange = e => { const f = [...e.target.files]; e.target.value = ""; add(f); };
for (const n of ["dragover", "dragleave", "drop"]) addEventListener(n, e => { e.preventDefault(); document.body.classList.toggle("over", n === "dragover"); if (n === "drop") add(e.dataTransfer.files); });

const short = () => NAME[G.printer].replace(/ /g, "");
const outName = (it, o) => `${it.name.replace(/\.(3mf|stl)$/i, "")}_${short()}_${o.nozzle}_${matOf(o.filament)}${o.problem ? "_fix" : ""}.3mf`;
async function make(it, o) {
  await it.wait; if (it.colors || it.turns) await derive(it); // the plate width depends on the printer
  const r = await convert(it.out ?? it.files, it.view ?? it.info, D, it.info.cfg.printer_model || o.support !== "author" ? o : { ...o, support: "tree" }); it.warn = r.warn; return r.blob;
}
/** Saves through whatever this copy of the app runs in: desktop, a host page that provides hostSave, or a plain web page. */
async function save(name, blob) {
  if (tauri) return tauri.invoke("save_file", new Uint8Array(await blob.arrayBuffer()), { headers: { "x-name": encodeURIComponent(name) } });
  if (window.hostSave) return window.hostSave(name, blob);
  const a = el("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
/** kind: "one" = the open file, "fix" = the open file with the chosen correction, "all" = save everything. */
async function run(kind) {
  const list = kind === "all" ? ready() : [item()], problem = kind === "fix" ? PROBLEMS[prob] : V === "test" ? testProb : ""; if (busy || !list[0]?.info) return;
  busy = true; clean(); render(); let msg = "", path = null;
  try {
    const made = []; for (const it of list) { const o = { ...optsFor(it.s), problem }; made.push([outName(it, o), await make(it, o), it, problem ? "" : keyOf(it)]); }
    if (!tauri || !G.verify || await verified(made)) {
      let [name, blob] = made[0];
      if (tauri && kind !== "all") { path = await tauri.invoke("open_project", new Uint8Array(await blob.arrayBuffer()), { headers: { "x-name": encodeURIComponent(name) } }); msg = t("opened", { p: path }); path = null; }
      else {
        if (made.length > 1) { const zip = new Map(); for (const [f, b] of made) { let n = f, k = 2; while (zip.has(n)) n = f.replace(/\.3mf$/, ` (${k++}).3mf`); await put(zip, n, new Uint8Array(await b.arrayBuffer())); } blob = writeZip(zip); name = `3MF_${short()}_${G.nozzle}_${made.length}.zip`; }
        path = await save(name, blob); msg = t(path ? "done" : "declined");
      }
    } else msg = t("notSaved");
  } catch (e) { msg = e?.code === "declined" ? t("declined") : e?.message === "noDl" ? t("noDl") : e === "noStudio" ? t("noStudio") : t("failed", { e: errText(e) }); }
  busy = false; result = msg; render();
  if (tauri && typeof path === "string" && path.endsWith(".3mf")) $("msg").append(el("br"), button("openStudio", () => tauri.invoke("open_in_studio", { path }).catch(e => { $("msg").textContent = t(String(e)); })));
}
for (const b of all("[data-run]")) b.onclick = () => run(b.dataset.run);
$("saveAll").onclick = () => run("all");

/* ---------- desktop only: real slicing with the installed Bambu Studio, time and cost ---------- */
if (tauri) $("desk").hidden = false; else for (const b of all('[data-run="one"]')) b.dataset.i = "download";
const button = (k, on) => { const b = el("button", t(k), "b sm"); b.type = "button"; b.onclick = on; return b; };
const table = (head, rows) => { const T = el("table"), h = el("tr"); h.append(...head.map(k => el("th", t(k)))); T.append(h, ...rows.map(r => { const e = el("tr"); e.append(...r.map(x => el("td", x))); return e; })); return T; };
/** Error of the slice command as text: a known key, or "slice:" and Bambu Studio's own words. */
const sliceError = e => { const s = String(e?.message ?? e); return s.startsWith("slice:") ? t("studioSays", { m: s.slice(6) }) : t(s); };
async function sliceIt(blob) {
  const z = await readZip(await tauri.invoke("slice", new Uint8Array(await blob.arrayBuffer()))), s = await text(z, "Metadata/slice_info.config"), sum = re => [...s.matchAll(re)].reduce((a, m) => a + +m[1], 0), g = {};
  for (const m of s.matchAll(/<filament\b[^>]*>/g)) { const k = /type="([^"]*)"/.exec(m[0])?.[1] ?? "?", u = +(/used_g="([\d.]+)"/.exec(m[0])?.[1] ?? 0); g[k] = (g[k] ?? 0) + u; }
  // The plate weight also counts what is purged between materials.
  const weight = sum(/key="weight" value="([\d.]+)"/g), used = Object.values(g).reduce((a, b) => a + b, 0); if (weight > used && used) for (const k in g) g[k] *= weight / used;
  return { sec: sum(/key="prediction" value="(\d+)"/g), g };
}
const time = sec => { const m = Math.round(sec / 60); return `${m >= 60 ? Math.floor(m / 60) + t("h") + " " : ""}${m >= 60 ? String(m % 60).padStart(2, "0") : m}${t("min")}`; };
const grams = e => Math.round(Object.values(e.g).reduce((a, b) => a + b, 0)), eur = v => getLang() === "el" ? v.toFixed(2).replace(".", ",") + " €" : "€" + v.toFixed(2);
/** Everything a time estimate depends on. */
const keyOf = it => JSON.stringify([G.printer, G.nozzle, types(), it.s, it.colors ?? 0, Object.keys(it.turns ?? {})]);
const est = it => it?.est?.key === keyOf(it) ? it.est : null;
const perKg = k => +(G.kg[k] ?? 25);
function price(list) {
  const c = v => Math.round(v * 100) / 100, h = list.reduce((a, e) => a + e.sec, 0) / 3600, f = c(list.reduce((a, e) => a + Object.entries(e.g).reduce((q, [k, g]) => q + g * perKg(k) / 1000, 0), 0)), e = c(h * G.w / 1000 * G.kwh), p = c(h * G.h), sum = f + e + p, x = c((sum + +G.lab) * (1 + G.pro / 100) - sum);
  return { f, e, p, x, t: sum + x };
}
function renderCost(n) {
  if (!tauri) return; const list = ready().map(est), done = list.filter(Boolean), box = $("costRows"); $("calc").hidden = !!n && done.length === n; $("calc").disabled = busy || !n;
  if (done.length) { const c = price(done), tot = el("div", null, "tot"); tot.append(el("span", t("total")), el("b", eur(c.t))); box.replaceChildren(line(t("timeN", { a: done.length, b: n }), time(done.reduce((a, e) => a + e.sec, 0))), line(`${t("filament")}, ${done.reduce((a, e) => a + grams(e), 0)} g`, eur(c.f)), line(t("power"), eur(c.e)), line(t("wear"), eur(c.p)), ...(c.x ? [line(t("extra"), eur(c.x))] : []), tot); }
  else box.replaceChildren(el("p", t(busy ? "checking" : "costNone"), "mut sm"));
  const P = $("prices"); if (P.contains(document.activeElement)) return;
  const kinds = [...new Set([...done.flatMap(e => Object.keys(e.g)), ...ready().map(i => i.s.mat)])], fld = (name, v, set) => { const l = el("label", null, "fld"), i = el("input", null, "in"); i.type = "text"; i.inputMode = "decimal"; i.value = String(v).replace(".", getLang() === "el" ? "," : "."); i.oninput = () => { const q = parseFloat(i.value.replace(",", ".")); set(q > 0 ? q : 0); save_(); renderCost(ready().length); }; l.append(el("span", name), i); return l; };
  P.replaceChildren(...(kinds.length ? kinds : [S().mat]).map(k => fld(`${/-S$/.test(k) ? "Support " + k : k}, ${t("perKg")}`, perKg(k), v => { G.kg = { ...G.kg, [k]: v }; })), fld(t("pKwh"), G.kwh, v => { G.kwh = v; }), fld(t("pW"), G.w, v => { G.w = v; }), fld(t("pH"), G.h, v => { G.h = v; }), fld(t("pLab"), G.lab, v => { G.lab = v; }), fld(t("pPro"), G.pro, v => { G.pro = v; }), el("p", t("pNote"), "mut sm"));
}
$("toPrices").onclick = () => { const p = $("prices"); p.hidden = !p.hidden; $("toPrices").setAttribute("aria-expanded", !p.hidden); };
$("calc").onclick = async () => {
  busy = true; clean(); render(); const bad = [];
  for (const it of ready()) if (!est(it)) { const key = keyOf(it); try { it.est = { key, ...await sliceIt(await make(it, optsFor(it.s))) }; } catch (e) { bad.push([it.name, sliceError(e)]); if (String(e) === "noStudio") break; } render(); }
  busy = false; render(); if (bad.length) $("checkOut").replaceChildren(table(["file", "result"], bad));
};
/** Slices the converted files before saving. True = go on and save. */
async function verified(made) {
  const out = $("verifyOut"), rows = [], say = x => { result = x; $("msg").textContent = x; }; let skip = false, failed = false, note = "";
  out.replaceChildren(button("verifySkip", () => { skip = true; tauri.invoke("cancel_slice"); }));
  for (const [k, [name, blob, it, key]] of made.entries()) {
    if (key && it.est?.key === key) { rows.push([name, time(it.est.sec), `${grams(it.est)} g`, t("verifyOk")]); continue; }
    say(t("verifying", { a: k + 1, b: made.length }));
    try { const r = await sliceIt(blob); if (key) it.est = { key, ...r }; rows.push([name, time(r.sec), `${grams(r)} g`, t("verifyOk")]); }
    catch (e) { const s = String(e?.message ?? e); if (skip) { rows.length = 0; note = t("verifySkipped"); break; } if (s === "noStudio" || s === "sliceTimeout") { note = t(s) + " " + t("verifySkipped"); break; } failed = true; rows.push([name, "—", "—", sliceError(e)]); }
  }
  say(""); out.replaceChildren(...(rows.length ? [table(["file", "checkTime", "checkWeight", "result"], rows)] : []), ...(note ? [el("p", note, "mut sm")] : []));
  if (!failed) return true;
  say(t("verifyBad"));
  return new Promise(res => { const acts = el("div"), end = v => { acts.remove(); res(v); }; acts.append(button("saveAnyway", () => end(true)), button("dontSave", () => end(false))); out.append(acts); });
}
$("check").onclick = async () => {
  const it = item(), out = $("checkOut"); busy = true; clean(); render(); out.replaceChildren(el("p", t("checking")));
  const res = await Promise.all(["0.4", "0.6"].map(async nz => {
    const o = optsFor(it.s, nz); if (!(o.filament in D.nozzles[nz].filaments)) return [nz, "—", "—"];
    try { const r = await sliceIt(await make(it, o)); if (nz === G.nozzle) it.est = { key: keyOf(it), ...r }; return [nz, time(r.sec), `${grams(r)} g`]; } catch (e) { return [nz, sliceError(e), "—"]; }
  }));
  busy = false; render(); out.replaceChildren(table(["nozzle", "checkTime", "checkWeight"], res), el("p", t("suggest", { n: it.info.advice.nozzle }), "mut sm"));
};
const REPO = "https://github.com/kmanou/maketech-3mf-converter", VERSION = (await json("./version.json")).version;
/** The newest version, when it is newer than this one. */
async function newer() {
  const num = v => v.split(".").reduce((a, q) => a * 1000 + +q, 0), { version: v } = await fetch("https://kmanou.github.io/maketech-3mf-converter/version.json", { cache: "no-store" }).then(r => r.json());
  return /^\d+\.\d+\.\d+$/.test(v) && num(v) > num(VERSION) ? v : "";
}
if (tauri) {
  // Links open in the normal browser.
  addEventListener("click", e => { const a = e.target.closest("a[target=_blank]"); if (a) { e.preventDefault(); tauri.invoke("open_link", { url: a.href }).catch(() => {}); } });
  (async () => {
    const v = await newer(); if (!v || store.get("skipVersion") === v) return;
    const show = () => { $("newsText").textContent = t("news", { v, h: VERSION }); }; show(); $("lang").addEventListener("click", show); $("news").hidden = false;
    $("newsGo").onclick = () => tauri.invoke("open_link", { url: `${REPO}/releases/tag/v${v}` }); $("newsNo").onclick = () => { store.set("skipVersion", v); $("news").hidden = true; };
  })().catch(() => { /* offline */ });
}

/* ---------- test piece, problems, guide ---------- */
async function openPiece() {
  const from = items[cur]?.s ?? base, s = { ...from, support: "normal", maxFlow: from.maxFlow };
  if (!piece) { const files = await testPiece(); piece = { id: "piece", name: "Test piece.3mf", files, info: await analyze(files), s }; } else piece.s = s;
  if (V === "test") { fix(piece.s); render(); }
}
function renderTest(s) {
  const F = filamentsOf(D, G.nozzle); seg("mat2", MATS.filter(m => F[m]).map(m => [m, m]), s.mat, v => update({ mat: v, filament: "" }));
  const f = interfaceFor(D, G.nozzle, s.filament, s.iface); $("testInfo").textContent = `${NAME[G.printer]} ${G.nozzle}. ${swapOf(s) && f ? t("testContact", { f }) : t("testSame")}`;
  $("testFix").replaceChildren(...(testProb ? [(() => { const b = el("div", t("testWith", { p: t("pb_" + testProb) }), "tip"); b.append(el("br"), button("testPlain", () => { testProb = ""; clean(); render(); })); return b; })()] : []));
}
let fixSeq = 0;
function renderFix(s) {
  const it = item(), p = PROBLEMS[prob]; $("fixJob").textContent = it?.info ? `${it.name.replace(/\.(3mf|stl)$/i, "")}, ${s.filament}` : t("fixNoFile");
  $("probs").replaceChildren(...PROBLEMS.map((k, i) => { const b = el("button", t("pb_" + k), "job"); b.type = "button"; b.id = "pb-" + k; b.setAttribute("aria-pressed", i === prob); b.onclick = () => { prob = i; clean(); render(); }; return b; }));
  $("checks").replaceChildren(...t("ck_" + p).split("|").map((x, k) => { const l = el("label", null, "chk"), i = el("input"); i.type = "checkbox"; i.id = `ck-${p}-${k}`; l.append(i, el("span", x)); return l; }));
  // The real converter lists its own changes, tried on the small piece.
  const mine = ++fixSeq; (async () => { const files = await testPiece(), r = await convert(files, await analyze(files), D, { ...optsFor(s), support: s.support === "off" ? "off" : "normal", problem: p }); if (mine === fixSeq) $("fixes").replaceChildren(...(r.fixed.length ? r.fixed.map(([k, v]) => line(t(k), v)) : [el("p", t("fixNone"), "mut")])); })();
}
$("fixTest").onclick = () => { testProb = PROBLEMS[prob]; go("test"); };
function renderGuide() {
  const g = GUIDE[getLang()];
  $("guide").replaceChildren(...g.steps.map(([h, x], i) => { const li = el("li"), d = el("div"); d.append(el("h3", h), el("p", x)); li.append(el("span", i + 1, "num"), d); return li; }));
  $("guideMore").replaceChildren(...g.more.map(([h, list]) => { const d = el("section"), u = el("ul"); u.append(...list.map(x => el("li", x))); d.append(el("h3", h), u); return d; }));
}
$("pdf").onclick = async () => { const n = `MakeTech-3MF-Converter-${getLang()}.pdf`; try { await save(n, new Blob([await (await fetch("./guide/" + n)).arrayBuffer()], { type: "application/pdf" })); } catch { /* cancelled */ } };

/* ---------- about ---------- */
let abFound = "", abState = "", abCopied = false;
function renderAbout() {
  const s = !tauri ? t("abWeb") : /Mac/.test(navigator.userAgent) ? "Mac" : "Windows", p = { v: VERSION, s };
  $("abVer").textContent = t("abVer", p); $("abNewV").textContent = VERSION; $("abClose").setAttribute("aria-label", t("close")); $("abCheck").hidden = !tauri; $("abGet").hidden = !!tauri;
  $("abState").textContent = abState && t(abState, { v: abFound }); $("abCopied").textContent = abCopied ? t("abCopied") : t("abCopy");
  $("abBug").href = `${REPO}/issues/new?body=${encodeURIComponent(t("abBugBody", p))}`;
  $("abList").replaceChildren(...NEWS[getLang()].flatMap(([v, list]) => { const u = el("ul"); u.append(...list.map(x => el("li", x))); return [el("h3", v), u]; }));
}
async function checkNew() {
  abState = "abChecking"; renderAbout();
  try { abFound = await newer(); abState = abFound ? "abNewer" : "abLast"; } catch { abFound = ""; abState = "abOffline"; }
  renderAbout();
}
$("aboutOpen").onclick = () => { if ($("about").open) return; abCopied = false; renderAbout(); $("about").showModal(); if (tauri) checkNew(); };
$("abClose").onclick = () => $("about").close(); $("about").onclick = e => { if (e.target === $("about")) $("about").close(); };
$("abCheck").onclick = () => abFound ? tauri.invoke("open_link", { url: `${REPO}/releases/tag/v${abFound}` }).catch(() => {}) : checkNew();
$("abNew").onclick = () => { const l = $("abList"); l.hidden = !l.hidden; $("abNew").setAttribute("aria-expanded", !l.hidden); };
$("abShare").onclick = async () => { const u = `${REPO}/releases/latest`; try { await navigator.clipboard.writeText(u); abCopied = true; renderAbout(); } catch { $("abCopied").textContent = u; } };

/* ---------- explanations with a small drawing ---------- */
function drawing(kind) {
  const M = "var(--obj)", U = "#c9b48c", O = "var(--or)", R = (x, y, w, h, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`, X = (x, y, s) => `<text x="${x}" y="${y}">${s}</text>`;
  const legs = (y, h) => [104, 122, 140, 158].map(x => R(x, y, 6, h, U)).join(""), bed = R(10, 138, 190, 5, "var(--mut)") + X(206, 145, t("dBed"));
  return kind === "swap"
    ? `<svg viewBox="0 0 300 150" aria-hidden="true">${R(30, 20, 60, 118, M)}${R(90, 20, 90, 34, M)}${R(98, 54, 76, 5, O)}${R(98, 60, 76, 5, O)}${legs(65, 73)}${bed}${X(188, 40, t("dModel"))}${X(182, 64, t("dContact"))}${X(182, 104, t("dSupport"))}</svg>`
    : `<svg viewBox="0 0 300 150" aria-hidden="true">${R(30, 12, 60, 126, M)}${R(90, 12, 90, 24, M)}${R(90, 104, 90, 34, M)}${R(98, 36, 76, 5, O)}${R(98, 42, 76, 5, O)}${legs(47, 46)}${R(98, 93, 76, 5, O)}${R(98, 99, 76, 5, O)}${bed}${X(188, 28, t("dModel"))}${X(182, 46, t("dContact"))}${X(182, 74, t("dSupport"))}${X(182, 102, t("dContact"))}${X(188, 124, t("dModel"))}</svg>`;
}
let popFor = null, pinned = false; const pop = $("pop");
function showPop(b) {
  popFor = b; pop.innerHTML = drawing(b.dataset.tip); pop.append(el("p", t(b.dataset.tip + "Tip"))); pop.hidden = false; b.setAttribute("aria-describedby", "pop");
  const r = b.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, x = Math.max(12, Math.min(r.right - w, innerWidth - w - 12)), up = r.bottom + h + 12 > innerHeight && r.top > h + 12;
  pop.style.left = `${x + scrollX}px`; pop.style.top = `${(up ? r.top - h - 8 : r.bottom + 8) + scrollY}px`;
}
function hidePop() { pop.hidden = true; popFor?.removeAttribute("aria-describedby"); popFor = null; pinned = false; }
for (const b of all("button.q")) {
  b.onpointerenter = e => { if (e.pointerType === "mouse" && !pinned) showPop(b); }; b.onpointerleave = e => { if (e.pointerType === "mouse" && !pinned) hidePop(); };
  b.onfocus = () => { if (b.matches(":focus-visible")) showPop(b); }; b.onblur = hidePop; b.onclick = () => { if (pinned && popFor === b) hidePop(); else { showPop(b); pinned = true; } };
}
addEventListener("keydown", e => e.key === "Escape" && hidePop()); addEventListener("pointerdown", e => { if (pinned && !e.target.closest("button.q,#pop")) hidePop(); });

/* ---------- theme, language, start ---------- */
function isDark() { const m = root.dataset.mode ?? root.dataset.theme; return m ? m === "dark" : matchMedia("(prefers-color-scheme:dark)").matches; }
const theme = store.get("theme"); if (theme === "dark" || theme === "light") root.dataset.mode = theme;
$("theme").onclick = () => { const m = isDark() ? "light" : "dark"; root.dataset.mode = m; store.set("theme", m); render(); };
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => D && render()); new MutationObserver(() => D && render()).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
setLang(store.get("lang") ?? (navigator.language?.startsWith("el") ? "el" : "en"));
$("lang").onclick = () => { setLang(getLang() === "el" ? "en" : "el"); store.set("lang", getLang()); $("prefMsg").dataset.s = ""; clean(); render(); };
for (const b of all("#nav [data-view]")) b.onclick = () => { if (b.dataset.view === "test") testProb = ""; go(b.dataset.view); };
for (const b of all("[data-go]")) b.onclick = () => { testProb = ""; go(b.dataset.go); };
for (const b of all("[data-pan]")) b.onclick = () => { pan = pan === b.dataset.pan ? "" : b.dataset.pan; render(); };
$("skip").onclick = () => go("queue"); $("toWiz").onclick = () => go("wiz", { step: 0 }); $("toPrinter").onclick = () => { go("wiz", { step: 0 }); ret = true; render(); };
$("back").onclick = () => ret ? go("queue") : go("wiz", { step: step - 1 }); $("next").onclick = () => ret ? go("queue") : step === 4 ? run("one") : go("wiz", { step: step + 1 });
$("copyAll").onclick = () => { const s = S(); for (const it of items) it.s = { ...s }; clean(); copied = true; render(); };
$("iface").onchange = e => update({ iface: e.target.value }); $("filament").onchange = e => update({ filament: e.target.value });
// The base layers need the top ones, because both use the same second material.
$("swap").onchange = e => setContact({ swap: e.target.checked }); $("bottom").onchange = e => setContact(e.target.checked ? { swap: true, bottom: true } : { bottom: false });
$("verify").onchange = e => updateAll({ verify: e.target.checked });
$("maxFlow").oninput = e => { const v = +e.target.value; update({ maxFlow: v >= 1 && v <= 60 ? v : 0 }); };
$("plate").onchange = renderPreview; $("showSup").onclick = () => { showSup = !showSup; renderPreview(); };
icons(document); await setPrinter(G.printer, !!last);
