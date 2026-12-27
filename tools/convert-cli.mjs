// node tools/convert-cli.mjs in.3mf out.3mf '{"printer":"h2d","nozzle":"0.4","filament":"Bambu PLA Basic"}'
import fs from "node:fs";
import { readZip, analyze, convert } from "../web/convert.js";
import { applyColors } from "../web/colors.js";
import { betterSide, applyTurns } from "../web/orient.js";
const [, , input, output, opt = "{}"] = process.argv;
const o = { printer: "h2d", nozzle: "0.4", filament: "Bambu PLA Basic", mode: "smart", support: "author", swap: true, bottom: true, ...JSON.parse(opt) };
const D = JSON.parse(fs.readFileSync(new URL(`../web/data/${o.printer}.json`, import.meta.url), "utf8")), b = fs.readFileSync(input);
let files = await readZip(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), info = await analyze(files); const colours = info.used.length;
({ files, info } = await applyColors(files, info, o.colors)); // {"merge": {"2": 1}, "hex": {"1": "#FF0000"}}
const turns = {}; if (o.turn) info.meshes.forEach((m, i) => { const q = betterSide(m, [...D.bed, D.height]); if (q) turns[i] = q.R; });
info = applyTurns(info, turns, D.reach[1] - D.reach[0] - 4); const r = await convert(files, info, D, o);
fs.writeFileSync(output, Buffer.from(await r.blob.arrayBuffer()));
console.log(output.split(/[\\/]/).pop(), JSON.stringify({ advice: info.advice.nozzle, warn: r.warn, names: r.names, swap: r.swap, changed: r.changed.length, ...(o.colors && { colours: [colours, info.used.length] }), ...(o.turn && { turned: Object.keys(turns).length }) }));
