// Approximate support shapes for the preview: which surfaces need support, and columns
// from there down to the build plate or to the model below. Bambu Studio decides the real shape.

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

/** Support shapes under the flagged areas. Vertex kinds: 1 = other material, 2 = support. */
export function supportShapes(mesh, area, { swap, bottom, plateOnly }) {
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
  for (const [c, l] of cols) for (const q of l) {
    const onModel = q.base > B[2] + 0.3; if (plateOnly && onModel) continue;
    const x = c % G.w, y = (c - x) / G.w, near = ([i, j]) => x + i >= 0 && x + i < G.w && cols.get(c + i + j * G.w)?.some(r => Math.abs(r.top - q.top) < s && Math.abs(r.base - q.base) < s);
    const h = Math.min(slab, (q.top - q.base) / 2), t = q.top - h, b = q.base + (onModel ? h : 0);
    box(x, y, t, q.top - 0.02, swap ? 1 : 2, near); if (onModel) box(x, y, q.base + 0.02, b, swap && bottom ? 1 : 2, near);
    if (x % step === 0 && t > b) box(x, y, b, t, 2, d => !d[0] && near(d));
  }
  return { p, f };
}
