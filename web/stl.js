// Makes a project out of plain geometry: STL files and the small test piece.
import { put } from "./convert.js";

/** Triangles of a binary or text STL, nine numbers each. */
export function readStl(buf) {
  const d = new DataView(buf), n = buf.byteLength >= 84 ? d.getUint32(80, true) : 0, out = [];
  if (n && buf.byteLength >= 84 + n * 50 && (buf.byteLength === 84 + n * 50 || !/^\s*solid[\s\S]*facet/.test(new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(1000, buf.byteLength)))))) {
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) out.push(d.getFloat32(84 + i * 50 + 12 + k * 4, true));
  } else for (const m of new TextDecoder().decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) out.push(+m[1], +m[2], +m[3]);
  if (out.length < 36 || out.length % 9 || !out.every(Number.isFinite)) throw new Error("badStl");
  return out;
}
const esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** Project files (as readZip returns them) for parts: [{ name, tris }]. Parts keep their places to each other and stand on the plate. */
export async function project(parts) {
  let low = Infinity; for (const p of parts) for (let k = 2; k < p.tris.length; k += 3) low = Math.min(low, p.tris[k]);
  const objs = parts.map(({ name, tris }, i) => {
    const seen = new Map(), v = [], t = [];
    for (let k = 0; k < tris.length; k += 9) {
      const q = [0, 3, 6].map(j => { const [x, y, z] = [tris[k + j], tris[k + j + 1], tris[k + j + 2] - low].map(a => +a.toFixed(5)), key = `${x},${y},${z}`; let id = seen.get(key); if (id === undefined) { seen.set(key, id = seen.size); v.push(`<vertex x="${x}" y="${y}" z="${z}"/>`); } return id; });
      if (q[0] !== q[1] && q[1] !== q[2] && q[0] !== q[2]) t.push(`<triangle v1="${q[0]}" v2="${q[1]}" v3="${q[2]}"/>`);
    }
    return `<object id="${i + 1}" type="model" name="${esc(name)}"><mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh></object>`;
  });
  const files = new Map(), ns = "http://schemas.openxmlformats.org/package/2006", ms = "http://schemas.microsoft.com/3dmanufacturing";
  await put(files, "[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="${ns}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`);
  await put(files, "_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="${ns}/relationships"><Relationship Target="/3D/3dmodel.model" Id="r0" Type="${ms}/2013/01/3dmodel"/></Relationships>`);
  await put(files, "3D/3dmodel.model", `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xmlns="${ms}/core/2015/02"><resources>${objs.join("")}</resources><build>${objs.map((_, i) => `<item objectid="${i + 1}"/>`).join("")}</build></model>`);
  return files;
}

/** Solid from a profile in x and z, given as triangles, with its outline, pulled along y. */
function pull(outline, faces, y0, y1) {
  const P = (i, y) => [outline[i][0], y, outline[i][1]], out = [], n = outline.length;
  for (const [a, b, c] of faces) out.push(...P(a, y0), ...P(b, y0), ...P(c, y0), ...P(a, y1), ...P(c, y1), ...P(b, y1));
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.push(...P(i, y0), ...P(j, y1), ...P(j, y0), ...P(i, y0), ...P(i, y1), ...P(j, y1)); }
  return out;
}
/** Test piece: a shelf held by support from the plate and from its own base, and a thin square for the first layer. */
export const testPiece = () => project([
  { name: "Support test", tris: pull([[0, 0], [30, 0], [30, 12], [54, 12], [54, 15], [4, 15], [4, 12], [26, 12], [26, 3], [0, 3]], [[0, 1, 8], [0, 8, 9], [1, 2, 7], [1, 7, 8], [2, 3, 4], [2, 4, 5], [2, 5, 7], [7, 5, 6]], 0, 25) },
  { name: "First layer", tris: pull([[0, 0], [50, 0], [50, 0.4], [0, 0.4]], [[0, 1, 2], [0, 2, 3]], 32, 72) }]);
