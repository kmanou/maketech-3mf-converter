// node tools/convert-cli.mjs in.3mf out.3mf '{"printer":"h2d","nozzle":"0.4","filament":"Bambu PLA Basic"}'
import fs from "node:fs";
import { readZip, analyze, convert } from "../web/convert.js";
const [, , input, output, opt = "{}"] = process.argv;
const o = { printer: "h2d", nozzle: "0.4", filament: "Bambu PLA Basic", mode: "smart", support: "author", swap: true, bottom: true, ...JSON.parse(opt) };
const D = JSON.parse(fs.readFileSync(new URL(`../web/data/${o.printer}.json`, import.meta.url), "utf8")), b = fs.readFileSync(input);
const files = await readZip(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), info = await analyze(files), r = await convert(files, info, D, o);
fs.writeFileSync(output, Buffer.from(await r.blob.arrayBuffer()));
console.log(output.split(/[\\/]/).pop(), JSON.stringify({ advice: info.advice.nozzle, warn: r.warn, names: r.names, swap: r.swap, changed: r.changed.length }));
