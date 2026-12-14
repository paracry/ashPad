# ashPad

A lightweight, Notepad-style code and text editor for Windows, built on
[Monaco](https://microsoft.github.io/monaco-editor/) (the editor inside VS Code) and
[Tauri](https://tauri.app/).

It opens fast, stays out of the way, and gives you real code editing without a full IDE.

## Features

- **Monaco editing:** syntax colouring for 80+ languages, multi-cursor, find & replace, go to line,
  bracket matching, code folding, suggestions, and error checking for JS/TS/JSON/CSS.
- **Smooth by default:** smooth scrolling, a smooth caret, font ligatures, minimap and sticky scroll.
- **Tabs:** drag to reorder, reopen closed tabs, and a dot marks unsaved tabs.
- **Explorer:** open a folder as a lightweight file tree. Folders load only when expanded.
- **Themes:** Monokai (default), Dracula, One Dark, Nord, Solarized Dark/Light,
  GitHub Light and Monokai Light, plus a pitch-black background option for dark themes.
- **Never lose work:** unsaved tabs are restored when you reopen the app.
- **Reads most text files:** UTF-8, UTF-16 and older Windows (ANSI) files. Saves as UTF-8.
- **Respects your system:** doesn't change any file associations and adds no right-click
  menu items. Installs for the current user only, no admin needed.

## Install

1. Go to the **Actions** tab → open the latest successful **Build ashPad** run.
2. Download **ashPad-installers** from **Artifacts** and unzip it.
3. Run `ashPad_..._x64-setup.exe`.

The installer isn't code-signed, so Windows SmartScreen may show a warning.
Choose **More info → Run anyway**.

**Requirements:** Windows 10 or 11 with Microsoft Edge WebView2, which is included in Windows 11 and in up-to-date Windows 10.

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

## Building

Installers are built by GitHub Actions on a Windows runner, so no local toolchain is needed.

- Push a tag such as `v1.0.1`, **or**
- Use **Actions → Build ashPad → Run workflow**.

The `.msi` and `-setup.exe` appear under the run's **Artifacts**.

**To build locally** you need Rust and Node.js. Run:
```
npm install
npx tauri build
```
The output goes to `src-tauri/target/release/bundle/`.

**To try it without building,** run `run.bat`. It opens the app in an Edge/Chrome app window.
Window controls and some shortcuts only work in the installed app.

## Project layout

| Path | Contents |
|---|---|
| `index.html`, `src/` | The app: one HTML file, one script, one stylesheet. No frameworks. |
| `assets/` | App icon (SVG) |
| `vendor/monaco/vs/` | Monaco editor files |
| `src-tauri/` | Desktop shell: window handling, file open/save, icons and installer config |
| `scripts/prepare-dist.ps1` | Copies the app files into `dist/` before packaging |
| `.github/workflows/build.yml` | The GitHub Actions build |

## Credits

- [Monaco Editor](https://github.com/microsoft/monaco-editor), © Microsoft, MIT License
- [Tauri](https://github.com/tauri-apps/tauri), MIT / Apache-2.0
