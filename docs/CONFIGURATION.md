# ashPad configuration guide

ashPad is configured with two plain JSON files, in the same way as Sublime Text:

| File | Controls | Open it from |
|---|---|---|
| `settings.json` | Editor behaviour: font, tabs, minimap, suggestions, animations and more | **Menu → Preferences → Open settings.json** |
| `theme.json` | Every colour: window frame, tabs, menus, editor and code | **Menu → Preferences → Edit theme.json** |

Both files open as normal tabs in ashPad. **Save with `Ctrl+S` and the change applies immediately.** No restart is needed.

This guide is written for both people and AI assistants. To have an AI make a change, paste this guide and your current file into the chat. A ready-to-use prompt is included [at the end](#editing-with-an-ai-assistant).

---

## Ground rules (both files)

- The file must contain **one JSON object**: `{ ... }`.
- `//` and `/* */` comments are allowed, and so are trailing commas.
- Key names are **case-sensitive**: `fontSize` works, `FontSize` does not.
- Colours are hex strings: `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`. The last two digits of `#rrggbbaa` set the opacity (`00` is transparent, `ff` is solid). Colour names such as `"red"` and `rgb()` are **not** supported.
- **If the file has a syntax error, nothing is applied.** ashPad shows the line number of the error, and the previous settings stay active until you fix and save it again.
- **Unknown keys and invalid values are ignored.** ashPad lists them in a short message. Everything valid in the file is still applied.
- While editing either file in ashPad, you get autocomplete (`Ctrl+Space`), hover descriptions for each key, error underlines and colour swatches.

### Where the files are stored

| How ashPad is running | Location |
|---|---|
| Installed desktop app | `%APPDATA%\com.ashishrai.ashpad\settings.json` and `theme.json` |
| Browser test (`run.bat`) | Inside the browser's local storage. There is no file on disk. |

`settings.json` is created when ashPad starts for the first time. `theme.json` is created the first time you open it.

---

## settings.json

A missing key uses its default value. To return a setting to its default, delete its line.

Changes made in the **Settings** panel, and zooming with `Ctrl` + `+` / `-`, are also written to `settings.json`. Only the changed values are updated, so your comments and layout are kept.

### All settings

| Key | Type / allowed values | Default | What it does |
|---|---|---|---|
| `theme` | `"accent"` \| `"accentLight"` \| `"dark"` \| `"light"` \| `"custom"` | `"accent"` | Colour theme: "accent" (default, dark colours from your Windows accent colour), "accentLight" (light colours from it), "dark", "light" (built in) or "custom" (your theme.json). |
| `blackBackground` | boolean | `false` | Black editor background (dark themes only). The window frame keeps the theme colours. |
| `blackBackgroundColor` | hex colour or `""` | `""` | Colour used by blackBackground. Empty = the theme's "ui.blackBackground" (#000000). |
| `fontSize` | integer 8–40 | `14` | Editor font size in px. |
| `fontFamily` | string | `""` | Editor font: the name of any font installed on this PC, e.g. "Consolas". Empty = Cascadia Code / Consolas. Press Ctrl+Space inside the quotes to pick from installed fonts. |
| `lineHeight` | number 1–3 | `1.5` | Line height as a multiple of the font size. |
| `fontLigatures` | boolean | `true` | Join pairs like => and != into one symbol (if the font supports it). |
| `tabSize` | integer 1–16 | `4` | Spaces per indent level. |
| `insertSpaces` | boolean | `true` | Tab key inserts spaces instead of a tab character. |
| `wordWrap` | boolean | `false` | Wrap long lines to the window width. |
| `rulers` | array of integers | `[]` | Vertical guide lines at these columns, e.g. [80, 120]. |
| `minimap` | boolean | `true` | Code overview on the right. |
| `stickyScroll` | boolean | `true` | Keep the current block's first lines visible while scrolling. |
| `lineNumbers` | boolean | `true` | Show line numbers. |
| `codeFolding` | boolean | `true` | Fold arrows next to the line numbers. |
| `bracketPairColors` | boolean | `true` | Colour matching bracket pairs. |
| `indentGuides` | boolean | `true` | Vertical indent lines. |
| `showWhitespace` | boolean | `false` | Show spaces and tabs everywhere (otherwise only in selections). |
| `highlightCurrentLine` | `"none"` \| `"gutter"` \| `"line"` \| `"all"` | `"line"` | How the current line is highlighted. |
| `cursorStyle` | `"line"` \| `"line-thin"` \| `"block"` \| `"block-outline"` \| `"underline"` \| `"underline-thin"` | `"line"` | Cursor shape. |
| `cursorBlinking` | `"blink"` \| `"smooth"` \| `"phase"` \| `"expand"` \| `"solid"` | `"smooth"` | Cursor blink style. |
| `smoothCaret` | boolean | `true` | Animate the cursor as it moves. |
| `smoothScrolling` | boolean | `true` | Animate scrolling in the editor. |
| `scrollBeyondLastLine` | boolean | `true` | Scroll past the end of the code, so the last line can sit at the top of the editor. Also in Settings → View. |
| `suggestions` | boolean | `true` | Suggestions while typing. |
| `parameterHints` | boolean | `true` | Show function parameter hints. |
| `hoverInfo` | boolean | `true` | Show info when hovering code. |
| `errorChecking` | boolean | `true` | Error checking for JS/TS/JSON/CSS. |
| `autoCloseBrackets` | boolean | `true` | Auto-close brackets and quotes. |
| `formatOnPaste` | boolean | `false` | Format pasted code. |
| `animations` | boolean | `true` | Animate menus, tabs and panels. |
| `editorOptions` | object | `{}` | Any other Monaco editor option, e.g. { "cursorWidth": 3 }. Applied last. |


### Notes on specific settings

- **`theme`**: `"accent"` (the default, dark) and `"accentLight"` are worked out from your Windows accent colour; they update when you change the accent in **Settings → Personalisation → Colours**. `"dark"` and `"light"` are fixed built-in themes. `"custom"` uses your `theme.json`, and saving `theme.json` switches to `"custom"` automatically.
- **`fontFamily`**: Use the font's name exactly as Windows shows it, such as `"JetBrains Mono"` or `"Consolas"`. The Settings panel lists every font installed on the PC. In `settings.json`, place the cursor inside the quotes and press `Ctrl+Space` to choose from the same list. If the font is not installed, ashPad falls back to Cascadia Code, then Consolas.
- **`blackBackground`**: Turns only the editor area (and the open tab) black. The title bar, tabs and status bar keep the theme colours. It works only with dark themes. To use a different near-black colour, set `blackBackgroundColor`, for example `"#0a0a0a"`.
- **`editorOptions`**: An advanced setting that accepts any [Monaco editor option](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor.IEditorOptions.html). It is applied after all other settings, so it can override them. `model`, `value`, `language` and `theme` are ignored.

### Example

```jsonc
{
  "theme": "dark",
  "fontFamily": "JetBrains Mono",
  "fontSize": 15,
  "lineHeight": 1.6,
  "tabSize": 2,
  "wordWrap": true,
  "rulers": [80, 120],
  "minimap": false,
  "blackBackground": true,
  "blackBackgroundColor": "#0b0b0b",
  // Anything Monaco supports:
  "editorOptions": { "cursorWidth": 3, "renderControlCharacters": true },
}
```

---

## theme.json

The first time you open `theme.json`, it contains every colour of the current theme (ashPad Dark or ashPad Light), ready to edit. **You only need to keep the keys you change.** Any colour that is not set comes from the base theme (`extends`).

### Top-level keys

| Key | Type | What it does |
|---|---|---|
| `name` | string | Name shown in **Settings → Theme**. |
| `extends` | `"dark"` \| `"light"` \| `"none"` | Base theme. `"dark"` or `"light"` starts from that built-in theme. `"none"` starts from nothing; every missing colour is calculated from `ui.editor`, `ui.text` and `ui.accent`. If `extends` is omitted, the default is `"dark"`, or `"light"` when `dark` is `false`. |
| `dark` | boolean | Whether the theme is dark. It sets the base colours of Monaco (the editor component), including scrollbars and pop-ups. The black editor background works only when this is `true`. |
| `ui` | object | Colours for the app: frame, tabs, menus and dialogs. |
| `editor` | object | Colours for the editor: selection, cursor, line numbers and editor pop-ups. |
| `syntax` | object | Colours for code. |
| `monacoColors` | object | Advanced: any Monaco/VS Code colour ID mapped to a colour. |
| `tokenRules` | array | Advanced: raw Monaco token rules. |

### `ui`

| Key | ashPad Dark value | What it colours |
|---|---|---|
| `frame` | `#17151b` | Window frame: title bar, tabs, Explorer and status bar. |
| `frameHover` | `#28242d` | Hover on frame items: tabs, title-bar buttons, Explorer rows. |
| `editor` | `#201e24` | Editor background (and the open tab). |
| `blackBackground` | `#000000` | Editor background when "blackBackground" is on in settings.json. |
| `text` | `#dad6e1` | Main text. |
| `mutedText` | `#9994a4` | Secondary text: other tabs, hints, status bar. |
| `accent` | `#a684f5` | Open tab name and icon, focus rings, links, checkboxes. |
| `unsavedLine` | same as `accent` | Line on top of tabs with unsaved changes. |
| `border` | `#2f2c35` | Borders and separators. |
| `menu` | `#242129` | Menus, Settings, dialogs, tooltips and editor pop-ups. |
| `hover` | `#34303b` | Hover and selection inside menus and lists. |
| `closeHover` | `#e81123` | Window close button hover. |

### `editor`

| Key | ashPad Dark value | What it colours |
|---|---|---|
| `foreground` | `#dad6e1` | Default text colour in the editor. |
| `selection` | `#452f6a` | Selected text background. |
| `inactiveSelection` | `#452f6a99` | Selection background when the editor is not focused. |
| `lineHighlight` | `#28252d` | Current line background. |
| `lineNumber` | `#6e6878` | Line numbers. |
| `activeLineNumber` | `#d0ccd7` | Current line number. |
| `cursor` | `#dad6e1` | Cursor. |
| `indentGuide` | `#322e38` | Indent guide lines. |
| `activeIndentGuide` | `#554f5f` | Indent guide of the current block. |
| `whitespace` | `#46424d` | Visible spaces and tabs. |
| `ruler` | `#322e38` | Ruler lines (settings.json "rulers"). |
| `findMatch` | `#e6db7466` | Current find match. |
| `findMatchHighlight` | `#e6db7433` | Other find matches. |
| `wordHighlight` | `#dad6e114` | Other copies of the word under the cursor. |
| `bracketMatch` | `#a684f533` | Matching bracket background. |
| `scrollbar` | `#9994a44d` | Scrollbar thumb. |
| `widget` | `#242129` | Editor pop-ups: suggestions, hover, find box. |
| `widgetBorder` | `#3c3743` | Border of editor pop-ups. |

### `syntax`

| Key | ashPad Dark value | What it colours |
|---|---|---|
| `text` | `#f8f8f2` | Plain code text. |
| `comment` | `#75715e` italic | Comments. |
| `keyword` | `#f92672` | Keywords (if, return, class…). |
| `operator` | `#f92672` | Operators. |
| `string` | `#e6db74` | Strings. |
| `regexp` | `#e6db74` | Regular expressions. |
| `number` | `#ae81ff` | Numbers. |
| `constant` | `#ae81ff` | Constants. |
| `type` | `#66d9ef` italic | Types and classes. |
| `function` | `#a6e22e` | Functions and built-ins. |
| `variable` | `#f8f8f2` | Variables and names. |
| `tag` | `#f92672` | HTML/XML tags. |
| `attribute` | `#a6e22e` | HTML/XML attribute names. |
| `attributeValue` | `#e6db74` | HTML/XML attribute values. |
| `key` | `#66d9ef` | JSON keys. |
| `delimiter` | `#f8f8f2` | Brackets, commas and other punctuation. |


**Syntax values** can be a colour string or an object with a colour and style:

```jsonc
"keyword": "#f92672",
"type":    { "color": "#66d9ef", "style": "italic" },
"comment": { "color": "#75715e", "style": "" }   // "" = not italic
```

`style` accepts any of `italic`, `bold`, `underline` and `strikethrough`, separated by spaces. A plain colour string for `comment` is shown in italic. Use the object form with `"style": ""` to make comments upright.

**Calculated colours:** In a theme with `"extends": "none"`, every colour that is not set is calculated from `ui.editor`, `ui.text` and `ui.accent`. For example, `frame` is slightly lighter or darker than `editor`, `mutedText` is a blend of `text` and `editor`, and `unsavedLine` uses the accent colour.

### Advanced: `monacoColors` and `tokenRules`

These provide direct access to the colour settings of Monaco, the editor component used by VS Code. They are applied last, so they override everything above.

```jsonc
"monacoColors": {
  "editorBracketHighlight.foreground1": "#ffd700",
  "editorError.foreground": "#ff5555"
},
"tokenRules": [
  { "token": "keyword.json", "foreground": "#ff79c6", "fontStyle": "bold" }
]
```

The colour IDs are listed in the [VS Code theme colour reference](https://code.visualstudio.com/api/references/theme-color). Monaco supports the IDs used by the editor itself, but not those for the VS Code workbench, such as `activityBar`.

### Example: a light theme from scratch

```jsonc
{
  "name": "Paper",
  "extends": "none",
  "dark": false,
  "ui": { "editor": "#fbfaf7", "text": "#2b2b2b", "accent": "#0b6bcb" },
  "syntax": {
    "keyword": "#c2185b",
    "string": "#2e7d32",
    "comment": { "color": "#8a8a8a", "style": "italic" }
  }
}
```

### Example: ashPad Dark with a blue accent and a darker frame

```jsonc
{
  "name": "ashPad Dark Blue",
  "extends": "dark",
  "ui": { "accent": "#66d9ef", "frame": "#111014" }
}
```

---

## Ready-made themes

[`docs/themes/purple-dark.json`](themes/purple-dark.json) is a purple dark theme. Copy all of it into `theme.json` and press `Ctrl+S`.

## Keeping more than one custom theme

ashPad uses one `theme.json` at a time. It appears in **Settings → Theme** after the built-in themes. Saving it again replaces the previous version.

To keep several themes, save copies of the file under other names, such as `my-blue.json` and `paper.json`. To switch, paste the contents of the copy you want into `theme.json` and save.

## Troubleshooting

| What happens | Why | How to fix it |
|---|---|---|
| "error on line N — not applied" | The JSON has a syntax error, such as a missing comma or quote. | Fix line N, or the line above it, and save again. |
| "ignored fontSze, …" | The key name is misspelled, or the value has the wrong type or is out of range. | Check the key and its allowed values in the tables above. |
| The font did not change | The font name does not exactly match an installed font. | Choose it in **Settings → Font**, or use `Ctrl+Space` inside the quotes. |
| The black background did nothing | The current theme is light (`"dark": false`). | Use a dark theme. |
| The theme did not apply | `settings.json` has `"theme": "dark"` or `"light"`. | Saving `theme.json` switches to `"custom"`. You can also set it yourself. |
| Everything looks wrong | A bad combination of values | Delete everything in the file except `{}` and save to return to the defaults. |

---

## Editing with an AI assistant

Copy this prompt, then paste this guide and your current file below it:

```text
You are editing a configuration file for the ashPad text editor.
Follow the attached "ashPad configuration guide" exactly:
- Only use keys listed in the guide. Do not invent keys.
- Colours must be hex strings (#rrggbb or #rrggbbaa).
- Keep my existing values and comments unless I ask to change them.
- Return the complete file as one JSON object in a single code block.

What I want: <describe the change, e.g. "make it warmer and give comments a soft green">

Current file:
<paste settings.json or theme.json here>
```

Paste the AI's result into the file in ashPad and press `Ctrl+S`. If any key is wrong, ashPad identifies it, and the rest of the file is still applied.
