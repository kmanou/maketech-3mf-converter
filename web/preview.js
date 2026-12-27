// Small WebGL2 viewer: flat shading, orbit, support areas highlighted. No libraries.
const VS = `#version 300 es
in vec3 p; in float f; uniform mat4 m; uniform mat4 v; out vec3 q; out float h;
void main(){ q=(v*vec4(p,1.)).xyz; h=f; gl_Position=m*vec4(q,1.); }`;
const FS = `#version 300 es
precision highp float; in vec3 q; in float h; uniform vec3 a; uniform vec3 b; uniform float flat_; out vec4 o;
void main(){ vec3 c=mix(a,b,step(.5,h)); if(flat_>.5){o=vec4(a,1.);return;} vec3 n=normalize(cross(dFdx(q),dFdy(q))); if(n.z<0.)n=-n; o=vec4(c*(.42+.58*max(dot(n,normalize(vec3(.35,.55,.8))),0.)),1.); }`;
const rgb = s => { const n = parseInt(s.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255].map(v => v / 255); };

/** Marks per triangle what needs support. mode: "paint" | "hang" | "none" */
export function supportFlags(mesh, mode, threshold = 30) {
  const T = mesh.tris, n = T.length / 9, out = new Uint8Array(n); if (mode === "none") return out;
  if (mode === "paint") { out.set(mesh.paint.subarray(0, n)); return out; }
  const lim = -Math.cos(threshold * Math.PI / 180), z0 = mesh.box[2] + 0.3;
  for (let i = 0, k = 0; i < n; i++, k += 9) {
    if (Math.min(T[k + 2], T[k + 5], T[k + 8]) < z0) continue;
    const ux = T[k + 3] - T[k], uy = T[k + 4] - T[k + 1], uz = T[k + 5] - T[k + 2], vx = T[k + 6] - T[k], vy = T[k + 7] - T[k + 1], vz = T[k + 8] - T[k + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z); if (l && z / l < lim) out[i] = 1;
  }
  return out;
}

export function createPreview(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: true }); if (!gl) return null;
  const P = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(P, o); }
  gl.bindAttribLocation(P, 0, "p"); gl.bindAttribLocation(P, 1, "f"); gl.linkProgram(P); gl.useProgram(P);
  const U = n => gl.getUniformLocation(P, n), bufs = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
  let n = 0, grid = 0, C = [0, 0, 0], R = 100, yaw = -0.6, pitch = 0.45, zoom = 1, col = ["#1B365D", "#FF6600", "#c5ccd8"], queued = false;
  const attr = (b, i, s) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, 0, 0); };
  function draw() {
    queued = false; const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio || 1, 2); if (!w || !h) return;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); if (!n) return;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), D = R * 2.7 / zoom / Math.min(1, w / h), f = 2.4, near = Math.max(D - R * 2.5, R * 0.01), far = D + R * 3;
    // rows of the view rotation: right, up, towards the viewer (z is up in the model)
    const X = [cy, sy, 0], Y = [-sp * sy, sp * cy, cp], Z2 = [sy * cp, -cy * cp, sp], dot = a => -(a[0] * C[0] + a[1] * C[1] + a[2] * C[2]);
    gl.uniformMatrix4fv(U("v"), false, [X[0], Y[0], Z2[0], 0, X[1], Y[1], Z2[1], 0, X[2], Y[2], Z2[2], 0, dot(X), dot(Y), dot(Z2) - D, 1]);
    gl.uniformMatrix4fv(U("m"), false, [f * h / w, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
    gl.uniform3fv(U("b"), rgb(col[1]));
    gl.uniform1f(U("flat_"), 1); gl.uniform3fv(U("a"), rgb(col[2])); attr(bufs[2], 0, 3); gl.disableVertexAttribArray(1); gl.drawArrays(gl.LINES, 0, grid);
    gl.uniform1f(U("flat_"), 0); gl.uniform3fv(U("a"), rgb(col[0])); attr(bufs[0], 0, 3); attr(bufs[1], 1, 1); gl.drawArrays(gl.TRIANGLES, 0, n);
  }
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  const ptr = new Map(); let pinch = 0;
  canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); });
  canvas.addEventListener("pointermove", e => {
    const o = ptr.get(e.pointerId); if (!o) return;
    if (ptr.size === 1) { yaw -= (e.clientX - o[0]) * 0.01; pitch = Math.max(-1.5, Math.min(1.5, pitch + (e.clientY - o[1]) * 0.01)); }
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom = Math.max(0.4, Math.min(8, zoom * d / pinch)); pinch = d; }
    redraw();
  });
  for (const t of ["pointerup", "pointercancel"]) canvas.addEventListener(t, e => { ptr.delete(e.pointerId); pinch = 0; });
  canvas.addEventListener("wheel", e => { e.preventDefault(); zoom = Math.max(0.4, Math.min(8, zoom * Math.exp(-e.deltaY * 0.001))); redraw(); }, { passive: false });
  canvas.addEventListener("keydown", e => { const k = { ArrowLeft: [0.15, 0], ArrowRight: [-0.15, 0], ArrowUp: [0, 0.15], ArrowDown: [0, -0.15] }[e.key]; if (k) { e.preventDefault(); yaw += k[0]; pitch = Math.max(-1.5, Math.min(1.5, pitch + k[1])); redraw(); } else if (e.key === "+" || e.key === "-") { zoom = Math.max(0.4, Math.min(8, zoom * (e.key === "+" ? 1.2 : 1 / 1.2))); redraw(); } });
  new ResizeObserver(redraw).observe(canvas);
  return {
    colors(...c) { col = c; redraw(); },
    /** list: [{tris, box}], flags: [Uint8Array] */
    show(list, flags, keepView) {
      n = list.reduce((a, m) => a + m.tris.length / 3, 0); const p = new Float32Array(n * 3), f = new Float32Array(n), b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; let o = 0;
      list.forEach((m, i) => { p.set(m.tris, o * 3); for (let k = 0; k < m.tris.length / 3; k++) f[o + k] = flags[i][Math.floor(k / 3)]; o += m.tris.length / 3; for (let j = 0; j < 3; j++) { b[j] = Math.min(b[j], m.box[j]); b[j + 3] = Math.max(b[j + 3], m.box[j + 3]); } });
      if (n) {
        C = [0, 1, 2].map(j => (b[j] + b[j + 3]) / 2); R = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2 || 1; if (!keepView) { yaw = -0.6; pitch = 0.45; zoom = 1; }
        const g = [], s = 20, x0 = Math.floor(b[0] / s - 1) * s, x1 = Math.ceil(b[3] / s + 1) * s, y0 = Math.floor(b[1] / s - 1) * s, y1 = Math.ceil(b[4] / s + 1) * s, z = b[2] - 0.05;
        for (let x = x0; x <= x1; x += s) g.push(x, y0, z, x, y1, z); for (let y = y0; y <= y1; y += s) g.push(x0, y, z, x1, y, z);
        grid = g.length / 3; gl.bindBuffer(gl.ARRAY_BUFFER, bufs[2]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g), gl.STATIC_DRAW);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs[0]); gl.bufferData(gl.ARRAY_BUFFER, p, gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, bufs[1]); gl.bufferData(gl.ARRAY_BUFFER, f, gl.STATIC_DRAW); redraw();
    },
  };
}
