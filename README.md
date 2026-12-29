<div align="center">

<img src="assets/ashpad-icon.svg" width="96" height="96" alt="ashPad icon">

# ashPad

**A fast, minimal code editor for Windows: as simple as Notepad, using the same editor component as VS Code.**

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-backend-000000?logo=rust&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-vanilla-F7DF1E?logo=javascript&logoColor=black)
![Monaco](https://img.shields.io/badge/Monaco-editor-007ACC?logo=visualstudiocode&logoColor=white)

Built with [Monaco](https://microsoft.github.io/monaco-editor/) and [Tauri](https://tauri.app/) · Vanilla JavaScript · No frameworks

</div>

<!-- Screenshot: save one as docs/screenshot.png and remove the comment markers below.
<p align="center"><img src="docs/screenshot.png" alt="ashPad screenshot" width="900"></p>
-->

---

## Why ashPad?

Notepad starts instantly but has no syntax colouring or code tools. A full IDE has those tools, but it takes longer to open and is more than you need to edit one file.

ashPad sits between them. It opens quickly, shows your file in a clean window and provides proper code editing, including syntax colouring, multiple cursors, find and replace, and error checking. It is designed for **quick viewing and editing**, not for whole projects.

## Highlights

### Editing
- **Monaco editor:** Supports syntax colouring for 80+ languages, multiple cursors, find and replace, Go to Line, bracket matching, code folding and Format Document.
- **Language help:** Suggestions, parameter hints, hover information and live error checking for JavaScript, TypeScript, JSON and CSS.
- **Smooth feel:** Smooth scrolling, an animated caret, font ligatures, the minimap and sticky scroll.
- **Text files:** Reads UTF-8, UTF-16 and older Windows (ANSI) encodings, and saves as UTF-8.

### Interface
- **Custom title bar:** Tabs sit in the title bar with the window buttons, and Windows 11 rounds the window corners.
- **Tabs:** Drag to reorder tabs, reopen closed tabs, and use right-click actions such as Close Others and Close to the Right. An accent-coloured dot marks unsaved files; hover it to close.
- **Categorised menu:** File, Edit, View and Preferences menus slide open and show scroll arrows on small windows.
- **Explorer sidebar:** A file tree that loads each folder only when it is expanded. You can create, rename and delete files, copy paths and show items in Windows Explorer. Deleted items go to the Recycle Bin.
- **Drag and drop:** Drop files onto the window to open them.
- **Status bar:** Shows the line and column, indentation, line endings and encoding, and lets you choose the language.
- **Animations:** Menus, tabs and panels animate smoothly. You can turn animations off.

### Customisation (Sublime-style)
- **`settings.json`:** Controls the editor, from fonts and rulers to the cursor style. You can also use any extra Monaco option.
- **`theme.json`:** Controls every colour in the app, including the frame, tabs, menus, editor and syntax colours.
- **Apply on save:** Both files open in ashPad. Save with `Ctrl+S` and the change applies immediately.
- **Help while editing:** Autocomplete, hover descriptions, error checking and colour swatches appear in both files.
- **Two-way sync:** Changes made in the Settings panel are written to `settings.json`, keeping your comments.
- **Font choice:** Choose any font installed on the PC from the Settings panel, or with autocomplete in `settings.json`.
- **Built-in themes:** ashPad Dark on a near-black editor, plus ashPad Light. A pure black editor background is optional for the dark theme.
- **Windows accent themes (dark and light):** Take their colours from your Windows accent colour and follow it when you change it in Personalisation. The dark one is the default; fixed Dark and Light themes are also included.
- **Searchable font picker:** Type to filter the fonts installed on the PC. Each font name is shown in its own font.

See **[docs/CONFIGURATION.md](docs/CONFIGURATION.md)** for a full reference to every setting and colour. It also includes a prompt for having an AI assistant edit the files.

### Reliability
- **Unsaved work survives:** Unsaved tabs are saved automatically while you type and restored when you reopen the app.
- **Changes from other programs:** When you return to ashPad, files changed on disk by another program reload automatically. If you have unsaved edits, ashPad asks before replacing them.
- **Single instance:** Opening another file sends it to the open window instead of starting a second copy.
- **Window position:** ashPad remembers the window's size, position and maximised state, and moves it back on screen if a monitor has been disconnected.
- **Your choice of file types:** The installer adds ashPad to Windows' **Open with** menu for `.txt`, `.js` and `.css`. You can choose more from 100+ code and text types anytime in **Settings → File types**. To make ashPad the default for a type, ashPad opens its page in Windows **Settings → Default apps**, where you choose it yourself. ashPad never changes defaults on its own, never offers script or program types such as `.bat`, `.ps1` and `.exe`, and removes every entry when you uninstall it.
- **Respects your system:** ashPad adds no right-click menu items and installs for the current user only, without administrator rights.

## Install

Download `ashPad_<version>_x64-setup.exe` from the **[latest release](../../releases/latest)** and run it. It installs for your account only, so no admin rights are needed.

> The installer is not code-signed, so Windows SmartScreen may show a warning. Select **More info → Run anyway**.

**Requirements:** Windows 10 or 11 with Microsoft Edge WebView2. WebView2 is included in Windows 11 and is installed on up-to-date Windows 10 systems.

## Keyboard shortcuts

| Action | Keys |
|---|---|
| New / Open / Save / Save As | `Ctrl+N` · `Ctrl+O` · `Ctrl+S` · `Ctrl+Shift+S` |
| Open Folder | `Ctrl+K` then `Ctrl+O` |
| Close tab / Reopen closed tab | `Ctrl+W` · `Ctrl+Shift+T` |
| Next / previous tab | `Ctrl+Tab` · `Ctrl+Shift+Tab` |
| Find / Replace / Go to Line | `Ctrl+F` · `Ctrl+H` · `Ctrl+G` |
| Format Document | `Shift+Alt+F` |
| Toggle Explorer / Word wrap | `Ctrl+B` · `Alt+Z` |
| Zoom in / out / reset | `Ctrl+=` · `Ctrl+-` · `Ctrl+0` (or `Ctrl`+mouse wheel) |
| Settings | `Ctrl+,` |
| Full screen | `F11` |

## How it's built

ashPad is intentionally small. The interface uses one HTML file, one script and one stylesheet, with **no frameworks and no build step**, so it is easy to read and maintain.

| Layer | Technology | Role |
|---|---|---|
| Editor | Monaco Editor | Text editing, language features and syntax colouring |
| Interface | HTML, CSS and vanilla JavaScript | Tabs, menu, Explorer, Settings, configuration files and theme engine |
| Desktop shell | Tauri 2 (Rust) | Native window, file dialogs, file reading and writing, encoding detection, font list, Recycle Bin and Windows Explorer integration |
| Rust crates | `rfd`, `encoding_rs`, `fontdb`, `trash`, `windows-sys` | Native file dialogs, text encodings, installed fonts, Recycle Bin and Windows API calls |
| Tauri plugins | `single-instance`, `window-state` | One window for all opened files; remembers size and position |
| Installer | NSIS (per-user) | Installation for the current user and the default "Open with" entries |
| Windows integration | DWM API and registry through `windows-sys` | Rounded Windows 11 corners, no coloured window border, and the Windows accent colour |

**Implementation details:**
- **Theme engine:** Each theme is a small set of colours. ashPad calculates any missing colours and builds the matching CSS and Monaco themes from them, so a theme can be complete with only three colours.
- **Comment-preserving settings writes:** When a setting changes in the interface, ashPad updates only that value in `settings.json` and keeps your formatting and comments.
- **JSONC parser:** Accepts comments and trailing commas and keeps line numbers accurate, so error messages point to the correct line.
- **Fast startup:** The last theme is applied before the stylesheet loads, which prevents a flash of the wrong colours. Folders load only when expanded, and the font list is read only when it is needed.
- **Small release build:** The Rust build uses link-time optimisation, size optimisation and symbol stripping.

## Building

Installers are built by GitHub Actions on a Windows runner, so you do not need a local toolchain.

- Push a tag such as `v3.3.1`, **or**
- Use **Actions → Build ashPad → Run workflow**. This publishes to the tag `v<version>` from `src-tauri/tauri.conf.json`.

The workflow builds the installer and publishes it as a GitHub release, with release notes generated from the commits. It is also kept under the run's **Artifacts**.

**Build locally:** Install Rust and Node.js, then run:
```
npm install
npx tauri build
```
The output is written to `src-tauri/target/release/bundle/`.

**Try it without building:** Run `run.bat` to open ashPad in an Edge or Chrome app window. Window controls, some shortcuts and native file access are available only in the installed app.

## Project layout

| Path | Contents |
|---|---|
| `index.html`, `src/` | The app: one HTML file, one script and one stylesheet |
| `assets/` | App icon (SVG) |
| `docs/CONFIGURATION.md` | Reference for `settings.json` and `theme.json` |
| `vendor/monaco/vs/` | Monaco Editor files |
| `docs/themes/` | Ready-made `theme.json` files |
| `src-tauri/` | Desktop shell: Rust commands, window handling, icons and installer configuration |
| `src-tauri/windows/open-with.nsh` | Installer hook that adds and removes the "Open with" entries |
| `scripts/prepare-dist.ps1` | Copies the app files into `dist/` before packaging |
| `.github/workflows/build.yml` | GitHub Actions build: the installer, published to Releases |

## Credits

- [Monaco Editor](https://github.com/microsoft/monaco-editor), © Microsoft, MIT License
- [Tauri](https://github.com/tauri-apps/tauri), MIT / Apache-2.0

---

<div align="center">
Built by <b>Ashish Rai</b> · <a href="https://github.com/paracry">github.com/paracry</a>
</div>
