"""Builds web/data/*.json from an installed Bambu Studio.

For every printer and nozzle size Bambu Studio itself writes a project
file, which is used as the template, so the format always matches the version
that is installed. Usage: python tools/build_data.py [Bambu Studio folder]
"""
import glob, json, os, re, subprocess, sys, tempfile, zipfile
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STUDIO = sys.argv[1] if len(sys.argv) > 1 else "C:/Program Files/Bambu Studio"
BBL = f"{STUDIO}/resources/profiles/BBL/"
KEYS = json.load(open(f"{ROOT}/tools/keys.json"))
PER, VARIANT = KEYS["perFilament"], KEYS["variantKeys"]
SKIP = {"name", "from", "type", "inherits", "instantiation", "setting_id", "description", "include", "compatible_printers",
        "compatible_printers_condition", "print_settings_id", "printer_settings_id", "version", "pre_start_fan_time"}
MODES = {"0.4": {"fast": ["0.20mm Standard"], "best": ["0.16mm Balanced Quality", "0.16mm High Quality", "0.16mm Optimal", "0.16mm Standard"],
                 "strong": ["0.20mm Balanced Strength", "0.20mm Strength", "0.20mm High Quality", "0.20mm Standard"]},
         "0.6": {"fast": ["0.30mm Standard", "0.30mm Strength"], "best": ["0.18mm Balanced Quality", "0.18mm Standard", "0.18mm Fine"],
                 "strong": ["0.24mm Balanced Strength", "0.30mm Strength", "0.24mm Balanced Quality", "0.30mm Standard"]},
         "0.2": {"fast": ["0.10mm Standard"], "best": ["0.08mm High Quality", "0.08mm Extra Fine", "0.08mm Standard"], "strong": ["0.10mm Standard"]},
         "0.8": {"fast": ["0.40mm Standard"], "best": ["0.24mm Balanced Quality", "0.24mm Fine", "0.24mm Standard"],
                 "strong": ["0.32mm Balanced Strength", "0.32mm Optimal", "0.32mm Standard", "0.32mm Balanced Quality"]}}
SUPPORTS = ("Bambu Support for ABS", "Bambu Support For PLA", "Bambu Support For PLA/PETG")
ORDER = ["PLA", "PETG", "ABS", "ASA", "TPU"]
_cache = {}


def load(d, n):
    if (d, n) not in _cache:
        c = json.load(open(f"{BBL}{d}/{n.replace('/', '-')}.json", encoding="utf-8"))
        b = load(d, c["inherits"]) if c.get("inherits") else {}
        for i in c.get("include", []): b.update(load(d, i))
        b.update(c); _cache[d, n] = b
    return dict(_cache[d, n])


def names(d): return sorted(os.path.basename(f)[:-5] for f in glob.glob(BBL + d + "/*.json"))


def norm(v):
    def g(x):
        x = str(x).rstrip("%").replace("x", ",")
        try: return float(x)
        except ValueError: return x
    v = [g(x) for x in (v if isinstance(v, list) else [v])]
    return v[:1] if len(set(map(str, v))) == 1 else v


def all_presets(d, keep):
    out = {}
    for n in names(d):
        if keep(n):
            try: v = load(d, n); out[v.get("name", n)] = v
            except FileNotFoundError: pass
    return out


PROC = all_presets("process", lambda n: "@" in n)
FIL = all_presets("filament", lambda n: re.match(r"(Bambu|Generic) ", n) and "2.85" not in n and "@base" not in n)
MACH = [m for m in names("machine") if re.fullmatch(r"Bambu Lab .* 0\.[2468] nozzle", m)]


def compat(presets, machine): return [n for n, p in presets.items() if machine in p.get("compatible_printers", [])]


def material(n):
    m = re.match(r"(?:Bambu|Generic) (PLA|PETG|ABS|ASA|TPU)\b", n)
    return m and m[1]


def template(tmp, m):
    d = f"{tmp}/{m}"; os.makedirs(d)
    mach = load("machine", m); proc = mach["default_print_profile"]
    fils = compat(FIL, m); fil = next((f for f in fils if f.startswith("Bambu PLA Basic")), None) or next(f for f in fils if material(f) == "PLA")
    for n, x, t in (("m", mach, "machine"), ("p", PROC[proc], "process"), ("f", FIL[fil], "filament")):
        x = {k: v for k, v in x.items() if k not in ("inherits", "include")}; x["type"] = t
        json.dump(x, open(f"{d}/{n}.json", "w", encoding="utf-8"))
    subprocess.run([f"{STUDIO}/bambu-studio.exe", "--debug", "1", "--load-settings", f"{d}/m.json;{d}/p.json", "--load-filaments", f"{d}/f.json",
                    "--arrange", "1", "--slice", "0", "--outputdir", d, "--export-3mf", "o.3mf", f"{tmp}/cube.stl"], capture_output=True, timeout=200)
    c = json.loads(zipfile.ZipFile(f"{d}/o.3mf").read("Metadata/project_settings.config"))
    for k in ("filament_map_2", "compatible_printers_condition"): c.pop(k, None)
    c["curr_bed_type"] = "Textured PEI Plate"
    c["flush_multiplier"] = ["1"] * len(c["nozzle_diameter"])
    return m, (c, proc)


def dump(path, x, t):
    x = {k: v for k, v in x.items() if k not in ("inherits", "include")}; x["type"] = t
    json.dump(x, open(path, "w", encoding="utf-8"))


def studio_values(tmp, m, fils):
    """Values Bambu Studio fills in by material when a profile leaves them out, such as the optional fan: {profile name: {key: value}}."""
    d = f"{tmp}/{m} all"; os.makedirs(d); mach = load("machine", m)
    dump(f"{d}/m.json", mach, "machine"); dump(f"{d}/p.json", PROC[mach["default_print_profile"]], "process")
    for i, n in enumerate(fils): dump(f"{d}/f{i}.json", FIL[n], "filament")
    subprocess.run([f"{STUDIO}/bambu-studio.exe", "--debug", "1", "--load-settings", f"{d}/m.json;{d}/p.json", "--load-filaments", ";".join(f"{d}/f{i}.json" for i in range(len(fils))),
                    "--curr-bed-type", "Textured PEI Plate", "--arrange", "1", "--outputdir", d, "--export-3mf", "o.3mf", f"{tmp}/cube.stl"], capture_output=True, timeout=200)
    c = json.loads(zipfile.ZipFile(f"{d}/o.3mf").read("Metadata/project_settings.config"))
    assert c["filament_settings_id"] == list(fils) or len(c["filament_settings_id"]) == len(fils), m
    keys = [k for k in PER if isinstance(c.get(k), list) and len(c[k]) == len(fils) > 1 and not any(k in FIL[n] for n in fils)]
    return {n: {k: [c[k][i]] for k in keys} for i, n in enumerate(fils)}


def usable(m): return [n for n in compat(FIL, m) if material(n) or n.split(" @")[0] in SUPPORTS]


def cube(path):
    f = [(0, 2, 1), (1, 2, 3), (4, 5, 6), (5, 7, 6), (0, 1, 4), (1, 5, 4), (2, 6, 3), (3, 6, 7), (0, 4, 2), (2, 4, 6), (1, 3, 5), (3, 7, 5)]
    v = lambda i: f"vertex {20 * (i & 1)} {20 * (i >> 1 & 1)} {10 * (i >> 2 & 1)}\n"
    open(path, "w").write("solid c\n" + "".join("facet normal 0 0 0\nouter loop\n" + "".join(map(v, t)) + "endloop\nendfacet\n" for t in f) + "endsolid c\n")


def build(model, T, X):
    out = {"name": model, "nozzles": {}}; t4, _ = T[f"{model} 0.4 nozzle"]; base = None
    xy = lambda s: [float(q) for q in re.split("[x,]", s)]
    bed = [xy(p) for p in t4["printable_area"]]; E = len(t4["nozzle_diameter"])
    reach = [[min(p[0] for p in a), max(p[0] for p in a)] for a in ([xy(q) for q in s.split(",")] for s in t4.get("extruder_printable_area") or [])]
    out.update(extruders=E, bed=[max(p[0] for p in bed), max(p[1] for p in bed)], height=float(t4["printable_height"]),
               reach=[max(r[0] for r in reach), min(r[1] for r in reach)] if len(reach) == 2 else [0, max(p[0] for p in bed)],
               exclude=[xy(p) for p in t4.get("bed_exclude_area") or []], master=int(t4.get("master_extruder_id") or 1),
               toolchange=E > 1 or any(int(s.split("#")[1].split("|")[0]) > 1 for s in t4.get("extruder_nozzle_stats") or []),
               highFlow="Direct Drive High Flow" in t4["print_extruder_variant"], template=t4)
    out["perFilament"] = [k for k in PER if isinstance(t4.get(k), list) and t4[k]]
    out["variantKeys"] = [k for k in VARIANT if isinstance(t4.get(k), list)]
    for nz in ("0.4", "0.6", "0.2", "0.8"):
        m = f"{model} {nz} nozzle"
        if m not in T: continue
        t, dflt = T[m]; per = {k: len(t[k]) for k in out["perFilament"]}; own = len(t["filament_extruder_variant"]); o = out["nozzles"][nz] = {"processes": {}, "filaments": {}}
        o["template"] = {k: v for k, v in t.items() if t4.get(k) != v}
        ok = compat(PROC, m); d0 = PROC[dflt]
        out.setdefault("processKeys", sorted(k for k in d0 if k in t and k not in SKIP))
        for mode, wanted in MODES[nz].items():
            n = next((p for w in wanted for p in ok if p.startswith(w + " @")), dflt); d = {}
            for k, v in PROC[n].items():
                if k in SKIP or k not in t or norm(v) == norm(d0.get(k)): continue
                if isinstance(t[k], list) and len(t[k]) != len(v if isinstance(v, list) else [v]): v = [str(v[0] if isinstance(v, list) else v)] * len(t[k])
                d[k] = v
            o["processes"][mode] = {"name": n, "set": d}
        for n in sorted(compat(FIL, m), key=lambda n: ("Basic" not in n and "HF" not in n, n.startswith("Generic"), n)):
            mat, alias = material(n), n.split(" @")[0]
            if not (mat or alias in SUPPORTS) or alias in o["filaments"]: continue
            p = {"pre_start_fan_time": ["0"], "fins_extrude_safe_temp": ["0"], **X[m][n], **FIL[n]}; s = {}  # Bambu Studio uses 0 when a profile has neither
            # Nozzle types this filament has values for. Some TPU profiles know one more type than the printer's other filaments.
            kinds = p.get("filament_extruder_variant", []); kinds = kinds if isinstance(kinds, list) and len(kinds) > own else t["filament_extruder_variant"]
            for k, l in per.items():
                v = p.get(k, t[k][:l]); v = v if isinstance(v, list) else [v]
                if k == "filament_extruder_variant": s[k] = kinds; continue
                if l == own > 1: l = len(kinds)
                s[k] = v if len(v) == l else (v * l)[:l] if len(v) in (1, l) or len(v) < l else v[:l]
            s["filament_settings_id"], s["filament_ids"] = [n], [p.get("filament_id", "")]
            if base is None: base = s; out["filamentBase"] = s
            o["filaments"][alias] = {k: v for k, v in s.items() if base.get(k) != v}
    return out


def main():
    data = f"{ROOT}/web/data"; os.makedirs(data, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        cube(f"{tmp}/cube.stl")
        with ThreadPoolExecutor(5) as ex: T = dict(ex.map(lambda m: template(tmp, m), MACH)); X = dict(zip(MACH, ex.map(lambda m: studio_values(tmp, m, usable(m)), MACH)))
    index = []
    for model in sorted({m.rsplit(" ", 2)[0] for m in MACH}):
        o = build(model, T, X); slug = model.replace("Bambu Lab ", "").lower().replace(" ", "-")
        json.dump(o, open(f"{data}/{slug}.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        index.append({"slug": slug, "name": model})
        print(model, os.path.getsize(f"{data}/{slug}.json") // 1024, "KB", "E", o["extruders"], "reach", o["reach"],
              {nz: [p["name"].split(" @")[0] for p in v["processes"].values()] for nz, v in o["nozzles"].items()}, {nz: len(v["filaments"]) for nz, v in o["nozzles"].items()})
    json.dump(index, open(f"{data}/index.json", "w"), indent=1)


if __name__ == "__main__": main()
