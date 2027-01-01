"""Opens the app in a browser engine and goes through its screens with the built-in test piece.
Needs Python with playwright, and Node.js. Usage: python tools/ui_test.py [webkit|chromium|msedge]"""
import base64, functools, http.server, io, json, os, subprocess, sys, tempfile, threading, zipfile
from playwright.sync_api import sync_playwright
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); engine = (sys.argv[1:] or ["webkit"])[0]; bad = []


def check(name, ok, info=""):
    print("ok  " if ok else "BAD ", name, info)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}
    def log_message(self, *a): pass


# Stands in for the desktop program: every slice takes two hours and 100 g.
z = io.BytesIO()
with zipfile.ZipFile(z, "w") as f: f.writestr("Metadata/slice_info.config", '<config><plate><metadata key="prediction" value="7200"/><metadata key="weight" value="100"/><filament id="1" type="PLA" used_g="90"/><filament id="2" type="PETG" used_g="10"/></plate></config>')
FAKE = "window.calls=[];window.__TAURI__={core:{invoke:async c=>{calls.push(c);if(c==='slice')return Uint8Array.from(atob('%s'),x=>x.charCodeAt()).buffer;if(c==='open_project')return '/x/MakeTech 3MF/a.3mf'}}}" % base64.b64encode(z.getvalue()).decode()
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory="web")); threading.Thread(target=srv.serve_forever, daemon=True).start()
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    model = os.path.join(tmp, "piece.3mf"); subprocess.run(["node", "tools/convert-cli.mjs", "piece", model], check=True, capture_output=True)
    b = pw.chromium.launch(channel="msedge") if engine == "msedge" else getattr(pw, engine).launch()
    for desktop in (False, True):
        errs = []; g = b.new_context(viewport={"width": 1180, "height": 860}, accept_downloads=True).new_page(); g.set_default_timeout(15000)
        g.on("pageerror", lambda e: errs.append(str(e))); g.add_init_script("localStorage['mt3mf-last']='{\"seen\":true}'" + (";" + FAKE if desktop else "")); g.goto(f"http://localhost:{srv.server_port}/")
        g.wait_for_function("document.querySelector('#filament').options.length>0"); g.set_input_files("#file", model); g.wait_for_function("!document.querySelector('.t [data-run]').disabled"); g.wait_for_timeout(1500)
        check("preview", not g.inner_text("#stageMsg"), g.inner_text("#stageMsg")); check("dark or light colours", g.evaluate("getComputedStyle(document.body).backgroundColor") != "rgba(0, 0, 0, 0)")
        if desktop:
            g.click("#calc"); g.wait_for_selector(".tot"); check("cost", True, g.inner_text(".tot").replace("\n", " ")); g.click(".t [data-run]"); g.wait_for_function("document.querySelector('#msg').textContent.includes('MakeTech 3MF')"); check("opens the project", "open_project" in g.evaluate("calls"))
        else:
            with g.expect_download() as d: g.click(".t [data-run]")
            c = json.loads(zipfile.ZipFile(d.value.path()).read("Metadata/project_settings.config")); check("converted file", c["printer_model"] == "Bambu Lab H2D", d.value.suggested_filename)
        sw = lambda: [g.is_checked("#swap"), g.is_checked("#bottom"), g.is_visible("#ctNeed"), g.is_visible("#iface")]; mat = lambda m: (g.click(f"#mat label:has(#mat-{m})"), g.wait_for_timeout(200)); start = sw()
        check("PLA contact on", start == [True, True, False, True], start); mat("ABS"); check("ABS contact starts off, with a message", sw() == [False, False, True, True], g.inner_text("#ctNeed"))
        g.check("#bottom", force=True); check("ABS contact can be turned on", sw() == [True, True, True, True], sw()); mat("PETG"); g.uncheck("#bottom", force=True); mat("ABS"); check("ABS keeps its own choice", sw() == [True, True, True, True], sw())
        g.uncheck("#swap", force=True); mat("PETG"); check("PETG keeps its own choice", sw() == [True, False, False, True], sw()); g.check("#bottom", force=True); mat("PLA"); check("PLA contact is back", sw() == start, sw())
        kind = lambda k: (g.click(f"#support label:has(#support-{k})"), g.wait_for_timeout(500), (g.inner_text("#legend"), g.locator("#view").screenshot()))[2]
        switched = kind("tree")[0]; check("tree on the model becomes normal", "Normal support" in switched and "instead of tree" in switched, switched.replace("\n", " ")); g.uncheck("#bottom", force=True); tree, normal = kind("tree"), kind("normal")
        check("tree and normal look different", "Tree support" in tree[0] and "Normal support" in normal[0] and tree[1] != normal[1]); kind("author"); g.check("#bottom", force=True)
        for v in ("test", "fix", "help", "queue"): g.click(f"#nav [data-view={v}]"); g.wait_for_timeout(700); check(v, g.is_visible("#v-" + v) and g.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
        g.click("#aboutOpen"); g.wait_for_timeout(700); check("about", g.is_visible("#about") and json.load(open("web/version.json"))["version"] in g.inner_text("#abVer") and g.is_visible("#abCheck") == desktop, g.inner_text("#abVer")); g.click("#abNew"); check("what's new", g.is_visible("#abList li"))
        check("report link", "issues/new?body=" in g.get_attribute("#abBug", "href")); g.screenshot(path=f"ui-about-{'desktop' if desktop else 'web'}.png"); g.click("#abClose"); check("about closes", not g.is_visible("#about"))
        g.screenshot(path=f"ui-{'desktop' if desktop else 'web'}.png", full_page=True); check("no errors", not errs, errs)
    b.close()
print("problems:", bad); sys.exit(bool(bad))
