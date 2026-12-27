#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// Desktop shell: the same web app, plus three things a web page cannot do:
// choose where to save, slice with the installed Bambu Studio, and open the result in it.
use std::{fs, path::{Path, PathBuf}, process::{Command, Stdio}, thread, time::{Duration, Instant}};
use tauri::ipc::{InvokeBody, Request, Response};

fn studio() -> Option<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].iter().filter_map(|k| std::env::var_os(k))
        .flat_map(|d| [PathBuf::from(&d).join("Bambu Studio"), PathBuf::from(&d).join("Programs").join("Bambu Studio")])
        .map(|d| d.join("bambu-studio.exe")).find(|p| p.is_file())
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

/// Asks where to save. Returns the path, or null when the user cancels.
#[tauri::command]
async fn save_file(req: Request<'_>) -> Result<Option<String>, String> {
    let name = file_name(req.headers().get("x-name").and_then(|v| v.to_str().ok()).unwrap_or("model.3mf"));
    let ext = if name.ends_with(".zip") { "zip" } else { "3mf" };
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

fn run_slice(data: &[u8]) -> Result<Vec<u8>, String> {
    let exe = studio().ok_or("noStudio")?;
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let input = dir.path().join("in.3mf");
    fs::write(&input, data).map_err(|e| e.to_string())?;
    let mut child = hidden(Command::new(exe).args(["--debug", "1", "--slice", "0", "--outputdir"]).arg(dir.path())
        .args(["--export-3mf", "out.3mf"]).arg(&input).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()))
        .spawn().map_err(|e| e.to_string())?;
    let start = Instant::now();
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if start.elapsed() > Duration::from_secs(600) { let _ = child.kill(); let _ = child.wait(); return Err("sliceTimeout".into()) }
        thread::sleep(Duration::from_millis(200));
    }
    fs::read(dir.path().join("out.3mf")).map_err(|_| "sliceFailed".into())
}

#[tauri::command]
fn open_in_studio(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.is_file() || p.extension().and_then(|e| e.to_str()) != Some("3mf") { return Err("failed".into()) }
    Command::new(studio().ok_or("noStudio")?).arg(p).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default().invoke_handler(tauri::generate_handler![save_file, slice, open_in_studio])
        .run(tauri::generate_context!()).expect("could not start");
}

#[cfg(test)]
mod tests {
    #[test]
    fn names() {
        assert_eq!(super::file_name("%CE%B1%20b.3mf"), "α b.3mf");
        assert_eq!(super::file_name("..%5C..%2Fx%"), ".._.._x%");
    }
}
