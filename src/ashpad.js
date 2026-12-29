// ashPad — lightweight Monaco notepad. One script, no frameworks.
'use strict';
(() => {
  const $ = id => document.getElementById(id);

  // ---------- Storage ----------
  const PREFS_KEY = 'ashpadPrefs';
  const SESSION_KEY = 'ashpadSession';
  const UI_KEY = 'ashpadUI';
  const CUSTOM_KEY = 'ashpadCustomTheme';   // last good theme.json (fast start)
  const PENDING_KEY = 'ashpadSettingsPending'; // a settings change not yet written to settings.json
  const MAX_SESSION_CHARS = 4000000;

  function readJSON(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? fallback; }
    catch { return fallback; }
  }

  const DEFAULTS = {
    theme: 'accent',
    font: 14, tabSize: 4,
    suggest: true, paramHints: true, hover: true, diagnostics: true, autoClose: true, formatPaste: false,
    mini: true, sticky: true, lineNumbers: true, wrap: false, folding: true,
    bracketColors: true, indentGuides: true, whitespace: false,
    black: false, blackColor: '',
    fontFamily: '', lineHeight: 1.5, ligatures: true, insertSpaces: true, rulers: [],
    lineHighlight: 'line', cursorStyle: 'line', cursorBlinking: 'smooth', smoothCaret: true,
    smoothScrolling: true, scrollBeyondLastLine: true, animations: true, editorExtra: {},
    explorer: false, explorerWidth: 240,
    devBorder: 'auto'   // hidden settings.json key "devWindowBorder" (window edge experiments)
  };
  const prefs = Object.assign({}, DEFAULTS, readJSON(PREFS_KEY, {}));
  if (prefs.theme === 'monokai-light') prefs.theme = 'light';    // renamed built-in themes
  if (!['dark', 'light', 'accent', 'accentLight', 'custom'].includes(prefs.theme)) prefs.theme = DEFAULTS.theme;
  delete prefs.lastDark; delete prefs.lastLight;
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
  // Same shape as theme.json: ui (app colours), editor (editor colours), syntax (code colours).
  // Anything a theme leaves out is worked out from the colours it does set.
  // Built-in themes: ashPad Dark (VS Code-style layout in soft purple: frame a little darker than the editor) and ashPad Light (warm off-white editor, darker frame).
  const BUILTIN = {
    'dark': { name: 'ashPad Dark', dark: true,
      ui: { frame: '#17151b', frameHover: '#28242d', editor: '#201e24', text: '#dad6e1', mutedText: '#9994a4',
        accent: '#a684f5', border: '#2f2c35', menu: '#242129', hover: '#34303b' },
      editor: { foreground: '#dad6e1', selection: '#452f6a', inactiveSelection: '#452f6a99', lineHighlight: '#28252d',
        lineNumber: '#6e6878', activeLineNumber: '#d0ccd7', cursor: '#dad6e1', indentGuide: '#322e38', activeIndentGuide: '#554f5f',
        whitespace: '#46424d', ruler: '#322e38', findMatch: '#e6db7466', findMatchHighlight: '#e6db7433',
        wordHighlight: '#dad6e114', bracketMatch: '#a684f533', scrollbar: '#9994a44d', widget: '#242129', widgetBorder: '#3c3743' },
      syntax: { text: '#f8f8f2', comment: '#75715e', keyword: '#f92672', operator: '#f92672', string: '#e6db74', regexp: '#e6db74',
        number: '#ae81ff', constant: '#ae81ff', type: { color: '#66d9ef', style: 'italic' }, function: '#a6e22e', variable: '#f8f8f2',
        tag: '#f92672', attribute: '#a6e22e', attributeValue: '#e6db74', key: '#66d9ef', delimiter: '#f8f8f2' } },
    'light': { name: 'ashPad Light', dark: false,
      ui: { frame: '#e9e6e2', frameHover: '#dcd8d0', editor: '#fbfaf9', text: '#272822', mutedText: '#777269',
        accent: '#5c8a00', border: '#dedad3', menu: '#fefefe', hover: '#e7e4df' },
      editor: { foreground: '#272822', selection: '#dfe6cc', inactiveSelection: '#dfe6cc99', lineHighlight: '#f5f4f2',
        lineNumber: '#b2afa9', activeLineNumber: '#4a4a44', cursor: '#272822', indentGuide: '#edebe8', activeIndentGuide: '#cfc9bf',
        whitespace: '#d8d3cb', ruler: '#edebe8', findMatch: '#f4bf7566', findMatchHighlight: '#f4bf7533',
        wordHighlight: '#27282214', bracketMatch: '#5c8a0026', scrollbar: '#7772694d', widget: '#fefefe', widgetBorder: '#dedad3' },
      syntax: { text: '#272822', comment: '#9a9a8c', keyword: '#d6195f', operator: '#d6195f', string: '#a67c00', regexp: '#a67c00',
        number: '#7a4bd0', constant: '#7a4bd0', type: { color: '#0e87a3', style: 'italic' }, function: '#5c8a00', variable: '#272822',
        tag: '#d6195f', attribute: '#5c8a00', attributeValue: '#a67c00', key: '#0e87a3', delimiter: '#4a4a44' } }
  };
  // theme.json "extends": start from a built-in theme, or "none" to work everything out from your own colours.
  const EXTENDS = [...Object.keys(BUILTIN), 'none'];

  // What each theme.json key does (also shown as hover help when editing theme.json).
  const UI_DOC = {
    frame: 'Window frame: title bar, tabs, Explorer and status bar.',
    frameHover: 'Hover on frame items: tabs, title-bar buttons, Explorer rows.',
    editor: 'Editor background (and the open tab).',
    blackBackground: 'Editor background when "blackBackground" is on in settings.json.',
    text: 'Main text.',
    mutedText: 'Secondary text: other tabs, hints, status bar.',
    accent: 'Open tab name and icon, focus rings, links, checkboxes.',
    unsavedLine: 'Line on top of tabs with unsaved changes.',
    border: 'Borders and separators.',
    menu: 'Menus, Settings, dialogs, tooltips and editor pop-ups.',
    hover: 'Hover and selection inside menus and lists.',
    closeHover: 'Window close button hover.'
  };
  const EDITOR_DOC = {
    foreground: 'Default text colour in the editor.',
    selection: 'Selected text background.',
    inactiveSelection: 'Selection background when the editor is not focused.',
    lineHighlight: 'Current line background.',
    lineNumber: 'Line numbers.',
    activeLineNumber: 'Current line number.',
    cursor: 'Cursor.',
    indentGuide: 'Indent guide lines.',
    activeIndentGuide: 'Indent guide of the current block.',
    whitespace: 'Visible spaces and tabs.',
    ruler: 'Ruler lines (settings.json "rulers").',
    findMatch: 'Current find match.',
    findMatchHighlight: 'Other find matches.',
    wordHighlight: 'Other copies of the word under the cursor.',
    bracketMatch: 'Matching bracket background.',
    scrollbar: 'Scrollbar thumb.',
    widget: 'Editor pop-ups: suggestions, hover, find box.',
    widgetBorder: 'Border of editor pop-ups.'
  };
  const SYNTAX_DOC = {
    text: 'Plain code text.', comment: 'Comments.', keyword: 'Keywords (if, return, class…).', operator: 'Operators.',
    string: 'Strings.', regexp: 'Regular expressions.', number: 'Numbers.', constant: 'Constants.',
    type: 'Types and classes.', function: 'Functions and built-ins.', variable: 'Variables and names.',
    tag: 'HTML/XML tags.', attribute: 'HTML/XML attribute names.', attributeValue: 'HTML/XML attribute values.',
    key: 'JSON keys.', delimiter: 'Brackets, commas and other punctuation.'
  };
  const SYNTAX_TOKENS = {
    text: [''], comment: ['comment'], keyword: ['keyword'], operator: ['operator'], string: ['string'], regexp: ['regexp'],
    number: ['number'], constant: ['constant'], type: ['type', 'type.identifier'], function: ['predefined', 'function'],
    variable: ['variable', 'identifier'], tag: ['tag', 'metatag'], attribute: ['attribute.name'], attributeValue: ['attribute.value'],
    key: ['string.key.json'], delimiter: ['delimiter']
  };

  // Colour helpers. Colours are #rgb, #rgba, #rrggbb or #rrggbbaa.
  const HEX_PATTERN = '^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$';
  const HEX_RE = new RegExp(HEX_PATTERN);
  function hex(v) {
    if (typeof v !== 'string' || !HEX_RE.test(v.trim())) return null;
    let h = v.trim().slice(1).toLowerCase();
    if (h.length <= 4) h = [...h].map(c => c + c).join('');
    return '#' + h;
  }
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, pct) => {
    const x = rgb(a), y = rgb(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * pct / 100).toString(16).padStart(2, '0')).join('');
  };
  const alpha = (h, a) => h.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, '0');

  // raw theme (+ optional built-in to start from) -> a complete theme. Bad values go into warn.
  function resolveTheme(raw, base = null, warn = []) {
    raw = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const dark = typeof raw.dark === 'boolean' ? raw.dark : (base ? base.dark : true);
    const th = { name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : (base ? base.name + ' (custom)' : 'Custom'),
      dark, ui: {}, editor: {}, syntax: {}, monacoColors: {}, tokenRules: [] };
    const section = (sec, doc, read) => {
      const own = raw[sec] && typeof raw[sec] === 'object' ? raw[sec] : {};
      for (const k of Object.keys(own)) if (!(k in doc)) warn.push(sec + '.' + k);
      for (const k of Object.keys(doc)) {
        let v = own[k] == null ? null : read(own[k], k);
        if (own[k] != null && !v) warn.push(sec + '.' + k);
        if (!v && base?.[sec]?.[k] != null) v = read(base[sec][k], k);
        th[sec][k] = v || null;
      }
    };
    const syn = (v, k) => {
      const plain = k === 'comment' ? 'italic' : '';
      if (typeof v === 'string') { const c = hex(v); return c && { color: c, style: plain }; }
      if (v && typeof v === 'object' && hex(v.color)) {
        const style = typeof v.style === 'string'
          ? v.style.split(/\s+/).filter(s => /^(italic|bold|underline|strikethrough)$/.test(s)).join(' ') : plain;
        return { color: hex(v.color), style };
      }
      return null;
    };
    section('ui', UI_DOC, hex);
    section('editor', EDITOR_DOC, hex);
    section('syntax', SYNTAX_DOC, syn);
    // Fill the gaps from the colours that are set.
    const u = th.ui, e = th.editor, s = th.syntax;
    u.editor ||= dark ? '#1e1e1e' : '#ffffff';
    u.text ||= dark ? '#d4d4d4' : '#1f1f1f';
    u.accent ||= dark ? '#3794ff' : '#005fb8';
    u.mutedText ||= mix(u.text, u.editor, 40);
    u.frame ||= mix(u.editor, u.text, 6);
    u.frameHover ||= mix(u.editor, u.text, 13);
    u.blackBackground ||= '#000000';
    u.unsavedLine ||= u.accent;
    u.border ||= mix(u.editor, u.text, 15);
    u.menu ||= dark ? mix(u.editor, u.text, 10) : mix(u.editor, '#ffffff', 70);
    u.hover ||= mix(u.menu, u.text, 12);
    u.closeHover ||= '#e81123';
    const c = (color, style = '') => ({ color, style });
    s.text ||= c(u.text);
    s.comment ||= c(u.mutedText, 'italic');
    s.keyword ||= c(u.accent); s.function ||= c(u.accent);
    for (const k of ['string', 'number', 'type', 'tag', 'attribute', 'variable', 'delimiter']) s[k] ||= c(s.text.color);
    s.operator ||= s.keyword; s.regexp ||= s.string; s.constant ||= s.number;
    s.attributeValue ||= s.string; s.key ||= s.string;
    e.foreground ||= s.text.color;
    e.selection ||= mix(u.editor, u.accent, 28);
    e.inactiveSelection ||= alpha(e.selection, .6);
    e.lineHighlight ||= mix(u.editor, u.text, 5);
    e.lineNumber ||= u.mutedText;
    e.activeLineNumber ||= u.text;
    e.cursor ||= u.text;
    e.indentGuide ||= u.border;
    e.activeIndentGuide ||= e.lineNumber;
    e.whitespace ||= mix(u.editor, u.mutedText, 45);
    e.ruler ||= u.border;
    e.findMatch ||= alpha(u.accent, .4);
    e.findMatchHighlight ||= alpha(u.accent, .2);
    e.wordHighlight ||= alpha(u.text, .08);
    e.bracketMatch ||= alpha(u.accent, .2);
    e.scrollbar ||= alpha(u.mutedText, .3);
    e.widget ||= u.menu;
    e.widgetBorder ||= u.border;
    // Raw Monaco extras.
    const mc = raw.monacoColors;
    if (mc != null) {
      if (typeof mc === 'object' && !Array.isArray(mc)) {
        for (const [k, v] of Object.entries(mc)) { const h = hex(v); if (h) th.monacoColors[k] = h; else warn.push('monacoColors.' + k); }
      } else warn.push('monacoColors');
    }
    const tr = raw.tokenRules;
    if (tr != null) {
      if (Array.isArray(tr)) {
        tr.forEach((r, i) => {
          if (!r || typeof r.token !== 'string') { warn.push(`tokenRules[${i}]`); return; }
          const rule = { token: r.token };
          for (const k of ['foreground', 'background']) if (r[k] != null) { const h = hex(r[k]); if (h) rule[k] = h; else warn.push(`tokenRules[${i}].${k}`); }
          if (typeof r.fontStyle === 'string') rule.fontStyle = r.fontStyle;
          th.tokenRules.push(rule);
        });
      } else warn.push('tokenRules');
    }
    return th;
  }

  const RESOLVED = Object.fromEntries(Object.entries(BUILTIN).map(([id, raw]) => [id, resolveTheme(raw)]));

  // ---------- "Windows accent" theme: worked out from the Windows accent colour ----------
  // The accent's hue tints the frame, editor and menus (tint capped so it stays calm);
  // the accent itself, lightened to stay readable, marks the open tab. Code colours stay the same.
  const ACCENT_KEY = 'ashpadAccent';
  const ACCENT_FALLBACK = '#0078d4'; // Windows' default blue (browser test, or if Windows has none)
  let accentHex = hex(readJSON(ACCENT_KEY, null)) || ACCENT_FALLBACK;
  function toHsl(h) {
    const [r, g, b] = rgb(h).map(v => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let hue = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      hue *= 60; if (hue < 0) hue += 360;
    }
    return [hue, s * 100, l * 100];
  }
  function fromHsl(h, s, l) {
    s /= 100; l = Math.max(0, Math.min(100, l)) / 100;
    const a = s * Math.min(l, 1 - l);
    const f = n => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return '#' + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
  }
  function accentTheme(c) {
    const [h, sat, lig] = toHsl(c);
    let ts = Math.min(16, sat * 0.3);           // tint strength
    if (h > 35 && h < 75) ts *= 0.6;              // yellow/olive hues turn muddy when dark
    const e = 8, g = 9;                           // editor lightness, frame separation
    const at = l => fromHsl(h, ts, l);
    const raw = { name: 'Windows accent (dark)', dark: true,
      ui: { frame: at(e + g), frameHover: at(e + g + 7), editor: at(e), text: fromHsl(h, Math.min(ts, 30), 94),
        mutedText: fromHsl(h, ts * 0.5, 64), accent: fromHsl(h, Math.min(Math.max(sat, 55), 90), Math.min(Math.max(lig, 64), 76)),
        border: at(e + g + 6), menu: at(e + g + 4), hover: at(e + g + 12) },
      editor: { lineHighlight: at(e + 3), lineNumber: fromHsl(h, ts * 0.5, 36), widget: at(e + g + 4) },
      syntax: BUILTIN.dark.syntax };
    return resolveTheme(raw);
  }
  // Light version: same idea, flipped. Off-white editor, darker tinted frame, accent darkened to stay readable.
  function accentLightTheme(c) {
    const [h, sat, lig] = toHsl(c);
    let ts = Math.min(22, sat * 0.35);
    if (h > 35 && h < 75) ts *= 0.7;
    const e = 98, g = 8;
    const at = l => fromHsl(h, ts, l);
    const raw = { name: 'Windows accent (light)', dark: false,
      ui: { frame: at(e - g), frameHover: at(e - g - 6), editor: at(e), text: fromHsl(h, Math.min(ts, 20), 13),
        mutedText: fromHsl(h, ts * 0.5, 42), accent: fromHsl(h, Math.min(Math.max(sat, 55), 90), Math.min(Math.max(lig, 30), 38)),
        border: at(e - g - 5), menu: at(99.5), hover: at(e - g - 1) },
      editor: { lineHighlight: at(e - 2.5), lineNumber: fromHsl(h, ts * 0.5, 68), widget: at(99.5) },
      syntax: BUILTIN.light.syntax };
    return resolveTheme(raw);
  }
  const ACCENT_IDS = ['accent', 'accentLight'];
  const setAccentThemes = c => { RESOLVED.accent = accentTheme(c); RESOLVED.accentLight = accentLightTheme(c); };
  setAccentThemes(accentHex);
  // Re-read the accent (start-up and whenever ashPad gets focus). Returns true if it changed.
  async function refreshAccent() {
    if (!isTauri) return false;
    let c = null;
    try { c = hex(await invoke('get_accent_color')); } catch {}
    if (!c || c === accentHex) return false;
    accentHex = c;
    setAccentThemes(c);
    try { localStorage.setItem(ACCENT_KEY, JSON.stringify(c)); } catch {}
    return true;
  }
  // theme.json, once loaded (cached so the app starts in the right colours).
  let customTheme = (() => { const c = readJSON(CUSTOM_KEY, null); return c?.ui?.editor && c?.syntax?.text ? c : null; })();
  const validTheme = id => !!RESOLVED[id] || (id === 'custom' && !!customTheme);
  const themeOf = id => (id === 'custom' && customTheme) || RESOLVED[id] || RESOLVED.dark;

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

  // Black editor background: only the editor (and the open tab) turn black; the frame keeps the theme.
  const useBlack = () => !!prefs.black && themeOf(prefs.theme).dark;
  const blackColor = () => hex(prefs.blackColor) || themeOf(prefs.theme).ui.blackBackground;

  function monacoTheme(th, black) {
    const u = th.ui, e = th.editor, s = th.syntax;
    const bg = black ? blackColor() : u.editor;
    const lineHL = black ? mix(bg, u.text, 6) : e.lineHighlight;
    const rules = [];
    for (const [k, tokens] of Object.entries(SYNTAX_TOKENS)) {
      const v = s[k];
      if (v) for (const token of tokens) rules.push({ token, foreground: v.color.slice(1, 7), fontStyle: v.style || '' });
    }
    for (const r of th.tokenRules) {
      const rule = { token: r.token };
      if (r.foreground) rule.foreground = r.foreground.slice(1, 7);
      if (r.background) rule.background = r.background.slice(1, 7);
      if (r.fontStyle != null) rule.fontStyle = r.fontStyle;
      rules.push(rule);
    }
    const sb = e.scrollbar.slice(0, 7);
    const colors = {
      'editor.background': bg, 'editor.foreground': e.foreground,
      'editorGutter.background': bg, 'minimap.background': bg,
      'editorStickyScroll.background': bg, 'editorStickyScrollHover.background': lineHL,
      'editor.lineHighlightBackground': lineHL, 'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': e.selection, 'editor.inactiveSelectionBackground': e.inactiveSelection,
      'editorCursor.foreground': e.cursor,
      'editorLineNumber.foreground': e.lineNumber, 'editorLineNumber.activeForeground': e.activeLineNumber,
      'editorIndentGuide.background': e.indentGuide, 'editorIndentGuide.background1': e.indentGuide,
      'editorIndentGuide.activeBackground': e.activeIndentGuide, 'editorIndentGuide.activeBackground1': e.activeIndentGuide,
      'editorWhitespace.foreground': e.whitespace, 'editorRuler.foreground': e.ruler,
      'editor.findMatchBackground': e.findMatch, 'editor.findMatchHighlightBackground': e.findMatchHighlight,
      'editor.wordHighlightBackground': e.wordHighlight, 'editor.wordHighlightStrongBackground': e.wordHighlight,
      'editorBracketMatch.background': e.bracketMatch, 'editorBracketMatch.border': '#00000000',
      'scrollbarSlider.background': e.scrollbar, 'scrollbarSlider.hoverBackground': alpha(sb, .5), 'scrollbarSlider.activeBackground': alpha(sb, .65),
      'editorWidget.background': e.widget, 'editorWidget.border': e.widgetBorder, 'editorWidget.foreground': u.text,
      'editorSuggestWidget.background': e.widget, 'editorSuggestWidget.border': e.widgetBorder,
      'editorSuggestWidget.foreground': u.text, 'editorSuggestWidget.selectedBackground': u.hover,
      'editorSuggestWidget.highlightForeground': u.accent,
      'editorHoverWidget.background': e.widget, 'editorHoverWidget.border': e.widgetBorder,
      'input.background': u.editor, 'input.border': u.border, 'input.foreground': u.text, 'focusBorder': u.accent,
      'list.hoverBackground': u.hover, 'list.focusBackground': u.hover,
      'list.activeSelectionBackground': u.hover, 'list.activeSelectionForeground': u.text,
      'list.highlightForeground': u.accent,
      'menu.background': u.menu, 'menu.foreground': u.text, 'menu.selectionBackground': u.hover,
      'menu.selectionForeground': u.text, 'menu.separatorBackground': u.border,
      ...th.monacoColors
    };
    return { base: th.dark ? 'vs-dark' : 'vs', inherit: true, rules, colors };
  }

  // Monaco only repaints when the theme name changes, so alternate between two names.
  let monacoKey = '', monacoName = '', monacoFlip = 0;
  function currentMonacoTheme() {
    let data = monacoTheme(themeOf(prefs.theme), useBlack());
    const key = JSON.stringify(data);
    if (key === monacoKey) return monacoName;
    const name = 'ash-theme-' + (monacoFlip ^= 1);
    try { monaco.editor.defineTheme(name, data); }
    catch (err) { fail('Theme error: ' + errText(err), err); data = monacoTheme(RESOLVED.dark, false); monaco.editor.defineTheme(name, data); }
    monacoKey = key; monacoName = name;
    return name;
  }

  const UI_VARS = { frame: '--frame', frameHover: '--frame-hover', editor: '--editor', text: '--fg', mutedText: '--muted',
    accent: '--accent', border: '--line', hover: '--hover', menu: '--menu', unsavedLine: '--dirty', closeHover: '--close-hover' };
  function applyThemeUI() {
    const th = themeOf(prefs.theme), vars = {};
    for (const [k, v] of Object.entries(UI_VARS)) vars[v] = th.ui[k];
    if (useBlack()) vars['--editor'] = blackColor();
    vars['color-scheme'] = th.dark ? 'dark' : 'light';
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    document.body.classList.toggle('no-anim', !prefs.animations);
    try { localStorage.setItem(UI_KEY, JSON.stringify(vars)); } catch {}
    syncWindowBorder();
  }

  // ---------- Window edge (desktop app) ----------
  // Windows draws a thin line along the top of the frameless window. settings.json has a hidden
  // "devWindowBorder" key to try different fixes; the frame colour is passed for the colour-based ones.
  const DEV_BORDER_MODES = ['auto', 'windows', 'frameColor', 'accent', 'captionColor', 'bottomMargin', 'zeroMargin', 'noShadow'];
  let lastBorder = '';
  function syncWindowBorder() {
    if (!isTauri) return;
    const mode = DEV_BORDER_MODES.includes(prefs.devBorder) ? prefs.devBorder : 'auto';
    const frame = String(themeOf(prefs.theme).ui.frame).slice(0, 7);
    const key = mode + frame + (mode === 'accent' ? accentHex : '');
    if (key === lastBorder) return;
    lastBorder = key;
    invoke('set_window_border', { mode, frame }).catch(e => console.warn('[ashPad] window border', e));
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
      lineHeight: Math.round(prefs.font * prefs.lineHeight),
      fontLigatures: !!prefs.ligatures,
      rulers: prefs.rulers,
      renderLineHighlight: prefs.lineHighlight,
      cursorStyle: prefs.cursorStyle,
      cursorBlinking: prefs.cursorBlinking,
      cursorSmoothCaretAnimation: prefs.smoothCaret ? 'on' : 'off',
      smoothScrolling: !!prefs.smoothScrolling,
      scrollBeyondLastLine: !!prefs.scrollBeyondLastLine,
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
      formatOnPaste: !!prefs.formatPaste,
      ...(prefs.editorExtra || {})   // settings.json "editorOptions"
    };
  }
  const modelOptions = () => ({ tabSize: prefs.tabSize, indentSize: prefs.tabSize, insertSpaces: !!prefs.insertSpaces });

  function applyPrefs() {
    applyThemeUI();
    if (!window.monaco || !ed) return;
    monaco.editor.setTheme(currentMonacoTheme());
    ed.updateOptions(editorOptions());
    for (const t of tabs) t.model.updateOptions(modelOptions());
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
    savePrefs(); applyPrefs();
    if (SPEC_PREFS.has(key)) queueSettingsWrite();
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

  // Installed fonts: fill the Settings list and the settings.json "fontFamily" autocomplete.
  let fontsLoaded = false, fontNames = [];
  async function loadFonts() {
    if (fontsLoaded) return;
    fontsLoaded = true;
    let list = [];
    try { list = isTauri ? await invoke('list_fonts') : browserFonts(); }
    catch (e) { console.warn('[ashPad] font list failed', e); fontsLoaded = false; }
    fillFontSelect(list);
    // Monospace fonts first: they are the ones that suit code.
    fontNames = [...list.filter(f => f.mono), ...list.filter(f => !f.mono)].map(f => f.name);
    if (fontNames.length && window.monaco) registerConfigSchemas();
  }

  // Font picker: a button that opens a searchable list (a native <select> can't be searched).
  let fontList = [], fontPickOpen = false, fpItems = [], fpIndex = -1;
  const fontLabel = v => v || 'Default';
  function fillFontSelect(list) {
    fontList = list;
    syncFontSelect();
    if (fontPickOpen) renderFontPick();
  }
  function syncFontSelect() {
    const b = $('setFontFamily');
    if (!b) return;
    const l = b.querySelector('.fb-label');
    l.textContent = fontLabel(prefs.fontFamily);
    l.style.fontFamily = prefs.fontFamily ? quoteFont(prefs.fontFamily) : '';
    b.title = prefs.fontFamily ? prefs.fontFamily : 'Default (Cascadia Code / Consolas)';
  }
  function fontPickEl() {
    let el = $('fontPick');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'fontPick'; el.className = 'font-pick pop-wrap'; // pop-wrap: clicks here don't close Settings
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Choose font');
    el.innerHTML = '<input class="fp-search" type="text" placeholder="Search fonts…" aria-label="Search fonts" autocomplete="off" spellcheck="false">'
      + '<div class="fp-list" role="listbox" aria-label="Fonts"></div>';
    document.body.append(el);
    const inp = el.querySelector('.fp-search'), listEl = el.querySelector('.fp-list');
    inp.addEventListener('input', renderFontPick);
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveFontPick(e.key === 'ArrowDown' ? 1 : -1); }
      else if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); moveFontPick(e.key === 'PageDown' ? 8 : -8); }
      else if (e.key === 'Enter') { e.preventDefault(); if (fpItems[fpIndex]) chooseFont(fpItems[fpIndex].dataset.v); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFontPick(true); }
      else if (e.key === 'Tab') closeFontPick(false);
    });
    listEl.addEventListener('pointerdown', e => e.preventDefault()); // keep focus in the search box
    listEl.addEventListener('click', e => { const it = e.target.closest('.fp-item'); if (it) chooseFont(it.dataset.v); });
    listEl.addEventListener('pointermove', e => {
      const it = e.target.closest('.fp-item'); const i = fpItems.indexOf(it);
      if (i >= 0 && i !== fpIndex) setFontPickIndex(i, false);
    });
    return el;
  }
  function renderFontPick() {
    const el = fontPickEl(), listEl = el.querySelector('.fp-list');
    const q = el.querySelector('.fp-search').value.trim().toLowerCase();
    const match = n => !q || n.toLowerCase().includes(q);
    const item = (v, label) => {
      const d = document.createElement('div');
      d.className = 'fp-item'; d.dataset.v = v; d.setAttribute('role', 'option'); d.textContent = label;
      if (v) d.style.fontFamily = quoteFont(v);
      if (v === (prefs.fontFamily || '')) { d.classList.add('current'); d.setAttribute('aria-selected', 'true'); }
      return d;
    };
    const kids = [];
    if (match('Default') || match('Cascadia') || match('Consolas')) kids.push(item('', 'Default (Cascadia Code / Consolas)'));
    const known = new Set(fontList.map(f => f.name));
    if (prefs.fontFamily && !known.has(prefs.fontFamily) && match(prefs.fontFamily)) kids.push(item(prefs.fontFamily, prefs.fontFamily));
    for (const [label, group] of [['Monospace', fontList.filter(f => f.mono)], ['Other fonts', fontList.filter(f => !f.mono)]]) {
      const hits = group.filter(f => match(f.name));
      if (!hits.length) continue;
      const h = document.createElement('div'); h.className = 'fp-group'; h.textContent = label; kids.push(h);
      for (const f of hits) kids.push(item(f.name, f.name));
    }
    if (!fontList.length) { const m = document.createElement('div'); m.className = 'fp-note'; m.textContent = 'Loading installed fonts…'; kids.push(m); }
    else if (!kids.some(k => k.classList.contains('fp-item'))) { const m = document.createElement('div'); m.className = 'fp-note'; m.textContent = 'No fonts match'; kids.push(m); }
    listEl.replaceChildren(...kids);
    fpItems = [...listEl.querySelectorAll('.fp-item')];
    const cur = fpItems.findIndex(i => i.classList.contains('current'));
    setFontPickIndex(q ? 0 : Math.max(0, cur), true);
  }
  function setFontPickIndex(i, scroll) {
    fpItems[fpIndex]?.classList.remove('active');
    fpIndex = fpItems.length ? Math.max(0, Math.min(fpItems.length - 1, i)) : -1;
    const it = fpItems[fpIndex];
    if (!it) return;
    it.classList.add('active');
    if (scroll) it.scrollIntoView({ block: 'nearest' });
  }
  const moveFontPick = d => setFontPickIndex(fpIndex + d, true);
  function placeFontPick() {
    const el = fontPickEl(), r = $('setFontFamily').getBoundingClientRect();
    const w = Math.max(r.width, 250), below = innerHeight - r.bottom - 10, above = r.top - 10;
    const up = below < 220 && above > below;
    el.style.width = w + 'px';
    el.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    el.style.top = up ? '' : (r.bottom + 4) + 'px';
    el.style.bottom = up ? (innerHeight - r.top + 4) + 'px' : '';
    el.style.maxHeight = Math.min(340, up ? above : below) + 'px';
    el.classList.toggle('up', up);
  }
  function openFontPick() {
    const el = fontPickEl(), inp = el.querySelector('.fp-search');
    loadFonts();
    inp.value = '';
    placeFontPick();
    renderFontPick();
    fontPickOpen = true;
    el.classList.add('open');
    $('setFontFamily').setAttribute('aria-expanded', 'true');
    inp.focus();
  }
  function closeFontPick(refocus) {
    if (!fontPickOpen) return;
    fontPickOpen = false;
    $('fontPick')?.classList.remove('open');
    $('setFontFamily')?.setAttribute('aria-expanded', 'false');
    if (refocus) $('setFontFamily')?.focus();
  }
  function chooseFont(v) {
    closeFontPick(true);
    if (v !== (prefs.fontFamily || '')) setPref('fontFamily', v);
    else syncFontSelect();
  }
  function wireFontPick() {
    const b = $('setFontFamily');
    b.addEventListener('click', () => (fontPickOpen ? closeFontPick(true) : openFontPick()));
    b.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openFontPick(); } });
    b.addEventListener('pointerenter', loadFonts, { once: true }); // start reading fonts a moment early
    document.addEventListener('pointerdown', e => {
      if (fontPickOpen && !e.target.closest('#fontPick, #setFontFamily')) closeFontPick(false);
    }, true);
    window.addEventListener('resize', () => closeFontPick(false));
    document.querySelector('#settings .set-body')?.addEventListener('scroll', () => closeFontPick(false));
  }

  // ---------- File types: ashPad in Windows' "Open with" menu (desktop app) ----------
  // Never the default app, never script/program types. Keep in sync with open-with.nsh (uninstall list).
  const OPEN_WITH_GROUPS = [
    ['Text & documents', '.txt .text .log .md .markdown .mdx .rst .adoc .tex .csv .tsv'],
    ['Data & config', '.json .jsonc .json5 .xml .xsd .xsl .xslt .yml .yaml .toml .ini .cfg .conf .config .env .properties .editorconfig .gitignore .gitattributes .npmrc .yarnrc .babelrc .eslintrc .prettierrc .lock'],
    ['Web', '.html .htm .xhtml .css .scss .sass .less .styl .js .mjs .cjs .jsx .ts .tsx .mts .cts .vue .svelte .svg .jsp .jspx .asp .aspx .razor .cshtml'],
    ['Code', '.py .pyw .pyi .java .kt .kts .gradle .groovy .scala .c .h .cpp .cc .cxx .hpp .hh .hxx .m .mm .cs .csx .csproj .fsproj .vbproj .sln .fs .go .rs .rb .php .pl .pm .lua .r .dart .swift .sql .graphql .gql .proto .sh .bash .zsh .dockerfile .makefile .cmake']
  ].map(([name, list]) => [name, list.split(' ')]);
  const OPEN_WITH_TYPES = OPEN_WITH_GROUPS.flatMap(([, l]) => l);
  const OPEN_WITH_DEFAULTS = ['.txt', '.js', '.css']; // what the installer adds
  let ftHave = null, ftWant = new Set(), ftBusy = false;
  const sameSet = (a, b) => a.size === b.size && [...a].every(x => b.has(x));
  function renderFileTypes() {
    const box = $('ftList');
    const kids = OPEN_WITH_GROUPS.map(([name, list]) => {
      const g = document.createElement('div'); g.className = 'ft-group';
      const h = document.createElement('div'); h.className = 'ft-head'; h.textContent = name; g.append(h);
      const grid = document.createElement('div'); grid.className = 'ft-grid';
      for (const ext of list) {
        const l = document.createElement('label'); l.className = 'ft-item';
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.dataset.ext = ext; cb.checked = ftWant.has(ext);
        cb.disabled = !isTauri || ftHave == null;
        l.append(cb, document.createTextNode(ext)); grid.append(l);
      }
      g.append(grid); return g;
    });
    box.replaceChildren(...kids);
    syncFileTypesUI();
  }
  function syncFileTypesUI() {
    const changed = ftHave != null && !sameSet(ftHave, ftWant);
    $('ftApply').disabled = !changed || ftBusy;
    $('ftCount').textContent = ftHave == null ? '' : ftWant.size + ' of ' + OPEN_WITH_TYPES.length + ' selected' + (changed ? ' · not applied yet' : '');
    document.querySelectorAll('#ftTools button').forEach(b => { b.disabled = !isTauri || ftHave == null; });
  }
  async function loadFileTypes() {
    if (!isTauri) { $('ftNote').hidden = false; renderFileTypes(); return; }
    try { ftHave = new Set(await invoke('get_open_with', { types: OPEN_WITH_TYPES })); }
    catch (e) { fail('Could not read file types', e); return; }
    ftWant = new Set(ftHave);
    renderFileTypes();
  }
  async function applyFileTypes() {
    if (!isTauri || ftHave == null || ftBusy) return;
    const add = [...ftWant].filter(x => !ftHave.has(x)), remove = [...ftHave].filter(x => !ftWant.has(x));
    ftBusy = true; syncFileTypesUI();
    try {
      await invoke('set_open_with', { add, remove });
      ftHave = new Set(ftWant);
      toast('File types updated');
    } catch (e) { fail('Could not update file types', e); }
    finally { ftBusy = false; syncFileTypesUI(); }
  }
  function wireFileTypes() {
    $('ftList').addEventListener('change', e => {
      const cb = e.target.closest('input[data-ext]'); if (!cb) return;
      if (cb.checked) ftWant.add(cb.dataset.ext); else ftWant.delete(cb.dataset.ext);
      syncFileTypesUI();
    });
    $('ftTools').addEventListener('click', e => {
      const b = e.target.closest('button[data-ft]'); if (!b) return;
      ftWant = new Set(b.dataset.ft === 'all' ? OPEN_WITH_TYPES : b.dataset.ft === 'defaults' ? OPEN_WITH_DEFAULTS : []);
      renderFileTypes();
    });
    $('ftApply').addEventListener('click', applyFileTypes);
    $('ftDefault').addEventListener('click', async () => {
      if (!isTauri) { toast('Available in the installed app only'); return; }
      if (ftHave != null && !sameSet(ftHave, ftWant)) await applyFileTypes(); // ticked types must be registered first
      try { await invoke('open_default_apps'); }
      catch (e) { fail('Could not open Windows Settings', e); }
    });
    document.querySelector('#settings .set-cat[data-cat="types"]').addEventListener('click', () => { if (ftHave == null) loadFileTypes(); });
    renderFileTypes();
  }
  // ---------- Settings panel ----------
  function fillSettings() {
    const sel = $('setTheme');
    fillThemeSelect();
    sel.addEventListener('change', () => setPref('theme', sel.value));

    $('setFont').addEventListener('change', e => {
      const v = parseInt(e.target.value, 10);
      setPref('font', Number.isFinite(v) ? Math.max(8, Math.min(40, v)) : DEFAULTS.font);
    });
    $('setTab').addEventListener('change', e => setPref('tabSize', parseInt(e.target.value, 10) || 4));
    fillFontSelect([]);
    wireFontPick();
    wireFileTypes();
    document.querySelectorAll('#settings [data-pref]').forEach(cb =>
      cb.addEventListener('change', () => setPref(cb.dataset.pref, cb.checked)));
    $('resetPrefs').addEventListener('click', () => {
      const keep = { explorer: prefs.explorer, explorerWidth: prefs.explorerWidth };
      Object.assign(prefs, DEFAULTS, keep);
      savePrefs(); applyPrefs(); remeasure(); queueSettingsWrite(); toast('Settings reset');
    });
    $('openSettingsJson').addEventListener('click', () => { pops.settings?.(false); openConfig('settings'); });
    $('openThemeJson').addEventListener('click', () => { pops.settings?.(false); openConfig('theme'); });
  }
  // Built-in themes, plus theme.json once it exists.
  function fillThemeSelect() {
    const sel = $('setTheme');
    if (!sel) return;
    const kids = ['accent', 'accentLight', 'dark', 'light'].map(id => new Option(RESOLVED[id].name, id));
    if (customTheme) kids.push(new Option(customTheme.name + ' — theme.json', 'custom'));
    sel.replaceChildren(...kids);
    sel.value = validTheme(prefs.theme) ? prefs.theme : DEFAULTS.theme;
  }
  const THEME_NOTES = {
    accent: 'Dark colours based on your Windows accent colour. They change when you change it in Windows Settings → Personalisation → Colours.',
    accentLight: 'Light colours based on your Windows accent colour. They change when you change it in Windows Settings → Personalisation → Colours.',
    dark: 'Built-in dark theme: soft purple, in the style of VS Code.',
    light: 'Built-in light theme: warm off-white.',
    custom: 'Your own colours from theme.json. Use Edit theme.json (bottom left) to change them; saving applies them straight away.'
  };
  function syncSettingsUI() {
    $('setTheme').value = validTheme(prefs.theme) ? prefs.theme : DEFAULTS.theme;
    $('themeNote').textContent = THEME_NOTES[validTheme(prefs.theme) ? prefs.theme : DEFAULTS.theme] || '';
    $('setFont').value = prefs.font;
    const tabSel = $('setTab'), ts = String(prefs.tabSize);
    if (![...tabSel.options].some(o => o.value === ts)) tabSel.append(new Option(ts, ts)); // e.g. 3 from settings.json
    tabSel.value = ts;
    syncFontSelect();
    document.querySelectorAll('#settings [data-pref]').forEach(cb => { cb.checked = !!prefs[cb.dataset.pref]; });
    const dark = themeOf(prefs.theme).dark;
    const bc = document.querySelector('#settings [data-pref="black"]');
    bc.disabled = !dark;
    $('blackRow').classList.toggle('off', !dark);
    $('blackRow').title = dark ? '' : 'Only for dark themes';
  }

  // =====================================================================
  // settings.json and theme.json: open in the editor, apply on save (like Sublime)
  // =====================================================================
  // key = name in settings.json, pref = name inside ashPad.
  const SPEC = [
    { key: 'theme', pref: 'theme', type: ['theme'], desc: 'Colour theme: "accent" (default, dark colours from your Windows accent colour), "accentLight" (light colours from it), "dark", "light" (built in) or "custom" (your theme.json).' },
    { key: 'blackBackground', pref: 'black', type: ['bool'], desc: 'Black editor background (dark themes only). The window frame keeps the theme colours.' },
    { key: 'blackBackgroundColor', pref: 'blackColor', type: ['color'], desc: 'Colour used by blackBackground. Empty = the theme\'s "ui.blackBackground" (#000000).' },
    { key: 'fontSize', pref: 'font', type: ['int', 8, 40], desc: 'Editor font size in px.' },
    { key: 'fontFamily', pref: 'fontFamily', type: ['string'], desc: 'Editor font: the name of any font installed on this PC, e.g. "Consolas". Empty = Cascadia Code / Consolas. Press Ctrl+Space inside the quotes to pick from installed fonts.' },
    { key: 'lineHeight', pref: 'lineHeight', type: ['num', 1, 3], desc: 'Line height as a multiple of the font size.' },
    { key: 'fontLigatures', pref: 'ligatures', type: ['bool'], desc: 'Join pairs like => and != into one symbol (if the font supports it).' },
    { key: 'tabSize', pref: 'tabSize', type: ['int', 1, 16], desc: 'Spaces per indent level.' },
    { key: 'insertSpaces', pref: 'insertSpaces', type: ['bool'], desc: 'Tab key inserts spaces instead of a tab character.' },
    { key: 'wordWrap', pref: 'wrap', type: ['bool'], desc: 'Wrap long lines to the window width.' },
    { key: 'rulers', pref: 'rulers', type: ['rulers'], desc: 'Vertical guide lines at these columns, e.g. [80, 120].' },
    { key: 'minimap', pref: 'mini', type: ['bool'], desc: 'Code overview on the right.' },
    { key: 'stickyScroll', pref: 'sticky', type: ['bool'], desc: 'Keep the current block\'s first lines visible while scrolling.' },
    { key: 'lineNumbers', pref: 'lineNumbers', type: ['bool'], desc: 'Show line numbers.' },
    { key: 'codeFolding', pref: 'folding', type: ['bool'], desc: 'Fold arrows next to the line numbers.' },
    { key: 'bracketPairColors', pref: 'bracketColors', type: ['bool'], desc: 'Colour matching bracket pairs.' },
    { key: 'indentGuides', pref: 'indentGuides', type: ['bool'], desc: 'Vertical indent lines.' },
    { key: 'showWhitespace', pref: 'whitespace', type: ['bool'], desc: 'Show spaces and tabs everywhere (otherwise only in selections).' },
    { key: 'highlightCurrentLine', pref: 'lineHighlight', type: ['enum', 'none', 'gutter', 'line', 'all'], desc: 'How the current line is highlighted.' },
    { key: 'cursorStyle', pref: 'cursorStyle', type: ['enum', 'line', 'line-thin', 'block', 'block-outline', 'underline', 'underline-thin'], desc: 'Cursor shape.' },
    { key: 'cursorBlinking', pref: 'cursorBlinking', type: ['enum', 'blink', 'smooth', 'phase', 'expand', 'solid'], desc: 'Cursor blink style.' },
    { key: 'smoothCaret', pref: 'smoothCaret', type: ['bool'], desc: 'Animate the cursor as it moves.' },
    { key: 'smoothScrolling', pref: 'smoothScrolling', type: ['bool'], desc: 'Animate scrolling in the editor.' },
    { key: 'scrollBeyondLastLine', pref: 'scrollBeyondLastLine', type: ['bool'], desc: 'Scroll past the end of the code, so the last line can sit at the top of the editor.' },
    { key: 'suggestions', pref: 'suggest', type: ['bool'], desc: 'Suggestions while typing.' },
    { key: 'parameterHints', pref: 'paramHints', type: ['bool'], desc: 'Show function parameter hints.' },
    { key: 'hoverInfo', pref: 'hover', type: ['bool'], desc: 'Show info when hovering code.' },
    { key: 'errorChecking', pref: 'diagnostics', type: ['bool'], desc: 'Error checking for JS/TS/JSON/CSS.' },
    { key: 'autoCloseBrackets', pref: 'autoClose', type: ['bool'], desc: 'Auto-close brackets and quotes.' },
    { key: 'formatOnPaste', pref: 'formatPaste', type: ['bool'], desc: 'Format pasted code.' },
    { key: 'animations', pref: 'animations', type: ['bool'], desc: 'Animate menus, tabs and panels.' },
    { key: 'editorOptions', pref: 'editorExtra', type: ['object'], desc: 'Any other Monaco editor option, e.g. { "cursorWidth": 3 }. Applied last.' }
  ];
  const SPEC_KEYS = new Set(SPEC.map(s => s.key));
  const SPEC_PREFS = new Set(SPEC.map(s => s.pref));

  function checkSetting(type, v) {
    switch (type[0]) {
      case 'bool': return typeof v === 'boolean' ? v : undefined;
      case 'int': case 'num':
        if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
        return Math.min(type[2], Math.max(type[1], type[0] === 'int' ? Math.round(v) : v));
      case 'enum': return type.slice(1).includes(v) ? v : undefined;
      case 'string': return typeof v === 'string' ? v.trim() : undefined;
      case 'color': return v === '' ? '' : (hex(v) || undefined);
      case 'theme': { if (v === 'monokai') v = 'dark'; else if (v === 'monokai-light') v = 'light'; // old names
        return BUILTIN[v] || ACCENT_IDS.includes(v) || v === 'custom' ? v : undefined; }
      case 'rulers': return Array.isArray(v) && v.every(n => Number.isInteger(n) && n > 0 && n < 1000) ? v : undefined;
      case 'object': {
        if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
        const o = { ...v };
        for (const k of ['model', 'value', 'language', 'theme']) delete o[k];
        return o;
      }
    }
    return undefined;
  }

  // JSON with // and /* */ comments and trailing commas allowed.
  function parseJsonc(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    // 1) Comments -> spaces (positions stay the same, so line numbers in errors are right).
    let a = '', inStr = false;
    for (let i = 0; i < src.length;) {
      const c = src[i];
      if (inStr) {
        if (c === '\\') { a += c + (src[i + 1] ?? ''); i += 2; continue; }
        if (c === '"') inStr = false;
        a += c; i++; continue;
      }
      if (c === '"') { inStr = true; a += c; i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') { a += ' '; i++; } continue; }
      if (c === '/' && src[i + 1] === '*') {
        const end = src.indexOf('*/', i + 2), stop = end < 0 ? src.length : end + 2;
        a += src.slice(i, stop).replace(/[^\n]/g, ' '); i = stop; continue;
      }
      a += c; i++;
    }
    // 2) Trailing commas -> spaces.
    let out = ''; inStr = false;
    for (let i = 0; i < a.length; i++) {
      const c = a[i];
      if (inStr) {
        if (c === '\\') { out += c + (a[i + 1] ?? ''); i++; continue; }
        if (c === '"') inStr = false;
        out += c; continue;
      }
      if (c === '"') inStr = true;
      if (c === ',') {
        let j = i + 1;
        while (j < a.length && /\s/.test(a[j])) j++;
        if (a[j] === '}' || a[j] === ']') { out += ' '; continue; }
      }
      out += c;
    }
    if (!out.trim()) return {};
    try { return JSON.parse(out); }
    catch (e) {
      const m = /position (\d+)/.exec(e.message || '');
      const line = m ? out.slice(0, +m[1]).split('\n').length : 0;
      throw new Error(line ? `error on line ${line}` : 'not valid JSON');
    }
  }
  const listBad = bad => bad.slice(0, 4).join(', ') + (bad.length > 4 ? ` (+${bad.length - 4} more)` : '');

  // settings object -> prefs. Missing keys go back to their defaults, like Sublime.
  function applySettingsObject(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('the file must be one { … } object');
    const bad = [];
    for (const s of SPEC) {
      if (!(s.key in obj)) { prefs[s.pref] = DEFAULTS[s.pref]; continue; }
      const v = checkSetting(s.type, obj[s.key]);
      if (v === undefined) { bad.push(s.key); prefs[s.pref] = DEFAULTS[s.pref]; } else prefs[s.pref] = v;
    }
    // Hidden developer key (not listed in the docs or the default file).
    if ('devWindowBorder' in obj) {
      if (DEV_BORDER_MODES.includes(obj.devWindowBorder)) prefs.devBorder = obj.devWindowBorder;
      else { bad.push('devWindowBorder'); prefs.devBorder = 'auto'; }
    } else prefs.devBorder = 'auto';
    for (const k of Object.keys(obj)) if (!SPEC_KEYS.has(k) && k !== 'devWindowBorder') bad.push(k);
    return bad;
  }

  function loadSettings(text, fromSave) {
    let bad;
    try { bad = applySettingsObject(parseJsonc(text)); }
    catch (e) { toast('settings.json: ' + e.message + (fromSave ? ' — not applied' : '')); return false; }
    savePrefs();
    if (fromSave) { applyPrefs(); remeasure(); }
    if (bad.length) toast('settings.json: ignored ' + listBad(bad));
    else if (fromSave) toast('Settings applied');
    return true;
  }

  function loadCustomTheme(text, fromSave) {
    const warn = [];
    try {
      const raw = parseJsonc(text);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('the file must be one { … } object');
      for (const k of Object.keys(raw)) if (!['name', 'extends', 'dark', 'ui', 'editor', 'syntax', 'monacoColors', 'tokenRules'].includes(k)) warn.push(k);
      if (raw.extends === 'monokai' || raw.extends === 'monokai-light') raw.extends = raw.extends === 'monokai' ? 'dark' : 'light'; // old names
      if (raw.extends != null && !EXTENDS.includes(raw.extends)) warn.push('extends');
      // Default: build on ashPad Dark, or ashPad Light when "dark" is false.
      const ext = BUILTIN[raw.extends] ? raw.extends : raw.extends === 'none' ? 'none' : (raw.dark === false ? 'light' : 'dark');
      customTheme = resolveTheme(raw, BUILTIN[ext] || null, warn);
      customTheme.extends = ext;
    } catch (e) { toast('theme.json: ' + e.message + (fromSave ? ' — not applied' : '')); return false; }
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(customTheme)); } catch {}
    fillThemeSelect();
    if (fromSave) { if (prefs.theme === 'custom') applyPrefs(); else setPref('theme', 'custom'); }
    else if (prefs.theme === 'custom') applyThemeUI();
    if (warn.length) toast('theme.json: ignored ' + listBad(warn));
    else if (fromSave) toast('Theme applied');
    return true;
  }

  // A full theme.json for the current theme: every colour listed, ready to edit.
  function themeTemplate() {
    const id = prefs.theme, th = themeOf(id);
    const ui = { ...th.ui };
    if (ui.unsavedLine === ui.accent) delete ui.unsavedLine; // left out = follows the accent
    const syntax = {};
    for (const [k, v] of Object.entries(th.syntax)) syntax[k] = v.style || k === 'comment' ? { color: v.color, style: v.style } : v.color;
    return JSON.stringify({
      name: BUILTIN[id] ? th.name + ' (custom)' : th.name,
      extends: BUILTIN[id] ? id : (EXTENDS.includes(th.extends) ? th.extends : 'dark'),
      dark: th.dark, ui, editor: th.editor, syntax,
      monacoColors: th.monacoColors, tokenRules: th.tokenRules
    }, null, 2) + '\n';
  }

  // ---------- Where the files live ----------
  // Desktop app: real files in the app's config folder (%APPDATA%\com.ashishrai.ashpad).
  // Browser test: kept in localStorage.
  const CONFIG = {
    settings: { name: 'settings.json', uri: 'ashpad://config/settings.json', path: null },
    theme: { name: 'theme.json', uri: 'ashpad://config/theme.json', path: null }
  };
  const storeKey = kind => 'ashpadFile:' + CONFIG[kind].name;
  async function configExists(kind) {
    if (!isTauri) return localStorage.getItem(storeKey(kind)) != null;
    const r = await invoke('config_path', { name: CONFIG[kind].name });
    CONFIG[kind].path = r.path;
    return !!r.exists;
  }
  async function readConfig(kind) {
    if (!(await configExists(kind))) return null;
    return isTauri ? invoke('read_text_file', { path: CONFIG[kind].path }) : localStorage.getItem(storeKey(kind));
  }
  async function writeConfig(kind, text) {
    if (!isTauri) { localStorage.setItem(storeKey(kind), text); return; }
    if (!CONFIG[kind].path) await configExists(kind);
    await invoke('write_text_file', { path: CONFIG[kind].path, contents: text });
  }
  const configKindOfPath = p => Object.keys(CONFIG).find(k => CONFIG[k].path && samePath(p, CONFIG[k].path)) || null;

  // ---------- Settings panel / zoom -> settings.json ----------
  // Only the changed lines are rewritten, so the file's own layout and comments stay.
  let settingsFileText = null, settingsTimer = 0;
  const settingsObject = () => Object.fromEntries(SPEC.map(s => [s.key, prefs[s.pref]]));
  const fullSettingsText = () => JSON.stringify(settingsObject(), null, 2) + '\n';
  function nextSettingsText() {
    if (settingsFileText == null) return fullSettingsText();
    let cur;
    try { cur = parseJsonc(settingsFileText); } catch { return null; } // has an error: leave the user's file alone
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return null;
    const want = settingsObject();
    let text = settingsFileText;
    for (const s of SPEC) {
      const have = s.key in cur ? cur[s.key] : DEFAULTS[s.pref];
      if (JSON.stringify(have) === JSON.stringify(want[s.key])) continue;
      const v = JSON.stringify(want[s.key]);
      const re = new RegExp('("' + s.key + '"\\s*:\\s*)(true|false|null|-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|"(?:[^"\\\\\\n]|\\\\.)*")');
      if (s.key in cur && re.test(text)) text = text.replace(re, (_, a) => a + v);
      else if (!(s.key in cur) && /\{\s*"/.test(text)) text = text.replace(/\{(\s*)"/, (_, ws) => `{\n  "${s.key}": ${v},${ws}"`);
      else return fullSettingsText();
    }
    return text === settingsFileText ? null : text;
  }
  async function writeSettingsFile() {
    clearTimeout(settingsTimer); settingsTimer = 0;
    try {
      const text = nextSettingsText();
      if (text != null) { await writeConfig('settings', text); settingsFileText = text; syncConfigTab('settings', text); }
      try { localStorage.removeItem(PENDING_KEY); } catch {}
    } catch (e) { console.warn('[ashPad] could not write settings.json', e); }
  }
  function queueSettingsWrite() {
    try { localStorage.setItem(PENDING_KEY, '1'); } catch {} // written on next start if the app closes first
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(writeSettingsFile, 150);
  }
  // An open, unchanged settings.json tab follows changes made elsewhere.
  function syncConfigTab(kind, text) {
    const t = tabs.find(x => x.config === kind);
    if (!t || t.dirty || t.model.getValue() === text) return;
    t.syncing = true;
    t.model.setValue(text);
    t.savedVersion = t.model.getAlternativeVersionId();
    t.syncing = false;
    t.dirty = false;
    renderTabs(); updateTitle();
  }

  // ---------- Startup ----------
  async function loadConfig() {
    try { const t = await readConfig('theme'); if (t != null) loadCustomTheme(t, false); }
    catch (e) { console.warn('[ashPad] theme.json', e); }
    try {
      let pending = false;
      try { pending = !!localStorage.getItem(PENDING_KEY); } catch {}
      const text = await readConfig('settings');
      settingsFileText = text;
      if (text == null || pending) await writeSettingsFile(); // first start, or a change not yet written
      else loadSettings(text, false);
    } catch (e) { console.warn('[ashPad] settings.json', e); }
  }

  // ---------- Open in a tab ----------
  async function openConfig(kind, { content = null, dirty = false, view = null, activate = true } = {}) {
    if (kind === 'settings') loadFonts(); // installed fonts for "fontFamily" autocomplete
    const open = tabs.find(t => t.config === kind);
    if (open) { if (activate) switchTo(open); return open; }
    let text = content;
    if (text == null) {
      try { text = await readConfig(kind); }
      catch (e) { fail('Could not read ' + CONFIG[kind].name, e); return null; }
      if (text == null) {
        text = kind === 'settings' ? fullSettingsText() : themeTemplate();
        try { await writeConfig(kind, text); if (kind === 'settings') settingsFileText = text; }
        catch (e) { fail('Could not create ' + CONFIG[kind].name, e); }
      }
    }
    const blank = activate && isBlank(active) ? active : null;
    const t = addTab({ name: CONFIG[kind].name, text, path: CONFIG[kind].path, dirty, language: 'json', view,
      uri: monaco.Uri.parse(CONFIG[kind].uri), config: kind }, activate);
    if (blank && blank !== t) dropTab(blank);
    return t;
  }

  async function saveConfigTab(t, text) {
    await writeConfig(t.config, text);
    if (t.config === 'settings') {
      clearTimeout(settingsTimer); settingsTimer = 0;
      try { localStorage.removeItem(PENDING_KEY); } catch {}
      settingsFileText = text;
      loadSettings(text, true);
    } else {
      loadCustomTheme(text, true);
    }
  }

  // ---------- Autocomplete, hover help, checks and colour swatches while editing ----------
  function settingsSchema() {
    const properties = {};
    for (const s of SPEC) {
      const t = s.type, p = { description: s.desc, default: DEFAULTS[s.pref] };
      if (t[0] === 'bool') p.type = 'boolean';
      else if (t[0] === 'int') Object.assign(p, { type: 'integer', minimum: t[1], maximum: t[2] });
      else if (t[0] === 'num') Object.assign(p, { type: 'number', minimum: t[1], maximum: t[2] });
      else if (t[0] === 'enum') p.enum = t.slice(1);
      else if (t[0] === 'string') p.type = 'string';
      if (s.key === 'fontFamily' && fontNames.length) p.examples = ['', ...fontNames]; // installed fonts as suggestions
      else if (t[0] === 'color') Object.assign(p, { type: 'string', format: 'color-hex', pattern: '^$|' + HEX_PATTERN });
      else if (t[0] === 'theme') {
        p.enum = [...Object.keys(BUILTIN), ...ACCENT_IDS, 'custom'];
        p.enumDescriptions = [...Object.values(BUILTIN).map(b => b.name), 'Windows accent colour (dark)', 'Windows accent colour (light)', 'theme.json'];
      }
      else if (t[0] === 'rulers') Object.assign(p, { type: 'array', items: { type: 'integer', minimum: 1, maximum: 999 } });
      else if (t[0] === 'object') p.type = 'object';
      properties[s.key] = p;
    }
    // patternProperties: accepted but not offered by autocomplete (hidden developer key).
    return { type: 'object', properties, patternProperties: { '^devWindowBorder$': { enum: DEV_BORDER_MODES } },
      additionalProperties: false, allowComments: true, allowTrailingCommas: true };
  }
  function themeSchema() {
    const color = d => ({ type: 'string', format: 'color-hex', pattern: HEX_PATTERN, description: d });
    const group = (doc, d) => ({ type: 'object', description: d, additionalProperties: false,
      properties: Object.fromEntries(Object.entries(doc).map(([k, v]) => [k, color(v)])) });
    const syntax = {};
    for (const [k, d] of Object.entries(SYNTAX_DOC)) {
      syntax[k] = { description: d + ' A colour, or { "color": …, "style": "italic bold underline" }.', anyOf: [color(d), {
        type: 'object', additionalProperties: false, required: ['color'],
        properties: { color: color(d), style: { type: 'string', description: 'italic, bold, underline, strikethrough (space separated). Empty = normal.' } }
      }] };
    }
    return {
      type: 'object', additionalProperties: false, allowComments: true, allowTrailingCommas: true,
      properties: {
        name: { type: 'string', description: 'Name shown in Settings → Theme.' },
        extends: { enum: EXTENDS, enumDescriptions: [...Object.values(BUILTIN).map(b => 'Start from the built-in ' + b.name + '. Anything not set here comes from it.'), 'Start from nothing. Missing colours are worked out from the ones you set.'], description: 'What to start from. Default: "dark" (or "light" when "dark" is false).' },
        dark: { type: 'boolean', description: 'Dark theme? Sets Monaco\'s base colours. The black editor background works only on dark themes.' },
        ui: group(UI_DOC, 'App colours.'),
        editor: group(EDITOR_DOC, 'Editor colours.'),
        syntax: { type: 'object', description: 'Code colours.', additionalProperties: false, properties: syntax },
        monacoColors: { type: 'object', description: 'Any Monaco / VS Code colour id → colour, e.g. "editorBracketHighlight.foreground1". Applied last.', additionalProperties: color('Colour') },
        tokenRules: { type: 'array', description: 'Raw Monaco token rules, applied after "syntax", e.g. { "token": "keyword.json", "foreground": "#ff0000", "fontStyle": "bold" }.',
          items: { type: 'object', required: ['token'], additionalProperties: false,
            properties: { token: { type: 'string' }, foreground: color('Text colour'), background: color('Background'), fontStyle: { type: 'string' } } } }
      }
    };
  }
  function registerConfigSchemas() {
    const json = (monaco.languages.json || monaco.json)?.jsonDefaults;
    if (!json) return;
    try {
      const cur = json.diagnosticsOptions || {};
      json.setDiagnosticsOptions({
        ...cur, validate: !!prefs.diagnostics, enableSchemaRequest: false,
        schemas: [
          ...(cur.schemas || []).filter(s => !String(s.uri).startsWith('ashpad://schema/')),
          { uri: 'ashpad://schema/settings.json', fileMatch: [CONFIG.settings.uri], schema: settingsSchema() },
          { uri: 'ashpad://schema/theme.json', fileMatch: [CONFIG.theme.uri], schema: themeSchema() }
        ]
      });
    } catch (e) { console.warn('[ashPad] schemas', e); }
  }

  // ---------- Tabs ----------
  function isBlank(t) { return !!t && !t.config && !t.path && !t.handle && !t.dirty && t.model.getValueLength() === 0; }

  function addTab({ name, text = '', path = null, handle = null, dirty = false, language = null, view = null, uri = null, config = null }, activate = true) {
    const lang = language && knownLangs.has(language) ? language : langFor(name);
    if (uri) monaco.editor.getModel(uri)?.dispose();
    const model = monaco.editor.createModel(text, lang, uri || undefined);
    model.updateOptions(modelOptions());
    const t = { id: ++seq, name, path, handle, model, view, config, savedVersion: model.getAlternativeVersionId(), dirty: false };
    if (dirty) { t.savedVersion = -1; t.dirty = true; }
    model.onDidChangeContent(() => {
      if (t.syncing) return;
      const d = model.getAlternativeVersionId() !== t.savedVersion;
      if (d !== t.dirty) { t.dirty = d; renderTabs(); updateTitle(); saveSession(); }
      else queueSessionSave(); // keep unsaved text safe even if Windows shuts down or the app is killed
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
      name: t.name, path: t.path, handle: t.handle, language: langOf(t.model), dirty: t.dirty, config: t.config,
      view: t === active ? ed.saveViewState() : t.view, content: keepText ? t.model.getValue() : null
    });
    if (closedTabs.length > 20) closedTabs.shift();
  }
  async function reopenClosed() {
    const c = closedTabs.pop();
    if (!c) { toast('No closed tabs'); return; }
    try {
      if (c.config) { await openConfig(c.config, { content: c.dirty ? c.content : null, dirty: c.dirty, view: c.view }); return; }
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
      el.title = (t.path || t.name) + (t.dirty ? ' • unsaved' : '') + (t.config ? '\nSave (Ctrl+S) to apply' : '');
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
    const kind = configKindOfPath(p);
    if (kind) return openConfig(kind);
    const existing = tabs.find(t => t.path === p);
    if (existing) return switchTo(existing);
    try {
      const text = await invoke('read_text_file', { path: p });
      const t = openText(baseName(p), text, { path: p });
      if (t) t.stamp = await diskStamp(p);
    }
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
    if (t.config) {
      try { await saveConfigTab(t, text); }
      catch (e) { fail('Could not save ' + t.name, e); return false; }
      t.savedVersion = version;
      t.dirty = t.model.getAlternativeVersionId() !== version;
      renderTabs(); updateTitle(); saveSession();
      return true;
    }
    try {
      if (isTauri) {
        let p = t.path;
        if (as || !p) { p = await invoke('pick_save_file', { suggestedName: t.name }); if (!p) return false; }
        t.saving = true;
        try {
          await invoke('write_text_file', { path: p, contents: text });
          t.path = p; renameTab(t, baseName(p));
          t.stamp = await diskStamp(p);
        } finally { t.saving = false; }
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
    if (prefs.explorer !== show) { prefs.explorer = show; savePrefs(); }
  }

  // ---------- Session (saved on tab changes and when the window hides/closes) ----------
  let sessionTimer = 0;
  function queueSessionSave() { clearTimeout(sessionTimer); sessionTimer = setTimeout(saveSession, 1500); }
  function saveSession() {
    clearTimeout(sessionTimer); sessionTimer = 0;
    if (!ready) return;
    try {
      if (active) active.view = ed.saveViewState();
      let used = 0;
      const files = [];
      for (const t of tabs) {
        if (!t.path && t.handle && !t.dirty) continue; // clean browser file: can't be reopened without its handle
        const entry = { name: t.name, path: t.path || null, language: langOf(t.model), dirty: t.dirty, active: t === active, view: t.view || null };
        if (t.config) entry.config = t.config;
        if (t.dirty || (!t.path && !t.config)) {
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



  // ---------- Files changed by another program ----------
  // Checked when ashPad gets focus again (like Sublime / VS Code).
  // Unchanged tab: reloads quietly. Tab with unsaved edits: asks first.
  const diskStamp = p => (isTauri && p ? invoke('file_stamp', { path: p }).catch(() => undefined) : Promise.resolve(undefined));
  let diskChecking = false, diskAgain = false;
  async function checkDiskChanges() {
    if (!isTauri || !ready) return;
    if (diskChecking || dlgOpen) { diskAgain = true; return; }
    diskChecking = true;
    try {
      for (const t of [...tabs]) {
        if (!t.path || t.config || t.saving || t.stamp === undefined || !tabs.includes(t)) continue;
        const now = await diskStamp(t.path);
        if (now === undefined || now === t.stamp) continue;
        if (now === null) { // deleted or moved
          t.stamp = null;
          toast(t.name + ' was deleted or moved on disk');
          continue;
        }
        if (t.dirty) {
          const pick = await ask({
            title: t.name + ' changed on disk',
            message: 'Another program changed this file. Reload it and lose your unsaved changes, or keep your version? Saving your version will overwrite theirs.',
            buttons: [{ id: 'reload', label: 'Reload' }, { id: 'keep', label: 'Keep mine', primary: true }]
          });
          if (pick !== 'reload') { t.stamp = now; continue; }
        }
        await reloadFromDisk(t, now);
      }
    } finally {
      diskChecking = false;
      if (diskAgain) { diskAgain = false; setTimeout(checkDiskChanges, 0); }
    }
  }
  async function reloadFromDisk(t, stamp) {
    let text;
    try { text = await invoke('read_text_file', { path: t.path }); }
    catch (e) { t.stamp = stamp; fail('Could not reload ' + t.name, e); return; }
    if (!tabs.includes(t)) return;
    const isActive = t === active, view = isActive ? ed.saveViewState() : t.view;
    t.syncing = true;
    // An edit (not setValue) so Ctrl+Z can bring back the previous text.
    t.model.pushEditOperations([], [{ range: t.model.getFullModelRange(), text }], () => null);
    t.model.pushStackElement?.();
    t.syncing = false;
    t.savedVersion = t.model.getAlternativeVersionId();
    t.dirty = false; t.stamp = stamp;
    if (isActive && view) ed.restoreViewState(view); else t.view = view;
    renderTabs(); updateTitle(); saveSession();
    toast('Reloaded ' + t.name + ' (changed on disk)');
  }

  async function restoreSession() {
    const s = readJSON(SESSION_KEY, null);
    let toActivate = null;
    for (const f of s?.files || []) {
      try {
        if (f.config && CONFIG[f.config]) {
          const t = await openConfig(f.config, { content: f.dirty ? f.content : null, dirty: !!f.dirty, view: f.view, activate: false });
          if (t && f.active) toActivate = t;
          continue;
        }
        let text = f.content;
        if (text == null && f.path && isTauri) text = await invoke('read_text_file', { path: f.path });
        if (text == null) continue;
        const t = addTab({ name: f.name, text, path: f.path || null, dirty: !!f.dirty, language: f.language, view: f.view }, false);
        if (t.path) t.stamp = await diskStamp(t.path);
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
  const APP_VERSION = '3.2.0'; // shown in the browser test; the desktop app reads its real version
  const GITHUB_URL = 'https://github.com/paracry';
  // Opens in the default browser. (Never navigate the app window itself.)
  function openGitHub() {
    if (isTauri) invoke('open_url', { url: GITHUB_URL }).catch(e => fail('Could not open the browser', e));
    else window.open(GITHUB_URL, '_blank', 'noopener');
  }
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
    const onClick = e => {
      if (e.target.closest('#aboutGit')) openGitHub();
      else if (e.target === back || e.target.id === 'aboutClose') done();
    };
    const onKey = e => {
      e.stopPropagation();
      e.preventDefault();
      const onLink = document.activeElement?.id === 'aboutGit';
      if (e.key === 'Escape') done();
      else if (e.key === 'Enter' || e.key === ' ') { if (onLink) openGitHub(); else done(); }
      else if (e.key === 'Tab') (onLink ? $('aboutClose') : $('aboutGit')).focus();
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
    settingsjson: () => openConfig('settings'),
    themejson: () => openConfig('theme'),
    about: showAbout,
    wrap: () => setPref('wrap', !prefs.wrap),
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
      closeFontPick(false);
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
    // Double-click empty tab space = new file. In the desktop app, double-clicking the
    // title bar's drag area maximizes the window (Windows behaviour), so leave that alone.
    document.querySelector('.tabbar').addEventListener('dblclick', e => {
      if (e.target.closest('.tab,button')) return;
      if (isTauri && e.target.hasAttribute('data-tauri-drag-region')) return;
      newFile();
    });

    $('fileInput').addEventListener('change', async e => {
      for (const f of e.target.files) openText(f.name, await f.text());
      e.target.value = '';
    });

    // Keyboard shortcuts (capture phase so they win over the browser where allowed).
    let chordK = 0;
    window.addEventListener('keydown', e => {
      if (dlgOpen || ctxOpen) return;
      if (fontPickOpen && e.target.closest?.('#fontPick')) return; // the font search box handles its own keys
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
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveSession(); else checkDiskChanges(); });
    window.addEventListener('focus', () => {
      checkDiskChanges();
      refreshAccent().then(changed => { if (changed && (ACCENT_IDS.includes(prefs.theme) || prefs.devBorder === 'accent')) applyPrefs(); });
    });
  }

  async function wireTauri() {
    if (!isTauri) return;
    // Window buttons in the title bar (the window has no native frame).
    const win = T.window?.getCurrentWindow?.();
    if (win) {
      $('winCtl').hidden = false;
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
      win.onFocusChanged?.(({ payload }) => { if (payload) checkDiskChanges(); });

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
    await loadConfig();
    if (await refreshAccent() && ACCENT_IDS.includes(prefs.theme)) applyThemeUI();
    registerConfigSchemas();
    try { monaco.editor.addKeybindingRule?.({ keybinding: monaco.KeyCode.F1, command: null }); } catch {}

    // Monaco sits in an inner box inset from the left, so the line numbers get space on both sides (like Sublime).
    const host = document.createElement('div');
    host.className = 'ed-host';
    $('editor').replaceChildren(host);
    ed = monaco.editor.create(host, Object.assign({
      model: null,
      automaticLayout: true,
      theme: currentMonacoTheme(),
      lineNumbersMinChars: 3,
      lineDecorationsWidth: 4, // gap after the fold arrows (default 10); with the smaller numbers both sides are about equal
      glyphMargin: false,
      showFoldingControls: 'mouseover',
      renderLineHighlight: 'line',
      scrollBeyondLastLine: !!prefs.scrollBeyondLastLine,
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
