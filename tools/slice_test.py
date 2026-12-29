"""Converts one .3mf for every printer and slices it with Bambu Studio.
Usage: python tools/slice_test.py model.3mf|model.stl|piece [printer-slug ...] [--case ...]"""
import json, os, re, subprocess, sys, tempfile, zipfile
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE = "C:/Program Files/Bambu Studio/bambu-studio.exe"
CASES = [{"filament": "PLA"}, {"filament": "PETG", "nozzle": "0.6", "mode": "strong"}, {"filament": "ABS", "mode": "best"},
         {"filament": "TPU", "mode": "fast"}, {"filament": "Silk", "swap": False}, {"filament": "PETG", "highFlow": True, "support": "tree"},
         {"filament": "PLA", "side": "left", "iface": "Bambu Support For PLA"}, {"filament": "PETG", "side": "right", "iface": "Bambu Support For PLA/PETG"}, {"filament": "PLA", "side": "left", "swap": False},
         {"filament": "PLA", "turn": True}, {"filament": "PLA", "colors": {"merge": {"3": 1}}}, {"filament": "PLA", "colors": {"merge": {"2": 1, "3": 1, "4": 1}}},
         # 12: other sizes, 15: a different nozzle type on every position, 17: fixes for reported problems
         {"filament": "PLA", "nozzle": "0.2", "support": "normal"}, {"filament": "PETG", "nozzle": "0.8", "mode": "strong", "support": "tree"}, {"filament": "PLA", "nozzle": "0.8", "mode": "best"},
         {"filament": "PLA", "types": "mix"}, {"filament": "TPU", "types": "last"}] + [{"filament": f, "support": "normal", "problem": p} for f, p in (("PLA", "loose"), ("PETG", "stuck"), ("PETG", "rough"), ("PLA", "strings"), ("ABS", "corners"))] + [{"filament": "ABS", "support": "normal", "swap": False}]
KIND = lambda s: s.removeprefix("Direct Drive ").removeprefix("Bowden ")


def run(job):
    slug, i, src, tmp = job; D = json.load(open(f"{ROOT}/web/data/{slug}.json", encoding="utf-8")); o = {**CASES[i], "printer": slug}
    fils = list(D["nozzles"][o.get("nozzle", "0.4")]["filaments"]); f = next((x for x in fils if o["filament"] in x and "Support" not in x), None)
    if not f or (o.get("side") and D["extruders"] < 2 and not o.get("iface")) or (o.get("highFlow") and not D["highFlow"]): return slug, i, "n/a", ""
    if o.get("types"):  # one entry for every nozzle position
        t = {**D["template"], **D["nozzles"][o.get("nozzle", "0.4")]["template"]}; heads = [[KIND(x) for x in l.split(",")] for l, n in zip(t["extruder_variant_list"], t["extruder_max_nozzle_count"]) for _ in range(int(n))]
        o["types"] = [h[-1] if o["types"] == "last" else h[k % len(h)] for k, h in enumerate(heads)]
    o["filament"] = f; d = f"{tmp}/{slug}-{i}"; os.makedirs(d)
    c = subprocess.run(["node", f"{ROOT}/tools/convert-cli.mjs", src, f"{d}/in.3mf", json.dumps(o)], capture_output=True, text=True, encoding="utf-8")
    if c.returncode: return slug, i, "CONVERT FAILED", c.stderr[-300:]
    info = json.loads(c.stdout.split(" ", 1)[1])
    subprocess.run([EXE, "--debug", "1", "--slice", "0", "--outputdir", d, "--export-3mf", "out.3mf", f"{d}/in.3mf"], capture_output=True, timeout=300)
    r = json.load(open(f"{d}/result.json", encoding="utf-8")) if os.path.exists(f"{d}/result.json") else {"return_code": "?", "error_string": "no result"}
    if r["return_code"] != 0: return slug, i, f"FAIL {r['return_code']}", f"{f} {r.get('error_string')} {info['warn']}"
    s = zipfile.ZipFile(f"{d}/out.3mf").read("Metadata/slice_info.config").decode(); t = sum(map(int, re.findall(r'key="prediction" value="(\d+)"', s)))
    return slug, i, "ok", f"{f} {t // 3600}h{t % 3600 // 60:02} maps={re.findall(r'key=.filament_maps. value=.([^\"]*)', s)} {re.findall(r'type=.([A-Z-]+)[^>]*used_g=.([\d.]+)[^>]*volume_type=.([^\"]*)', s)} {[w[0] for w in info['warn']]}"


only = [int(a[2:]) for a in sys.argv if a.startswith("--")] or range(len(CASES)); sys.argv = [a for a in sys.argv if not a.startswith("--")]  # --6 --7: only these cases
src = sys.argv[1] if sys.argv[1] == "piece" else os.path.abspath(sys.argv[1]); slugs = sys.argv[2:] or [x["slug"] for x in json.load(open(f"{ROOT}/web/data/index.json"))]; bad = 0
with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(6) as ex:
    for r in ex.map(run, [(s, i, src, tmp) for s in slugs for i in only]): bad += r[2] not in ("ok", "n/a"); print(*r)
print("failures:", bad); sys.exit(bool(bad))
