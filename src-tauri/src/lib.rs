use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenPathsPayload { paths: Vec<String> }

#[derive(Default)]
struct LaunchState { paths: Mutex<Vec<String>> }

#[derive(Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
    kind: &'static str,
}

fn launch_paths_from_args<I, S>(args: I, cwd: Option<&str>) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let base = cwd.map(PathBuf::from).or_else(|| std::env::current_dir().ok());
    let mut paths = Vec::new();
    for (index, value) in args.into_iter().enumerate() {
        if index == 0 { continue; }
        let raw = value.as_ref().trim().trim_matches('"');
        if raw.is_empty() || raw.starts_with('-') { continue; }
        let candidate = PathBuf::from(raw);
        let absolute = if candidate.is_absolute() { candidate } else if let Some(base) = &base { base.join(candidate) } else { candidate };
        if absolute.is_file() || absolute.is_dir() {
            let normalized = clean_path(&absolute.canonicalize().unwrap_or(absolute));
            if !paths.iter().any(|item| item == &normalized) { paths.push(normalized); }
        }
    }
    paths
}

// canonicalize() on Windows returns "\\?\C:\..."; strip it so paths look normal.
fn clean_path(p: &Path) -> String {
    let s = p.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
}

// ---------- Commands used by ashpad.js ----------

#[tauri::command]
fn get_launch_paths(state: tauri::State<LaunchState>) -> Result<Vec<String>, String> {
    let mut paths = state.paths.lock().map_err(|_| "Launch path state unavailable")?;
    Ok(std::mem::take(&mut *paths))
}

#[tauri::command]
fn pick_file() -> Option<String> {
    rfd::FileDialog::new().pick_file().map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn pick_folder() -> Option<String> {
    rfd::FileDialog::new().pick_folder().map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn pick_save_file(suggested_name: String) -> Option<String> {
    rfd::FileDialog::new()
        .set_file_name(&suggested_name)
        .save_file()
        .map(|p| p.to_string_lossy().to_string())
}

// Opens UTF-8 (with or without BOM), UTF-16 LE/BE, and old Windows (ANSI/1252) files.
// Saving always writes UTF-8.
#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.contains(&0) && !looks_utf16(&bytes) {
        return Err("This looks like a binary file, not text.".into());
    }
    Ok(decode_text(&bytes))
}

fn looks_utf16(b: &[u8]) -> bool {
    b.starts_with(&[0xFF, 0xFE]) || b.starts_with(&[0xFE, 0xFF])
}

fn decode_text(b: &[u8]) -> String {
    if let Some(rest) = b.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(rest).into_owned();
    }
    if b.starts_with(&[0xFF, 0xFE]) {
        return encoding_rs::UTF_16LE.decode_without_bom_handling(&b[2..]).0.into_owned();
    }
    if b.starts_with(&[0xFE, 0xFF]) {
        return encoding_rs::UTF_16BE.decode_without_bom_handling(&b[2..]).0.into_owned();
    }
    match std::str::from_utf8(b) {
        Ok(s) => s.to_string(),
        Err(_) => encoding_rs::WINDOWS_1252.decode_without_bom_handling(b).0.into_owned(),
    }
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    fs::write(path, contents).map_err(|e| e.to_string())
}

// "Changed on disk?" check: last-modified time + size, or None if the file is gone.
#[tauri::command]
fn file_stamp(path: String) -> Option<String> {
    let meta = fs::metadata(&path).ok()?;
    if !meta.is_file() { return None; }
    let ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Some(format!("{}:{}", ms, meta.len()))
}

#[tauri::command]
fn is_dir(path: String) -> bool {
    Path::new(&path).is_dir()
}

// settings.json / theme.json live in the app's config folder (%APPDATA%\com.ashishrai.ashpad).
#[derive(Serialize)]
struct ConfigFile { path: String, exists: bool }

#[tauri::command]
fn config_path(app: tauri::AppHandle, name: String) -> Result<ConfigFile, String> {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err("Invalid config file name.".into());
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let p = dir.join(&name);
    Ok(ConfigFile { exists: p.is_file(), path: p.to_string_lossy().to_string() })
}

// Explorer: read ONE folder level. Sub-folders are read only when expanded.
#[tauri::command]
fn list_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let mut out = Vec::new();
    for entry in fs::read_dir(&path).map_err(|e| e.to_string())? {
        let Ok(entry) = entry else { continue };
        let p = entry.path();
        let Ok(meta) = fs::metadata(&p) else { continue };
        out.push(DirEntryInfo {
            name: entry.file_name().to_string_lossy().to_string(),
            path: p.to_string_lossy().to_string(),
            kind: if meta.is_dir() { "directory" } else { "file" },
        });
    }
    Ok(out)
}

// ---------- Fonts installed on this PC (for Settings → Font) ----------

#[derive(Serialize)]
struct FontInfo { name: String, mono: bool }

// Read only when the Font list is opened, so startup isn't affected.
#[tauri::command]
async fn list_fonts() -> Vec<FontInfo> {
    let mut db = fontdb::Database::new();
    db.load_system_fonts();
    let mut map: std::collections::BTreeMap<String, bool> = std::collections::BTreeMap::new();
    for face in db.faces() {
        if let Some((name, _)) = face.families.first() {
            if name.starts_with('@') || name.trim().is_empty() { continue; }
            let e = map.entry(name.clone()).or_insert(false);
            *e = *e || face.monospaced;
        }
    }
    let mut out: Vec<FontInfo> = map.into_iter().map(|(name, mono)| FontInfo { name, mono }).collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

// ---------- Explorer file actions ----------

// New empty file. Fails if anything with that name already exists.
#[tauri::command]
fn create_file(path: String) -> Result<(), String> {
    if Path::new(&path).exists() {
        return Err("A file or folder with that name already exists.".into());
    }
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_dir(path: String) -> Result<(), String> {
    if Path::new(&path).exists() {
        return Err("A file or folder with that name already exists.".into());
    }
    fs::create_dir(&path).map_err(|e| e.to_string())
}

// Rename in place. A case-only change (a.txt -> A.txt) is allowed.
#[tauri::command]
fn rename_path(from: String, to: String) -> Result<(), String> {
    let case_only = from.to_lowercase() == to.to_lowercase();
    if !case_only && Path::new(&to).exists() {
        return Err("A file or folder with that name already exists.".into());
    }
    fs::rename(&from, &to).map_err(|e| e.to_string())
}

// Moves to the Recycle Bin (never a permanent delete). Runs off the UI thread.
#[tauri::command]
async fn trash_path(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|e| e.to_string())
}

// Opens Windows Explorer with the file or folder selected.
#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", path))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("Only available on Windows.".into())
    }
}

// Opens a web link (About → GitHub) in the default browser. Only https links are accepted.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") || url.contains('"') || url.chars().any(char::is_whitespace) {
        return Err("Only https links can be opened.".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(&url)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        Err("Only available on Windows.".into())
    }
}

// ---------- "Open with" file types (Settings → File types) ----------
// Adds or removes ashPad from a file type's "Open with" list (current user only), and lists
// those types on ashPad's page in Settings > Default apps. Windows only lets the USER pick
// the default app, so ashPad never sets it. Script/executable types are refused.
const PROGID: &str = "ashPad.OpenWith";
const CAPS: &str = r"Software\ashPad\Capabilities";
const BLOCKED_TYPES: &[&str] = &[
    ".exe", ".com", ".bat", ".cmd", ".ps1", ".psm1", ".psd1", ".vbs", ".vbe", ".jse", ".wsf", ".wsh",
    ".reg", ".msi", ".msp", ".msc", ".lnk", ".url", ".scr", ".pif", ".cpl", ".hta", ".dll", ".sys",
    ".appx", ".msix", ".application", ".gadget", ".inf", ".scf",
];

fn valid_type(ext: &str) -> bool {
    let e = ext.to_ascii_lowercase();
    e.len() >= 2 && e.len() <= 24 && e.starts_with('.')
        && e[1..].chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '+')
        && !BLOCKED_TYPES.contains(&e.as_str())
}

#[cfg(windows)]
mod openwith {
    use windows_sys::Win32::System::Registry::{
        RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_ANY,
    };
    fn w(s: &str) -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() }
    pub fn set(key: &str, name: &str, value: &str) -> Result<(), String> {
        let (k, n, v) = (w(key), w(name), w(value));
        let r = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, k.as_ptr(), n.as_ptr(), REG_SZ, v.as_ptr() as *const _, (v.len() * 2) as u32) };
        if r == 0 { Ok(()) } else { Err(format!("Registry error {r} at {key}")) }
    }
    pub fn delete(key: &str, name: &str) -> Result<(), String> {
        let (k, n) = (w(key), w(name));
        let r = unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, k.as_ptr(), n.as_ptr()) };
        if r == 0 || r == 2 || r == 3 { Ok(()) } else { Err(format!("Registry error {r} at {key}")) } // 2/3 = already gone
    }
    pub fn exists(key: &str, name: &str) -> bool {
        let (k, n) = (w(key), w(name));
        unsafe { RegGetValueW(HKEY_CURRENT_USER, k.as_ptr(), n.as_ptr(), RRF_RT_ANY, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut()) == 0 }
    }
}

// Which of these types currently list ashPad in "Open with".
#[tauri::command]
fn get_open_with(types: Vec<String>) -> Vec<String> {
    #[cfg(windows)]
    {
        types.into_iter()
            .filter(|t| valid_type(t) && openwith::exists(&format!(r"Software\Classes\{t}\OpenWithProgids"), PROGID))
            .collect()
    }
    #[cfg(not(windows))]
    { let _ = types; Vec::new() }
}

#[tauri::command]
fn set_open_with(add: Vec<String>, remove: Vec<String>) -> Result<(), String> {
    #[cfg(windows)]
    {
        if add.iter().chain(remove.iter()).any(|t| !valid_type(t)) {
            return Err("That file type can't be used.".into());
        }
        // Register ashPad itself (same keys as the installer), so this also works after a move.
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe_s = clean_path(&exe);
        let file = exe.file_name().and_then(|n| n.to_str()).ok_or("Unknown app name")?.to_string();
        let app = format!(r"Software\Classes\Applications\{file}");
        let cmd = format!("\"{exe_s}\" \"%1\"");
        let icon = format!("{exe_s},0");
        if !add.is_empty() {
            openwith::set(&app, "FriendlyAppName", "ashPad")?;
            openwith::set(&format!(r"{app}\DefaultIcon"), "", &icon)?;
            openwith::set(&format!(r"{app}\shell\open\command"), "", &cmd)?;
            let pid = format!(r"Software\Classes\{PROGID}");
            openwith::set(&pid, "", "ashPad document")?;
            openwith::set(&pid, "FriendlyTypeName", "ashPad document")?;
            openwith::set(&format!(r"{pid}\DefaultIcon"), "", &icon)?;
            openwith::set(&format!(r"{pid}\shell\open\command"), "", &cmd)?;
            // "Registered application": gives ashPad its own page in Settings > Default apps.
            openwith::set(CAPS, "ApplicationName", "ashPad")?;
            openwith::set(CAPS, "ApplicationDescription", "A fast, minimal code and text editor.")?;
            openwith::set(CAPS, "ApplicationIcon", &icon)?;
            openwith::set(r"Software\RegisteredApplications", "ashPad", CAPS)?;
        }
        for t in &add {
            openwith::set(&format!(r"Software\Classes\{t}\OpenWithProgids"), PROGID, "")?;
            openwith::set(&format!(r"{app}\SupportedTypes"), t, "")?;
            openwith::set(&format!(r"{CAPS}\FileAssociations"), t, PROGID)?;
        }
        for t in &remove {
            openwith::delete(&format!(r"Software\Classes\{t}\OpenWithProgids"), PROGID)?;
            openwith::delete(&format!(r"{app}\SupportedTypes"), t)?;
            openwith::delete(&format!(r"{CAPS}\FileAssociations"), t)?;
        }
        Ok(())
    }
    #[cfg(not(windows))]
    { let _ = (add, remove); Err("Only available on Windows.".into()) }
}

// Opens ashPad's page in Settings > Default apps, where the user picks which types ashPad opens.
#[tauri::command]
fn open_default_apps() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg("ms-settings:defaultapps?registeredAppUser=ashPad")
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    { Err("Only available on Windows.".into()) }
}

// ---------- Window look (Windows 11) ----------
// The window has no native frame. Ask Windows for its standard rounded corners
// (the roundest it allows) and remove the 1px coloured border it draws around them.
// Windows 10 ignores both requests; maximized windows are square, as usual.
#[cfg(windows)]
fn style_window(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
    };
    let Ok(h) = window.hwnd() else { return };
    let hwnd = h.0 as _;
    let corners: i32 = DWMWCP_ROUND as i32;
    let no_border: u32 = 0xFFFF_FFFE; // DWMWA_COLOR_NONE; replaced by the frame colour as soon as the theme loads
    unsafe {
        DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE as u32, &corners as *const i32 as *const _, 4);
        DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR as u32, &no_border as *const u32 as *const _, 4);
    }
}

#[cfg(not(windows))]
fn style_window(_window: &tauri::WebviewWindow) {}

// ---------- Windows accent colour ("Windows accent" theme) ----------
// HKCU\Software\Microsoft\Windows\DWM\AccentColor, stored as 0xAABBGGRR.
#[cfg(windows)]
fn windows_accent() -> Option<u32> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    let w = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (key, name) = (w(r"Software\Microsoft\Windows\DWM"), w("AccentColor"));
    let mut data: u32 = 0;
    let mut size: u32 = 4;
    let r = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), RRF_RT_REG_DWORD, std::ptr::null_mut(),
            &mut data as *mut u32 as *mut _, &mut size)
    };
    if r == 0 { Some(data) } else { None }
}

#[cfg(not(windows))]
fn windows_accent() -> Option<u32> { None }

// "#rrggbb", or None if Windows has no accent colour stored.
#[tauri::command]
fn get_accent_color() -> Option<String> {
    windows_accent().map(|v| format!("#{:02x}{:02x}{:02x}", v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff))
}

// ---------- Window edge experiments (hidden settings.json key "devWindowBorder") ----------
// Windows draws a thin line (the accent colour, while focused) along the top of this frameless
// window. The default ("auto") paints both the border and the caption colour in the theme's frame
// colour, so the line blends into the title bar and the shadow and rounded corners stay. The other
// modes are kept for testing; the choice is re-applied whenever the window gets focus.
//   auto          border + caption in the frame colour (default; same as frameColor + captionColor)
//   windows       Windows' own border colour (shows the accent line)
//   frameColor    border in the theme's frame colour
//   accent        border in the Windows accent colour (all four sides)
//   captionColor  border in the frame colour, caption colour = frame colour
//   bottomMargin  DWM frame margin moved from the top to the bottom edge
//   zeroMargin    no DWM frame margin (may remove the shadow)
//   noShadow      no window shadow (may also remove the rounded corners)
struct BorderState(Mutex<(String, u32)>); // mode, frame colour as COLORREF (0x00BBGGRR)

#[cfg(windows)]
fn apply_border(window: &tauri::WebviewWindow, mode: &str, frame: u32, set_shadow: bool) {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmExtendFrameIntoClientArea, DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR,
    };
    use windows_sys::Win32::UI::Controls::MARGINS;
    const COLOR_DEFAULT: u32 = 0xFFFF_FFFF; // DWMWA_COLOR_DEFAULT
    const COLOR_NONE: u32 = 0xFFFF_FFFE; // DWMWA_COLOR_NONE
    if set_shadow {
        let _ = window.set_shadow(mode != "noShadow"); // also restores Tauri's own frame margins
    }
    let Ok(h) = window.hwnd() else { return };
    let hwnd = h.0 as _;
    let border: u32 = match mode {
        "windows" => COLOR_DEFAULT,
        "accent" => windows_accent().map(|v| v & 0x00FF_FFFF).unwrap_or(COLOR_DEFAULT),
        "bottomMargin" | "zeroMargin" | "noShadow" => COLOR_NONE,
        _ => frame, // auto, frameColor, captionColor
    };
    let caption: u32 = match mode {
        "auto" | "frameColor" | "captionColor" => frame,
        _ => COLOR_DEFAULT,
    };
    let margins = match mode {
        "bottomMargin" => Some(MARGINS { cxLeftWidth: 0, cxRightWidth: 0, cyTopHeight: 0, cyBottomHeight: 1 }),
        "zeroMargin" => Some(MARGINS { cxLeftWidth: 0, cxRightWidth: 0, cyTopHeight: 0, cyBottomHeight: 0 }),
        _ => None,
    };
    unsafe {
        DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR as _, &border as *const u32 as *const _, 4);
        DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR as _, &caption as *const u32 as *const _, 4);
        if let Some(m) = margins {
            DwmExtendFrameIntoClientArea(hwnd, &m);
        }
    }
}

#[cfg(not(windows))]
fn apply_border(_window: &tauri::WebviewWindow, _mode: &str, _frame: u32, _set_shadow: bool) {}

#[tauri::command]
fn set_window_border(window: tauri::WebviewWindow, state: tauri::State<BorderState>, mode: String, frame: String) -> Result<(), String> {
    let c = frame.trim().trim_start_matches('#');
    let n = if c.len() == 6 { u32::from_str_radix(c, 16).unwrap_or(0x17151b) } else { 0x17151b };
    let colorref = ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff); // RRGGBB -> 0x00BBGGRR
    if let Ok(mut s) = state.0.lock() { *s = (mode.clone(), colorref); }
    apply_border(&window, &mode, colorref, true);
    Ok(())
}

// Window placement rules:
// - First launch: 80% of the screen, centred.
// - Later launches: the saved size/position, but never bigger than the screen
//   and never off-screen (e.g. after a monitor was unplugged or resolution changed).
// - A saved maximized state is left alone.
fn place_main_window(window: &tauri::WebviewWindow, first_launch: bool) {
    if !first_launch && window.is_maximized().unwrap_or(false) { return; }
    // If the saved position is on a monitor that no longer exists, use the primary one.
    let on_screen_monitor = window.current_monitor().ok().flatten();
    let off_screen = on_screen_monitor.is_none();
    let monitor = match on_screen_monitor.or_else(|| window.primary_monitor().ok().flatten()) {
        Some(m) => m,
        None => return,
    };
    let screen = *monitor.size();
    let origin = *monitor.position();
    if screen.width == 0 || screen.height == 0 { return; }
    let center = |w: u32, h: u32| {
        let x = origin.x + (screen.width.saturating_sub(w) / 2) as i32;
        let y = origin.y + (screen.height.saturating_sub(h) / 2) as i32;
        PhysicalPosition::new(x, y)
    };
    if first_launch {
        let _ = window.unmaximize();
        let w = screen.width * 80 / 100;
        let h = screen.height * 80 / 100;
        let _ = window.set_size(PhysicalSize::new(w, h));
        let _ = window.set_position(center(w, h));
        return;
    }
    let size = match window.outer_size() { Ok(s) => s, Err(_) => return };
    // Leave room for the taskbar.
    let max_w = screen.width;
    let max_h = screen.height * 95 / 100;
    let too_big = size.width > max_w || size.height > max_h;
    let w = size.width.min(max_w);
    let h = size.height.min(max_h);
    // The title bar (top 40px) must be reachable, or the window can't be dragged or closed.
    let pos = window.outer_position().unwrap_or(origin);
    let title_hidden = pos.y < origin.y
        || pos.y > origin.y + screen.height as i32 - 80
        || pos.x + (w as i32) < origin.x + 120
        || pos.x > origin.x + screen.width as i32 - 120;
    if too_big { let _ = window.set_size(PhysicalSize::new(w, h)); }
    if too_big || off_screen || title_hidden { let _ = window.set_position(center(w, h)); }
}

fn has_saved_window_state(app: &tauri::App) -> bool {
    match app.path().app_config_dir() {
        Ok(dir) => dir.join(".window-state.json").exists() || dir.join("window-state.json").exists(),
        Err(_) => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_paths = launch_paths_from_args(std::env::args(), None);
    tauri::Builder::default()
        // Keep single-instance first so a second launch hands its files to this window.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let paths = launch_paths_from_args(args, Some(&cwd));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            if !paths.is_empty() {
                let _ = app.emit("ashpad-open-paths", OpenPathsPayload { paths });
            }
        }))
        // Remember window size/position/maximized.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .manage(LaunchState { paths: Mutex::new(startup_paths) })
        .manage(BorderState(Mutex::new(("auto".into(), 0x001b1f1e))))
        .setup(|app| {
            let first_launch = !has_saved_window_state(app);
            if let Some(window) = app.get_webview_window("main") {
                style_window(&window);
                place_main_window(&window, first_launch);
                // Windows can redraw the frame when the window is activated: re-apply the edge setting.
                let handle = app.handle().clone();
                let w = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::Focused(true) = event {
                        let current = match handle.try_state::<BorderState>() {
                            Some(state) => {
                                let value = state.0.lock().ok().map(|guard| (*guard).clone());
                                value
                            }
                            None => None,
                        };
                        if let Some((mode, frame)) = current {
                            apply_border(&w, &mode, frame, false);
                        }
                    }
                });
                let _ = window.show();
                let _ = window.set_focus();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_launch_paths,
            pick_file,
            pick_folder,
            pick_save_file,
            read_text_file,
            write_text_file,
            is_dir,
            list_dir,
            create_file,
            create_dir,
            rename_path,
            trash_path,
            reveal_in_explorer,
            list_fonts,
            config_path,
            open_url,
            file_stamp,
            get_open_with,
            set_open_with,
            open_default_apps,
            get_accent_color,
            set_window_border
        ])
        .run(tauri::generate_context!())
        .expect("error while running ashPad");
}
