#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// Desktop shell: the same web app, plus what a web page cannot do:
// choose where to save, slice with the installed Bambu Studio, open the result in it, and open links.
use std::{fs, path::{Path, PathBuf}, process::{Command, Stdio}, sync::atomic::{AtomicUsize, Ordering}, thread, time::{Duration, Instant}};
use tauri::{ipc::{InvokeBody, Request, Response}, AppHandle, Manager};

/// Goes up when the user stops the running checks.
static STOPS: AtomicUsize = AtomicUsize::new(0);
const PAGES: [&str; 2] = ["https://github.com/kmanou/maketech-3mf-converter", "https://www.maketech.eu"];

#[cfg(target_os = "macos")]
fn studio() -> Option<PathBuf> {
    let home = std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Applications"));
    std::iter::once(PathBuf::from("/Applications")).chain(home)
        .map(|d| d.join("BambuStudio.app/Contents/MacOS/BambuStudio")).find(|p| p.is_file())
}

#[cfg(not(target_os = "macos"))]
fn studio() -> Option<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].iter().filter_map(|k| std::env::var_os(k))
        .flat_map(|d| [PathBuf::from(&d).join("Bambu Studio"), PathBuf::from(&d).join("Programs").join("Bambu Studio")])
        .map(|d| d.join("bambu-studio.exe")).find(|p| p.is_file())
}

/// Opens a project in Bambu Studio's window.
fn show(exe: &Path, project: &Path) -> Result<(), String> {
    // On a Mac the app bundle has to be started by the system, not by its inner program.
    #[cfg(target_os = "macos")]
    let mut cmd = { let mut c = Command::new("open"); c.arg("-a").arg(exe.ancestors().nth(3).ok_or("noStudio")?); c };
    #[cfg(not(target_os = "macos"))]
    let mut cmd = Command::new(exe);
    cmd.arg(project).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn hidden(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }
    cmd
}

fn body<'a>(req: &'a Request<'_>) -> Result<&'a [u8], String> {
    match req.body() { InvokeBody::Raw(b) => Ok(b), _ => Err("failed".into()) }
}

/// %XX decoding of the suggested file name; path separators and reserved characters become "_".
fn file_name(raw: &str) -> String {
    let (b, mut out, mut i) = (raw.as_bytes(), Vec::new(), 0);
    while i < b.len() {
        let hex = if b[i] == b'%' { raw.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) } else { None };
        match hex { Some(v) => { out.push(v); i += 3 } None => { out.push(b[i]); i += 1 } }
    }
    String::from_utf8_lossy(&out).chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect()
}

fn suggested(req: &Request<'_>) -> String { file_name(req.headers().get("x-name").and_then(|v| v.to_str().ok()).unwrap_or("model.3mf")) }

/// A name that is not taken yet: "a.3mf", "a (2).3mf", ...
fn free_path(dir: &Path, name: &str) -> PathBuf {
    let stem = name.strip_suffix(".3mf").unwrap_or(name);
    (1..).map(|n| dir.join(if n == 1 { format!("{stem}.3mf") } else { format!("{stem} ({n}).3mf") })).find(|p| !p.exists()).unwrap()
}

/// Saves the project in Documents\MakeTech 3MF and opens it in Bambu Studio. It is never sent to a printer.
#[tauri::command]
async fn open_project(app: AppHandle, req: Request<'_>) -> Result<String, String> {
    let exe = studio().ok_or("noStudio")?;
    let dir = app.path().document_dir().map_err(|e| e.to_string())?.join("MakeTech 3MF");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = free_path(&dir, &suggested(&req));
    fs::write(&path, body(&req)?).map_err(|e| e.to_string())?;
    show(&exe, &path)?;
    Ok(path.to_string_lossy().into_owned())
}

/// Asks where to save. Returns the path, or null when the user cancels.
#[tauri::command]
async fn save_file(req: Request<'_>) -> Result<Option<String>, String> {
    let name = suggested(&req);
    let ext = if name.ends_with(".zip") { "zip" } else if name.ends_with(".pdf") { "pdf" } else { "3mf" };
    let data = body(&req)?.to_vec();
    let Some(file) = rfd::AsyncFileDialog::new().set_file_name(&name).add_filter(ext, &[ext]).save_file().await else { return Ok(None) };
    fs::write(file.path(), data).map_err(|e| e.to_string())?;
    Ok(Some(file.path().to_string_lossy().into_owned()))
}

/// Slices the project with Bambu Studio's own command line and returns the sliced .3mf.
#[tauri::command]
async fn slice(req: Request<'_>) -> Result<Response, String> {
    let data = body(&req)?.to_vec();
    tauri::async_runtime::spawn_blocking(move || run_slice(&data)).await.map_err(|e| e.to_string())?.map(Response::new)
}

#[tauri::command]
fn cancel_slice() { STOPS.fetch_add(1, Ordering::SeqCst); }

/// Bambu Studio's own error text, when it left one.
fn reason(json: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    if v["return_code"].as_i64()? == 0 { return None }
    Some(format!("slice:{}", v["error_string"].as_str()?))
}

fn run_slice(data: &[u8]) -> Result<Vec<u8>, String> {
    let exe = studio().ok_or("noStudio")?;
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let input = dir.path().join("in.3mf");
    fs::write(&input, data).map_err(|e| e.to_string())?;
    let mut child = hidden(Command::new(exe).args(["--debug", "1", "--slice", "0", "--outputdir"]).arg(dir.path())
        .args(["--export-3mf", "out.3mf"]).arg(&input).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()))
        .spawn().map_err(|e| e.to_string())?;
    let (start, stops) = (Instant::now(), STOPS.load(Ordering::SeqCst));
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if start.elapsed() > Duration::from_secs(600) { let _ = child.kill(); let _ = child.wait(); return Err("sliceTimeout".into()) }
        if STOPS.load(Ordering::SeqCst) != stops { let _ = child.kill(); let _ = child.wait(); return Err("sliceCancelled".into()) }
        thread::sleep(Duration::from_millis(200));
    }
    if let Some(e) = fs::read_to_string(dir.path().join("result.json")).ok().and_then(|s| reason(&s)) { return Err(e) }
    fs::read(dir.path().join("out.3mf")).map_err(|_| "sliceFailed".into())
}

#[tauri::command]
fn open_in_studio(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.is_file() || p.extension().and_then(|e| e.to_str()) != Some("3mf") { return Err("failed".into()) }
    show(&studio().ok_or("noStudio")?, p)
}

fn allowed(url: &str) -> bool {
    PAGES.iter().any(|p| url.strip_prefix(p).is_some_and(|r| r.is_empty() || r.starts_with('/'))) && url.chars().all(|c| c.is_ascii_alphanumeric() || ":/.-_?=&%".contains(c))
}

/// Opens one of this project's own pages in the default browser.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    if !allowed(&url) { return Err("failed".into()) }
    let (cmd, args) = if cfg!(target_os = "macos") { ("open", vec![url.as_str()]) } else { ("rundll32", vec!["url.dll,FileProtocolHandler", &url]) };
    Command::new(cmd).args(args).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn main() {
    let app = tauri::Builder::default();
    // On a Mac "About" is in the app's own menu and opens the same window as the button.
    #[cfg(target_os = "macos")]
    let app = app.menu(|h| {
        use tauri::menu::{Menu, MenuItem, MenuItemKind};
        let menu = Menu::default(h)?;
        if let Some(MenuItemKind::Submenu(first)) = menu.items()?.into_iter().next() {
            first.remove_at(0)?;
            first.insert(&MenuItem::with_id(h, "about", "About MakeTech 3MF Converter", true, None::<&str>)?, 0)?;
        }
        Ok(menu)
    }).on_menu_event(|h, e| {
        if e.id().0 == "about" { if let Some(w) = h.get_webview_window("main") { let _ = w.set_focus(); let _ = w.eval("document.getElementById('aboutOpen').click()"); } }
    });
    app.invoke_handler(tauri::generate_handler![save_file, open_project, slice, cancel_slice, open_in_studio, open_link])
        .run(tauri::generate_context!()).expect("could not start");
}

#[cfg(test)]
mod tests {
    #[test]
    fn links() {
        assert!(super::allowed("https://github.com/kmanou/maketech-3mf-converter/releases/tag/v1.2.0"));
        assert!(super::allowed("https://www.maketech.eu/"));
        assert!(super::allowed("https://github.com/kmanou/maketech-3mf-converter/issues/new?body=%CE%A4%0A1.4.0%2C%20Mac"));
        assert!(!super::allowed("https://www.maketech.eu.example.com/"));
        assert!(!super::allowed("file:///C:/Windows/System32/calc.exe"));
    }
    #[test]
    fn reasons() {
        assert_eq!(super::reason(r#"{"return_code":-102,"error_string":"No."}"#).as_deref(), Some("slice:No."));
        assert_eq!(super::reason(r#"{"return_code":0,"error_string":"Success."}"#), None);
    }
    /// Slices a real project with the installed Bambu Studio: PROJECT=/full/path.3mf cargo test -- --ignored
    #[test]
    #[ignore]
    fn slices() {
        let out = super::run_slice(&std::fs::read(std::env::var("PROJECT").unwrap()).unwrap()).unwrap();
        assert!(out.starts_with(b"PK") && out.len() > 10_000);
        println!("sliced: {} bytes", out.len());
    }
    #[test]
    fn free_names() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(super::free_path(d.path(), "a.3mf"), d.path().join("a.3mf"));
        std::fs::write(d.path().join("a.3mf"), "x").unwrap();
        assert_eq!(super::free_path(d.path(), "a.3mf"), d.path().join("a (2).3mf"));
    }
    #[test]
    fn names() {
        assert_eq!(super::file_name("%CE%B1%20b.3mf"), "α b.3mf");
        assert_eq!(super::file_name("..%5C..%2Fx%"), ".._.._x%");
    }
}
