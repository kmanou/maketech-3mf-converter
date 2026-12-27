import { readZip, analyze, convert, flowInfo, interfaceFor, contactsFor, sidesFor, filamentsOf, profileName, matOf, writeZip, put, text } from "./convert.js";
import { applyColors } from "./colors.js";
import { betterSide, applyTurns } from "./orient.js";
import { t, setLang, getLang, LANGS } from "./i18n.js";
import { createPreview } from "./preview.js";
import { supportAreas, supportShapes } from "./supports.js";

const $ = id => document.getElementById(id), root = document.documentElement;
const el = (n, x, c) => { const e = document.createElement(n); if (x != null) e.textContent = x; if (c) e.className = c; return e; };
const store = { get(k) { try { return JSON.parse(localStorage.getItem("mt3mf-" + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem("mt3mf-" + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const json = u => fetch(u).then(r => r.json()), tauri = window.__TAURI__?.core;
const INDEX = await json("./data/index.json"), cache = {};
const DEF = { printer: "h2d", nozzle: null, mat: "PLA", filament: "", mode: "smart", support: "author", swap: true, bottom: true, highFlow: false, maxFlow: 0, iface: "", side: "auto", verify: true };
const NAME_ORDER = ["h2d", "h2d-pro", "h2c", "h2s", "h3c", "x2d", "p3c", "p2s", "p1s", "p1p", "x1-carbon", "x1e", "x1", "a2l", "a1", "a1-mini"];
const HARD = /-CF|-GF|Glow|Metal|Sparkle/;

let S = { ...DEF, ...store.get("last") }, D = null, items = [], cur = 0, busy = false, view = null, viewKey = "", nozzleTouched = !!S.nozzle, seq = 0;
const item = () => items[cur], info = () => item()?.view ?? item()?.info, ready = () => items.filter(i => i.info);
const load = async slug => cache[slug] ??= await json(`./data/${slug}.json`);
const optsFor = nz => ({ nozzle: nz ?? S.nozzle, filament: S.filament, mode: S.mode, support: S.support, swap: S.swap, bottom: S.bottom, highFlow: S.highFlow, maxFlow: S.maxFlow, iface: S.iface, side: S.side });
const errText = e => t(e?.message ?? String(e));

/* ---------- options ---------- */
function seg(id, list, value, on) {
  $(id).replaceChildren(...list.map(([v, label]) => { const l = el("label"), i = el("input"); i.type = "radio"; i.name = id; i.id = `${id}-${v}`; i.value = v; i.checked = v === value; i.onchange = () => on(v); l.append(i, el("span", label)); return l; }));
}
function fixState() {
  const nz = S.nozzle ?? "0.4", F = filamentsOf(D, nz);
  if (!F[S.mat]) S.mat = Object.keys(F)[0];
  if (!F[S.mat].includes(S.filament)) S.filament = F[S.mat][0];
  if (!contactsFor(D, nz, S.filament).includes(S.iface)) S.iface = "";
  if (!["auto", "left", "right"].includes(S.side)) S.side = "auto";
}
function update(p) { Object.assign(S, p); fixState(); store.set("last", S); $("msg").textContent = ""; $("checkOut").replaceChildren(); $("verifyOut").replaceChildren(); render(); }
async function setPrinter(slug, keepSwap) { if (!INDEX.some(p => p.slug === slug)) slug = DEF.printer; D = await load(slug); update({ printer: slug, ...(keepSwap ? {} : { swap: D.toolchange }) }); }

function render() {
  const o = optsFor(), nz = o.nozzle, F = filamentsOf(D, nz ?? "0.4"), i = info(), c = i?.cfg ?? {};
  for (const e of document.querySelectorAll("[data-t]")) e.textContent = t(e.dataset.t);
  for (const e of document.querySelectorAll(".q")) e.setAttribute("aria-label", t("explain"));
  $("theme").textContent = t(isDark() ? "light" : "dark"); $("maxFlow").placeholder = t("auto"); $("prefName").placeholder = t("prefName"); $("nozzleLab").textContent = t(D.extruders > 1 ? "nozzle2" : "nozzle");
  $("printer").value = S.printer;
  seg("nozzle", [["0.4", "0.4"], ["0.6", "0.6"]], nz, v => { nozzleTouched = true; update({ nozzle: v }); });
  seg("mat", ["PLA", "PETG", "ABS", "ASA", "TPU"].filter(m => F[m]).map(m => [m, m]), S.mat, v => update({ mat: v, filament: "" }));
  seg("mode", ["smart", "fast", "best", "strong"].map(m => [m, t(m)]), S.mode, v => update({ mode: v }));
  seg("support", ["author", "tree", "normal", "off"].map(m => [m, t(m)]), S.support, v => update({ support: v }));
  $("filament").replaceChildren(...F[S.mat].map(f => { const e = el("option", f); e.value = f; return e; })); $("filament").value = S.filament;
  $("modeHint").textContent = t(S.mode + "H");
  const fi = flowInfo(D, { ...o, nozzle: nz ?? "0.4" }); $("flow").textContent = t(fi.cap < fi.want * 0.75 ? "flowLow" : "flowOk", { f: fi.flow, c: fi.cap, l: fi.layer });
  const iface = interfaceFor(D, nz ?? "0.4", S.filament, S.iface), sup = S.support === "author" ? (i ? i.sup : true) : S.support !== "off", swap = sup && S.swap && !!iface;
  Object.assign($("swap"), { checked: S.swap && !!iface, disabled: !sup || !iface }); Object.assign($("bottom"), { checked: S.bottom && !!iface, disabled: !swap });
  const auto = el("option", t("ifaceAuto", { f: interfaceFor(D, nz ?? "0.4", S.filament) })); auto.value = "";
  $("iface").replaceChildren(auto, ...contactsFor(D, nz ?? "0.4", S.filament).map(f => { const e = el("option", f); e.value = f; return e; })); $("iface").value = S.iface; $("ifaceRow").hidden = !swap;
  const two = D.extruders > 1, side = sidesFor(D, nz ?? "0.4", S.filament, swap ? iface : null, S.side), sideName = e => t(e === 1 ? "left" : "right").toLowerCase();
  $("sideRow").hidden = !two; seg("side", ["auto", "left", "right"].map(v => [v, t(v === "auto" ? "sideAuto" : v)]), S.side, v => update({ side: v }));
  $("sideHint").textContent = t(side.fixed ? "sideFixedH" : "sideAutoH", { a: sideName(side.main), b: sideName(side.other) });
  $("hfRow").hidden = !D.highFlow; $("highFlow").checked = S.highFlow; if (document.activeElement !== $("maxFlow")) $("maxFlow").value = S.maxFlow || "";

  const one = v => Array.isArray(v) ? [...new Set(v)].join(", ") : v, row = (...r) => { const e = el("tr"); e.append(el("td", r[0]), el("td", r[1] || "—"), el("td", r[2])); return e; };
  const rows = [row(t("printer"), c.printer_model, D.name), row(t("nozzle"), c.nozzle_diameter?.[0], nz ?? "—"), row(t("filament"), i && one(i.used.map(k => c.filament_settings_id?.[k - 1]).filter(Boolean)), S.filament),
    row(t("profile"), one(c.print_settings_id), nz ? profileName(D, nz, S.mode) : "—"), row(t("layerH"), c.layer_height && `${c.layer_height} mm`, nz ? `${fi.layer} mm` : "—"), row(t("support"), i && t(!i.sup ? "no" : i.paintedSup ? "yesPaint" : "yes"), sup ? t(S.support) : t("no"))];
  if (nz && (S.mat === "PETG" || S.mode !== "fast")) rows.push(row(t("firstLayer"), c.initial_layer_infill_speed && t("upTo", { v: Math.max(...[c.initial_layer_infill_speed].flat()) }), t("upTo", { v: 50 })));
  if (two && nz) rows.push(row(t("sideRow"), "", t(side.fixed ? side.main === 1 ? "left" : "right" : "sideAuto")));
  if (swap) rows.push(row(t("contact"), "", iface), row(t("gapRow"), c.support_top_z_distance && `${c.support_top_z_distance} mm`, "0 mm"));
  const src = item()?.info, turned = Object.keys(item()?.turns ?? {}).map(k => src.meshes[k].name || `#${+k + 1}`);
  if (src?.used.length > 1) rows.push(row(t("colors"), String(src.used.length), String(i.used.length)));
  if (turned.length) rows.push(row(t("turnedRow"), "", turned.join(", ")));
  $("rows").replaceChildren(...rows);

  const w = [...(item()?.warn ?? [])].map(([k, p]) => t(k, p));
  if (i?.types.length && !i.types.includes(S.mat)) w.push(t("wMat", { a: i.types.join(", "), b: S.mat }));
  if (sup && !iface) w.push(t("wNoIface"));
  if (swap && (S.mat === "PLA" || S.mat === "PETG")) w.push(t("wDry"));
  if (swap && (S.mat === "ABS" || S.mat === "ASA")) w.push(t("wAbs"));
  if (two && swap) w.push(t("wCalib"));
  if (swap && !D.toolchange) w.push(t("wPurge"));
  if (side.refused && !item()?.warn?.some(x => x[0] === "sideNo")) w.push(t("sideNo", { f: S.filament }));
  if (S.printer === "x2d" && side.fixed && side.main === 2) w.push(t("wAux"));
  if (HARD.test(S.filament)) w.push(t("wCF")); if (S.mat === "TPU") w.push(t("wTpu"));
  $("warn").replaceChildren(...w.map(x => el("div", x, "note")));

  const n = ready().length; $("go").disabled = busy || !n || !nz; $("go").textContent = t(busy ? "busy" : !n ? "goFile" : !nz ? "goNozzle" : n > 1 ? "goN" : "go", { n });
  $("check").disabled = busy || !i;
  $("verify").checked = S.verify; renderList(); renderAdvice(); renderColors(); renderPrefs(); renderPreview(); renderTurns();
}
function renderList() {
  $("list").replaceChildren(...items.map((it, k) => {
    const li = el("li"), b = el("button", it.name, "pick"), x = el("button", "×"), i = it.info; b.type = x.type = "button"; b.setAttribute("aria-pressed", k === cur); x.setAttribute("aria-label", `${t("remove")}: ${it.name}`);
    b.append(el("small", it.error ? t("unread", { e: it.error === "Error" ? "" : t(it.error) }) : !i ? t("reading") : t(i.cfg.printer_model ? "fileInfo" : "fileInfoPlain", { n: i.meshes.length, v: Math.round(i.advice.vol), p: i.cfg.printer_model, m: i.types.join(", ") || t("unknown") })));
    b.onclick = () => { cur = k; $("checkOut").replaceChildren(); render(); }; x.onclick = () => { items.splice(k, 1); cur = Math.max(0, Math.min(cur - (k < cur), items.length - 1)); render(); }; li.append(b, x); return li;
  }));
}
function renderAdvice() {
  const a = info()?.advice; if (!a) return $("advice").replaceChildren();
  const b = el("div", null, "tip"), u = el("ul"); b.append(el("strong", t("suggest", { n: a.nozzle }))); u.append(...a.why.map(([k, p]) => el("li", t(k, p)))); b.append(u);
  if (a.nozzle === "0.6") b.append(el("p", t("swapNozzle"))); $("advice").replaceChildren(b);
}

/* ---------- colours of the model ---------- */
const slotName = s => t("colorN", { n: s }), baseHex = (i, s) => (/^#[0-9a-f]{6}/i.exec(i.cfg.filament_colour?.[s - 1] ?? "")?.[0] ?? "#8E9089").toLowerCase();
/** Applies the colour and orientation choices of a file, for the preview, the table and the conversion. */
async function derive(it) {
  const mine = it.job = Symbol(), c = await applyColors(it.files, it.info, it.colors), v = applyTurns(c.info, it.turns, D.reach[1] - D.reach[0] - 4);
  if (it.job !== mine) return; it.view = v; it.out = c.files; it.warn = null; it.rev = (it.rev ?? 0) + 1;
}
async function choose(it, p) { Object.assign(it, p); $("msg").textContent = ""; $("checkOut").replaceChildren(); $("verifyOut").replaceChildren(); it.wait = derive(it); await it.wait; render(); }
function renderColors() {
  const it = item(), i = it?.info, on = !!i && i.used.length > 1; $("colorCard").hidden = !on; if (!on || $("colorList").contains(document.activeElement) && document.activeElement.type === "color") return;
  const c = it.colors ?? { hex: {}, merge: {} }, set = p => choose(it, { colors: { ...c, ...p } });
  $("colFile").setAttribute("aria-pressed", !Object.keys(c.hex).length && !Object.keys(c.merge).length); $("colOne").setAttribute("aria-pressed", i.used.slice(1).every(s => c.merge[s] === i.used[0]));
  $("colFile").onclick = () => choose(it, { colors: null }); $("colOne").onclick = () => set({ merge: Object.fromEntries(i.used.slice(1).map(s => [s, i.used[0]])) });
  $("colorList").replaceChildren(...i.used.map(s => {
    const li = el("li"), pick = el("input"), txt = el("div", slotName(s)), sel = el("select"), gone = c.merge[s], names = [...new Set(i.objs.filter(o => o.slots.includes(s)).map(o => o.name).filter(Boolean))];
    pick.type = "color"; pick.value = c.hex[gone ?? s] ?? baseHex(i, gone ?? s); pick.disabled = !!gone; pick.setAttribute("aria-label", slotName(s)); pick.onchange = () => { pick.blur(); set({ hex: { ...c.hex, [s]: pick.value } }); };
    txt.append(el("small", [i.cfg.filament_type?.[s - 1], names.length ? names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "") : i.painted ? t("colPainted") : ""].filter(Boolean).join(" · ")));
    const same = el("option", t("colKeep")); same.value = ""; sel.append(same, ...i.used.filter(q => q !== s && !c.merge[q]).map(q => { const e = el("option", t("colJoin", { c: slotName(q) })); e.value = q; return e; })); sel.value = gone ?? ""; sel.setAttribute("aria-label", slotName(s));
    // A colour that others already joined has to stay.
    sel.disabled = Object.values(c.merge).includes(s); sel.onchange = () => { const m = { ...c.merge }; if (sel.value) m[s] = +sel.value; else delete m[s]; set({ merge: m }); };
    li.append(pick, txt, sel); return li;
  }));
}

/* ---------- orientation ---------- */
function renderTurns() {
  const it = item(), i = it?.info, box = $("turns"); if (!i) return box.replaceChildren();
  const key = S.printer; if (it.sidesFor !== key) { it.sidesFor = key; it.sides = i.custom ? {} : Object.fromEntries(i.meshes.map((m, k) => [k, m.tris.length && !m.paint.some(Boolean) ? betterSide(m, [D.reach[1] - D.reach[0] - 4, D.bed[1] - 4, D.height]) : null]).filter(q => q[1])); }
  const turns = it.turns ?? {}, list = Object.keys({ ...it.sides, ...turns }).filter(k => k in turns || S.support !== "off" && needs(i, i.meshes[k]) === "hang"); if (!list.length) return box.replaceChildren();
  const tip = el("div", null, "tip"); tip.append(el("strong", t("turnTitle")));
  for (const k of list) {
    const q = it.sides[k], on = k in turns, r = el("div", null, "turn"), b = el("button", t(on ? "turnBack" : "turnGo")), name = i.meshes[k].name || `#${+k + 1}`, cm = v => (v / 100).toFixed(v < 1000 ? 1 : 0); b.type = "button"; b.setAttribute("aria-label", `${b.textContent}: ${name}`);
    b.onclick = () => { const n = { ...turns }; if (on) delete n[k]; else n[k] = q.R; choose(it, { turns: n }); };
    r.append(el("span", q ? t("turnLine", { n: name, a: cm(q.before), b: cm(q.after) }) : name), b); tip.append(r);
  }
  tip.append(el("p", t("turnNote"), "hint")); box.replaceChildren(tip);
}

/* ---------- preview ---------- */
const kvIn = (i, m, k) => [i.objs.find(o => o.id === m.id)?.kv[k] ?? i.cfg[k]].flat()[0];
/** Where supports go: "hang" = steep areas, "paint" = only where the author painted, "none". */
const needs = (i, m) => S.support !== "author" || !i.cfg.printer_model ? "hang" : kvIn(i, m, "enable_support") !== "1" ? "none" : /manual/.test(kvIn(i, m, "support_type") ?? "") ? "paint" : "hang";
function renderPreview() {
  const i = info(), P = $("plate"), groups = i?.groups ?? []; P.hidden = groups.length < 2;
  if (!P.hidden) { const v = +P.value || 0; P.replaceChildren(...groups.map((_, k) => { const e = el("option", t("plate", { p: k + 1 })); e.value = k; return e; })); P.value = v < groups.length ? v : 0; }
  $("view").setAttribute("aria-label", t("preview"));
  if (!i) { $("stageMsg").textContent = t("previewNone"); $("legend").textContent = ""; $("supRow").hidden = true; if (viewKey) view?.show([]); viewKey = ""; return; }
  if (view === null) { try { view = createPreview($("view")) ?? false; } catch { view = false; } }
  if (!view) { $("stageMsg").textContent = t("noGL"); return; }
  $("stageMsg").textContent = "";
  const css = getComputedStyle(root); view.colors("#7fa3d1", css.getPropertyValue("--or").trim(), isDark() ? "#3b4d69" : "#c5ccd8", "#d8b56a");
  const list = (groups[P.hidden ? 0 : +P.value] ?? []).map(k => i.meshes[k]), get = (m, k) => kvIn(i, m, k), modeOf = m => needs(i, m);
  const swap = S.swap && !!interfaceFor(D, S.nozzle ?? "0.4", S.filament), draw = S.support !== "off" && $("showSup").checked;
  const key = [item().id, P.value, S.support, swap, S.bottom, draw, item().rev ?? 0].join("|");
  if (key !== viewKey) {
    const parts = list.map(m => { const a = supportAreas(m, modeOf(m), +get(m, "support_threshold_angle") || 30); return { box: m.box, ...a, extra: draw ? supportShapes(m, a, { swap, bottom: S.bottom, plateOnly: get(m, "support_on_build_plate_only") === "1" }) : { p: [], f: [] } }; });
    const same = viewKey.split("|"); view.show(parts, same[0] === String(item().id) && same[1] === P.value); viewKey = key; $("legend").dataset.k = parts.some(a => a.flags.includes(1)) ? "1" : "";
  }
  const sw = (cls, k) => { const e = el("span"); e.append(el("i", null, cls), t(k)); return e; }, any = $("legend").dataset.k;
  $("supRow").hidden = !any || S.support === "off";
  $("legend").replaceChildren(...(!any ? [el("span", t("legNone"))] : !draw ? [sw("", "legHang")] : [sw("sup", "legSup"), sw("", swap ? "legContact" : "legHang")]), el("span", t("previewHelp")));
}

/* ---------- saved settings ---------- */
const KEEP = ["printer", "nozzle", "mat", "filament", "mode", "support", "swap", "bottom", "highFlow", "maxFlow", "iface", "side"];
let prefs = store.get("prefs") ?? {}, prefSel = "";
function renderPrefs() {
  const none = el("option", t("prefNone")); none.value = ""; $("prefs").replaceChildren(none, ...Object.keys(prefs).sort().map(n => { const e = el("option", n); e.value = n; return e; }));
  $("prefs").value = prefSel in prefs ? prefSel : ""; $("prefDel").disabled = !$("prefs").value; if (!$("prefMsg").dataset.s) $("prefMsg").textContent = t("prefHint");
}
$("prefs").onchange = async e => { prefSel = e.target.value; const p = prefs[prefSel]; if (!p) return render(); nozzleTouched = !!p.nozzle; Object.assign(S, { iface: "", side: "auto" }, p); await setPrinter(S.printer, true); };
$("prefSave").onclick = () => { const n = $("prefName").value.trim() || prefSel; if (!n) return $("prefName").focus(); prefs[n] = Object.fromEntries(KEEP.map(k => [k, S[k]])); prefSel = n; $("prefName").value = ""; store.set("prefs", prefs); $("prefMsg").dataset.s = 1; $("prefMsg").textContent = t("prefSaved"); renderPrefs(); };
$("prefDel").onclick = () => { delete prefs[prefSel]; prefSel = ""; store.set("prefs", prefs); renderPrefs(); };

/* ---------- files ---------- */
async function add(list) {
  const fresh = [...list].filter(f => /\.3mf$/i.test(f.name)).map(f => ({ id: ++seq, name: f.name, file: f })); if (!fresh.length) return;
  cur = items.length; items.push(...fresh); render();
  for (const it of fresh) {
    await new Promise(r => setTimeout(r, 20));
    try { it.files = await readZip(await it.file.arrayBuffer()); const i = await analyze(it.files); if (!i.meshes.some(m => m.tris.length)) throw new Error("noModel"); it.info = i; if (!nozzleTouched && it === item()) S.nozzle = i.advice.nozzle; }
    catch (e) { it.error = e.message; }
    fixState(); render();
  }
}
$("file").onchange = e => { const f = [...e.target.files]; e.target.value = ""; add(f); };
for (const n of ["dragover", "dragleave", "drop"]) addEventListener(n, e => { e.preventDefault(); $("drop").classList.toggle("over", n === "dragover"); if (n === "drop") add(e.dataTransfer.files); });

const outName = (it, o) => `${it.name.replace(/\.3mf$/i, "")}_${D.name.replace("Bambu Lab ", "").replace(/ /g, "")}_${o.nozzle}_${matOf(o.filament)}.3mf`;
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
const short = () => D.name.replace("Bambu Lab ", "").replace(/ /g, "");
$("go").onclick = async () => {
  const o = optsFor(), list = ready(); busy = true; $("msg").textContent = ""; $("verifyOut").replaceChildren(); render(); let msg = "", path = null;
  try {
    const made = []; for (const it of list) made.push([outName(it, o), await make(it, o)]);
    if (!tauri || !S.verify || await verified(made)) {
      let [name, blob] = made[0];
      if (made.length > 1) { const zip = new Map(); for (const [f, b] of made) { let n = f, k = 2; while (zip.has(n)) n = f.replace(/\.3mf$/, ` (${k++}).3mf`); await put(zip, n, new Uint8Array(await b.arrayBuffer())); } blob = writeZip(zip); name = `3MF_${short()}_${o.nozzle}_${made.length}.zip`; }
      $("msg").textContent = ""; path = await save(name, blob); msg = t(path ? "done" : "declined");
    } else msg = t("notSaved");
  } catch (e) { msg = e?.code === "declined" ? t("declined") : e?.message === "noDl" ? t("noDl") : t("failed", { e: errText(e) }); }
  busy = false; render(); $("msg").textContent = msg;
  if (tauri && typeof path === "string" && path.endsWith(".3mf")) { const b = el("button", t("openStudio")); b.type = "button"; b.onclick = () => tauri.invoke("open_in_studio", { path }).catch(e => { $("msg").textContent = t(String(e)); }); $("msg").append(el("br"), b); }
};

/* ---------- desktop only: real slicing with the installed Bambu Studio ---------- */
if (tauri) $("desk").hidden = false;
const button = (k, on) => { const b = el("button", t(k)); b.type = "button"; b.onclick = on; return b; };
const table = (head, rows) => { const T = el("table"), h = el("tr"); h.append(...head.map(k => el("th", t(k)))); T.append(h, ...rows.map(r => { const e = el("tr"); e.append(...r.map(x => el("td", x))); return e; })); return T; };
/** Error of the slice command as text: a known key, or "slice:" and Bambu Studio's own words. */
const sliceError = e => { const s = String(e?.message ?? e); return s.startsWith("slice:") ? t("studioSays", { m: s.slice(6) }) : t(s); };
async function sliceIt(blob) {
  const z = await readZip(await tauri.invoke("slice", new Uint8Array(await blob.arrayBuffer()))), s = await text(z, "Metadata/slice_info.config"), sum = re => [...s.matchAll(re)].reduce((a, m) => a + +m[1], 0), sec = sum(/key="prediction" value="(\d+)"/g);
  return { time: `${Math.floor(sec / 3600)}${t("h")} ${String(Math.floor(sec % 3600 / 60)).padStart(2, "0")}${t("min")}`, weight: `${sum(/key="weight" value="([\d.]+)"/g).toFixed(0)} g` };
}
/** Slices the converted files before saving. True = go on and save. */
async function verified(made) {
  const out = $("verifyOut"), rows = []; let skip = false, failed = false, note = "";
  out.replaceChildren(button("verifySkip", () => { skip = true; tauri.invoke("cancel_slice"); }));
  for (const [k, [name, blob]] of made.entries()) {
    $("msg").textContent = t("verifying", { a: k + 1, b: made.length });
    try { const r = await sliceIt(blob); rows.push([name, r.time, r.weight, t("verifyOk")]); }
    catch (e) { const s = String(e?.message ?? e); if (skip) { rows.length = 0; note = t("verifySkipped"); break; } if (s === "noStudio" || s === "sliceTimeout") { note = t(s) + " " + t("verifySkipped"); break; } failed = true; rows.push([name, "—", "—", sliceError(e)]); }
  }
  out.replaceChildren(...(rows.length ? [table(["file", "checkTime", "checkWeight", "result"], rows)] : []), ...(note ? [el("p", note, "hint")] : []));
  if (!failed) return true;
  $("msg").textContent = t("verifyBad");
  return new Promise(res => { const acts = el("div", null, "acts"), end = v => { acts.remove(); res(v); }; acts.append(button("saveAnyway", () => end(true)), button("dontSave", () => end(false))); out.append(acts); });
}
$("check").onclick = async () => {
  const it = item(), out = $("checkOut"); busy = true; render(); out.replaceChildren(el("p", t("checking")));
  const res = await Promise.all(["0.4", "0.6"].map(async nz => {
    const o = optsFor(nz); if (!(o.filament in D.nozzles[nz].filaments)) return [nz, "—", "—"];
    try { const r = await sliceIt(await make(it, o)); return [nz, r.time, r.weight]; } catch (e) { return [nz, sliceError(e), "—"]; }
  }));
  busy = false; render(); out.replaceChildren(table(["nozzle", "checkTime", "checkWeight"], res));
};
if (tauri) {
  // Links open in the normal browser.
  addEventListener("click", e => { const a = e.target.closest("a[target=_blank]"); if (a) { e.preventDefault(); tauri.invoke("open_link", { url: a.href }).catch(() => {}); } });
  (async () => {
    const num = v => v.split(".").reduce((a, q) => a * 1000 + +q, 0), here = (await json("./version.json")).version, { version: v } = await fetch("https://kmanou.github.io/maketech-3mf-converter/version.json", { cache: "no-store" }).then(r => r.json());
    if (!/^\d+\.\d+\.\d+$/.test(v) || num(v) <= num(here) || store.get("skipVersion") === v) return;
    const show = () => { $("newsText").textContent = t("news", { v, h: here }); }; show(); $("lang").addEventListener("change", show); $("news").hidden = false;
    $("newsGo").onclick = () => tauri.invoke("open_link", { url: `https://github.com/kmanou/maketech-3mf-converter/releases/tag/v${v}` }); $("newsNo").onclick = () => { store.set("skipVersion", v); $("news").hidden = true; };
  })().catch(() => { /* offline */ });
}

/* ---------- explanations with a small drawing ---------- */
function drawing(kind) {
  const M = "var(--obj)", U = "var(--mut)", O = "var(--or)", R = (x, y, w, h, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`, X = (x, y, s) => `<text x="${x}" y="${y}">${s}</text>`;
  const legs = (y, h) => [104, 122, 140, 158].map(x => R(x, y, 6, h, U)).join(""), bed = R(10, 138, 190, 5, "var(--line)") + X(206, 145, t("dBed"));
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
for (const b of document.querySelectorAll(".q")) {
  b.onpointerenter = e => { if (e.pointerType === "mouse" && !pinned) showPop(b); }; b.onpointerleave = e => { if (e.pointerType === "mouse" && !pinned) hidePop(); };
  b.onfocus = () => { if (b.matches(":focus-visible")) showPop(b); }; b.onblur = hidePop; b.onclick = () => { if (pinned && popFor === b) hidePop(); else { showPop(b); pinned = true; } };
}
addEventListener("keydown", e => e.key === "Escape" && hidePop()); addEventListener("pointerdown", e => { if (pinned && !e.target.closest(".q,#pop")) hidePop(); });

/* ---------- theme, language, start ---------- */
function isDark() { return getComputedStyle(root).colorScheme.includes("dark"); }
const theme = store.get("theme"); if (theme === "dark" || theme === "light") root.dataset.mode = theme;
$("theme").onclick = () => { const m = isDark() ? "light" : "dark"; root.dataset.mode = m; store.set("theme", m); render(); };
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => D && render()); new MutationObserver(() => D && render()).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
for (const [k, v] of Object.entries(LANGS)) { const e = el("option", v); e.value = k; $("lang").append(e); }
setLang(store.get("lang") ?? (navigator.language?.startsWith("el") ? "el" : "en")); $("lang").value = getLang();
$("lang").onchange = e => { setLang(e.target.value); store.set("lang", getLang()); $("prefMsg").dataset.s = ""; $("msg").textContent = ""; render(); };
for (const s of [...INDEX].sort((a, b) => (NAME_ORDER.indexOf(a.slug) + 99) % 99 - (NAME_ORDER.indexOf(b.slug) + 99) % 99)) { const e = el("option", s.name); e.value = s.slug; $("printer").append(e); }
$("printer").onchange = e => setPrinter(e.target.value);
$("iface").onchange = e => update({ iface: e.target.value });
$("filament").onchange = e => update({ filament: e.target.value });
for (const k of ["swap", "bottom", "highFlow", "verify"]) $(k).onchange = e => update({ [k]: e.target.checked });
$("maxFlow").oninput = e => { const v = +e.target.value; update({ maxFlow: v >= 1 && v <= 60 ? v : 0 }); };
$("plate").onchange = $("showSup").onchange = renderPreview;
await setPrinter(S.printer, !!store.get("last"));
