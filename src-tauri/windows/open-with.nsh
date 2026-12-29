; ashPad: "Open with" entries ONLY.
; - The installer adds ashPad to the Open with list of .txt, .js and .css.
;   More types can be chosen in ashPad: Settings > File types (asked on first start).
; - Never sets or changes the DEFAULT app of any file type.
; - Never touches script/executable types (.bat .cmd .ps1 .vbs .reg ...).
; - Current user only (HKCU). Everything is removed on uninstall, including types chosen later.

!define ASHPAD_PROGID "ashPad.OpenWith"
!define ASHPAD_APPKEY "Software\Classes\Applications\${MAINBINARYNAME}.exe"
!define ASHPAD_CAPS "Software\ashPad\Capabilities"

!macro ASHPAD_OPENWITH_ADD EXT
  WriteRegStr HKCU "Software\Classes\${EXT}\OpenWithProgids" "${ASHPAD_PROGID}" ""
  WriteRegStr HKCU "${ASHPAD_APPKEY}\SupportedTypes" "${EXT}" ""
  WriteRegStr HKCU "${ASHPAD_CAPS}\FileAssociations" "${EXT}" "${ASHPAD_PROGID}"
!macroend

!macro ASHPAD_OPENWITH_DEL EXT
  DeleteRegValue HKCU "Software\Classes\${EXT}\OpenWithProgids" "${ASHPAD_PROGID}"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; The app itself (shown as "ashPad" with its icon in Open with / Choose another app).
  WriteRegStr HKCU "${ASHPAD_APPKEY}" "FriendlyAppName" "ashPad"
  WriteRegStr HKCU "${ASHPAD_APPKEY}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "${ASHPAD_APPKEY}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'

  ; A file type used only for Open with. Nothing points to it as a default.
  WriteRegStr HKCU "Software\Classes\${ASHPAD_PROGID}" "" "ashPad document"
  WriteRegStr HKCU "Software\Classes\${ASHPAD_PROGID}" "FriendlyTypeName" "ashPad document"
  WriteRegStr HKCU "Software\Classes\${ASHPAD_PROGID}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\${ASHPAD_PROGID}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'

  ; Gives ashPad its own page in Settings > Default apps (the user picks defaults there).
  WriteRegStr HKCU "${ASHPAD_CAPS}" "ApplicationName" "ashPad"
  WriteRegStr HKCU "${ASHPAD_CAPS}" "ApplicationDescription" "A fast, minimal code and text editor."
  WriteRegStr HKCU "${ASHPAD_CAPS}" "ApplicationIcon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\RegisteredApplications" "ashPad" "${ASHPAD_CAPS}"

  ; Defaults. The rest are chosen in the app (Settings > File types).
  !insertmacro ASHPAD_OPENWITH_ADD ".txt"
  !insertmacro ASHPAD_OPENWITH_ADD ".js"
  !insertmacro ASHPAD_OPENWITH_ADD ".css"

  ; Tell Explorer to refresh.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; Every type ashPad can offer in Settings > File types (keep in sync with OPEN_WITH_TYPES in ashpad.js).
  !insertmacro ASHPAD_OPENWITH_DEL ".txt"
  !insertmacro ASHPAD_OPENWITH_DEL ".text"
  !insertmacro ASHPAD_OPENWITH_DEL ".log"
  !insertmacro ASHPAD_OPENWITH_DEL ".md"
  !insertmacro ASHPAD_OPENWITH_DEL ".markdown"
  !insertmacro ASHPAD_OPENWITH_DEL ".mdx"
  !insertmacro ASHPAD_OPENWITH_DEL ".rst"
  !insertmacro ASHPAD_OPENWITH_DEL ".adoc"
  !insertmacro ASHPAD_OPENWITH_DEL ".tex"
  !insertmacro ASHPAD_OPENWITH_DEL ".csv"
  !insertmacro ASHPAD_OPENWITH_DEL ".tsv"
  !insertmacro ASHPAD_OPENWITH_DEL ".json"
  !insertmacro ASHPAD_OPENWITH_DEL ".jsonc"
  !insertmacro ASHPAD_OPENWITH_DEL ".json5"
  !insertmacro ASHPAD_OPENWITH_DEL ".xml"
  !insertmacro ASHPAD_OPENWITH_DEL ".xsd"
  !insertmacro ASHPAD_OPENWITH_DEL ".xsl"
  !insertmacro ASHPAD_OPENWITH_DEL ".xslt"
  !insertmacro ASHPAD_OPENWITH_DEL ".yml"
  !insertmacro ASHPAD_OPENWITH_DEL ".yaml"
  !insertmacro ASHPAD_OPENWITH_DEL ".toml"
  !insertmacro ASHPAD_OPENWITH_DEL ".ini"
  !insertmacro ASHPAD_OPENWITH_DEL ".cfg"
  !insertmacro ASHPAD_OPENWITH_DEL ".conf"
  !insertmacro ASHPAD_OPENWITH_DEL ".config"
  !insertmacro ASHPAD_OPENWITH_DEL ".env"
  !insertmacro ASHPAD_OPENWITH_DEL ".properties"
  !insertmacro ASHPAD_OPENWITH_DEL ".editorconfig"
  !insertmacro ASHPAD_OPENWITH_DEL ".gitignore"
  !insertmacro ASHPAD_OPENWITH_DEL ".gitattributes"
  !insertmacro ASHPAD_OPENWITH_DEL ".npmrc"
  !insertmacro ASHPAD_OPENWITH_DEL ".yarnrc"
  !insertmacro ASHPAD_OPENWITH_DEL ".babelrc"
  !insertmacro ASHPAD_OPENWITH_DEL ".eslintrc"
  !insertmacro ASHPAD_OPENWITH_DEL ".prettierrc"
  !insertmacro ASHPAD_OPENWITH_DEL ".lock"
  !insertmacro ASHPAD_OPENWITH_DEL ".js"
  !insertmacro ASHPAD_OPENWITH_DEL ".mjs"
  !insertmacro ASHPAD_OPENWITH_DEL ".cjs"
  !insertmacro ASHPAD_OPENWITH_DEL ".jsx"
  !insertmacro ASHPAD_OPENWITH_DEL ".ts"
  !insertmacro ASHPAD_OPENWITH_DEL ".tsx"
  !insertmacro ASHPAD_OPENWITH_DEL ".mts"
  !insertmacro ASHPAD_OPENWITH_DEL ".cts"
  !insertmacro ASHPAD_OPENWITH_DEL ".html"
  !insertmacro ASHPAD_OPENWITH_DEL ".htm"
  !insertmacro ASHPAD_OPENWITH_DEL ".xhtml"
  !insertmacro ASHPAD_OPENWITH_DEL ".css"
  !insertmacro ASHPAD_OPENWITH_DEL ".scss"
  !insertmacro ASHPAD_OPENWITH_DEL ".sass"
  !insertmacro ASHPAD_OPENWITH_DEL ".less"
  !insertmacro ASHPAD_OPENWITH_DEL ".styl"
  !insertmacro ASHPAD_OPENWITH_DEL ".vue"
  !insertmacro ASHPAD_OPENWITH_DEL ".svelte"
  !insertmacro ASHPAD_OPENWITH_DEL ".py"
  !insertmacro ASHPAD_OPENWITH_DEL ".pyw"
  !insertmacro ASHPAD_OPENWITH_DEL ".pyi"
  !insertmacro ASHPAD_OPENWITH_DEL ".java"
  !insertmacro ASHPAD_OPENWITH_DEL ".kt"
  !insertmacro ASHPAD_OPENWITH_DEL ".kts"
  !insertmacro ASHPAD_OPENWITH_DEL ".gradle"
  !insertmacro ASHPAD_OPENWITH_DEL ".groovy"
  !insertmacro ASHPAD_OPENWITH_DEL ".scala"
  !insertmacro ASHPAD_OPENWITH_DEL ".c"
  !insertmacro ASHPAD_OPENWITH_DEL ".h"
  !insertmacro ASHPAD_OPENWITH_DEL ".cpp"
  !insertmacro ASHPAD_OPENWITH_DEL ".cc"
  !insertmacro ASHPAD_OPENWITH_DEL ".cxx"
  !insertmacro ASHPAD_OPENWITH_DEL ".hpp"
  !insertmacro ASHPAD_OPENWITH_DEL ".hh"
  !insertmacro ASHPAD_OPENWITH_DEL ".hxx"
  !insertmacro ASHPAD_OPENWITH_DEL ".m"
  !insertmacro ASHPAD_OPENWITH_DEL ".mm"
  !insertmacro ASHPAD_OPENWITH_DEL ".cs"
  !insertmacro ASHPAD_OPENWITH_DEL ".csx"
  !insertmacro ASHPAD_OPENWITH_DEL ".csproj"
  !insertmacro ASHPAD_OPENWITH_DEL ".fsproj"
  !insertmacro ASHPAD_OPENWITH_DEL ".vbproj"
  !insertmacro ASHPAD_OPENWITH_DEL ".sln"
  !insertmacro ASHPAD_OPENWITH_DEL ".fs"
  !insertmacro ASHPAD_OPENWITH_DEL ".go"
  !insertmacro ASHPAD_OPENWITH_DEL ".rs"
  !insertmacro ASHPAD_OPENWITH_DEL ".rb"
  !insertmacro ASHPAD_OPENWITH_DEL ".php"
  !insertmacro ASHPAD_OPENWITH_DEL ".pl"
  !insertmacro ASHPAD_OPENWITH_DEL ".pm"
  !insertmacro ASHPAD_OPENWITH_DEL ".lua"
  !insertmacro ASHPAD_OPENWITH_DEL ".r"
  !insertmacro ASHPAD_OPENWITH_DEL ".dart"
  !insertmacro ASHPAD_OPENWITH_DEL ".swift"
  !insertmacro ASHPAD_OPENWITH_DEL ".sql"
  !insertmacro ASHPAD_OPENWITH_DEL ".graphql"
  !insertmacro ASHPAD_OPENWITH_DEL ".gql"
  !insertmacro ASHPAD_OPENWITH_DEL ".proto"
  !insertmacro ASHPAD_OPENWITH_DEL ".sh"
  !insertmacro ASHPAD_OPENWITH_DEL ".bash"
  !insertmacro ASHPAD_OPENWITH_DEL ".zsh"
  !insertmacro ASHPAD_OPENWITH_DEL ".dockerfile"
  !insertmacro ASHPAD_OPENWITH_DEL ".makefile"
  !insertmacro ASHPAD_OPENWITH_DEL ".cmake"
  !insertmacro ASHPAD_OPENWITH_DEL ".jsp"
  !insertmacro ASHPAD_OPENWITH_DEL ".jspx"
  !insertmacro ASHPAD_OPENWITH_DEL ".asp"
  !insertmacro ASHPAD_OPENWITH_DEL ".aspx"
  !insertmacro ASHPAD_OPENWITH_DEL ".razor"
  !insertmacro ASHPAD_OPENWITH_DEL ".cshtml"
  !insertmacro ASHPAD_OPENWITH_DEL ".svg"
  DeleteRegKey HKCU "Software\Classes\${ASHPAD_PROGID}"
  DeleteRegValue HKCU "Software\RegisteredApplications" "ashPad"
  DeleteRegKey HKCU "${ASHPAD_CAPS}"
  DeleteRegKey /ifempty HKCU "Software\ashPad"
  DeleteRegKey HKCU "${ASHPAD_APPKEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
