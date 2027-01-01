// Approximate support shapes for the preview: which surfaces need support, and columns or
// trees from there down to the build plate or to the model below. Bambu Studio decides the real shape.

/** Splits a painted triangle (Bambu Studio / PrusaSlicer paint string) into [state, corners...] leaves. */
export function paintLeaves(code, tri) {
  const out = []; let i = code.length; const next = () => i > 0 ? parseInt(code[--i], 16) || 0 : 0, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const walk = (t, depth) => {
    const c = next(), n = c & 3; let s = c >> 2;
    if (!n || depth > 12) { if (s === 3) s = next() + 3; out.push([s, t]); return; }
    const a = t[s % 3], b = t[(s + 1) % 3], d = t[(s + 2) % 3], ab = mid(a, b), bd = mid(b, d), da = mid(d, a);
    const kids = n === 1 ? [[a, b, bd], [bd, d, a]] : n === 2 ? [[a, ab, da], [ab, b, da], [b, d, da]] : [[a, ab, da], [ab, b, bd], [bd, d, da], [ab, bd, da]];
    for (let k = kids.length - 1; k >= 0; k--) walk(kids[k], depth + 1);
  };
  walk(tri, 0); return out;
}

/** Triangles for display and which of them need support. mode: "paint" | "hang" | "none" */
export function supportAreas(mesh, mode, threshold = 30) {
  const T = mesh.tris, tris = [], flags = [], lim = -Math.cos(threshold * Math.PI / 180), z0 = mesh.box[2] + 0.3;
  for (let i = 0, k = 0; k < T.length; i++, k += 9) {
    const a = [T[k], T[k + 1], T[k + 2]], b = [T[k + 3], T[k + 4], T[k + 5]], c = [T[k + 6], T[k + 7], T[k + 8]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], z = ux * vy - uy * vx, l = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, z), nz = l ? z / l : 0;
    const steep = mode === "hang" && nz < lim && Math.min(a[2], b[2], c[2]) > z0, code = mode === "none" ? 0 : mesh.paint[i];
    // state 1 = support here, 2 = never here, 0 = not painted
    for (const [s, t] of code ? paintLeaves(code, [a, b, c]) : [[0, [a, b, c]]]) { tris.push(...t[0], ...t[1], ...t[2]); flags.push(s === 1 && nz < -0.02 || s !== 2 && steep ? 1 : 0); }
  }
  return { tris: Float32Array.from(tris), flags: Uint8Array.from(flags) };
}

/** Calls hit(cell, z) for every grid cell centre a triangle covers, seen from above. */
function raster(T, k, G, hit) {
  const ax = (T[k] - G.x) / G.s, ay = (T[k + 1] - G.y) / G.s, bx = (T[k + 3] - G.x) / G.s, by = (T[k + 4] - G.y) / G.s, cx = (T[k + 6] - G.x) / G.s, cy = (T[k + 7] - G.y) / G.s, d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(d) < 1e-9) return;
  const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(G.w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(G.h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5 - ax, py = y + 0.5 - ay, u = (px * (cy - ay) - py * (cx - ax)) / d, v = (py * (bx - ax) - px * (by - ay)) / d;
    if (u >= 0 && v >= 0 && u + v <= 1) hit(y * G.w + x, T[k + 2] + u * (T[k + 5] - T[k + 2]) + v * (T[k + 8] - T[k + 2]));
  }
}

/** Grid cells under the flagged areas, with the height each support column starts and ends at. */
function columns({ tris: T, flags }, B) {
  const s = Math.min(1.5, Math.max(0.4, Math.max(B[3] - B[0], B[4] - B[1]) / 250)), G = { x: B[0], y: B[1], s, w: Math.ceil((B[3] - B[0]) / s) + 1, h: Math.ceil((B[4] - B[1]) / s) + 1 }, cols = new Map();
  for (let i = 0; i < flags.length; i++) if (flags[i]) raster(T, i * 9, G, (c, z) => { if (z < B[2] + 0.4) return; let l = cols.get(c); if (!l) cols.set(c, l = []); if (!l.some(q => Math.abs(q.top - z) < 0.5)) l.push({ top: z, base: B[2] }); });
  for (let k = 0; k < T.length; k += 9) raster(T, k, G, (c, z) => { const l = cols.get(c); if (l) for (const q of l) if (z < q.top - 0.3 && z > q.base) q.base = z; });
  return { cols, G, s };
}
/** Area (mm²) of support that stands on the model itself instead of the build plate. */
export function standsOnModel(mesh, area) {
  if (!area.flags.includes(1)) return 0;
  const { cols, s } = columns(area, mesh.box); let n = 0; for (const l of cols.values()) for (const q of l) if (q.base > mesh.box[2] + 0.3) n++;
  return n * s * s;
}

/** Branches from the contact areas down: they lean at most about 40 degrees, go around the model where they can, and join.
 *  Gives the legs as pairs of [x, y, z, radius], and the contact cells that a branch holds. */
function branches(mesh, cols, G, slab, plateOnly) {
  const B = mesh.box, T = mesh.tris, z0 = B[2], hits = new Map(), legs = [], held = new Set(), cells = [];
  for (let k = 0; k < T.length; k += 9) {
    const up = (T[k + 3] - T[k]) * (T[k + 7] - T[k + 1]) - (T[k + 4] - T[k + 1]) * (T[k + 6] - T[k]) > 0 ? 1 : -1;
    raster(T, k, G, (c, z) => { let l = hits.get(c); if (!l) hits.set(c, l = []); if (!l.some(h => h[1] === up && Math.abs(h[0] - z) < 0.01)) l.push([z, up]); });
  }
  const at = (x, y) => { const i = Math.floor((x - G.x) / G.s), j = Math.floor((y - G.y) / G.s); return i < 0 || j < 0 || i >= G.w || j >= G.h ? null : hits.get(j * G.w + i); };
  const free = (x, y, z, top) => { const l = at(x, y); if (!l) return true; let w = 0; for (const [h, up] of l) { if (h > z && h < top) return false; if (h >= top) w += up; } return w <= 0; };
  const clear = (x, y, z, top, r) => free(x, y, z, top) && free(x + r, y, z, top) && free(x - r, y, z, top) && free(x, y + r, z, top) && free(x, y - r, z, top);
  const floor = (x, y, z) => { let b = z0; for (const [h] of at(x, y) ?? []) if (h < z && h > b) b = h; return b; };
  for (const [c, l] of cols) for (const q of l) { q.c = c; cells.push(q); }
  cells.sort((a, b) => b.top - a.top);
  // Spread the tips evenly, with fewer of them on very large areas.
  const gap = Math.max(4, Math.sqrt(cells.length * G.s * G.s / 500)), bins = new Map(), tips = [], bin = (x, y) => Math.floor(x / gap) + "," + Math.floor(y / gap);
  for (const q of cells) {
    const i = q.c % G.w, x = G.x + (i + 0.5) * G.s, y = G.y + ((q.c - i) / G.w + 0.5) * G.s, bx = Math.floor(x / gap), by = Math.floor(y / gap); let tip = null, best = gap;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const o of bins.get(bx + a + "," + (by + b)) ?? []) { const d = Math.hypot(o.x - x, o.y - y); if (d < best && Math.abs(o.top - q.top) < gap * 1.5) { best = d; tip = o; } }
    if (!tip) { tip = { x, y, top: q.top, z: q.top - Math.min(slab, (q.top - q.base) / 2), r: 0.6, n: 1, cells: [] }; tips.push(tip); const k = bin(x, y); bins.has(k) ? bins.get(k).push(tip) : bins.set(k, [tip]); }
    tip.cells.push(q);
  }
  tips.sort((a, b) => b.z - a.z);
  const dz = Math.max(1, (B[5] - z0) / 90), lean = 0.8, thick = b => Math.min(4, 0.5 + 0.35 * Math.sqrt(b.n) + 0.02 * (b.top - b.z));
  const open = (x, y, z) => floor(x, y, z) <= z0 + 0.3;
  /** Nearest place from which the way down to the plate is open. */
  const exit = b => { const far = (b.z - z0) * lean; for (let d = 1; d <= far; d += 1.5) for (let a = 0; a < 16; a++) { const x = b.x + d * Math.cos(a * Math.PI / 8), y = b.y + d * Math.sin(a * Math.PI / 8); if (open(x, y, b.z) && open(x + 1, y, b.z) && open(x - 1, y, b.z) && open(x, y + 1, b.z) && open(x, y - 1, b.z)) return [x, y]; } return null; };
  const end = (b, z, ok) => { b.legs.push([[b.x, b.y, b.z, b.r], [b.x, b.y, z, ok ? b.r * 1.6 : b.r]]); if (ok || !plateOnly) { legs.push(...b.legs); for (const q of b.cells) held.add(q); } };
  let live = [], next = 0;
  for (let z = (tips[0]?.z ?? z0) - dz; live.length || next < tips.length; z -= dz) {
    while (next < tips.length && tips[next].z > z) live.push({ ...tips[next++], legs: [] });
    for (const b of live) { b.to = null; if (!open(b.x, b.y, b.z)) { if (!b.goal || b.stuck) b.goal = exit(b); b.to = b.goal; } else b.goal = null; }
    for (const b of live) if (!b.to) { let d = Math.min(20, (b.z - z0) * lean * 1.5); for (const o of live) if (o !== b) { const e = Math.hypot(o.x - b.x, o.y - b.y); if (e < d) { d = e; b.to = o.to && !open(o.x, o.y, o.z) ? null : [(o.x + b.x) / 2, (o.y + b.y) / 2]; } } }
    const stay = [];
    for (const b of live) {
      const base = floor(b.x, b.y, b.z); if (z <= z0 + dz * 0.5) { end(b, base, base <= z0 + 0.3); continue; }
      const reach = (b.z - z) * lean; let x = b.x, y = b.y; b.stuck = false;
      if (b.to) { const d = Math.hypot(b.to[0] - x, b.to[1] - y), k = d > reach ? reach / d : 1, X = x + (b.to[0] - x) * k, Y = y + (b.to[1] - y) * k; if (clear(X, Y, z, b.z, 0.6)) { x = X; y = Y; } else b.stuck = true; }
      if (x === b.x && y === b.y && base > z) { end(b, base, base <= z0 + 0.3); continue; }
      const from = [b.x, b.y, b.z, b.r]; b.x = x; b.y = y; b.z = z; b.r = Math.max(b.r, thick(b)); b.legs.push([from, [x, y, z, b.r]]); stay.push(b);
    }
    live = [];
    for (const b of stay) { const o = live.find(q => Math.hypot(q.x - b.x, q.y - b.y) < Math.max(0.5, (q.r + b.r) * 0.5)); if (o) { o.n += b.n; o.top = Math.max(o.top, b.top); o.legs.push(...b.legs); o.cells.push(...b.cells); } else live.push(b); }
  }
  return { legs, held };
}

/** Support shapes under the flagged areas. Vertex kinds: 1 = other material, 2 = support. */
export function supportShapes(mesh, area, { swap, bottom, plateOnly, tree }) {
  const B = mesh.box, p = [], f = []; if (!area.flags.includes(1)) return { p, f };
  const { cols, G, s } = columns(area, B);
  const slab = Math.max(0.4, s * 1.2), step = Math.max(2, Math.round(2.4 / s)), side = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const quad = (a, b, c, d, k) => { p.push(...a, ...b, ...c, ...a, ...c, ...d); f.push(k, k, k, k, k, k); };
  const box = (x, y, z0, z1, k, joined) => {
    const X = G.x + x * s, Y = G.y + y * s, X1 = X + s, Y1 = Y + s;
    quad([X, Y, z1], [X1, Y, z1], [X1, Y1, z1], [X, Y1, z1], k); quad([X, Y, z0], [X, Y1, z0], [X1, Y1, z0], [X1, Y, z0], k);
    const walls = [[X1, Y, X1, Y1], [X, Y1, X, Y], [X1, Y1, X, Y1], [X, Y, X1, Y]];
    walls.forEach(([a, b, c, d], i) => { if (!joined(side[i])) quad([a, b, z0], [c, d, z0], [c, d, z1], [a, b, z1], k); });
  };
  if (tree) {
    const { legs, held } = branches(mesh, cols, G, slab, plateOnly);
    // Trees have a contact layer at the top only, never at their base.
    for (const q of held) {
      const x = q.c % G.w, y = (q.c - x) / G.w, near = ([i, j]) => x + i >= 0 && x + i < G.w && cols.get(q.c + i + j * G.w)?.some(r => held.has(r) && Math.abs(r.top - q.top) < s);
      box(x, y, q.top - Math.min(slab, (q.top - q.base) / 2), q.top - 0.02, swap ? 1 : 2, near);
    }
    const N = 8, ring = ([x, y, z, r]) => Array.from({ length: N }, (_, i) => [x + r * Math.cos(i * 2 * Math.PI / N), y + r * Math.sin(i * 2 * Math.PI / N), z]);
    for (const [a, b] of legs) { const A = ring(a), E = ring(b); for (let i = 0; i < N; i++) { const j = (i + 1) % N; quad(E[i], E[j], A[j], A[i], 2); } }
    return { p, f };
  }
  for (const [c, l] of cols) for (const q of l) {
    const onModel = q.base > B[2] + 0.3; if (plateOnly && onModel) continue;
    const x = c % G.w, y = (c - x) / G.w, near = ([i, j]) => x + i >= 0 && x + i < G.w && cols.get(c + i + j * G.w)?.some(r => Math.abs(r.top - q.top) < s && Math.abs(r.base - q.base) < s);
    const h = Math.min(slab, (q.top - q.base) / 2), t = q.top - h, b = q.base + (onModel ? h : 0);
    box(x, y, t, q.top - 0.02, swap ? 1 : 2, near); if (onModel) box(x, y, q.base + 0.02, b, swap && bottom ? 1 : 2, near);
    if (x % step === 0 && t > b) box(x, y, b, t, 2, d => !d[0] && near(d));
  }
  return { p, f };
}
