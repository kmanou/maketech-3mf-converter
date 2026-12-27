// Suggests turning a part onto another side when that needs clearly less support.
const COS = Math.cos(30 * Math.PI / 180), GAP = 18;

function faces(T) {
  const n = T.length / 9, N = new Float64Array(n * 3), A = new Float64Array(n);
  for (let i = 0, k = 0; i < n; i++, k += 9) {
    const ux = T[k + 3] - T[k], uy = T[k + 4] - T[k + 1], uz = T[k + 5] - T[k + 2], vx = T[k + 6] - T[k], vy = T[k + 7] - T[k + 1], vz = T[k + 8] - T[k + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z); A[i] = l / 2; if (l) { N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l; }
  }
  return { n, N, A };
}
/** Support area, area on the plate and height (mm) when direction d points down. */
function rate(T, F, d) {
  let lo = Infinity, hi = -Infinity, sup = 0, bed = 0; const at = k => T[k] * d[0] + T[k + 1] * d[1] + T[k + 2] * d[2];
  for (let k = 0; k < T.length; k += 3) { const q = at(k); if (q < lo) lo = q; if (q > hi) hi = q; }
  for (let i = 0; i < F.n; i++) {
    const c = F.N[i * 3] * d[0] + F.N[i * 3 + 1] * d[1] + F.N[i * 3 + 2] * d[2]; if (c <= COS) continue;
    const k = i * 9, a = at(k), b = at(k + 3), e = at(k + 6);
    if (Math.max(a, b, e) < hi - 0.3) sup += F.A[i] * c; else if (c > 0.99 && Math.min(a, b, e) > hi - 0.3) bed += F.A[i];
  }
  return { d, sup, bed, height: hi - lo };
}
/** Rotation (row vectors, 3x3) that brings direction d to straight down. */
export function turnDown([x, y, z]) {
  if (z < -1 + 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (z > 1 - 1e-9) return [1, 0, 0, 0, -1, 0, 0, 0, -1];
  const c = -z, a = -y, b = x, f = 1 / (1 + c), r = q => Math.abs(q) < 1e-12 ? 0 : q; // axis = d × (0,0,-1)
  return [c + a * a * f, a * b * f, -b, a * b * f, c + b * b * f, a, b, -a, c].map(r);
}
const spin = (T, R) => { const o = new Float64Array(T.length); for (let k = 0; k < T.length; k += 3) for (let j = 0; j < 3; j++) o[k + j] = T[k] * R[j] + T[k + 1] * R[3 + j] + T[k + 2] * R[6 + j]; return o; };
const boxOf = T => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let k = 0; k < T.length; k++) { const j = k % 3; if (T[k] < b[j]) b[j] = T[k]; if (T[k] > b[j + 3]) b[j + 3] = T[k]; } return b; };

/** Best other side for a mesh, or null. limits: [width, depth, height] of the printer. Areas in mm². */
export function betterSide(mesh, limits) {
  const T = mesh.tris, F = faces(T), now = rate(T, F, [0, 0, -1]); if (now.sup < 500) return null;
  const groups = []; // large flat sides
  for (const i of Array.from(F.A.keys()).sort((a, b) => F.A[b] - F.A[a]).slice(0, 4000)) { const v = [F.N[i * 3], F.N[i * 3 + 1], F.N[i * 3 + 2]], g = groups.find(q => q.v[0] * v[0] + q.v[1] * v[1] + q.v[2] * v[2] > 0.9995); if (g) g.a += F.A[i]; else if (F.A[i]) groups.push({ v, a: F.A[i] }); }
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], ...groups.sort((a, b) => b.a - a.a).slice(0, 14).map(g => g.v)];
  let best = null;
  for (const d of dirs) {
    const r = rate(T, F, d); if (r.sup > now.sup * 0.6 || now.sup - r.sup < 400 || r.bed < 100 || r.height > now.height && r.height > 5 * Math.sqrt(r.bed)) continue;
    r.cost = r.sup + 2 * r.height; if (best && r.cost >= best.cost) continue;
    const b = boxOf(spin(T, turnDown(d))); if (b[3] - b[0] > limits[0] || b[4] - b[1] > limits[1] || b[5] - b[2] > limits[2]) continue;
    best = r;
  }
  return best && { R: turnDown(best.d), before: now.sup, after: best.sup, height: best.height };
}

function mulTurn(m, R, t) { const o = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) o.push(m[i * 3] * R[j] + m[i * 3 + 1] * R[3 + j] + m[i * 3 + 2] * R[6 + j] + (i === 3 ? t[j] : 0)); return o; }
const near = (a, b) => Math.max(a[0] - b[3], b[0] - a[3], a[1] - b[4], b[1] - a[4]) < 5;
const shiftMesh = (m, dx, dy) => { const tris = m.tris.map((v, k) => k % 3 === 0 ? v + dx : k % 3 === 1 ? v + dy : v), q = [...m.m], b = [...m.box]; q[9] += dx; q[10] += dy; b[0] += dx; b[3] += dx; b[1] += dy; b[4] += dy; return { ...m, tris, m: q, box: b }; };

/** turns: { mesh index: rotation }. Returns info with those parts turned in place, and their plate laid out again when they would touch. */
export function applyTurns(info, turns, width = 300) {
  const ids = Object.keys(turns ?? {}).map(Number); if (!ids.length) return info;
  const meshes = [...info.meshes];
  for (const i of ids) {
    const m = meshes[i], R = turns[i], T = spin(m.tris, R), b = boxOf(T), t = [(m.box[0] + m.box[3] - b[0] - b[3]) / 2, (m.box[1] + m.box[4] - b[1] - b[4]) / 2, m.box[2] - b[2]];
    for (let k = 0; k < T.length; k++) T[k] += t[k % 3]; const box = b.map((v, k) => v + t[k % 3]);
    meshes[i] = { ...m, tris: T, box, size: [0, 1, 2].map(j => box[3 + j] - box[j]), m: mulTurn(m.m, R, t) };
  }
  for (const g of info.groups) {
    if (!g.some(i => ids.includes(i) && g.some(j => j !== i && near(meshes[i].box, meshes[j].box)))) continue;
    const all = [0, 1].map(j => (Math.min(...g.map(i => meshes[i].box[j])) + Math.max(...g.map(i => meshes[i].box[3 + j]))) / 2), rows = [];
    for (const i of [...g].sort((a, b) => meshes[b].size[1] - meshes[a].size[1])) { const s = meshes[i].size; let r = rows.find(q => q.w + GAP + s[0] <= width); if (!r) rows.push(r = { w: -GAP, h: s[1], items: [] }); r.w += GAP + s[0]; r.items.push(i); }
    let y = all[1] - (rows.reduce((a, r) => a + r.h, 0) + GAP * (rows.length - 1)) / 2;
    for (const r of rows) { let x = all[0] - r.w / 2; for (const i of r.items) { const m = meshes[i], w = m.size[0]; meshes[i] = shiftMesh(m, x - m.box[0], y - m.box[1]); x += w + GAP; } y += r.h + GAP; }
  }
  return { ...info, meshes, turned: true };
}
