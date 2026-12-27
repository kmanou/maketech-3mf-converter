// Colours of the model: keep, change or merge the author's filament slots before converting.
import { text, put } from "./convert.js";
const PAINT = /\s(paint_color|slic3rpe:mmu_segmentation)="([0-9A-Fa-f]+)"/g;
const SLOT_KEYS = "extruder|wall_filament|sparse_infill_filament|solid_infill_filament|support_filament|support_interface_filament";

/** Reads a paint string: leaves are [state], splits are { n, kids }. Null when it is not understood. */
function parse(code) {
  let i = code.length, bad = false; const next = () => { if (i <= 0) { bad = true; return 0; } return parseInt(code[--i], 16); };
  const walk = depth => { const c = next(), n = c & 3; if (bad || depth > 30) { bad = true; return [0]; } if (n) return { n: c, kids: Array.from({ length: n + 1 }, () => walk(depth + 1)) }; const s = c >> 2; if (s < 3) return [s]; const e = next(); if (e === 15) bad = true; return [e + 3]; };
  const t = walk(0); return bad || i ? null : t;
}
const hex = n => n.toString(16).toUpperCase();
/** Gives every painted area its new slot. Areas that become equal are joined; "" means nothing is painted. */
export function repaint(code, map) {
  const root = parse(code); if (!root) return code;
  const walk = t => { if (Array.isArray(t)) return [t[0] && (map[t[0]] ?? t[0])]; const kids = t.kids.map(walk); return kids.every(k => Array.isArray(k) && k[0] === kids[0][0]) ? kids[0] : { n: t.n, kids }; };
  const out = [], write = t => { if (!Array.isArray(t)) { out.push(hex(t.n)); t.kids.forEach(write); } else if (t[0] < 3) out.push(hex(t[0] << 2)); else out.push("C", hex(t[0] - 3)); };
  const r = walk(root); if (Array.isArray(r) && !r[0]) return ""; write(r); return out.reverse().join("");
}
/** Slots that painted triangles use. */
export function paintedSlots(xml) {
  const codes = new Set(), s = new Set(); for (const m of xml.matchAll(PAINT)) codes.add(m[2]);
  for (const c of codes) { const t = parse(c); if (!t) return null; const walk = q => Array.isArray(q) ? q[0] && s.add(q[0]) : q.kids.forEach(walk); walk(t); }
  return s;
}

/** choice: { hex: {slot: "#RRGGBB"}, merge: {slot: slot it joins} }. Returns new files and info; the originals stay as they are. */
export async function applyColors(files, info, choice) {
  const colour = choice?.hex ?? {}, merge = choice?.merge ?? {}, joined = info.used.filter(s => merge[s] && merge[s] !== s && info.used.includes(merge[s]));
  if (!joined.length && !Object.keys(colour).length) return { files, info };
  const cfg = { ...info.cfg }, cols = Array.from({ length: Math.max(info.nSrc, ...info.used) }, (_, i) => colour[i + 1] ?? cfg.filament_colour?.[i] ?? "#8E9089"); cfg.filament_colour = cols;
  if (!joined.length) return { files, info: { ...info, cfg } };
  const end = s => { for (let k = 0; k < 20 && joined.includes(s); k++) s = merge[s]; return s; }, keep = info.used.filter(s => end(s) === s), map = {};
  for (const s of info.used) map[s] = keep.indexOf(end(s)) + 1 || 1;
  const to = v => map[v] ?? 1, out = new Map(files);
  for (const k of ["filament_colour", "filament_type", "filament_settings_id"]) if (Array.isArray(cfg[k])) cfg[k] = keep.map(s => cfg[k][s - 1] ?? cfg[k][0]);
  for (const k of ["wall_filament", "sparse_infill_filament", "solid_infill_filament"]) if (+cfg[k] > 0) cfg[k] = String(to(+cfg[k]));
  const ms = info.ms?.replace(new RegExp(`(<metadata key="(?:${SLOT_KEYS})" value=")(\\d+)"`, "g"), (s, a, v) => +v ? `${a}${to(+v)}"` : s) ?? null;
  for (const n of files.keys()) {
    if (n.endsWith(".model")) {
      const x = await text(files, n); PAINT.lastIndex = 0; if (!PAINT.test(x)) continue;
      const seen = {}; await put(out, n, x.replace(PAINT, (_, k, c) => { const r = keep.length < 2 ? "" : seen[c] ??= repaint(c, map); return r ? ` ${k}="${r}"` : ""; }));
    } else if (/custom_gcode_per_layer\.xml$/.test(n)) {
      let x = await text(files, n); if (keep.length < 2) x = x.replace(/[ \t]*<layer\b[^>]*gcode="tool_change"[^>]*\/>\r?\n?/g, "");
      await put(out, n, x.replace(/extruder="(\d+)"/g, (s, v) => +v ? `extruder="${to(+v)}"` : s));
    } else if (/layer_config_ranges\.xml$/.test(n)) await put(out, n, (await text(files, n)).replace(/(opt_key="extruder">)(\d+)/g, (s, a, v) => +v ? a + to(+v) : s));
  }
  const used = keep.map((_, i) => i + 1), objs = info.objs.map(o => ({ ...o, slots: o.slots.map(to) }));
  return { files: out, info: { ...info, cfg, ms, objs, used, nSrc: keep.length, painted: info.painted && keep.length > 1, types: [...new Set(used.map(s => cfg.filament_type?.[s - 1]).filter(Boolean))] } };
}
