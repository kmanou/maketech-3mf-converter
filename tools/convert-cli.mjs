// node tools/convert-cli.mjs in.3mf|in.stl|piece out.3mf '{"printer":"h2d","nozzle":"0.4","filament":"Bambu PLA Basic"}'
import fs from "node:fs";
import { readZip, analyze, convert } from "../web/convert.js";
import { applyColors } from "../web/colors.js";
import { readStl, project, testPiece } from "../web/stl.js";
import { betterSide, applyTurns } from "../web/orient.js";
const [, , input, output, opt = "{}"] = process.argv;
const o = { printer: "h2d", nozzle: "0.4", filament: "Bambu PLA Basic", mode: "smart", support: "author", swap: true, bottom: true, ...JSON.parse(opt) };
const D = JSON.parse(fs.readFileSync(new URL(`../web/data/${o.printer}.json`, import.meta.url), "utf8")), bytes = () => { const b = fs.readFileSync(input); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
let files = input === "piece" ? await testPiece() : /\.stl$/i.test(input) ? await project([{ name: "stl", tris: readStl(bytes()) }]) : await readZip(bytes()), info = await analyze(files); const colours = info.used.length;
({ files, info } = await applyColors(files, info, o.colors)); // {"merge": {"2": 1}, "hex": {"1": "#FF0000"}}
const turns = {}; if (o.turn) info.meshes.forEach((m, i) => { const q = betterSide(m, [...D.bed, D.height]); if (q) turns[i] = q.R; });
info = applyTurns(info, turns, D.reach[1] - D.reach[0] - 4); const r = await convert(files, info, D, o);
fs.writeFileSync(output, Buffer.from(await r.blob.arrayBuffer()));
console.log(output.split(/[\\/]/).pop(), JSON.stringify({ advice: info.advice.nozzle, warn: r.warn, names: r.names, swap: r.swap, changed: r.changed.length, fixed: r.fixed, ...(o.colors && { colours: [colours, info.used.length] }), ...(o.turn && { turned: Object.keys(turns).length }) }));
