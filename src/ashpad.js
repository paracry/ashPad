// ashPad — lightweight Monaco notepad. One script, no frameworks.
'use strict';
(() => {
  const $ = id => document.getElementById(id);

  // ---------- Storage ----------
  const PREFS_KEY = 'ashpadPrefs';
  const SESSION_KEY = 'ashpadSession';
  const UI_KEY = 'ashpadUI';
  const MAX_SESSION_CHARS = 4000000;
  const OLD_KEYS = ['ashCfg', 'ashSession', 'ashBootTheme', 'ashUserThemes', 'ashClosedTabsV1', 'ashRecentV1',
    'ashScratchpad', 'ashTerminalHeight', 'ashStatusBarCoreInfoV1', 'ashBreadcrumbsDefaultOffV2'];

  function readJSON(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? fallback; }
    catch { return fallback; }
  }

  const DEFAULTS = {
    theme: 'monokai', lastDark: 'monokai', lastLight: 'monokai-light',
    font: 14, tabSize: 4,
    suggest: true, paramHints: true, hover: true, diagnostics: true, autoClose: true, formatPaste: false,
    mini: true, sticky: true, lineNumbers: true, wrap: false, folding: true,
    bracketColors: true, indentGuides: true, whitespace: false,
    black: false,
    fontFamily: '',
    explorer: false, explorerWidth: 240
  };
  const prefs = Object.assign({}, DEFAULTS, readJSON(PREFS_KEY, {}));
  if (prefs.theme === 'dark') prefs.theme = 'monokai';        // values from the first lean build
  if (prefs.theme === 'light') prefs.theme = 'monokai-light';
  const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} };

  // ---------- Tauri bridge (only used in the desktop build) ----------
  const T = window.__TAURI__;
  const isTauri = !!T?.core?.invoke;
  const invoke = (cmd, args) => T.core.invoke(cmd, args);

  // ---------- State ----------
  let ed = null, active = null, ready = false, seq = 0;
  const tabs = []; // { id, name, path, handle, model, view, savedVersion, dirty }

  // ---------- Small helpers ----------
  const baseName = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || 'file';
  const langOf = m => (m.getLanguageId ? m.getLanguageId() : m.getModeId());
  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }
  function fail(msg, err) { console.error('[ashPad]', msg, err); toast(msg); }

  // ---------- Themes ----------
  // ui: app chrome colours. t: syntax colours. e: editor colours.
  const THEMES = {
    'monokai': { name: 'Monokai', dark: true,
      ui: { editor: '#272822', bar: '#1e1f1a', status: '#1a1a16', side: '#22231e', fg: '#f8f8f2', muted: '#90908a', line: '#3c3d38', hover: '#34352f', accent: '#a6e22e', menu: '#393a35', dirty: '#e6db74' },
      t: { comment: '88846f', keyword: 'f92672', string: 'e6db74', number: 'ae81ff', type: '66d9ef', fn: 'a6e22e', tag: 'f92672', attr: 'a6e22e', fg: 'f8f8f2' },
      e: { sel: '#49483e', lineHL: '#2f302a', lineNo: '#75715e', cursor: '#f8f8f0' } },
    'monokai-light': { name: 'Monokai Light', dark: false,
      ui: { editor: '#faf8f2', bar: '#eceae5', status: '#e4e1da', side: '#f3f1eb', fg: '#2d2a26', muted: '#6f6a60', line: '#d6d3cc', hover: '#e0ddd5', accent: '#d33682', menu: '#ffffff', dirty: '#b78659' },
      t: { comment: '8a8576', keyword: 'cd347e', string: '6a7900', number: '676bba', type: '2177b5', fn: '217f78', tag: 'cd347e', attr: '217f78', fg: '2d2a26' },
      e: { sel: '#d8ecff', lineHL: '#f0ece3', lineNo: '#8b8578', cursor: '#d33682' } },
    'dracula': { name: 'Dracula', dark: true,
      ui: { editor: '#282a36', bar: '#21222c', status: '#191a21', side: '#21222c', fg: '#f8f8f2', muted: '#8a8fa8', line: '#44475a', hover: '#343746', accent: '#bd93f9', menu: '#343746', dirty: '#f1fa8c' },
      t: { comment: '6272a4', keyword: 'ff79c6', string: 'f1fa8c', number: 'bd93f9', type: '8be9fd', fn: '50fa7b', tag: 'ff79c6', attr: '50fa7b', fg: 'f8f8f2' },
      e: { sel: '#44475a', lineHL: '#2f3140', lineNo: '#6272a4', cursor: '#f8f8f2' } },
    'one-dark': { name: 'One Dark', dark: true,
      ui: { editor: '#282c34', bar: '#21252b', status: '#1e2227', side: '#21252b', fg: '#abb2bf', muted: '#7f848e', line: '#3a3f4b', hover: '#2c313a', accent: '#61afef', menu: '#2c313a', dirty: '#e5c07b' },
      t: { comment: '7f848e', keyword: 'c678dd', string: '98c379', number: 'd19a66', type: 'e5c07b', fn: '61afef', tag: 'e06c75', attr: 'd19a66', fg: 'abb2bf' },
      e: { sel: '#3e4451', lineHL: '#2c313c', lineNo: '#636d83', cursor: '#528bff' } },
    'nord': { name: 'Nord', dark: true,
      ui: { editor: '#2e3440', bar: '#272c36', status: '#242933', side: '#2a303b', fg: '#d8dee9', muted: '#8a93a5', line: '#3b4252', hover: '#3b4252', accent: '#88c0d0', menu: '#3b4252', dirty: '#ebcb8b' },
      t: { comment: '616e88', keyword: '81a1c1', string: 'a3be8c', number: 'b48ead', type: '8fbcbb', fn: '88c0d0', tag: '81a1c1', attr: '8fbcbb', fg: 'd8dee9' },
      e: { sel: '#434c5e', lineHL: '#3b4252', lineNo: '#4c566a', cursor: '#d8dee9' } },
    'solarized-dark': { name: 'Solarized Dark', dark: true,
      ui: { editor: '#002b36', bar: '#00232c', status: '#001e26', side: '#00252f', fg: '#93a1a1', muted: '#657b83', line: '#0d3b47', hover: '#073642', accent: '#268bd2', menu: '#073642', dirty: '#b58900' },
      t: { comment: '586e75', keyword: '859900', string: '2aa198', number: 'd33682', type: 'b58900', fn: '268bd2', tag: '268bd2', attr: '93a1a1', fg: '93a1a1' },
      e: { sel: '#274642', lineHL: '#073642', lineNo: '#586e75', cursor: '#d30102' } },
    'solarized-light': { name: 'Solarized Light', dark: false,
      ui: { editor: '#fdf6e3', bar: '#eee8d5', status: '#e8e1cc', side: '#f5efdc', fg: '#586e75', muted: '#839496', line: '#ddd6c1', hover: '#e6dfca', accent: '#268bd2', menu: '#fdf6e3', dirty: '#b58900' },
      t: { comment: '93a1a1', keyword: '859900', string: '2aa198', number: 'd33682', type: 'b58900', fn: '268bd2', tag: '268bd2', attr: '657b83', fg: '586e75' },
      e: { sel: '#e3dcc6', lineHL: '#f5efdc', lineNo: '#93a1a1', cursor: '#657b83' } },
    'github-light': { name: 'GitHub Light', dark: false,
      ui: { editor: '#ffffff', bar: '#f6f8fa', status: '#f0f2f4', side: '#f6f8fa', fg: '#24292f', muted: '#57606a', line: '#d0d7de', hover: '#eaeef2', accent: '#0969da', menu: '#ffffff', dirty: '#bf8700' },
      t: { comment: '6e7781', keyword: 'cf222e', string: '0a3069', number: '0550ae', type: '953800', fn: '8250df', tag: '116329', attr: '0550ae', fg: '24292f' },
      e: { sel: '#b6e3ff', lineHL: '#f6f8fa', lineNo: '#8c959f', cursor: '#0969da' } }
  };
  const themeOf = id => THEMES[id] || THEMES.monokai;

  // ---------- Icons (inline SVG, no icon font) ----------
  const CHEVRON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
  const FOLDER_C = '#dcb67a';
  const FOLDER = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4c0-.6.4-1 1-1h3.6l1.5 1.5h5.9c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1h-11c-.6 0-1-.4-1-1Z" fill="${FOLDER_C}" fill-opacity=".85" stroke="${FOLDER_C}"/></svg>`;
  const FOLDER_OPEN = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 12V4c0-.6.4-1 1-1h3.6l1.5 1.5h4.9c.6 0 1 .4 1 1V7" fill="none" stroke="${FOLDER_C}"/><path d="M1.5 13 3.4 7.7c.1-.4.5-.7 1-.7h10.1l-2 5.3c-.1.4-.5.7-1 .7H1.5Z" fill="${FOLDER_C}" fill-opacity=".85" stroke="${FOLDER_C}"/></svg>`;
  const FILE_COLORS = [
    [['js', 'mjs', 'cjs', 'jsx'], '#e8d44d'],
    [['ts', 'tsx', 'mts', 'cts'], '#3b8eea'],
    [['json', 'jsonc', 'json5'], '#cbcb41'],
    [['css'], '#42a5f5'], [['scss', 'sass', 'less'], '#e06caa'],
    [['html', 'htm', 'xhtml', 'jsp', 'jspx'], '#e8693f'],
    [['md', 'markdown', 'mdx'], '#5fa8d3'],
    [['py', 'pyw'], '#4b8bbe'],
    [['java', 'class', 'jar', 'gradle'], '#d0813a'],
    [['c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh'], '#659ad2'],
    [['cs', 'csx'], '#a179dc'],
    [['go'], '#00add8'], [['rs'], '#dea584'], [['php'], '#8892bf'], [['rb'], '#cc342d'], [['kt', 'kts'], '#a97bff'],
    [['sql'], '#e38c00'],
    [['xml', 'xsd', 'xsl', 'svg', 'xaml', 'csproj'], '#f08d49'],
    [['yml', 'yaml', 'toml', 'ini', 'env', 'conf', 'cfg', 'properties', 'config', 'editorconfig', 'gitignore'], '#a074c4'],
    [['bat', 'cmd', 'ps1', 'psm1', 'sh', 'bash', 'zsh'], '#7cb342'],
    [['png', 'jpg', 'jpeg', 'gif', 'ico', 'webp', 'bmp'], '#26a69a'],
    [['log'], '#8a8a8a']
  ];
  const EXT_COLOR = new Map();
  for (const [exts, c] of FILE_COLORS) for (const e of exts) EXT_COLOR.set(e, c);
  const iconCache = new Map();
  function fileIcon(name) {
    const n = String(name || '').toLowerCase();
    const dot = n.lastIndexOf('.');
    const ext = dot >= 0 ? n.slice(dot + 1) : n.replace(/^\./, '');
    const c = EXT_COLOR.get(ext) || 'currentColor';
    if (!iconCache.has(c)) {
      iconCache.set(c, `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5h5.2L12.5 4.8v9.2c0 .3-.2.5-.5.5H4c-.3 0-.5-.2-.5-.5v-12c0-.3.2-.5.5-.5Z" fill="${c}" fill-opacity="${c === 'currentColor' ? '.08' : '.22'}" stroke="${c}"/><path d="M9 1.5v3.5h3.5" fill="none" stroke="${c}"/></svg>`);
    }
    return iconCache.get(c);
  }

  // ---------- Window title: centred on the whole window, never under the buttons ----------
  function layoutTitle() {
    const bar = $('titlebar'), title = $('winTitle');
    if (!bar || !title) return;
    const r = bar.getBoundingClientRect();
    const center = r.left + r.width / 2;
    const leftEdge = $('explorerBtn').getBoundingClientRect().right;
    const rightEdge = $('themeBtn').getBoundingClientRect().left;
    const half = Math.min(center - leftEdge, rightEdge - center) - 8;
    title.style.maxWidth = Math.max(0, half * 2) + 'px';
    title.style.visibility = half < 24 ? 'hidden' : '';
  }

  // ---------- Drag tabs to reorder ----------
  function wireTabDrag() {
    const host = $('tabs');
    let dragId = null;
    const clearMarks = () => host.querySelectorAll('.drop-before,.drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
    host.addEventListener('dragstart', e => {
      const el = e.target.closest?.('.tab');
      if (!el) return;
      dragId = el.dataset.id;
      el.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/x-ashpad-tab', dragId);
    });
    host.addEventListener('dragover', e => {
      if (!dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const el = e.target.closest('.tab');
      clearMarks();
      if (!el || el.dataset.id === dragId) return;
      const r = el.getBoundingClientRect();
      el.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
    });
    host.addEventListener('drop', e => {
      if (!dragId) return;
      e.preventDefault();
      const el = e.target.closest('.tab');
      const from = tabs.findIndex(t => String(t.id) === dragId);
      if (from >= 0) {
        const [moved] = tabs.splice(from, 1);
        if (el && el.dataset.id !== dragId) {
          const r = el.getBoundingClientRect();
          let to = tabs.findIndex(t => String(t.id) === el.dataset.id);
          if (e.clientX >= r.left + r.width / 2) to++;
          tabs.splice(to, 0, moved);
        } else if (!el) {
          tabs.push(moved);
        } else {
          tabs.splice(from, 0, moved);
        }
      }
      dragId = null;
      renderTabs(); saveSession();
    });
    host.addEventListener('dragend', () => {
      dragId = null; clearMarks();
      host.querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging'));
    });
  }

  // Pitch-black overlay: works on any dark theme, keeps its syntax colours.
  const BLACK_UI = { editor: '#000000', bar: '#0a0a0a', status: '#050505', side: '#070707', line: '#262626', hover: '#1a1a1a', menu: '#161616' };
  const BLACK_E = { lineHL: '#0e0e0e' };
  const useBlack = () => !!prefs.black && themeOf(prefs.theme).dark;
  const monacoThemeName = () => 'ash-' + (THEMES[prefs.theme] ? prefs.theme : 'monokai') + (useBlack() ? '-black' : '');

  function defineThemes() {
    const variants = [];
    for (const [id, th] of Object.entries(THEMES)) {
      variants.push([id, th, th.ui, th.e]);
      if (th.dark) variants.push([id + '-black', th, { ...th.ui, ...BLACK_UI }, { ...th.e, ...BLACK_E }]);
    }
    for (const [id, th, u, e] of variants) {
      const t = th.t;
      monaco.editor.defineTheme('ash-' + id, {
        base: th.dark ? 'vs-dark' : 'vs', inherit: true,
        rules: [
          { token: '', foreground: t.fg },
          { token: 'comment', foreground: t.comment, fontStyle: 'italic' },
          { token: 'keyword', foreground: t.keyword },
          { token: 'operator', foreground: t.keyword },
          { token: 'string', foreground: t.string },
          { token: 'regexp', foreground: t.string },
          { token: 'number', foreground: t.number },
          { token: 'constant', foreground: t.number },
          { token: 'type', foreground: t.type },
          { token: 'type.identifier', foreground: t.type },
          { token: 'predefined', foreground: t.fn },
          { token: 'function', foreground: t.fn },
          { token: 'tag', foreground: t.tag },
          { token: 'metatag', foreground: t.tag },
          { token: 'attribute.name', foreground: t.attr },
          { token: 'attribute.value', foreground: t.string },
          { token: 'variable', foreground: t.fg },
          { token: 'delimiter', foreground: t.fg }
        ],
        colors: {
          'editor.background': u.editor, 'editor.foreground': u.fg,
          'editor.lineHighlightBackground': e.lineHL, 'editor.selectionBackground': e.sel,
          'editorCursor.foreground': e.cursor, 'editorLineNumber.foreground': e.lineNo,
          'editorLineNumber.activeForeground': u.fg,
          'editorIndentGuide.background1': u.line, 'editorIndentGuide.activeBackground1': e.lineNo,
          'editorStickyScroll.background': u.editor, 'editorStickyScrollHover.background': e.lineHL,
          'editorWidget.background': u.menu, 'editorWidget.border': u.line,
          'editorSuggestWidget.background': u.menu, 'editorSuggestWidget.border': u.line,
          'editorSuggestWidget.selectedBackground': u.hover, 'editorHoverWidget.background': u.menu,
          'editorHoverWidget.border': u.line, 'input.background': u.editor, 'focusBorder': u.accent,
          'list.hoverBackground': u.hover, 'list.activeSelectionBackground': u.hover,
          'list.highlightForeground': u.accent, 'minimap.background': u.editor,
          'menu.background': u.menu, 'menu.selectionBackground': u.hover
        }
      });
    }
  }

  function applyThemeUI() {
    const th = themeOf(prefs.theme), vars = {};
    const ui = useBlack() ? { ...th.ui, ...BLACK_UI } : th.ui;
    for (const [k, v] of Object.entries(ui)) vars['--' + k] = v;
    vars['color-scheme'] = th.dark ? 'dark' : 'light';
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    try { localStorage.setItem(UI_KEY, JSON.stringify(vars)); } catch {}
  }

  function toggleLightDark() {
    const th = themeOf(prefs.theme);
    const next = th.dark ? prefs.lastLight : prefs.lastDark;
    setPref('theme', THEMES[next] ? next : (th.dark ? 'monokai-light' : 'monokai'));
  }

  // ---------- Language detection (from Monaco's own registry) ----------
  const extMap = new Map(), nameMap = new Map(), knownLangs = new Set();
  function buildLangMap() {
    for (const l of monaco.languages.getLanguages()) {
      knownLangs.add(l.id);
      for (const e of l.extensions || []) { const k = e.toLowerCase(); if (!extMap.has(k)) extMap.set(k, l.id); }
      for (const f of l.filenames || []) nameMap.set(f.toLowerCase(), l.id);
    }
    extMap.set('.jsp', 'html'); extMap.set('.jspx', 'html'); extMap.set('.txt', 'plaintext'); extMap.set('.log', 'plaintext');
  }
  function langFor(name) {
    const n = String(name || '').toLowerCase();
    if (nameMap.has(n)) return nameMap.get(n);
    const i = n.lastIndexOf('.');
    return (i >= 0 && extMap.get(n.slice(i))) || 'plaintext';
  }

  // ---------- Language services: error checking on/off ----------
  function langDefaults() {
    const L = monaco.languages, out = [];
    const pick = (ns, ...keys) => { if (ns) for (const k of keys) if (ns[k]) out.push([k, ns[k]]); };
    pick(L.typescript || monaco.typescript, 'typescriptDefaults', 'javascriptDefaults');
    pick(L.json || monaco.json, 'jsonDefaults');
    pick(L.css || monaco.css, 'cssDefaults', 'scssDefaults', 'lessDefaults');
    return out;
  }
  function applyDiagnostics() {
    const on = !!prefs.diagnostics;
    for (const [key, d] of langDefaults()) {
      try {
        if (key === 'typescriptDefaults' || key === 'javascriptDefaults') {
          d.setDiagnosticsOptions({ noSemanticValidation: !on || key === 'javascriptDefaults', noSyntaxValidation: !on });
        } else {
          d.setDiagnosticsOptions({ ...(d.diagnosticsOptions || {}), validate: on });
        }
      } catch {}
    }
    if (!on) for (const t of tabs) monaco.editor.setModelMarkers(t.model, 'owner', []);
  }

  // ---------- Preferences → editor ----------
  function editorOptions() {
    return {
      fontFamily: fontStack(),
      fontSize: prefs.font,
      lineHeight: Math.round(prefs.font * 1.5),
      wordWrap: prefs.wrap ? 'on' : 'off',
      minimap: { enabled: !!prefs.mini, renderCharacters: false, showSlider: 'mouseover', maxColumn: 100 },
      stickyScroll: { enabled: !!prefs.sticky, maxLineCount: 5 },
      lineNumbers: prefs.lineNumbers ? 'on' : 'off',
      folding: !!prefs.folding,
      bracketPairColorization: { enabled: !!prefs.bracketColors },
      guides: { indentation: !!prefs.indentGuides, bracketPairs: prefs.bracketColors ? 'active' : false },
      renderWhitespace: prefs.whitespace ? 'all' : 'selection',
      quickSuggestions: prefs.suggest ? { other: true, comments: false, strings: false } : false,
      suggestOnTriggerCharacters: !!prefs.suggest,
      wordBasedSuggestions: prefs.suggest ? 'currentDocument' : 'off',
      parameterHints: { enabled: !!prefs.paramHints },
      hover: { enabled: !!prefs.hover, delay: 400 },
      autoClosingBrackets: prefs.autoClose ? 'languageDefined' : 'never',
      autoClosingQuotes: prefs.autoClose ? 'languageDefined' : 'never',
      autoSurround: prefs.autoClose ? 'languageDefined' : 'never',
      formatOnPaste: !!prefs.formatPaste
    };
  }

  function applyPrefs() {
    applyThemeUI();
    if (!window.monaco || !ed) return;
    monaco.editor.setTheme(monacoThemeName());
    ed.updateOptions(editorOptions());
    for (const t of tabs) t.model.updateOptions({ tabSize: prefs.tabSize, indentSize: prefs.tabSize });
    applyDiagnostics();
    syncSettingsUI();
    updateStatus();
  }

  // Monaco caches character widths; re-measure after a font change.
  function remeasure() {
    try { monaco.editor.remeasureFonts(); } catch {}
    document.fonts?.ready?.then(() => { try { monaco.editor.remeasureFonts(); } catch {} });
  }
  function setPref(key, value) {
    prefs[key] = value;
    if (key === 'fontFamily') setTimeout(remeasure, 0);
    if (key === 'theme') { if (themeOf(value).dark) prefs.lastDark = value; else prefs.lastLight = value; }
    savePrefs(); applyPrefs();
  }
  function zoom(dir) { setPref('font', Math.max(8, Math.min(40, prefs.font + dir))); }

  // ---------- Editor font (any font installed on this PC) ----------
  const DEFAULT_STACK = '"Cascadia Code", "Cascadia Mono", Consolas, "Courier New", monospace';
  const quoteFont = f => '"' + String(f).replace(/["\\]/g, '') + '"';
  const fontStack = () => (prefs.fontFamily ? quoteFont(prefs.fontFamily) + ', ' + DEFAULT_STACK : DEFAULT_STACK);

  // Browser test only: common coding fonts, kept if this PC has them.
  const COMMON_FONTS = ['Cascadia Code', 'Cascadia Mono', 'Consolas', 'Courier New', 'Lucida Console', 'JetBrains Mono',
    'Fira Code', 'Fira Mono', 'Source Code Pro', 'Hack', 'Iosevka', 'Ubuntu Mono', 'Roboto Mono', 'IBM Plex Mono',
    'Inconsolata', 'DejaVu Sans Mono', 'Menlo', 'Monaco', 'SF Mono', 'Victor Mono', 'Space Mono', 'Anonymous Pro', 'Segoe UI', 'Arial'];
  function browserFonts() {
    const c = document.createElement('canvas').getContext('2d'), s = 'mmmmmmmmmmlli10OO@#';
    const w = f => { c.font = '32px ' + f; return c.measureText(s).width; };
    const base = ['monospace', 'serif', 'sans-serif'].map(b => [b, w(b)]);
    return COMMON_FONTS.filter(f => base.some(([b, bw]) => w(quoteFont(f) + ', ' + b) !== bw))
      .map(name => ({ name, mono: !/^(Segoe UI|Arial)$/.test(name) }));
  }

  let fontsLoaded = false;
  async function loadFonts() {
    if (fontsLoaded) return;
    fontsLoaded = true;
    let list = [];
    try { list = isTauri ? await invoke('list_fonts') : browserFonts(); }
    catch (e) { console.warn('[ashPad] font list failed', e); fontsLoaded = false; }
    fillFontSelect(list);
  }

  function fillFontSelect(list) {
    const sel = $('setFontFamily');
    const opt = (v, label) => { const o = document.createElement('option'); o.value = v; o.textContent = label; o.style.fontFamily = v ? quoteFont(v) : ''; return o; };
    const kids = [opt('', 'Default (Cascadia Code / Consolas)')];
    const mono = list.filter(f => f.mono), other = list.filter(f => !f.mono);
    for (const [label, group] of [['Monospace', mono], ['Other fonts', other]]) {
      if (!group.length) continue;
      const g = document.createElement('optgroup'); g.label = label;
      for (const f of group) g.append(opt(f.name, f.name));
      kids.push(g);
    }
    // Keep the saved font listed even before the full list loads.
    if (prefs.fontFamily && !list.some(f => f.name === prefs.fontFamily)) kids.splice(1, 0, opt(prefs.fontFamily, prefs.fontFamily));
    sel.replaceChildren(...kids);
    syncFontSelect();
  }
  function syncFontSelect() { const s = $('setFontFamily'); if (s) s.value = prefs.fontFamily || ''; }

  // ---------- Settings panel ----------
  function fillSettings() {
    const sel = $('setTheme');
    const opt = (id, th) => { const o = document.createElement('option'); o.value = id; o.textContent = th.name; return o; };
    const gDark = document.createElement('optgroup'); gDark.label = 'Dark';
    const gLight = document.createElement('optgroup'); gLight.label = 'Light';
    for (const [id, th] of Object.entries(THEMES)) (th.dark ? gDark : gLight).append(opt(id, th));
    sel.replaceChildren(gDark, gLight);
    sel.addEventListener('change', () => setPref('theme', sel.value));

    $('setFont').addEventListener('change', e => {
      const v = parseInt(e.target.value, 10);
      setPref('font', Number.isFinite(v) ? Math.max(8, Math.min(40, v)) : DEFAULTS.font);
    });
    $('setTab').addEventListener('change', e => setPref('tabSize', parseInt(e.target.value, 10) || 4));
    const ff = $('setFontFamily');
    fillFontSelect([]);
    ff.addEventListener('focus', loadFonts);
    ff.addEventListener('pointerdown', loadFonts);
    ff.addEventListener('change', () => setPref('fontFamily', ff.value));
    document.querySelectorAll('#settings [data-pref]').forEach(cb =>
      cb.addEventListener('change', () => setPref(cb.dataset.pref, cb.checked)));
    $('resetPrefs').addEventListener('click', () => {
      const keep = { explorer: prefs.explorer, explorerWidth: prefs.explorerWidth };
      Object.assign(prefs, DEFAULTS, keep);
      savePrefs(); applyPrefs(); remeasure(); toast('Settings reset');
    });
  }
  function syncSettingsUI() {
    $('setTheme').value = THEMES[prefs.theme] ? prefs.theme : 'monokai';
    $('setFont').value = prefs.font;
    $('setTab').value = String(prefs.tabSize);
    syncFontSelect();
    document.querySelectorAll('#settings [data-pref]').forEach(cb => { cb.checked = !!prefs[cb.dataset.pref]; });
    const dark = themeOf(prefs.theme).dark;
    const bc = document.querySelector('#settings [data-pref="black"]');
    bc.disabled = !dark;
    $('blackRow').classList.toggle('off', !dark);
    $('blackRow').title = dark ? '' : 'Only for dark themes';
  }

  // ---------- Tabs ----------
  function isBlank(t) { return !!t && !t.path && !t.handle && !t.dirty && t.model.getValueLength() === 0; }

  function addTab({ name, text = '', path = null, handle = null, dirty = false, language = null, view = null }, activate = true) {
    const lang = language && knownLangs.has(language) ? language : langFor(name);
    const model = monaco.editor.createModel(text, lang);
    model.updateOptions({ tabSize: prefs.tabSize, indentSize: prefs.tabSize });
    const t = { id: ++seq, name, path, handle, model, view, savedVersion: model.getAlternativeVersionId(), dirty: false };
    if (dirty) { t.savedVersion = -1; t.dirty = true; }
    model.onDidChangeContent(() => {
      const d = model.getAlternativeVersionId() !== t.savedVersion;
      if (d !== t.dirty) { t.dirty = d; renderTabs(); updateTitle(); saveSession(); }
    });
    tabs.push(t);
    if (activate) switchTo(t); else renderTabs();
    return t;
  }

  function switchTo(t) {
    if (!t) return;
    if (active && active !== t && tabs.includes(active)) active.view = ed.saveViewState();
    active = t;
    ed.setModel(t.model);
    if (t.view) ed.restoreViewState(t.view);
    ed.focus();
    renderTabs(); updateStatus(); updateTitle(); syncLang(); markTreeCurrent(); saveSession();
  }

  function dropTab(t) {
    const i = tabs.indexOf(t);
    if (i < 0) return;
    tabs.splice(i, 1);
    if (active === t) {
      active = null;
      const next = tabs[Math.min(i, tabs.length - 1)];
      if (next) switchTo(next); else newFile();
    }
    t.model.dispose();
    renderTabs(); saveSession();
  }

  // ---------- In-app dialog (themed, replaces window.confirm) ----------
  // buttons: [{ id, label, primary?, gapBefore? }]. Resolves with the clicked id, or 'cancel' on Esc.
  let dlgOpen = false;
  function ask({ title, message = '', buttons }) {
    return new Promise(resolve => {
      const back = $('dlgBack'), box = $('dlgBtns');
      const prevFocus = document.activeElement;
      $('dlgTitle').textContent = title;
      $('dlgMsg').textContent = message;
      box.replaceChildren();
      let primary = null;
      for (const b of buttons) {
        if (b.gapBefore) { const g = document.createElement('span'); g.className = 'grow'; box.append(g); }
        const el = document.createElement('button');
        el.type = 'button'; el.textContent = b.label; el.dataset.id = b.id;
        if (b.primary) { el.className = 'primary'; primary = el; }
        box.append(el);
      }
      const list = () => [...box.querySelectorAll('button')];
      const move = dir => {
        const l = list(), i = l.indexOf(document.activeElement);
        l[(i + dir + l.length) % l.length].focus();
      };
      const done = id => {
        back.hidden = true; dlgOpen = false;
        back.removeEventListener('click', onClick);
        document.removeEventListener('keydown', onKey, true);
        try { (prevFocus && prevFocus.isConnected ? prevFocus : ed)?.focus(); } catch {}
        resolve(id);
      };
      const onClick = e => {
        const b = e.target.closest('button[data-id]');
        if (b) done(b.dataset.id);
      };
      const onKey = e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); done('cancel'); return; }
        if (e.key === 'Tab') { e.preventDefault(); move(e.shiftKey ? -1 : 1); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(e.key === 'ArrowLeft' ? -1 : 1); return; }
        if ((e.key === 'Enter' || e.key === ' ') && document.activeElement?.closest?.('#dlgBtns')) {
          e.preventDefault(); done(document.activeElement.dataset.id); return;
        }
        e.preventDefault(); // keep keys out of the editor while the dialog is open
      };
      back.addEventListener('click', onClick);
      document.addEventListener('keydown', onKey, true);
      dlgOpen = true; back.hidden = false;
      (primary || box.querySelector('button'))?.focus();
    });
  }

  async function closeTab(t = active) {
    if (!t || dlgOpen) return;
    if (t.dirty) {
      const choice = await ask({
        title: `Save changes to "${t.name}"?`,
        message: "Your changes will be lost if you don't save them.",
        buttons: [
          { id: 'discard', label: "Don't Save" },
          { id: 'cancel', label: 'Cancel', gapBefore: true },
          { id: 'save', label: 'Save', primary: true }
        ]
      });
      if (choice === 'cancel') return;
      if (choice === 'save' && !(await save(t))) return; // save cancelled or failed: keep the tab
      if (!tabs.includes(t)) return;
    }
    rememberClosed(t);
    dropTab(t);
  }

  // ---------- Reopen closed tab (Ctrl+Shift+T) ----------
  const closedTabs = [];
  function rememberClosed(t) {
    if (isBlank(t)) return;
    const keepText = t.dirty || (!t.path && !t.handle);
    closedTabs.push({
      name: t.name, path: t.path, handle: t.handle, language: langOf(t.model), dirty: t.dirty,
      view: t === active ? ed.saveViewState() : t.view, content: keepText ? t.model.getValue() : null
    });
    if (closedTabs.length > 20) closedTabs.shift();
  }
  async function reopenClosed() {
    const c = closedTabs.pop();
    if (!c) { toast('No closed tabs'); return; }
    try {
      if (c.content == null && c.path) {
        const open = tabs.find(t => t.path === c.path);
        if (open) return switchTo(open);
        const text = await invoke('read_text_file', { path: c.path });
        addTab({ name: c.name, text, path: c.path, language: c.language, view: c.view });
      } else if (c.content == null && c.handle) {
        const f = await c.handle.getFile();
        addTab({ name: c.name, text: await f.text(), handle: c.handle, language: c.language, view: c.view });
      } else {
        addTab({ name: c.name, text: c.content || '', path: c.path, handle: c.handle, dirty: c.dirty, language: c.language, view: c.view });
      }
    } catch (e) { fail('Could not reopen ' + c.name, e); }
  }

  function cycle(dir) {
    if (tabs.length < 2) return;
    const i = tabs.indexOf(active);
    switchTo(tabs[(i + dir + tabs.length) % tabs.length]);
  }

  function renderTabs() {
    const host = $('tabs'), frag = document.createDocumentFragment();
    for (const t of tabs) {
      const el = document.createElement('div');
      el.className = 'tab' + (t === active ? ' active' : '') + (t.dirty ? ' dirty' : '');
      el.dataset.id = t.id;
      el.title = (t.path || t.name) + (t.dirty ? ' • unsaved' : '');
      el.setAttribute('role', 'tab');
      el.setAttribute('aria-selected', String(t === active));
      el.draggable = true;
      const ic = document.createElement('span');
      ic.className = 'ico'; ic.innerHTML = fileIcon(t.name);
      const name = document.createElement('span');
      name.className = 'tab-name'; name.textContent = t.name;
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'tab-close'; x.dataset.close = t.id;
      x.setAttribute('aria-label', 'Close ' + t.name);
      x.title = 'Close (Ctrl+W)';
      el.append(ic, name, x); frag.append(el);
    }
    host.replaceChildren(frag);
    host.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function updateTitle() {
    // Top bar shows just the file name. The Windows taskbar / Alt+Tab title keeps "— ashPad".
    const name = active ? (active.dirty ? '● ' : '') + active.name : 'ashPad';
    const winTitle = active ? name + ' — ashPad' : 'ashPad';
    document.title = winTitle;
    $('winTitle').textContent = name;
    layoutTitle();
    if (isTauri) { try { T.window?.getCurrentWindow?.().setTitle(winTitle); } catch {} }
  }

  // ---------- Status bar ----------
  let statusQueued = false;
  function queueStatus() {
    if (statusQueued) return;
    statusQueued = true;
    requestAnimationFrame(() => { statusQueued = false; updateStatus(); });
  }
  function updateStatus() {
    if (!active || !ed) return;
    const p = ed.getPosition();
    if (p) $('pos').textContent = `Ln ${p.lineNumber}, Col ${p.column}`;
    let chars = 0;
    for (const s of ed.getSelections() || []) if (!s.isEmpty()) chars += active.model.getValueLengthInRange(s);
    $('sel').textContent = chars ? `(${chars.toLocaleString()} selected)` : '';
    $('eol').textContent = active.model.getEOL() === '\r\n' ? 'CRLF' : 'LF';
    const o = active.model.getOptions();
    $('indent').textContent = (o.insertSpaces ? 'Spaces: ' : 'Tab Size: ') + o.tabSize;
  }
  function fillLangSelect() {
    const seen = new Set();
    const list = monaco.languages.getLanguages()
      .filter(l => !seen.has(l.id) && seen.add(l.id))
      .map(l => ({ id: l.id, label: (l.aliases && l.aliases[0]) || l.id }))
      .sort((a, b) => a.id === 'plaintext' ? -1 : b.id === 'plaintext' ? 1 : a.label.localeCompare(b.label));
    const sel = $('lang');
    sel.replaceChildren(...list.map(l => { const o = document.createElement('option'); o.value = l.id; o.textContent = l.label; return o; }));
    sel.addEventListener('change', () => {
      if (!active) return;
      monaco.editor.setModelLanguage(active.model, sel.value);
      saveSession(); ed.focus();
    });
  }
  function syncLang() { if (active) $('lang').value = langOf(active.model); }

  // ---------- Files ----------
  function newFile() {
    let n = 1;
    while (tabs.some(t => t.name === `Untitled-${n}`)) n++;
    return addTab({ name: `Untitled-${n}` });
  }

  function openText(name, text, src = {}) {
    const blank = isBlank(active) ? active : null; // Notepad-style: replace an empty untitled tab
    const t = addTab({ name, text, path: src.path || null, handle: src.handle || null });
    if (blank && blank !== t) dropTab(blank);
    return t;
  }

  async function openHandle(h) {
    for (const t of tabs) {
      if (t.handle && await t.handle.isSameEntry(h).catch(() => false)) return switchTo(t);
    }
    const f = await h.getFile();
    openText(f.name, await f.text(), { handle: h });
  }

  async function openPath(p) {
    const existing = tabs.find(t => t.path === p);
    if (existing) return switchTo(existing);
    try { openText(baseName(p), await invoke('read_text_file', { path: p }), { path: p }); }
    catch (e) { fail('Could not open ' + baseName(p), e); }
  }

  async function openFile() {
    if (isTauri) {
      try { const p = await invoke('pick_file'); if (p) await openPath(p); }
      catch (e) { fail('Could not open file', e); }
      return;
    }
    if (window.showOpenFilePicker) {
      try { for (const h of await showOpenFilePicker({ multiple: true })) await openHandle(h); }
      catch (e) { if (e?.name !== 'AbortError') fail('Could not open file', e); }
      return;
    }
    $('fileInput').click();
  }

  async function writeHandle(h, text) { const w = await h.createWritable(); await w.write(text); await w.close(); }

  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function renameTab(t, name) {
    if (t.name === name) return;
    t.name = name;
    monaco.editor.setModelLanguage(t.model, langFor(name));
    if (t === active) syncLang();
  }

  async function save(t = active, as = false) {
    if (!t) return false;
    const version = t.model.getAlternativeVersionId();
    const text = t.model.getValue();
    try {
      if (isTauri) {
        let p = t.path;
        if (as || !p) { p = await invoke('pick_save_file', { suggestedName: t.name }); if (!p) return false; }
        await invoke('write_text_file', { path: p, contents: text });
        t.path = p; renameTab(t, baseName(p));
      } else if (!as && t.handle?.createWritable) {
        await writeHandle(t.handle, text);
      } else if (window.showSaveFilePicker) {
        const h = await showSaveFilePicker({ suggestedName: t.name });
        await writeHandle(h, text);
        t.handle = h; renameTab(t, h.name);
      } else {
        download(t.name, text);
      }
    } catch (e) {
      if (e?.name !== 'AbortError') fail('Could not save', e);
      return false;
    }
    t.savedVersion = version;
    t.dirty = t.model.getAlternativeVersionId() !== version;
    renderTabs(); updateTitle(); saveSession();
    toast('Saved');
    return true;
  }

  // ---------- Explorer (lazy: a folder is read only when expanded) ----------
  // Node: { name, kind: 'dir'|'file', path?, handle?, children: null|[], open }
  let root = null;
  const SKIP_DIRS = new Set(['.git', 'node_modules', '.svn', '.hg', 'target', 'dist', '__pycache__', '.idea', '.vs']);
  const sortNodes = arr => arr.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'dir' ? -1 : 1) ||
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  const folderNode = p => ({ name: baseName(p), kind: 'dir', path: p, children: null, open: true });

  async function loadChildren(node) {
    if (node.children) return;
    const out = [];
    if (node.path && isTauri) {
      for (const e of await invoke('list_dir', { path: node.path })) {
        out.push({ name: e.name, kind: e.kind === 'directory' ? 'dir' : 'file', path: e.path, children: null, open: false, parent: node });
      }
    } else if (node.handle) {
      for await (const h of node.handle.values()) {
        out.push({ name: h.name, kind: h.kind === 'directory' ? 'dir' : 'file', handle: h, children: null, open: false, parent: node });
      }
    }
    node.children = sortNodes(out);
  }

  async function openFolder() {
    try {
      if (isTauri) {
        const p = await invoke('pick_folder');
        if (!p) return;
        root = folderNode(p);
        await loadChildren(root);
      } else if (window.showDirectoryPicker) {
        const h = await showDirectoryPicker({ mode: 'readwrite' });
        root = { name: h.name, kind: 'dir', handle: h, children: null, open: true };
        await loadChildren(root);
      } else {
        toast('Open Folder needs Edge or Chrome'); return;
      }
      root.open = true;
      editing = null;
      setPref('explorer', true);
      renderTree();
    } catch (e) { if (e?.name !== 'AbortError') fail('Could not open folder', e); }
  }

  async function reloadDir(n) {
    const wasOpen = new Set((n.children || []).filter(c => c.kind === 'dir' && c.open).map(c => c.name));
    n.children = null;
    await loadChildren(n);
    for (const c of n.children) {
      if (c.kind === 'dir' && wasOpen.has(c.name)) { c.open = true; await reloadDir(c).catch(() => { c.open = false; }); }
    }
  }
  async function refreshFolder() {
    if (!root) return;
    try { await reloadDir(root); } catch (e) { fail('Could not refresh', e); }
    renderTree();
  }

  const nodeIndex = new Map(); let nodeSeq = 0;
  function renderTree() {
    const tree = $('tree');
    $('exTitle').textContent = root ? root.name : 'No folder';
    $('exTitle').title = root?.path || root?.name || '';
    if (!root) { editing = null; tree.replaceChildren(emptyPanel); return; }
    nodeIndex.clear(); nodeSeq = 0;
    if (editing) editing.inp = null;
    const frag = document.createDocumentFragment();
    let rows = 0;
    const walk = (list, depth, parent) => {
      // Inline "new file / new folder" box sits at the top of its folder.
      if (editing && editing.mode !== 'rename' && editing.parent === parent) {
        frag.append(editRow(depth, editing.mode === 'folder' ? 'dir' : 'file', editing.value ?? '', false)); rows++;
      }
      for (const n of list) {
        if (n.kind === 'dir' && SKIP_DIRS.has(n.name)) continue;
        rows++;
        if (editing && editing.mode === 'rename' && editing.node === n) {
          frag.append(editRow(depth, n.kind, editing.value ?? n.name, n.open));
        } else {
          const id = String(++nodeSeq); nodeIndex.set(id, n);
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'node ' + n.kind; b.dataset.node = id;
          b.style.setProperty('--d', depth);
          b.setAttribute('role', 'treeitem');
          if (n.kind === 'dir') b.setAttribute('aria-expanded', String(n.open));
          b.title = n.path || n.name;
          const tw = document.createElement('span'); tw.className = 'tw';
          if (n.kind === 'dir') tw.innerHTML = CHEVRON;
          const ic = document.createElement('span'); ic.className = 'ico';
          ic.innerHTML = n.kind === 'dir' ? (n.open ? FOLDER_OPEN : FOLDER) : fileIcon(n.name);
          const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = n.name;
          b.append(tw, ic, nm); frag.append(b);
        }
        if (n.kind === 'dir' && n.open && n.children) walk(n.children, depth + 1, n);
      }
    };
    walk(root.children || [], 0, root);
    if (!rows) {
      const empty = document.createElement('div'); empty.className = 'node note'; empty.textContent = 'Empty folder';
      frag.append(empty);
    }
    tree.replaceChildren(frag);
    markTreeCurrent();
    if (editing?.inp) {
      const inp = editing.inp;
      inp.focus();
      if (!editing.selected) {
        editing.selected = true;
        const v = inp.value;
        const dot = editing.mode === 'rename' && editing.node.kind === 'file' ? v.lastIndexOf('.') : -1;
        inp.setSelectionRange(0, dot > 0 ? dot : v.length);
      }
    }
  }
  // Kept from index.html so it can be shown again whenever no folder is open.
  const emptyPanel = $('exEmpty');

  async function markTreeCurrent() {
    const tree = $('tree');
    tree.querySelectorAll('.node.current').forEach(el => el.classList.remove('current'));
    if (!active || !root) return;
    for (const [id, n] of nodeIndex) {
      if (n.kind !== 'file') continue;
      let same = false;
      if (n.path && active.path) same = n.path === active.path;
      else if (n.handle && active.handle) same = await active.handle.isSameEntry(n.handle).catch(() => false);
      if (same) { tree.querySelector(`[data-node="${id}"]`)?.classList.add('current'); break; }
    }
  }

  async function onTreeClick(e) {
    const el = e.target.closest('[data-node]');
    const n = el && nodeIndex.get(el.dataset.node);
    if (!n) return;
    if (n.kind === 'dir') { await toggleDir(n); return; }
    openNode(n);
  }

  async function toggleDir(n, focus = true) {
    n.open = !n.open;
    if (n.open && !n.children) {
      try { await loadChildren(n); } catch (err) { n.open = false; fail('Could not read folder', err); }
    }
    renderTree();
    if (focus) nodeEl(n)?.focus();
  }

  async function openNode(n) {
    try {
      if (n.path) await openPath(n.path);
      else if (n.handle) await openHandle(n.handle);
    } catch (err) { fail('Could not open ' + n.name, err); }
  }

  const nodeEl = n => {
    for (const [id, m] of nodeIndex) if (m === n) return $('tree').querySelector(`[data-node="${id}"]`);
    return null;
  };

  function collapseAll() {
    const walk = list => { for (const n of list || []) if (n.kind === 'dir') { n.open = false; walk(n.children); } };
    if (root) { walk(root.children); renderTree(); }
  }

  const clampExplorer = w => Math.round(Math.max(160, Math.min(w, Math.max(160, window.innerWidth * 0.6))));
  function setExplorerWidth(w, save) {
    const v = clampExplorer(Number.isFinite(w) ? w : DEFAULTS.explorerWidth);
    $('explorer').style.width = v + 'px';
    if (save) { prefs.explorerWidth = v; savePrefs(); }
  }
  function wireSash() {
    const sash = $('exSash'), aside = $('explorer');
    sash.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      sash.setPointerCapture(e.pointerId);
      sash.classList.add('active'); document.body.classList.add('resizing');
      const left = aside.getBoundingClientRect().left;
      const move = ev => setExplorerWidth(ev.clientX - left, false);
      const up = () => {
        sash.removeEventListener('pointermove', move);
        sash.removeEventListener('pointerup', up);
        sash.removeEventListener('pointercancel', up);
        sash.classList.remove('active'); document.body.classList.remove('resizing');
        setExplorerWidth(aside.getBoundingClientRect().width, true);
      };
      sash.addEventListener('pointermove', move);
      sash.addEventListener('pointerup', up);
      sash.addEventListener('pointercancel', up);
    });
    sash.addEventListener('dblclick', () => setExplorerWidth(DEFAULTS.explorerWidth, true));
    sash.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      setExplorerWidth(aside.getBoundingClientRect().width + (e.key === 'ArrowRight' ? 16 : -16), true);
    });
    window.addEventListener('resize', () => { if (!aside.hidden) setExplorerWidth(prefs.explorerWidth, false); });
  }

  function setExplorer(show) {
    $('explorer').hidden = !show;
    $('explorerBtn').setAttribute('aria-pressed', String(show));
    if (prefs.explorer !== show) { prefs.explorer = show; savePrefs(); }
  }

  // ---------- Session (saved on tab changes and when the window hides/closes) ----------
  function saveSession() {
    if (!ready) return;
    try {
      if (active) active.view = ed.saveViewState();
      let used = 0;
      const files = [];
      for (const t of tabs) {
        if (!t.path && t.handle && !t.dirty) continue; // clean browser file: can't be reopened without its handle
        const entry = { name: t.name, path: t.path || null, language: langOf(t.model), dirty: t.dirty, active: t === active, view: t.view || null };
        if (t.dirty || !t.path) {
          const c = t.model.getValue();
          if (used + c.length > MAX_SESSION_CHARS) continue;
          used += c.length; entry.content = c;
        }
        files.push(entry);
      }
      const session = { v: 1, files };
      if (isTauri && root?.path) session.folder = root.path;
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (e) { console.warn('[ashPad] session save failed', e); }
  }

  function migrateOldSession() {
    const old = readJSON('ashSession', null);
    if (!Array.isArray(old?.files)) return null;
    const files = old.files
      .filter(f => f && typeof f.content === 'string' && (f.dirty || /^Untitled/.test(f.name || '')))
      .map(f => ({ name: f.name || 'Untitled', content: f.content, language: f.language, dirty: !!f.dirty }));
    return { files };
  }

  async function restoreSession() {
    const s = readJSON(SESSION_KEY, null) || migrateOldSession();
    try { OLD_KEYS.forEach(k => localStorage.removeItem(k)); } catch {}
    let toActivate = null;
    for (const f of s?.files || []) {
      try {
        let text = f.content;
        if (text == null && f.path && isTauri) text = await invoke('read_text_file', { path: f.path });
        if (text == null) continue;
        const t = addTab({ name: f.name, text, path: f.path || null, dirty: !!f.dirty, language: f.language, view: f.view }, false);
        if (f.active) toActivate = t;
      } catch (e) { console.warn('[ashPad] skipped', f?.name, e); }
    }
    if (isTauri && s?.folder) {
      try { root = folderNode(s.folder); await loadChildren(root); renderTree(); } catch { root = null; }
    }
    if (toActivate || tabs.length) switchTo(toActivate || tabs[tabs.length - 1]);
  }

  // =====================================================================
  // Right-click menus, Explorer file actions, and "no browser" behaviour
  // =====================================================================

  const errText = e => (typeof e === 'string' ? e : (e?.message || String(e)));

  // ---------- Paths (Windows-style, case-insensitive) ----------
  const sepOf = p => (String(p).includes('/') && !String(p).includes('\\') ? '/' : '\\');
  const trimSep = p => String(p).replace(/[\\/]+$/, '');
  const joinPath = (dir, name) => trimSep(dir) + sepOf(dir) + name;
  const parentPath = p => trimSep(p).replace(/[\\/][^\\/]*$/, '');
  const samePath = (a, b) => !!a && !!b && trimSep(a).toLowerCase() === trimSep(b).toLowerCase();
  const isUnder = (p, dir) => !!p && !!dir && String(p).toLowerCase().startsWith((trimSep(dir) + sepOf(dir)).toLowerCase());
  const relPath = p => (root?.path && isUnder(p, root.path) ? String(p).slice(trimSep(root.path).length + 1) : p);

  function badName(name) {
    if (!name) return 'Enter a name.';
    if (/[\\/:*?"<>|]/.test(name)) return 'A name can\'t contain \\ / : * ? " < > |';
    if (name === '.' || name === '..') return 'That name isn\'t allowed.';
    if (/[. ]$/.test(name)) return 'A name can\'t end with a dot or a space.';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name)) return 'That name is reserved by Windows.';
    return '';
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.append(ta); ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    }
    toast('Copied');
  }

  function showInOS(p) {
    if (!isTauri || !p) return;
    invoke('reveal_in_explorer', { path: p }).catch(e => fail('Could not open Windows Explorer', e));
  }

  // ---------- One themed context menu, reused everywhere ----------
  // items: { label, kbd?, action, disabled? } | '-' (separator) | falsy (skipped)
  let ctxOpen = false, ctxDone = null;
  function closeCtx() { ctxDone?.(false); }
  function showCtx(x, y, items, focusFirst = false) {
    closeCtx();
    const menu = $('ctx');
    menu.replaceChildren();
    for (const it of items) {
      if (!it) continue;
      if (it === '-') {
        if (menu.lastElementChild && menu.lastElementChild.tagName !== 'HR') menu.append(document.createElement('hr'));
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.append(document.createTextNode(it.label));
      if (it.kbd) { const k = document.createElement('kbd'); k.textContent = it.kbd; b.append(k); }
      if (it.disabled) b.disabled = true;
      b._act = it.action;
      menu.append(b);
    }
    while (menu.lastElementChild?.tagName === 'HR') menu.lastElementChild.remove();
    if (!menu.childElementCount) { document.querySelectorAll('.ctx-target').forEach(el => el.classList.remove('ctx-target')); return; }

    menu.style.left = '0px'; menu.style.top = '0px';
    menu.hidden = false;
    const r = menu.getBoundingClientRect(), m = 4;
    let left = x, top = y;
    if (left + r.width > innerWidth - m) left = Math.max(m, x - r.width);
    if (top + r.height > innerHeight - m) top = Math.max(m, innerHeight - r.height - m);
    menu.style.left = Math.round(left) + 'px'; menu.style.top = Math.round(top) + 'px';
    ctxOpen = true;

    const prevFocus = document.activeElement;
    const btns = () => [...menu.querySelectorAll('button:not([disabled])')];
    const done = restoreFocus => {
      menu.hidden = true; ctxOpen = false; ctxDone = null;
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onBlur);
      menu.removeEventListener('click', onClick);
      document.querySelectorAll('.ctx-target').forEach(el => el.classList.remove('ctx-target'));
      if (restoreFocus && prevFocus?.isConnected) prevFocus.focus();
    };
    const onDown = e => { if (!menu.contains(e.target)) done(false); };
    const onWheel = e => { if (!menu.contains(e.target)) done(false); };
    const onBlur = () => done(false);
    const onClick = e => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const act = b._act;
      done(false);
      act?.();
    };
    const onKey = e => {
      e.stopPropagation();
      const list = btns(), i = list.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); done(true); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); list[i < 0 ? list.length - 1 : (i - 1 + list.length) % list.length]?.focus(); return; }
      if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); return; }
      if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); return; }
      if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); list[i].click(); return; }
      e.preventDefault();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('wheel', onWheel, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onBlur);
    menu.addEventListener('click', onClick);
    ctxDone = done;
    if (focusFirst) btns()[0]?.focus();
  }

  // Where to open a menu: mouse position, or under the element for the keyboard (Menu key / Shift+F10).
  function menuPoint(e, el) {
    if (e.clientX || e.clientY) return [e.clientX, e.clientY, false];
    const r = el?.getBoundingClientRect?.();
    return r ? [r.left + 16, r.bottom, true] : [40, 40, true];
  }

  // ---------- Close several tabs at once ----------
  async function closeTabs(list) {
    list = list.filter(t => tabs.includes(t));
    if (!list.length || dlgOpen) return;
    if (list.length === 1) return closeTab(list[0]);
    const dirty = list.filter(t => t.dirty);
    if (dirty.length) {
      const shown = dirty.slice(0, 5).map(t => '• ' + t.name).join('\n') + (dirty.length > 5 ? `\n…and ${dirty.length - 5} more` : '');
      const choice = await ask({
        title: dirty.length === 1 ? `Save changes to "${dirty[0].name}"?` : `Save changes to ${dirty.length} files?`,
        message: shown + "\n\nYour changes will be lost if you don't save them.",
        buttons: [
          { id: 'discard', label: "Don't Save" },
          { id: 'cancel', label: 'Cancel', gapBefore: true },
          { id: 'save', label: dirty.length === 1 ? 'Save' : 'Save All', primary: true }
        ]
      });
      if (choice === 'cancel') return;
      if (choice === 'save') {
        for (const t of dirty) if (tabs.includes(t) && !(await save(t))) return; // stop if a save is cancelled
      }
    }
    // Move to a tab that stays open first, so we don't flick through closing ones.
    if (active && list.includes(active)) {
      const i = tabs.indexOf(active);
      const keep = tabs.slice(i + 1).find(t => !list.includes(t)) || tabs.slice(0, i).reverse().find(t => !list.includes(t));
      if (keep) switchTo(keep);
    }
    for (const t of list) if (tabs.includes(t)) { rememberClosed(t); dropTab(t); }
  }

  // ---------- Tab menus ----------
  function tabMenu(t, x, y, kb) {
    const i = tabs.indexOf(t);
    const others = tabs.filter(o => o !== t);
    const right = tabs.slice(i + 1);
    const saved = tabs.filter(o => !o.dirty);
    const inFolder = !!(t.path && root?.path && isUnder(t.path, root.path));
    showCtx(x, y, [
      { label: 'Close', kbd: 'Ctrl+W', action: () => closeTab(t) },
      { label: 'Close Others', disabled: !others.length, action: () => closeTabs(others) },
      { label: 'Close to the Right', disabled: !right.length, action: () => closeTabs(right) },
      { label: 'Close Saved', disabled: !saved.length, action: () => closeTabs(saved) },
      { label: 'Close All', action: () => closeTabs([...tabs]) },
      '-',
      t.path && { label: 'Copy Path', action: () => copyText(t.path) },
      inFolder && { label: 'Copy Relative Path', action: () => copyText(relPath(t.path)) },
      { label: 'Copy Name', action: () => copyText(t.name) },
      '-',
      inFolder && { label: 'Reveal in Explorer', action: () => revealInTree(t.path) },
      isTauri && t.path && { label: 'Show in Windows Explorer', action: () => showInOS(t.path) }
    ], kb);
  }

  function tabBarMenu(x, y, kb) {
    showCtx(x, y, [
      { label: 'New File', kbd: 'Ctrl+N', action: newFile },
      { label: 'Reopen Closed Tab', kbd: 'Ctrl+Shift+T', disabled: !closedTabs.length, action: reopenClosed },
      '-',
      { label: 'Close Saved', disabled: !tabs.some(t => !t.dirty), action: () => closeTabs(tabs.filter(t => !t.dirty)) },
      { label: 'Close All', action: () => closeTabs([...tabs]) }
    ], kb);
  }

  // ---------- Explorer menus ----------
  const canFs = n => isTauri && !!n?.path;
  const canCreateIn = n => canFs(n) || !!n?.handle;
  const canRename = n => canFs(n) || typeof n?.handle?.move === 'function';

  function nodeMenu(n, x, y, kb) {
    const pathItems = n.path ? [
      { label: 'Copy Path', action: () => copyText(n.path) },
      { label: 'Copy Relative Path', action: () => copyText(relPath(n.path)) }
    ] : [{ label: 'Copy Name', action: () => copyText(n.name) }];
    const items = n.kind === 'file' ? [
      { label: 'Open', action: () => openNode(n) },
      '-',
      canRename(n) && { label: 'Rename', kbd: 'F2', action: () => startRename(n) },
      canFs(n) && { label: 'Delete', kbd: 'Delete', action: () => deleteNode(n) },
      '-',
      ...pathItems,
      '-',
      canFs(n) && { label: 'Show in Windows Explorer', action: () => showInOS(n.path) }
    ] : [
      canCreateIn(n) && { label: 'New File…', action: () => startNew('file', n) },
      canCreateIn(n) && { label: 'New Folder…', action: () => startNew('folder', n) },
      '-',
      canRename(n) && { label: 'Rename', kbd: 'F2', action: () => startRename(n) },
      canFs(n) && { label: 'Delete', kbd: 'Delete', action: () => deleteNode(n) },
      '-',
      ...pathItems,
      '-',
      { label: n.open ? 'Collapse' : 'Expand', action: () => toggleDir(n) },
      canFs(n) && { label: 'Show in Windows Explorer', action: () => showInOS(n.path) }
    ];
    showCtx(x, y, items, kb);
  }

  function emptyMenu(x, y, kb) {
    if (!root) return; // no menu here: use the folder button above
    showCtx(x, y, [
      canCreateIn(root) && { label: 'New File…', action: () => startNew('file', root) },
      canCreateIn(root) && { label: 'New Folder…', action: () => startNew('folder', root) },
      '-',
      { label: 'Refresh', action: refreshFolder },
      { label: 'Collapse All', action: collapseAll },
      '-',
      { label: 'Open Folder…', kbd: 'Ctrl+K Ctrl+O', action: openFolder },
      root.path && { label: 'Copy Path', action: () => copyText(root.path) },
      canFs(root) && { label: 'Show in Windows Explorer', action: () => showInOS(root.path) }
    ], kb);
  }

  // ---------- Reveal a file in ashPad's Explorer ----------
  async function revealInTree(p) {
    if (!root?.path || !isUnder(p, root.path)) return;
    setExplorer(true);
    const parts = relPath(p).split(/[\\/]/).filter(Boolean);
    let node = root;
    try {
      for (let k = 0; k < parts.length - 1; k++) {
        await loadChildren(node);
        const next = node.children.find(c => c.kind === 'dir' && c.name.toLowerCase() === parts[k].toLowerCase());
        if (!next) break;
        next.open = true; node = next;
        await loadChildren(node);
      }
    } catch (e) { fail('Could not reveal file', e); }
    renderTree();
    focusNodeByPath(p, true);
  }

  function focusNodeByPath(p, flash = false) {
    for (const [id, n] of nodeIndex) {
      if (!n.path || !samePath(n.path, p)) continue;
      const el = $('tree').querySelector(`[data-node="${id}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'nearest' });
      el.focus({ preventScroll: true });
      if (flash) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 900); }
      return;
    }
  }

  // ---------- Inline new / rename box in the tree ----------
  // { mode: 'file'|'folder'|'rename', parent, node?, value?, inp?, busy?, selected?, fromBlur? }
  let editing = null;

  function editRow(depth, kind, value, open) {
    const job = editing;
    const row = document.createElement('div');
    row.className = 'node edit ' + kind;
    row.style.setProperty('--d', depth);
    if (kind === 'dir') row.setAttribute('aria-expanded', String(!!open));
    const tw = document.createElement('span'); tw.className = 'tw';
    if (kind === 'dir') tw.innerHTML = CHEVRON;
    const ic = document.createElement('span'); ic.className = 'ico';
    ic.innerHTML = kind === 'dir' ? (open ? FOLDER_OPEN : FOLDER) : fileIcon(value);
    const inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'ren'; inp.value = value;
    inp.spellcheck = false; inp.autocomplete = 'off';
    inp.setAttribute('aria-label', job.mode === 'rename' ? 'New name' : kind === 'dir' ? 'Folder name' : 'File name');
    inp.addEventListener('input', () => {
      job.value = inp.value;
      if (kind !== 'dir') ic.innerHTML = fileIcon(inp.value);
      const v = inp.value.trim();
      inp.classList.toggle('bad', !!v && !!badName(v));
    });
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commitEdit(inp, false); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(true); }
    });
    inp.addEventListener('blur', () => { if (editing === job && job.inp === inp && !job.busy) commitEdit(inp, true); });
    row.append(tw, ic, inp);
    job.inp = inp;
    return row;
  }

  const editingLive = () => !!(editing && editing.inp && editing.inp.isConnected);

  async function startNew(mode, parent) {
    if (editingLive() || !parent || !canCreateIn(parent)) return;
    editing = null;
    setExplorer(true);
    if (parent !== root) {
      parent.open = true;
      try { await loadChildren(parent); } catch (e) { fail('Could not read folder', e); return; }
    }
    editing = { mode, parent };
    renderTree();
    editing?.inp?.scrollIntoView({ block: 'nearest' });
  }

  function startRename(n) {
    if (editingLive() || !n || !canRename(n)) return;
    editing = { mode: 'rename', node: n, parent: n.parent || root };
    renderTree();
  }

  function cancelEdit(refocus) {
    const job = editing;
    if (!job) return;
    editing = null;
    renderTree();
    if (refocus && job.mode === 'rename') nodeEl(job.node)?.focus();
  }

  async function commitEdit(inp, fromBlur) {
    const job = editing;
    if (!job || job.busy || job.inp !== inp) return;
    const name = inp.value.trim();
    if (!name || (job.mode === 'rename' && name === job.node.name)) { cancelEdit(!fromBlur); return; }
    const err = badName(name);
    if (err) {
      toast(err);
      if (fromBlur) cancelEdit(false); else inp.focus();
      return;
    }
    job.busy = true; job.fromBlur = fromBlur;
    try {
      if (job.mode === 'rename') await doRename(job, name);
      else await doCreate(job, name);
    } catch (e) {
      console.error('[ashPad]', e);
      toast((job.mode === 'rename' ? 'Could not rename: ' : 'Could not create: ') + errText(e));
      job.busy = false;
      if (editing === job && !fromBlur && job.inp?.isConnected) job.inp.focus();
      else if (editing === job) cancelEdit(false);
    }
  }

  async function doCreate(job, name) {
    const parent = job.parent, kind = job.mode;
    let newPath = null, newHandle = null;
    if (canFs(parent)) {
      newPath = joinPath(parent.path, name);
      await invoke(kind === 'file' ? 'create_file' : 'create_dir', { path: newPath });
    } else if (parent.handle) {
      const exists = await parent.handle.getFileHandle(name).then(() => true, () => false) ||
        await parent.handle.getDirectoryHandle(name).then(() => true, () => false);
      if (exists) throw 'A file or folder with that name already exists.';
      newHandle = kind === 'file'
        ? await parent.handle.getFileHandle(name, { create: true })
        : await parent.handle.getDirectoryHandle(name, { create: true });
    } else return;
    editing = null;
    await reloadDir(parent).catch(() => {});
    renderTree();
    if (kind === 'file') {
      if (newPath) await openPath(newPath);
      else if (newHandle) await openHandle(newHandle);
    } else if (newPath && !job.fromBlur) {
      focusNodeByPath(newPath, true);
    }
  }

  async function doRename(job, name) {
    const n = job.node, parent = n.parent || root;
    if (canFs(n)) {
      const oldPath = n.path, newPath = joinPath(parentPath(oldPath), name);
      await invoke('rename_path', { from: oldPath, to: newPath });
      // Keep open tabs pointing at the right file.
      for (const t of tabs) {
        if (!t.path) continue;
        if (samePath(t.path, oldPath)) { t.path = newPath; renameTab(t, name); }
        else if (n.kind === 'dir' && isUnder(t.path, oldPath)) t.path = newPath + String(t.path).slice(trimSep(oldPath).length);
      }
      editing = null;
      await reloadDir(parent).catch(() => {});
      const fresh = parent.children?.find(c => samePath(c.path, newPath));
      if (fresh && n.kind === 'dir' && n.open) { fresh.open = true; await reloadDir(fresh).catch(() => {}); }
      renderTree(); renderTabs(); updateTitle(); saveSession();
      if (!job.fromBlur) focusNodeByPath(newPath);
    } else if (typeof n.handle?.move === 'function') {
      const affected = [];
      for (const t of tabs) if (t.handle && await t.handle.isSameEntry(n.handle).catch(() => false)) affected.push(t);
      await n.handle.move(name);
      for (const t of affected) renameTab(t, name);
      editing = null;
      await reloadDir(parent).catch(() => {});
      renderTree(); renderTabs(); updateTitle();
    }
  }

  // ---------- Delete (to the Recycle Bin, desktop app only) ----------
  async function deleteNode(n) {
    if (!canFs(n) || dlgOpen || editingLive()) return;
    const choice = await ask({
      title: `Move "${n.name}" to the Recycle Bin?`,
      message: n.kind === 'dir'
        ? 'This folder and everything in it will be moved to the Recycle Bin.'
        : 'You can restore it from the Recycle Bin.',
      buttons: [
        { id: 'cancel', label: 'Cancel', gapBefore: true },
        { id: 'delete', label: 'Delete', primary: true }
      ]
    });
    if (choice !== 'delete') return;
    try { await invoke('trash_path', { path: n.path }); }
    catch (e) { fail('Could not delete: ' + errText(e), e); return; }
    // Clean tabs close; tabs with unsaved changes stay open as unsaved copies.
    for (const t of [...tabs]) {
      if (!t.path) continue;
      if (samePath(t.path, n.path) || (n.kind === 'dir' && isUnder(t.path, n.path))) {
        if (t.dirty) t.path = null; else dropTab(t);
      }
    }
    await reloadDir(n.parent || root).catch(() => {});
    renderTree(); renderTabs(); updateTitle(); saveSession();
    toast('Moved to the Recycle Bin');
  }

  // ---------- Wire menus + explorer keys ----------
  function wireContextMenus() {
    const bar = document.querySelector('.tabbar');
    bar.addEventListener('contextmenu', e => {
      e.preventDefault();
      const el = e.target.closest('.tab');
      const t = el && tabs.find(x => String(x.id) === el.dataset.id);
      if (t) {
        el.classList.add('ctx-target');
        const [x, y, kb] = menuPoint(e, el);
        tabMenu(t, x, y, kb);
      } else {
        const [x, y, kb] = menuPoint(e, bar);
        tabBarMenu(x, y, kb);
      }
    });

    const tree = $('tree');
    tree.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (e.target.closest('.edit')) return;
      const el = e.target.closest('[data-node]');
      const n = el && nodeIndex.get(el.dataset.node);
      if (n) {
        el.classList.add('ctx-target');
        el.focus({ preventScroll: true });
        const [x, y, kb] = menuPoint(e, el);
        nodeMenu(n, x, y, kb);
      } else {
        const [x, y, kb] = menuPoint(e, tree);
        emptyMenu(x, y, kb);
      }
    });
    tree.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      const el = e.target.closest?.('[data-node]');
      const n = el && nodeIndex.get(el.dataset.node);
      if (!n) return;
      if (e.key === 'F2') { e.preventDefault(); startRename(n); }
      else if (e.key === 'Delete') { e.preventDefault(); deleteNode(n); }
    });
  }

  // ---------- Hide everything that gives away "this is a browser" ----------
  function wireNoBrowserChrome() {
    // 1) Never show the browser's right-click menu. The editor keeps Monaco's own menu
    //    (it opens before this runs); tabs and the Explorer have ashPad's menu.
    window.addEventListener('contextmenu', e => e.preventDefault());

    // 2) Browser keys: reload, print, view source, downloads, devtools, find bar, back/forward.
    window.addEventListener('keydown', e => {
      const k = (e.key || '').toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const el = e.target && e.target.nodeType === 1 ? e.target : null;
      const inEditor = !!el?.closest('#editor');
      const inField = !inEditor && !!el?.closest('input, textarea, select');
      const block = () => { e.preventDefault(); };

      if (k === 'f5' || k === 'f12' || k === 'browserback' || k === 'browserforward' || k === 'browserrefresh') return block();
      if (ctrl && k === 'r') return block();
      if (ctrl && e.shiftKey && (k === 'i' || k === 'j' || k === 'c' || k === 'delete')) return block();
      if (e.altKey && !ctrl && (k === 'arrowleft' || k === 'arrowright') && !inEditor) return block();
      if (inEditor) return; // Monaco handles its own keys

      if (k === 'f3' || k === 'f7') return block();
      if (ctrl && !e.altKey) {
        if (k === 'f') { block(); if (!dlgOpen && !ctxOpen) run('find'); return; }
        if (k === 'h') { block(); if (!dlgOpen && !ctxOpen) run('replace'); return; }
        if (k === 'g') { block(); if (!dlgOpen && !ctxOpen) run('goto'); return; }
        if (k === 'a' && !inField) return block();
        if (['u', 'j', 'd', 'l', 'e'].includes(k)) return block();
      }
    }, true);

    // 3) No drag ghosts of icons/text (tab reordering still works).
    document.addEventListener('dragstart', e => {
      const el = e.target?.nodeType === 1 ? e.target : e.target?.parentElement;
      if (!el?.closest('.tab') && !el?.closest('#editor')) e.preventDefault();
    }, true);

    // 4) No middle-click auto-scroll circle outside the editor.
    document.addEventListener('mousedown', e => {
      if (e.button === 1 && !e.target.closest?.('#editor')) e.preventDefault();
    }, true);
  }

  // ---------- About ----------
  const APP_VERSION = '1.1.0'; // shown in the browser test; the desktop app reads its real version
  async function showAbout() {
    if (dlgOpen) return;
    let v = APP_VERSION;
    if (isTauri) { try { v = await T.app.getVersion(); } catch {} }
    $('aboutVer').textContent = 'Version ' + v;
    const back = $('aboutBack');
    const prevFocus = document.activeElement;
    const done = () => {
      back.hidden = true; dlgOpen = false;
      back.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
      try { (prevFocus?.isConnected ? prevFocus : ed)?.focus(); } catch {}
    };
    const onClick = e => { if (e.target === back || e.target.id === 'aboutClose') done(); };
    const onKey = e => {
      e.stopPropagation();
      e.preventDefault();
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') done();
      else if (e.key === 'Tab') $('aboutClose').focus();
    };
    back.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    dlgOpen = true; back.hidden = false;
    $('aboutClose').focus();
  }

  // ---------- Commands ----------
  const runAction = id => { ed.focus(); ed.getAction(id)?.run(); };
  const pops = {};
  const COMMANDS = {
    new: newFile,
    open: openFile,
    folder: openFolder,
    save: () => save(),
    saveas: () => save(active, true),
    close: () => closeTab(),
    reopen: reopenClosed,
    find: () => runAction('actions.find'),
    replace: () => runAction('editor.action.startFindReplaceAction'),
    goto: () => runAction('editor.action.gotoLine'),
    format: () => {
      const a = ed.getAction('editor.action.formatDocument');
      if (a && a.isSupported()) { ed.focus(); a.run(); } else toast('No formatter for this language');
    },
    explorer: () => setExplorer($('explorer').hidden),
    settings: () => pops.settings?.(true),
    about: showAbout,
    wrap: () => setPref('wrap', !prefs.wrap),
    theme: toggleLightDark,
    zoomin: () => zoom(1),
    zoomout: () => zoom(-1),
    zoomreset: () => setPref('font', DEFAULTS.font)
  };
  const run = cmd => COMMANDS[cmd]?.();

  // ---------- UI wiring ----------
  // ---------- Themed tooltips ----------
  // One shared element. Any `title` outside the editor is moved to data-tip on hover
  // (so the native grey tooltip never shows) and drawn with theme colours instead.
  function wireTooltips() {
    const tip = $('tip');
    let target = null, timer = 0, warm = 0;
    const hide = () => {
      clearTimeout(timer); target = null;
      tip.classList.remove('show'); tip.hidden = true;
    };
    const place = el => {
      const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect(), m = 6;
      let x = r.left + r.width / 2 - t.width / 2;
      x = Math.max(m, Math.min(x, innerWidth - t.width - m));
      let y = r.bottom + m;
      if (y + t.height > innerHeight - m) y = r.top - t.height - m;
      tip.style.left = Math.round(x) + 'px';
      tip.style.top = Math.round(Math.max(m, y)) + 'px';
    };
    const show = el => {
      const text = el.dataset.tip;
      if (!text || !el.isConnected) return;
      tip.textContent = text; tip.hidden = false;
      place(el);
      tip.classList.add('show');
      warm = Date.now();
    };
    document.addEventListener('mouseover', e => {
      const el = e.target.closest?.('[title],[data-tip]');
      if (!el || el.closest('#editor')) { if (target && !target.contains(e.target)) hide(); return; }
      if (el.hasAttribute('title')) {
        const t = el.getAttribute('title');
        el.removeAttribute('title');
        if (t) el.dataset.tip = t; else delete el.dataset.tip;
      }
      if (el === target) return;
      hide();
      if (!el.dataset.tip) return;
      target = el;
      // Fast when moving between buttons, short delay on first hover.
      timer = setTimeout(() => show(el), Date.now() - warm < 600 ? 60 : 450);
    }, true);
    document.addEventListener('mouseout', e => {
      if (target && !target.contains(e.relatedTarget)) { if (tip.classList.contains('show')) warm = Date.now(); hide(); }
    }, true);
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'blur', 'dragstart']) window.addEventListener(ev, hide, true);
  }

  function wireUI() {
    wireTooltips();
    wireNoBrowserChrome();
    wireContextMenus();
    // Popovers: the ☰ menu, and Settings (opened from the menu). Only one open at a time.
    const menuBtn = $('menuBtn');
    const popPairs = [['menu', $('menu')], ['settings', $('settings')]];
    const anyOpen = () => popPairs.some(([, p]) => !p.hidden);
    const closeAll = except => {
      popPairs.forEach(([k, p]) => { if (k !== except) p.hidden = true; });
      menuBtn.setAttribute('aria-expanded', String(anyOpen()));
    };
    for (const [key, pop] of popPairs) {
      pops[key] = open => {
        closeAll(key);
        pop.hidden = !open;
        menuBtn.setAttribute('aria-expanded', String(anyOpen()));
        if (open && key === 'settings') { syncSettingsUI(); $('setTheme').focus(); }
      };
    }
    menuBtn.addEventListener('click', () => { if (anyOpen()) closeAll(); else pops.menu(true); });
    $('menu').addEventListener('click', e => {
      const b = e.target.closest('[data-cmd]');
      if (!b) return;
      closeAll(); run(b.dataset.cmd);
    });
    document.addEventListener('pointerdown', e => { if (!e.target.closest('.pop-wrap')) closeAll(); }, true);

    $('newBtn').addEventListener('click', newFile);
    $('themeBtn').addEventListener('click', toggleLightDark);
    $('explorerBtn').addEventListener('click', COMMANDS.explorer);
    $('exOpen').addEventListener('click', openFolder);
    $('exRefresh').addEventListener('click', refreshFolder);
    $('tree').addEventListener('click', onTreeClick);

    const tabHost = $('tabs');
    const tabById = el => tabs.find(t => String(t.id) === el?.dataset.id || String(t.id) === el?.dataset.close);
    tabHost.addEventListener('click', e => {
      const x = e.target.closest('[data-close]');
      if (x) { closeTab(tabById(x)); return; }
      const el = e.target.closest('.tab');
      if (el) switchTo(tabById(el));
    });
    tabHost.addEventListener('auxclick', e => { if (e.button === 1) { const el = e.target.closest('.tab'); if (el) closeTab(tabById(el)); } });
    tabHost.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
    tabHost.addEventListener('wheel', e => { if (!e.ctrlKey && e.deltaY) { tabHost.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    document.querySelector('.tabbar').addEventListener('dblclick', e => { if (!e.target.closest('.tab,button')) newFile(); });

    $('fileInput').addEventListener('change', async e => {
      for (const f of e.target.files) openText(f.name, await f.text());
      e.target.value = '';
    });

    // Keyboard shortcuts (capture phase so they win over the browser where allowed).
    let chordK = 0;
    window.addEventListener('keydown', e => {
      if (dlgOpen || ctxOpen) return;
      const ctrl = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase(), c = e.code;
      let cmd = null, act = null;
      if (e.key === 'Escape' && anyOpen()) { closeAll(); ed?.focus(); e.preventDefault(); return; }
      if (e.key === 'F1') { e.preventDefault(); return; }
      if (ctrl && !e.altKey) {
        if (k === 'k' && !e.shiftKey) { chordK = Date.now(); e.preventDefault(); e.stopPropagation(); return; }
        const inChord = Date.now() - chordK < 1500; chordK = 0;
        if (inChord && k === 'o') cmd = 'folder';
        else if (k === 't' && e.shiftKey) cmd = 'reopen';
        else if (k === 'n' && !e.shiftKey) cmd = 'new';
        else if (k === 'o') cmd = 'open';
        else if (k === 's') cmd = e.shiftKey ? 'saveas' : 'save';
        else if (k === 'w') cmd = 'close';
        else if (k === 'b') cmd = 'explorer';
        else if (k === ',') cmd = 'settings';
        else if (k === 'p') act = () => {}; // swallow browser print
        else if (k === 'tab') act = () => cycle(e.shiftKey ? -1 : 1);
        else if (k === 'pagedown') act = () => cycle(1);
        else if (k === 'pageup') act = () => cycle(-1);
        else if (k === '=' || k === '+' || c === 'Equal' || c === 'NumpadAdd') cmd = 'zoomin';
        else if (k === '-' || k === '_' || c === 'Minus' || c === 'NumpadSubtract') cmd = 'zoomout';
        else if (k === '0' || c === 'Digit0' || c === 'Numpad0') cmd = 'zoomreset';
      } else if (e.altKey && !ctrl && !e.shiftKey && k === 'z') cmd = 'wrap';
      if (!cmd && !act) return;
      e.preventDefault(); e.stopPropagation();
      cmd ? run(cmd) : act();
    }, true);

    // Ctrl + wheel = editor zoom (never page zoom).
    window.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); e.stopPropagation();
      zoom(e.deltaY < 0 ? 1 : -1);
    }, { passive: false, capture: true });

    // Drag & drop files (browser). Tauri delivers drops through its own event.
    document.addEventListener('dragover', e => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy';
    }, true);
    document.addEventListener('drop', e => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault(); e.stopPropagation();
      const items = [...e.dataTransfer.items].filter(i => i.kind === 'file');
      const handles = items.map(i => i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null));
      const files = items.map(i => i.getAsFile());
      Promise.all(handles).then(async hs => {
        for (let i = 0; i < items.length; i++) {
          try {
            if (hs[i]?.kind === 'file') await openHandle(hs[i]);
            else if (hs[i]?.kind === 'directory') {
              root = { name: hs[i].name, kind: 'dir', handle: hs[i], children: null, open: true };
              await loadChildren(root); setExplorer(true); renderTree();
            }
            else if (files[i] && !hs[i]) openText(files[i].name, await files[i].text());
          } catch (err) { fail('Could not open dropped item', err); }
        }
      });
    }, true);

    // Session safety: capture unsaved text whenever the window hides or closes.
    window.addEventListener('beforeunload', saveSession);
    window.addEventListener('pagehide', saveSession);
    window.addEventListener('blur', saveSession);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveSession(); });
  }

  async function wireTauri() {
    if (!isTauri) return;
    // Window buttons in the title bar (the window has no native frame).
    const win = T.window?.getCurrentWindow?.();
    if (win) {
      $('winCtl').hidden = false;
      layoutTitle();
      const maxBtn = $('winMax');
      const ICON_MAX = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1"/></svg>';
      const ICON_RESTORE = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="5.5" width="7" height="7" rx="1"/><path d="M5.5 5.5V4.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1"/></svg>';
      let lastMax = null;
      const syncMax = async () => {
        const max = await win.isMaximized().catch(() => false);
        if (max === lastMax) return;
        lastMax = max;
        maxBtn.innerHTML = max ? ICON_RESTORE : ICON_MAX;
        maxBtn.title = max ? 'Restore' : 'Maximize';
        maxBtn.setAttribute('aria-label', maxBtn.title);
        document.body.classList.toggle('maximized', max);
      };
      let resizeTimer = 0;
      win.onResized?.(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(syncMax, 80); });
      syncMax();

      $('winMin').addEventListener('click', () => win.minimize().catch(() => {}));
      maxBtn.addEventListener('click', async () => {
        if (await win.isFullscreen().catch(() => false)) await win.setFullscreen(false).catch(() => {});
        else await win.toggleMaximize().catch(() => {});
        syncMax();
      });
      $('winClose').addEventListener('click', () => { saveSession(); win.close().catch(() => {}); });

      // F11 = full screen on/off (hides the taskbar).
      window.addEventListener('keydown', async e => {
        if (e.key !== 'F11') return;
        e.preventDefault();
        const full = await win.isFullscreen().catch(() => false);
        await win.setFullscreen(!full).catch(() => {});
        document.body.classList.toggle('fullscreen', !full);
      });
    }
    const openPaths = async paths => {
      for (const p of paths || []) {
        let dir = false;
        try { dir = await invoke('is_dir', { path: p }); } catch {}
        if (!dir) { await openPath(p); continue; }
        try { root = folderNode(p); await loadChildren(root); setExplorer(true); renderTree(); saveSession(); }
        catch (e) { root = null; fail('Could not open folder', e); }
      }
    };
    try { await openPaths(await invoke('get_launch_paths')); } catch {}
    try { await T.event?.listen('ashpad-open-paths', e => openPaths(e.payload?.paths)); } catch {}
    try { await T.event?.listen('tauri://drag-drop', e => openPaths(e.payload?.paths)); } catch {}
    try { T.window?.getCurrentWindow?.().onCloseRequested?.(() => saveSession()); } catch {}
  }

  // ---------- Boot ----------
  async function init() {
    buildLangMap();
    defineThemes();
    try { monaco.editor.addKeybindingRule?.({ keybinding: monaco.KeyCode.F1, command: null }); } catch {}

    $('editor').replaceChildren();
    ed = monaco.editor.create($('editor'), Object.assign({
      model: null,
      automaticLayout: true,
      theme: monacoThemeName(),
      lineNumbersMinChars: 3,
      glyphMargin: false,
      showFoldingControls: 'mouseover',
      renderLineHighlight: 'line',
      scrollBeyondLastLine: false,
      // Smoothest feel, always on.
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      cursorStyle: 'line',
      cursorWidth: 2,
      fontLigatures: true,
      matchBrackets: 'always',
      occurrencesHighlight: 'singleFile',
      selectionHighlight: true,
      linkedEditing: true,
      dragAndDrop: true,
      copyWithSyntaxHighlighting: true,
      padding: { top: 6, bottom: 6 },
      codeLens: false,
      inlineSuggest: { enabled: false },
      'semanticHighlighting.enabled': false,
      unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false, nonBasicASCII: false },
      dropIntoEditor: { enabled: false },
      fixedOverflowWidgets: true
    }, editorOptions()));
    ed.onDidChangeCursorSelection(queueStatus);
    ed.onDidChangeModelOptions?.(queueStatus);

    fillLangSelect();
    fillSettings();
    wireUI();
    setExplorerWidth(prefs.explorerWidth, false);
    wireSash();
    wireTabDrag();
    $('exCollapse').addEventListener('click', collapseAll);
    try { new ResizeObserver(layoutTitle).observe($('titlebar')); } catch { window.addEventListener('resize', layoutTitle); }
    setExplorer(!!prefs.explorer);
    renderTree();
    applyPrefs();

    await restoreSession();
    await wireTauri();
    if (!tabs.length) newFile();
    ready = true;
    saveSession();
  }

  applyThemeUI();
  const showLoadError = err => {
    console.error('[ashPad] Monaco failed to load', err);
    $('editor').innerHTML = '<div class="loading">Could not load ./vendor/monaco/vs — check that the Monaco folder is there.</div>';
  };
  if (typeof require === 'undefined') { showLoadError('loader.js missing'); return; }
  require.config({ paths: { vs: './vendor/monaco/vs' } });
  require(['vs/editor/editor.main'], () => { init().catch(showLoadError); }, showLoadError);
})();
