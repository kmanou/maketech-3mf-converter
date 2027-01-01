"""Makes the PDF guides in web/guide from web/guide.js, with a picture of the app in each language.
Needs Python with playwright and Microsoft Edge, and Node.js. Usage: python tools/build_guide.py"""
import functools, html, http.server, json, os, subprocess, tempfile, threading
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT); os.makedirs("web/guide", exist_ok=True)
G = json.loads(subprocess.run(["node", "--input-type=module", "-e", "import { GUIDE } from './web/guide.js'; console.log(JSON.stringify(GUIDE))"], capture_output=True, encoding="utf-8", check=True).stdout)
FOOT = {"el": "Ανεξάρτητο δωρεάν εργαλείο, χωρίς σχέση με τη Bambu Lab.", "en": "Independent free tool, not affiliated with Bambu Lab."}
CSS = """@page{size:A4;margin:0 0 16mm}*{box-sizing:border-box}body{margin:0;font:10.5pt/1.5 Inter,"Segoe UI",Arial,sans-serif;color:#1d2433}header{background:#1b365d;color:#fff;border-bottom:4px solid #ff6600;padding:9mm 16mm;display:flex;align-items:center;gap:7mm;-webkit-print-color-adjust:exact}header img{width:22mm}h1{margin:0;font-size:21pt;line-height:1.2}header p{margin:0;color:#dfe6f0}
main{padding:7mm 16mm 0}figure{margin:0 0 6mm}figure img{display:block;width:84%;margin:auto;border:1px solid #dde2ea;border-radius:3mm}ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:4mm 8mm}li.s{display:flex;gap:4mm;break-inside:avoid}.n{flex:none;width:8mm;height:8mm;border-radius:50%;background:#ff6600;font-weight:700;display:grid;place-items:center;-webkit-print-color-adjust:exact}h3{margin:.6mm 0 1mm;font-size:12pt;color:#1b365d}p{margin:0}
.more{columns:2;column-gap:8mm;padding-top:14mm;break-before:page}.more section{break-inside:avoid;margin-bottom:6mm}.more ul{margin:0;padding-left:5mm}.more li{margin-bottom:1mm}"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory="web")); threading.Thread(target=srv.serve_forever, daemon=True).start(); url = f"http://localhost:{srv.server_port}/"
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    model = os.path.join(tmp, "Test piece.3mf"); subprocess.run(["node", "tools/convert-cli.mjs", "piece", model], check=True, capture_output=True); b = pw.chromium.launch(channel="msedge")
    for lang, g in G.items():
        page = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1.5, color_scheme="light").new_page()
        page.add_init_script("localStorage['mt3mf-lang']='\"%s\"';localStorage['mt3mf-last']='{\"seen\":true}'" % lang); page.goto(url); page.wait_for_function("document.querySelector('#filament').options.length"); page.set_input_files("#file", model); page.wait_for_function("!document.querySelector('#v-queue [data-run]').disabled"); page.wait_for_timeout(1500); page.screenshot(path="web/guide/_shot.png")
        e = html.escape; steps = "".join(f'<li class="s"><span class="n">{i}</span><div><h3>{e(h)}</h3><p>{e(x)}</p></div></li>' for i, (h, x) in enumerate(g["steps"], 1)); more = "".join(f"<section><h3>{e(h)}</h3><ul>{''.join(f'<li>{e(x)}</li>' for x in l)}</ul></section>" for h, l in g["more"])
        open("web/guide/_page.html", "w", encoding="utf-8").write(f'<!DOCTYPE html><html lang="{lang}"><meta charset="utf-8"><title>MakeTech 3MF Converter: {e(g["title"])}</title><style>{CSS}</style><header><img src="../assets/app-icon.svg" alt=""><div><h1>3MF Converter</h1><p>{e(g["title"])}</p></div></header><main><figure><img src="_shot.png" alt=""></figure><ol>{steps}</ol><div class="more">{more}</div></main></html>')
        page.goto(url + "guide/_page.html"); page.wait_for_timeout(300)
        page.pdf(path=f"web/guide/MakeTech-3MF-Converter-{lang}.pdf", format="A4", prefer_css_page_size=True, print_background=True, display_header_footer=True, header_template="<span></span>", footer_template=f'<div style="font:8px Segoe UI,Arial;color:#566074;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>MakeTech · www.maketech.eu · {e(FOOT[lang])}</span><span class="pageNumber"></span></div>')
    b.close()
for f in ("_shot.png", "_page.html"): os.remove("web/guide/" + f)
