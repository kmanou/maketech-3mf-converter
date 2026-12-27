// Converts a Bambu Studio / Orca / plain .3mf into a project for a chosen Bambu Lab printer.
// Same code in the browser, in the desktop app and in node (tests).
// Messages are returned as [key, params] and translated in i18n.js.
import { paintedSlots } from "./colors.js";
import { supportAreas, standsOnModel } from "./supports.js";
const enc = new TextEncoder(), dec = new TextDecoder();
const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- ZIP ---------- */
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }

export async function readZip(buf) {
  const d = new DataView(buf); let p = buf.byteLength - 22;
  while (p >= 0 && d.getUint32(p, true) !== 0x06054b50) p--;
  if (p < 0) throw new Error("badZip");
  let o = d.getUint32(p + 16, true); const files = new Map();
  for (let i = d.getUint16(p + 10, true); i > 0; i--) {
    if (o === 0xffffffff || d.getUint32(o, true) !== 0x02014b50) throw new Error("brokenZip");
    const nl = d.getUint16(o + 28, true), xl = d.getUint16(o + 30, true), cl = d.getUint16(o + 32, true), lo = d.getUint32(o + 42, true);
    const name = dec.decode(new Uint8Array(buf, o + 46, nl)), csize = d.getUint32(o + 20, true);
    const start = lo + 30 + d.getUint16(lo + 26, true) + d.getUint16(lo + 28, true);
    files.set(name, { method: d.getUint16(o + 10, true), crc: d.getUint32(o + 16, true), usize: d.getUint32(o + 24, true), raw: new Uint8Array(buf, start, csize) });
    o += 46 + nl + xl + cl;
  }
  return files;
}
export async function text(files, name) {
  const e = files.get(name); if (!e) return null;
  return dec.decode(e.method === 0 ? e.raw : await pipe(e.raw, new DecompressionStream("deflate-raw")));
}
export async function bytesOf(files, name) { const e = files.get(name); return !e ? null : e.method === 0 ? e.raw : pipe(e.raw, new DecompressionStream("deflate-raw")); }
export async function put(files, name, str) {
  const b = typeof str === "string" ? enc.encode(str) : str;
  files.set(name, { method: 8, crc: crc32(b), usize: b.length, raw: await pipe(b, new CompressionStream("deflate-raw")) });
}
export function writeZip(files) {
  const parts = [], central = []; let off = 0;
  for (const [name, e] of files) {
    const n = enc.encode(name), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true);
    for (const [v, s] of [[h, 4], [c, 6]]) {
      v.setUint16(s, 20, true); v.setUint16(s + 2, 0x800, true); v.setUint16(s + 4, e.method, true); v.setUint16(s + 8, 0x21, true);
      v.setUint32(s + 10, e.crc, true); v.setUint32(s + 14, e.raw.length, true); v.setUint32(s + 18, e.usize, true); v.setUint16(s + 22, n.length, true);
    }
    c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), n, e.raw); central.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + e.raw.length;
  }
  const cs = central.reduce((a, b) => a + b.length, 0), z = new DataView(new ArrayBuffer(22));
  z.setUint32(0, 0x06054b50, true); z.setUint16(8, files.size, true); z.setUint16(10, files.size, true); z.setUint32(12, cs, true); z.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(z.buffer)]);
}

/* ---------- XML / geometry ---------- */
const attrs = s => { const o = {}; for (const m of s.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) o[m[1]] = m[2]; return o; };
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const mat = s => s ? s.trim().split(/\s+/).map(Number) : ID;
// row vectors: p' = p*a, then *b
function mul(a, b) {
  const r = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) r.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j] + (i === 3 ? b[9 + j] : 0));
  return r;
}
function parseModel(xml) {
  const objects = {};
  for (const m of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
    const a = attrs(m[1]), o = objects[a.id] = { comps: [], name: unesc(a.name ?? "") }, body = m[2];
    if (body.includes("<vertices")) {
      const v = [], t = [], paint = [];
      for (const q of body.matchAll(/<vertex\b([^>]*)>/g)) { const x = attrs(q[1]); v.push(+x.x, +x.y, +x.z); }
      for (const q of body.matchAll(/<triangle\b([^>]*)>/g)) { const x = attrs(q[1]); t.push(+x.v1, +x.v2, +x.v3); const s = x.paint_supports ?? x["slic3rpe:custom_supports"]; paint.push(s || 0); }
      o.v = v; o.t = t; o.paint = paint;
    }
    for (const q of body.matchAll(/<component\b([^>]*)>/g)) { const x = attrs(q[1]); o.comps.push({ id: x.objectid, path: x["p:path"], m: mat(x.transform) }); }
  }
  const items = [...xml.matchAll(/<item\b([^>]*)>/g)].map(m => { const a = attrs(m[1]); return { id: a.objectid, m: mat(a.transform), printable: a.printable !== "0" }; });
  return { objects, items };
}
async function loadMeshes(files) {
  const cache = {}, get = async p => cache[p] ??= parseModel(await text(files, p.replace(/^\//, "")) ?? "");
  const root = await get("3D/3dmodel.model"), out = [];
  const walk = async (model, id, m, tris, paint) => {
    const o = model.objects[id]; if (!o) return;
    if (o.v) {
      const w = new Float64Array(o.v.length);
      for (let i = 0; i < o.v.length; i += 3) for (let j = 0; j < 3; j++) w[i + j] = o.v[i] * m[j] + o.v[i + 1] * m[3 + j] + o.v[i + 2] * m[6 + j] + m[9 + j];
      const flip = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]) < 0;
      for (let i = 0; i < o.t.length; i += 3) for (const k of flip ? [0, 2, 1] : [0, 1, 2]) { const q = o.t[i + k] * 3; tris.push(w[q], w[q + 1], w[q + 2]); }
      for (const p of o.paint) paint.push(p);
    }
    for (const c of o.comps) await walk(c.path ? await get(c.path) : model, c.id, mul(c.m, m), tris, paint);
  };
  for (const it of root.items) { const tris = [], paint = []; await walk(root, it.id, it.m, tris, paint); out.push({ id: it.id, label: root.objects[it.id]?.name ?? "", m: it.m, printable: it.printable, tris: Float64Array.from(tris), paint }); }
  return out;
}
function rng(seed) { return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; }
function measure(tris) {
  const n = tris.length / 9, box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], cum = new Float64Array(n), nor = new Float64Array(n * 3); let vol = 0, area = 0;
  for (let i = 0; i < n; i++) {
    const a = tris.subarray(i * 9, i * 9 + 9);
    for (let k = 0; k < 9; k++) { const j = k % 3; if (a[k] < box[j]) box[j] = a[k]; if (a[k] > box[3 + j]) box[3 + j] = a[k]; }
    const ux = a[3] - a[0], uy = a[4] - a[1], uz = a[5] - a[2], vx = a[6] - a[0], vy = a[7] - a[1], vz = a[8] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, l = Math.hypot(cx, cy, cz);
    vol += (a[0] * cx + a[1] * cy + a[2] * cz) / 6; area += l / 2; cum[i] = area;
    if (l) { nor[i * 3] = cx / l; nor[i * 3 + 1] = cy / l; nor[i * 3 + 2] = cz / l; }
  }
  // Sample wall thickness (ray inwards) and gaps (ray outwards)
  const S = Math.max(60, Math.min(400, Math.floor(4e6 / Math.max(n, 1)))), r = rng(7), sg = Math.sign(vol) || 1; let thin = 0, gap = 0, hits = 0;
  const ray = (px, py, pz, dx, dy, dz, skip) => {
    let best = Infinity;
    for (let i = 0, k = 0; i < n; i++, k += 9) {
      if (i === skip) continue;
      const ax = tris[k], ay = tris[k + 1], az = tris[k + 2], e1x = tris[k + 3] - ax, e1y = tris[k + 4] - ay, e1z = tris[k + 5] - az, e2x = tris[k + 6] - ax, e2y = tris[k + 7] - ay, e2z = tris[k + 8] - az;
      const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x, det = e1x * hx + e1y * hy + e1z * hz;
      if (det > -1e-12 && det < 1e-12) continue;
      const f = 1 / det, sx = px - ax, sy = py - ay, sz = pz - az, u = f * (sx * hx + sy * hy + sz * hz); if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = f * (dx * qx + dy * qy + dz * qz); if (v < 0 || u + v > 1) continue;
      const t = f * (e2x * qx + e2y * qy + e2z * qz); if (t > 1e-3 && t < best) best = t;
    }
    return best;
  };
  for (let s = 0; s < S && n; s++) {
    const x = r() * area; let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi) >> 1; cum[m] < x ? lo = m + 1 : hi = m; }
    let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const k = lo * 9, P = [0, 1, 2].map(j => tris[k + j] + u * (tris[k + 3 + j] - tris[k + j]) + v * (tris[k + 6 + j] - tris[k + j])), N = [0, 1, 2].map(j => nor[lo * 3 + j] * sg);
    const t = ray(...P, -N[0], -N[1], -N[2], lo), g = ray(...P, ...N, lo);
    if (t < Infinity) { hits++; if (t < 1.2) thin++; } if (g < 0.8) gap++;
  }
  return { box, vol: Math.abs(vol) / 1000, thin: thin / (hits || 1), gap: gap / S, size: [0, 1, 2].map(j => box[3 + j] - box[j]) };
}

/* ---------- Analysis ---------- */
const META = /<metadata key="([^"]+)" value="([^"]*)"\s*\/>/g;
const unesc = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const escX = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FIT = /thread|screw|bolt|\bnut\b|gear|dovetail|clip|snap|hinge|insert|per side|tolerance|bearing/i;

export async function analyze(files) {
  if (!files.has("3D/3dmodel.model")) throw new Error("noModel");
  const raw = await text(files, "Metadata/project_settings.config"), ms = await text(files, "Metadata/model_settings.config");
  const cfg = raw ? JSON.parse(raw) : {};
  const objs = [...(ms ?? "").matchAll(/<object id="(\d+)">([\s\S]*?)<\/object>/g)].map(m => {
    const head = m[2].split("<part")[0], kv = {}; for (const q of head.matchAll(META)) kv[q[1]] = q[2];
    const parts = [...m[2].matchAll(/<part\b[\s\S]*?<\/part>/g)].flatMap(p => [...p[0].matchAll(META)].filter(q => q[1] === "extruder").map(q => +q[2]));
    return { id: m[1], name: unesc(kv.name ?? ""), kv, slots: [+(kv.extruder ?? 1) || 1, ...parts.filter(Boolean), ...["wall_filament", "sparse_infill_filament", "solid_infill_filament", "support_filament", "support_interface_filament"].map(k => +kv[k]).filter(v => v > 1)] };
  });
  let painted = false, paintedSup = false, paintSlots = new Set();
  const meshes = await loadMeshes(files);
  for (const n of files.keys()) if (n.endsWith(".model")) { const t = await text(files, n); if (/paint_color=|mmu_segmentation=/.test(t)) { painted = true; const q = paintedSlots(t); if (!q) paintSlots = null; else if (paintSlots) for (const v of q) paintSlots.add(v); } paintedSup ||= /paint_supports=|custom_supports=/.test(t); }
  const custom = await text(files, "Metadata/custom_gcode_per_layer.xml") ?? "";
  const nSrc = (cfg.filament_colour ?? cfg.filament_settings_id ?? [""]).length || 1;
  const slots = new Set(objs.flatMap(o => o.slots)); if (!slots.size) slots.add(1);
  for (const m of custom.matchAll(/extruder="(\d+)"/g)) if (+m[1]) slots.add(+m[1]);
  if (painted) for (let i = 1; i <= nSrc; i++) if (!paintSlots || paintSlots.has(i)) slots.add(i);
  const used = [...slots].filter(s => s <= nSrc).sort((a, b) => a - b); if (!used.length) used.push(1);
  for (const m of meshes) Object.assign(m, measure(m.tris), { name: objs.find(o => o.id === m.id)?.name || m.label });
  const sup = cfg.enable_support === "1" || objs.some(o => o.kv.enable_support === "1");
  const info = { cfg, ms, objs, meshes, used, painted, paintedSup, nSrc, sup, custom: !!custom, types: [...new Set(used.map(s => cfg.filament_type?.[s - 1]).filter(Boolean))] };
  info.advice = advise(info);
  const plates = [...(ms ?? "").matchAll(/<plate>[\s\S]*?<\/plate>/g)].map(m => [...m[0].matchAll(/key="object_id" value="(\d+)"[\s\S]*?key="instance_id" value="(\d+)"/g)].map(q => q[1] + ":" + q[2]));
  const seen = {}; info.groups = Array.from({ length: Math.max(1, plates.length) }, () => []);
  meshes.forEach((m, i) => { m.inst = seen[m.id] = (seen[m.id] ?? -1) + 1; const p = plates.findIndex(l => l.includes(m.id + ":" + m.inst)); if (m.tris.length && (p >= 0 || !plates.length)) info.groups[Math.max(p, 0)].push(i); });
  const pts = (cfg.printable_area ?? []).map(s => s.split(/[x,]/).map(Number)); info.bed = pts.length ? [Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))] : null;
  return info;
}

function advise({ meshes, objs, cfg }) {
  const vol = meshes.reduce((a, m) => a + m.vol, 0), big = Math.max(0, ...meshes.flatMap(m => m.size)), W = k => meshes.reduce((a, m) => a + m[k] * m.vol, 0) / (vol || 1);
  const thin = Math.max(W("thin"), 0), gap = W("gap"), fine = objs.filter(o => +o.kv.layer_height && +o.kv.layer_height < 0.16), fit = objs.filter(o => FIT.test(o.name)), no = [];
  if (fine.length) no.push(["fineParts", { n: fine.length, h: fine[0].kv.layer_height }]);
  if (+cfg.layer_height && +cfg.layer_height < 0.16) no.push(["fineFile", { h: cfg.layer_height }]);
  if (fit.length) no.push(["fitParts", { names: fit.map(o => o.name).slice(0, 2).join(", ") }]);
  if (thin > 0.04) no.push(["thinWalls", { p: Math.round(thin * 100) }]);
  if (gap > 0.04) no.push(["narrowGaps"]);
  if (vol < 150) no.push(["smallModel", { v: Math.round(vol) }]); else if (big < 100) no.push(["smallParts"]);
  return { nozzle: no.length ? "0.4" : "0.6", vol, thin, gap, why: no.length ? no : [["bigSimple", { v: Math.round(vol), s: Math.round(big) }]] };
}

/* ---------- Conversion ---------- */
const STRUCT = ["wall_loops", "sparse_infill_density", "sparse_infill_pattern", "brim_type", "brim_width", "seam_position", "spiral_mode", "print_sequence", "enable_support", "support_type", "support_style", "support_threshold_angle", "support_on_build_plate_only", "raft_layers", "fuzzy_skin", "ironing_type", "xy_hole_compensation", "xy_contour_compensation", "elefant_foot_compensation"];
const SUPIF = ["support_filament", "support_interface_filament", "support_interface_top_layers", "support_interface_bottom_layers", "support_top_z_distance", "support_bottom_z_distance", "support_interface_spacing", "support_bottom_interface_spacing", "support_interface_pattern", "independent_support_layer_height", "support_interface_not_for_body"];
const SUPKIND = ["enable_support", "support_type", "support_style"];
const isWidth = k => k.endsWith("line_width"), isSpeed = k => /_speed$|acceleration|jerk/.test(k), eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const OUTER = { smart: "120", best: "60", strong: "60" };
const procOf = (D, nz, mode) => D.nozzles[nz].processes[mode === "smart" ? "fast" : mode];
export const profileName = (D, nz, mode) => procOf(D, nz, mode).name;
export const matOf = f => /^(?:Bambu|Generic) (PLA|PETG|ABS|ASA|TPU)\b/.exec(f)?.[1];
/** Filaments the printer's own profiles allow, grouped by material. */
export function filamentsOf(D, nz) { const o = {}; for (const f of Object.keys(D.nozzles[nz].filaments)) { const m = matOf(f); if (m) (o[m] ??= []).push(f); } return o; }
const own = f => f.startsWith("Generic");
/** Materials that release from filament f, best first. Empty when there is no good one. */
export function contactsFor(D, nz, f) {
  const m = matOf(f), all = Object.keys(D.nozzles[nz].filaments), only = (...l) => l.filter(x => all.includes(x));
  const brand = l => own(f) ? [...l.filter(own), ...l.filter(x => !own(x))] : l;
  if (m === "PLA") return [...brand(only("Bambu PETG HF", "Bambu PETG Basic", "Generic PETG")), ...only("Bambu Support For PLA", "Bambu Support For PLA/PETG")];
  if (m === "PETG") return [...brand(only("Bambu PLA Basic", "Bambu PLA Pure", "Bambu PLA Lite", "Bambu PLA Matte", "Generic PLA")), ...only("Bambu Support For PLA/PETG")];
  return m === "ABS" || m === "ASA" ? only("Bambu Support for ABS") : [];
}
/** Contact material to use: the wanted one if it suits f, otherwise the best one, or null. */
export function interfaceFor(D, nz, f, want) { const l = contactsFor(D, nz, f); return l.includes(want) ? want : l[0] ?? null; }
/* Nozzle types, in Bambu Studio's own numbering */
const TYPES = ["Standard", "High Flow", "Hybrid", "TPU High Flow", "TPU285", "E3D High Flow"], bare = v => v.replace(/^(Direct Drive|Bowden) /, "");
export const sizesOf = D => Object.keys(D.nozzles).sort();
/** Nozzle positions of a printer: [{ ext: extruder number, types: possible types, std: usual type }]. More than two = it changes nozzles by itself. */
export function headsOf(D, nz) {
  const T = { ...D.template, ...D.nozzles[nz].template }, usual = T.default_nozzle_volume_type, out = [];
  T.extruder_variant_list.forEach((l, e) => { const n = +(T.extruder_max_nozzle_count?.[e] ?? 1) || 1, types = l.split(",").map(bare); for (let i = 0; i < n; i++) out.push({ ext: e + 1, types }); });
  out.forEach((h, i) => { const u = usual.length === out.length ? usual[i] : usual[h.ext - 1]; h.std = h.types.includes(u) ? u : h.types[0]; });
  return out;
}
/** Chosen types made valid for this printer and size. "" = empty position, only where there are several. */
export function typesFor(D, nz, want, highFlow) {
  const H = headsOf(D, nz); return H.map((h, i) => want?.length === H.length && (h.types.includes(want[i]) || want[i] === "" && H.length > 2) ? want[i] : highFlow && h.types.includes("High Flow") ? "High Flow" : h.std);
}
/** Types fitted on one extruder. */
const fitted = (D, nz, types, ext) => headsOf(D, nz).map((h, i) => h.ext === ext ? types[i] : "").filter(Boolean);
const knows = (D, nz, f, t) => filSet(D, nz, f).filament_extruder_variant.some(v => bare(v) === t);
/** The fitted type a filament would use on an extruder, or null when none suits it. */
export function typeFor(D, nz, types, f, ext) { const l = fitted(D, nz, types, ext).filter(t => knows(D, nz, f, t)); return matOf(f) === "TPU" ? l.find(t => t.startsWith("TPU")) ?? l[0] ?? null : l[0] ?? null; }
/** Which nozzle prints what: 1 = left, 2 = right. fixed: chosen by the user and possible with these filaments. */
export function sidesFor(D, nz, f, iface, want, types = typesFor(D, nz)) {
  if (D.extruders < 2) return { main: 1, other: 1, fixed: false, refused: false };
  const can = (x, e) => !x || !!typeFor(D, nz, types, x, e) && (+(filSet(D, nz, x).filament_printable?.[0] ?? 3) >> (e - 1) & 1) === 1, w = { left: 1, right: 2 }[want];
  const ok = !!w && can(f, w) && can(iface, 3 - w), best = can(f, D.master) || !can(f, 3 - D.master) ? D.master : 3 - D.master, main = ok ? w : best;
  return { main, other: 3 - main, fixed: ok, refused: !!w && !ok };
}
const filSet = (D, nz, name) => ({ ...D.filamentBase, ...D.nozzles[nz].filaments[name] });
/** Speed (mm/s) at which the filament reaches its flow limit. */
export function flowInfo(D, o) {
  const N = D.nozzles[o.nozzle], c = { ...D.template, ...N.template, ...procOf(D, o.nozzle, o.mode).set }, types = typesFor(D, o.nozzle, o.types, o.highFlow), main = sidesFor(D, o.nozzle, o.filament, null, o.side, types).main;
  const at = (v, i) => +(Array.isArray(v) ? v[i] ?? v[0] : v), type = typeFor(D, o.nozzle, types, o.filament, main) ?? "Standard", F = filSet(D, o.nozzle, o.filament), pre = c.extruder_type[main - 1] + " " + type;
  const flow = +o.maxFlow || at(F.filament_max_volumetric_speed, Math.max(0, F.filament_extruder_variant.indexOf(pre))), h = c.print_extruder_variant.findIndex((v, i) => v === pre && +c.print_extruder_id[i] === main);
  return { flow, cap: Math.round(flow / (+c.inner_wall_line_width * +c.layer_height)), want: at(c.inner_wall_speed, Math.max(0, h)), layer: +c.layer_height };
}

/* What each reported problem changes in a new file */
export const PROBLEMS = ["loose", "stuck", "rough", "strings", "corners"];
const HOT = { PLA: 65, PETG: 80, ABS: 110, ASA: 110, TPU: 45 };
/** Changes config c for one problem. Returns [[label, value]] and the filament keys it touched. */
function repair(c, problem, { mtl, swap, supOn, nModel, F }) {
  const done = [], fil = [], cap = (k, v) => { c[k] = [c[k]].flat().map(x => String(Math.min(+x, v))); }, brim = () => { Object.assign(c, { brim_type: "outer_only", brim_width: "8" }); done.push(["fxBrim", "8 mm"]); };
  const temps = (keys, f) => { for (const k of keys) if (Array.isArray(c[k])) { const n = c[k].length / (c[k].length % F ? 1 : F); c[k] = c[k].map((v, i) => i < nModel * (n === c[k].length ? 1 : F) && +v > 0 ? String(f(+v, i)) : v); fil.push(k); } };
  if (problem === "loose") { cap("initial_layer_speed", 20); cap("initial_layer_infill_speed", 30); done.push(["fxFirst", "20 / 30 mm/s"]); brim(); }
  if (problem === "corners") { brim(); temps(Object.keys(c).filter(k => /_plate_temp(_initial_layer)?$/.test(k)), v => Math.max(v, Math.min(v + 5, HOT[mtl]))); done.push(["fxBed", "+5 °C"]); }
  if (problem === "strings") { const low = c.nozzle_temperature_range_low ?? []; temps(["nozzle_temperature"], v => Math.max(v - 5, +low[0] || 0)); done.push(["fxTemp", "−5 °C"]); }
  if ((problem === "stuck" || problem === "rough") && supOn) {
    if (problem === "stuck") { const g = swap ? 0.1 : Math.min(0.35, Math.round((+c.support_top_z_distance + 0.05) * 100) / 100); c.support_top_z_distance = String(g); done.push(["fxGap", `${g} mm`]); }
    if (swap) { c.support_interface_top_layers = "3"; done.push(["fxLayers", "3"]); }
    if (problem === "rough") { cap("support_interface_speed", 40); done.push(["fxIface", "40 mm/s"]); }
  }
  return { done, fil };
}

// o: {nozzle, types, filament, mode, support:"author|tree|normal|off", swap, bottom, maxFlow, problem}
export async function convert(files, info, D, o) {
  const N = D.nozzles[o.nozzle], E = D.extruders, [W, H] = D.bed, types = typesFor(D, o.nozzle, o.types, o.highFlow);
  const src = info.cfg, warn = [], kept = [], c = { ...clone(D.template), ...clone(N.template) }, sameModel = src.printer_model === D.name, same = sameModel && src.nozzle_diameter?.[0] === o.nozzle;
  const nzChanged = !!src.nozzle_diameter && src.nozzle_diameter[0] !== o.nozzle;
  const mtl = matOf(o.filament);
  // 1. machine + process profile
  const printer = `${D.name} ${o.nozzle} nozzle`, proc = procOf(D, o.nozzle, o.mode), rep = (n, v) => Array(n).fill(v);
  Object.assign(c, clone(proc.set), { printer_settings_id: printer, print_compatible_printers: [printer], print_settings_id: proc.name });
  const V = c.print_extruder_variant.length, on = rep(E, 0).map((_, e) => fitted(D, o.nozzle, types, e + 1)), kindOf = l => new Set(l).size > 1 ? "Hybrid" : l[0] ?? "Standard";
  c.nozzle_volume_type = on.map(kindOf); c.extruder_nozzle_volume_type = types.map(t => t || "Standard");
  for (const k of ["extruder_nozzle_stats", "extruder_nozzle_stats_new"]) if (c[k]?.length) c[k] = on.map(l => [...new Set(l)].map(t => `${t}#${l.filter(x => x === t).length}`).join("|") || "Standard#0");
  const preset = clone(c), variant = new Set(D.variantKeys), valid = new Set(D.processKeys);
  const fit = (k, v) => variant.has(k) ? (Array.isArray(v) && v.length === V ? v : Array(V).fill(String(Array.isArray(v) ? v[0] : v))) : Array.isArray(v) && !Array.isArray(c[k]) ? v[0] : v;
  // 2. what the author changed
  const diffs = (src.different_settings_to_system?.[0] ?? "").split(";").filter(Boolean);
  for (const k of new Set([...diffs, ...STRUCT])) {
    if (!valid.has(k) && !STRUCT.includes(k) || src[k] == null || !(k in c) || k === "layer_height" || SUPIF.includes(k) || isWidth(k) || isSpeed(k) && !same) continue;
    const v = fit(k, src[k]); if (!eq(v, c[k])) { c[k] = v; kept.push(k); }
  }
  // Same wall thickness with another line width.
  const lw = (+src.nozzle_diameter?.[0] + 0.02) / (+o.nozzle + 0.02), loops = n => lw < 1 && +n > 2 ? String(Math.max(2, Math.ceil(n * lw))) : lw > 1 && +n > 0 ? String(Math.min(12, Math.round(n * lw))) : String(n);
  const [hLo, hHi] = { 0.2: [0.06, 0.14], 0.4: [0.08, 0.28], 0.6: [0.18, 0.42], 0.8: [0.24, 0.56] }[o.nozzle], heightIn = v => +v < hLo ? String(hLo) : +v > hHi ? String(hHi) : v;
  c.wall_loops = loops(c.wall_loops);
  // 3. outer wall speed
  const outer = OUTER[o.mode]; if (outer) c.outer_wall_speed = c.outer_wall_speed.map(v => String(Math.min(+v, +outer)));
  // First layer: slower than the profile so it sticks. PETG always, the rest unless speed was asked for.
  if (mtl === "PETG" || o.mode !== "fast") for (const [k, max] of [["initial_layer_speed", 30], ["initial_layer_infill_speed", 50]]) c[k] = [c[k]].flat().map(v => String(Math.min(+v, max)));
  // 4. support
  const supKind = o.support === "author" && !info.cfg.printer_model && !info.objs.length ? "tree" : o.support;
  if (supKind === "tree") Object.assign(c, { enable_support: "1", support_type: "tree(auto)", support_style: "default" });
  if (supKind === "normal") Object.assign(c, { enable_support: "1", support_type: "normal(auto)", support_style: "default" });
  if (supKind === "off") c.enable_support = "0";
  const supOn = supKind === "author" ? info.sup : supKind !== "off", iface = interfaceFor(D, o.nozzle, o.filament, o.iface), swap = supOn && o.swap && !!iface;
  // 5. filaments
  const nModel = Math.max(...info.used), names = Array(nModel).fill(o.filament); if (swap) names.push(iface);
  const n = names.length, sets = names.map(f => filSet(D, o.nozzle, f));
  for (const k of D.perFilament) c[k] = sets.flatMap(s => s[k]);
  const kinds = sets.map(s => s.filament_extruder_variant.length), F = kinds[0];
  const side = sidesFor(D, o.nozzle, o.filament, swap ? iface : null, o.side, types), main = String(side.main), other = String(side.other), mapMode = side.fixed ? "Manual" : "Auto For Flush";
  if (side.refused) warn.push(["sideNo", { f: o.filament }]);
  for (const [f, e] of [[o.filament, side.main], ...(swap ? [[iface, side.other]] : [])]) if (!typeFor(D, o.nozzle, types, f, e)) warn.push(["typeNo", { f, t: [...new Set(on[e - 1])].join(", ") || "–" }]);
  const vmap = names.map((f, i) => { const e = swap && i === n - 1 ? side.other : side.main; return String(Math.max(0, TYPES.indexOf(typeFor(D, o.nozzle, types, f, e) ?? on[e - 1][0]))); });
  const col = Array.from({ length: n }, (_, i) => swap && i === n - 1 ? (/^#(F|E|D)/i.test(src.filament_colour?.[0] ?? "") ? "#F08C46" : "#FFFFFF") : src.filament_colour?.[i] || "#8E9089");
  Object.assign(c, { filament_colour: col, filament_multi_colour: [...col], filament_colour_type: Array(n).fill("0"), default_filament_colour: Array(n).fill(""), filament_diameter_map: Array(n).fill(o.nozzle), filament_nozzle_map: Array(n).fill("0"),
    filament_map: names.map((_, i) => swap && i === n - 1 ? other : main), filament_volume_map: vmap, filament_self_index: names.flatMap((_, i) => Array(kinds[i]).fill(String(i + 1))),
    flush_volumes_vector: Array(2 * n).fill("140"), flush_volumes_matrix: Array.from({ length: E * n * n }, (_, i) => { const a = Math.floor(i / n) % n, b = i % n; return a === b ? "0" : names[a] === names[b] ? "450" : "650"; }) });
  if (+o.maxFlow > 0) for (let i = 0; i < nModel; i++) for (let j = 0; j < F; j++) c.filament_max_volumetric_speed[i * F + j] = String(+o.maxFlow);
  if (swap) Object.assign(c, { support_filament: "0", support_interface_filament: String(n), support_interface_top_layers: "2", support_interface_bottom_layers: o.bottom ? "2" : "0", support_top_z_distance: "0", support_bottom_z_distance: o.bottom ? "0" : c.support_bottom_z_distance,
    support_interface_spacing: "0", support_bottom_interface_spacing: o.bottom ? "0" : c.support_bottom_interface_spacing, support_interface_pattern: "rectilinear_interlaced", independent_support_layer_height: "0", support_interface_not_for_body: "1", enable_prime_tower: "1" });
  const fixed = o.problem ? repair(c, o.problem, { mtl, swap, supOn, nModel, F }) : { done: [], fil: [] };
  // Tree supports never get contact layers at their base. Parts whose support stands on the model use normal supports instead.
  const toNormal = new Map(), gapBack = String(preset.support_bottom_z_distance);
  if (swap && o.bottom) for (const m of info.meshes) {
    const kv = supKind === "author" ? info.objs.find(x => x.id === m.id)?.kv ?? {} : {}, get = k => kv[k] ?? c[k], type = get("support_type") ?? ""; if (get("enable_support") !== "1" || !type.startsWith("tree") || toNormal.has(m.id)) continue;
    const area = m.tris.length && get("support_on_build_plate_only") !== "1" ? standsOnModel(m, supportAreas(m, /manual/.test(type) ? "paint" : "hang", +get("support_threshold_angle") || 30)) : 0;
    toNormal.set(m.id, area > 25 ? type.replace("tree", "normal") : "");
  }
  const switched = [...toNormal].filter(q => q[1]).map(([id]) => info.objs.find(x => x.id === id)?.name || info.meshes.find(m => m.id === id)?.name || `#${id}`); if (switched.length) warn.push(["treeBase", { names: switched.slice(0, 3).join(", ") + (switched.length > 3 ? ` +${switched.length - 3}` : "") }]);
  // 6. build plate
  const mt = matOf(o.filament), bed = src.curr_bed_type, coldBad = mt !== "PLA" || swap;
  c.curr_bed_type = bed && !(coldBad && /cool|supertack/i.test(bed)) ? bed : "Textured PEI Plate";
  if (bed && bed !== c.curr_bed_type) warn.push(["coldPlate", { bed, mat: swap && mt === "PLA" ? iface : mt }]);
  // 7. positions: from the bed in the file to the target bed
  const [bw, bh] = info.bed ?? [W, H];
  let ms = info.ms, model = await text(files, "3D/3dmodel.model");
  const srcP = info.groups.length, srcCols = Math.ceil(Math.sqrt(srcP)), groups = info.groups.map(g => [...g]), from = groups.map((_, i) => i);
  // The prime tower needs one layer height per plate, so other heights move to their own plate.
  const heightOf = i => { const v = info.objs.find(x => x.id === info.meshes[i].id)?.kv.layer_height; return +(v ? heightIn(v) : c.layer_height); }, moved = [];
  if (swap || info.used.length > 1) for (let p = 0; p < srcP; p++) {
    const by = new Map(); for (const i of groups[p]) by.set(heightOf(i), [...by.get(heightOf(i)) ?? [], i]);
    if (by.size < 2) continue;
    const [main, ...rest] = [...by].sort((a, b) => b[1].reduce((t, i) => t + info.meshes[i].vol, 0) - a[1].reduce((t, i) => t + info.meshes[i].vol, 0));
    groups[p] = main[1];
    for (const [h, g] of rest) { groups.push(g); from.push(p); moved.push(g); warn.push(["ownPlate", { h, names: g.map(i => info.meshes[i].name || info.meshes[i].id).join(", "), p: groups.length }]); }
  }
  const P = groups.length, cols = Math.ceil(Math.sqrt(P));
  const [L, R] = E > 1 && swap ? [D.reach[0] + 2, D.reach[1] - 2] : side.fixed ? (a => [Math.min(...a) + 2, Math.max(...a) - 2])(D.template.extruder_printable_area[side.main - 1].split(",").map(q => +q.split("x")[0])) : [2, W - 2], shift = {}, tx = [], ty = [];
  groups.forEach((g, p) => {
    const ox = from[p] % srcCols * bw * 1.2, oy = -Math.floor(from[p] / srcCols) * bh * 1.2, nx = p % cols * W * 1.2, ny = -Math.floor(p / cols) * H * 1.2;
    if (!g.length) { tx.push("15"); ty.push(String(H - 60)); return; }
    const b = g.reduce((a, i) => { const q = info.meshes[i].box; return [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[3]), Math.max(a[3], q[4])]; }, [1e9, 1e9, -1e9, -1e9]);
    let dx = sameModel ? 0 : (W - bw) / 2, dy = sameModel ? 0 : (H - bh) / 2;
    if (!src.printer_model) { dx = W / 2 - (b[0] + b[2]) / 2 + ox; dy = H / 2 - (b[1] + b[3]) / 2 + oy; }
    const x0 = b[0] - ox + dx, x1 = b[2] - ox + dx, y0 = b[1] - oy + dy, y1 = b[3] - oy + dy;
    if (x1 - x0 > R - L || y1 - y0 > H - 4) warn.push(["noFit", { p: p + 1, w: Math.round(x1 - x0), d: Math.round(y1 - y0), bw: Math.round(R - L), bd: H - 4 }]);
    else {
      // On two-nozzle printers leave room for brim and supports next to the strip one nozzle cannot reach.
      const e = E > 1 && (swap || side.fixed) ? Math.max(0, Math.min(12, (R - L - (x1 - x0)) / 2)) : 0;
      dx += x0 < L + e ? L + e - x0 : x1 > R - e ? R - e - x1 : 0; dy += y0 < 2 ? 2 - y0 : y1 > H - 2 ? H - 2 - y1 : 0; }
    const tall = Math.max(...g.map(i => info.meshes[i].box[5])); if (tall > D.height) warn.push(["tooTall", { p: p + 1, h: Math.round(tall), max: D.height }]);
    const at = Object.fromEntries(g.map(i => [i, [dx, dy]])), boxOf = i => { const q = info.meshes[i].box, [a, b] = at[i]; return [q[0] - ox + a, q[1] - oy + b, q[3] - ox + a, q[4] - oy + b]; };
    // Automatic supports grow sideways: spread the parts when they are too close for that.
    if (supKind === "tree" || supKind === "normal") {
      const S = 18, bs = g.map(boxOf), near = bs.some((a, i) => bs.some((b, j) => j > i && Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]) < S));
      if (near) {
        const rows = [], size = i => info.meshes[i].size;
        for (const i of [...g].sort((a, b) => size(b)[1] - size(a)[1])) { let row = rows.find(q => q.w + S + size(i)[0] <= R - L); if (!row) rows.push(row = { w: -S, h: size(i)[1], items: [] }); row.w += S + size(i)[0]; row.items.push(i); }
        const tot = rows.reduce((a, q) => a + q.h, 0) + S * (rows.length - 1), room = c.enable_prime_tower === "1" && swap ? 60 : 0;
        if (tot + room <= H - 4 && rows.every(q => q.w <= R - L)) {
          let y = (H - room - tot) / 2;
          for (const q of rows) { let x = (L + R - q.w) / 2; for (const i of q.items) { const b = info.meshes[i].box; at[i] = [x - b[0] + ox, y - b[1] + oy]; x += size(i)[0] + S; } y += q.h + S; }
          warn.push(["spread", { p: p + 1 }]);
        } else warn.push(["tooClose", { p: p + 1 }]);
      }
    }
    for (const i of g) shift[i] = [nx - ox + at[i][0], ny - oy + at[i][1]];
    // free spot for the prime tower
    const boxes = g.map(boxOf), M = 9, ex = D.exclude.length ? [Math.max(...D.exclude.map(q => q[0])), Math.max(...D.exclude.map(q => q[1]))] : null; let best = null;
    if (ex && boxes.some(q => q[0] < ex[0] && q[1] < ex[1])) warn.push(["excluded", { p: p + 1 }]);
    // Prefer the full tower size with room for its brim inside the area both nozzles reach; settle for less on a crowded plate.
    for (const [T, edge] of [[Math.max(45, +[c.prime_tower_width].flat()[0] || 0), 10], [45, 6], [45, 2]]) if (!best) for (let x = Math.ceil(L - 2 + edge); x <= R + 2 - edge - T; x += 4) for (let y = edge + 2; y <= H - 18 - T; y += 4) { const d = Math.min(...boxes.map(q => Math.max(q[0] - x - T, x - q[2], q[1] - y - T, y - q[3]))); if (ex && x < ex[0] + M && y < ex[1] + M) continue; if (d >= M && (!best || d < best.d)) best = { x, y, d }; }
    if (!best && c.enable_prime_tower === "1" && (swap || info.used.length > 1)) warn.push(["noTower", { p: p + 1 }]);
    tx.push(String(best?.x ?? 15)); ty.push(String(best?.y ?? H - 60));
  });
  c.wipe_tower_x = tx; c.wipe_tower_y = ty;
  let it = -1;
  model = model.replace(/<item\b[^>]*>/g, s => { const d = shift[++it] ?? [0, 0]; if (!info.turned && !d[0] && !d[1]) return s; const m = [...info.meshes[it].m]; m[9] += d[0]; m[10] += d[1]; const t = `transform="${m.join(" ")}"`; return /transform="/.test(s) ? s.replace(/transform="[^"]*"/, t) : s.replace(/\s*\/?>$/, ` ${t}/>`); });
  const app = `<metadata name="Application">BambuStudio-${D.template.version}</metadata>`;
  model = /<metadata name="Application">/.test(model) ? model.replace(/<metadata name="Application">[^<]*<\/metadata>/, app) : model.replace(/(<model\b[^>]*>)/, `$1\n ${app}\n <metadata name="BambuStudio:3mfVersion">1</metadata>`);
  if (!/xmlns:BambuStudio=/.test(model)) model = model.replace(/<model\b/, '<model xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"');
  // 8. per-object settings
  const heights = new Set();
  if (!ms) ms = `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${[...new Set(info.meshes.map(m => m.id))].map(id => `  <object id="${id}">\n    <metadata key="name" value="${escX(info.meshes.find(m => m.id === id).label || `object_${id}`)}"/>\n    <metadata key="extruder" value="1"/>\n  </object>`).join("\n")}\n  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="locked" value="false"/>\n${(() => { const k = {}; return info.meshes.map(m => `    <model_instance>\n      <metadata key="object_id" value="${m.id}"/>\n      <metadata key="instance_id" value="${k[m.id] = (k[m.id] ?? -1) + 1}"/>\n    </model_instance>`).join("\n"); })()}\n  </plate>\n</config>\n`;
  ms = ms.replace(/<object id="(\d+)"[\s\S]*?<\/object>/g, (ob, id) => {
    let h = c.layer_height;
    ob = ob.replace(/[ \t]*<metadata key="([^"]+)" value="([^"]*)"\s*\/>\r?\n?/g, (s, k, v) => {
      if (swap && SUPIF.includes(k) || supKind !== "author" && SUPKIND.includes(k) || nzChanged && isWidth(k) || !same && isSpeed(k)) return "";
      const set = x => s.replace(/value="[^"]*"/, `value="${x}"`);
      if (k === "layer_height") { h = heightIn(v); return set(h); }
      if (toNormal.get(id) && (k === "support_type" || k === "support_style") || o.problem && fixed.done.some(q => q[0] === "fxBrim") && k.startsWith("brim_")) return "";
      if (k === "wall_loops") return set(loops(v));
      if (variant.has(k) && v.split(",").length !== V) return set(Array(V).fill(v.split(",")[0]).join(","));
      return s;
    });
    const add = toNormal.get(id) ? [["support_type", toNormal.get(id)], ["support_style", "default"]] : toNormal.has(id) ? [["support_bottom_z_distance", gapBack]] : [];
    if (add.length) ob = ob.replace(/^<object id="\d+"[^>]*>/, s => s + add.map(([k, v]) => `\n    <metadata key="${k}" value="${v}"/>`).join(""));
    heights.add(+h); return ob;
  });
  moved.forEach((g, q) => {
    let block = "";
    for (const i of g) ms = ms.replace(new RegExp(`[ \\t]*<model_instance>\\s*<metadata key="object_id" value="${info.meshes[i].id}"/>\\s*<metadata key="instance_id" value="${info.meshes[i].inst}"/>[\\s\\S]*?</model_instance>\\r?\\n?`), x => { block += x; return ""; });
    const at = ms.lastIndexOf("</plate>") + 8;
    ms = ms.slice(0, at) + `\n  <plate>\n    <metadata key="plater_id" value="${srcP + q + 1}"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n    <metadata key="filament_map_mode" value=""/>\n    <metadata key="filament_maps" value=""/>\n    <metadata key="filament_volume_maps" value=""/>\n${block}  </plate>` + ms.slice(at);
  });
  const maps = c.filament_map.join(" "), vm = c.filament_volume_map.join(" ");
  const need = [["filament_map_mode", mapMode], ["filament_maps", maps], ["filament_volume_maps", vm]];
  ms = ms.replace(/<plate>[\s\S]*?<\/plate>/g, pl => need.reduce((q, [k, v]) => q.includes(`key="${k}"`) ? q : q.replace("<plate>", `<plate>\n    <metadata key="${k}" value="${v}"/>`), pl).replace(/(key="filament_maps" value=")[^"]*/, "$1" + maps).replace(/(key="filament_volume_maps" value=")[^"]*/, "$1" + vm).replace(/(key="filament_map_mode" value=")[^"]*/, "$1" + mapMode).replace(/[ \t]*<metadata key="gcode_file"[^>]*>\r?\n?/g, ""));
  c.filament_map_mode = mapMode;
  // 9. differences from the official profile, so Bambu Studio can show them
  const changed = D.processKeys.concat("support_bottom_interface_spacing", "independent_support_layer_height", "support_interface_not_for_body").filter((k, i, a) => a.indexOf(k) === i && !D.perFilament.includes(k) && !eq(c[k], preset[k])).sort();
  c.different_settings_to_system = [changed.join(";"), ...names.map((_, i) => i < nModel ? [...(+o.maxFlow > 0 ? ["filament_max_volumetric_speed"] : []), ...fixed.fil].sort().join(";") : ""), ""];
  if (c.inherits_group) c.inherits_group = Array(n + 2).fill("");
  if (info.types.length > 1) warn.push(["mixedMats", { mats: info.types.join(", "), mat: mt }]);
  if (info.used.length > 1 && swap) warn.push(["multicolor"]);
  if (+src.layer_height && +src.layer_height < +c.layer_height && o.mode !== "best") warn.push(["layer", { a: src.layer_height, b: c.layer_height }]);
  // 10. write
  const out = new Map(files);
  for (const k of [...out.keys()]) if (/^Metadata\/(plate_\d+\.(gcode|gcode\.md5|json)|filament_sequence\.json|slice_info\.config|(filament|process|machine)_settings_\d+\.config)$/.test(k)) out.delete(k);
  await put(out, "3D/3dmodel.model", model); await put(out, "Metadata/model_settings.config", ms); await put(out, "Metadata/project_settings.config", JSON.stringify(c, null, 4));
  return { blob: writeZip(out), cfg: c, warn, kept, changed, names, swap, supOn, plates: P, heights: [...heights], fixed: fixed.done };
}
