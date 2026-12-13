# Research notes: LATEX EDITOR sites (write source, see the typeset PDF, ask an AI)

Scope: browser-based document editors that compile a markup source (LaTeX, Typst) into a PDF
shown beside the text, with an AI helper in the same window. Studied as of December 2026:

- Overleaf (the reference product; redesigned editor, AI Assist / Error Assist)
- Prism by OpenAI (LaTeX workspace launched Jan 2026, built on Crixet; announced shutdown
  1 Jan 2027, still worth studying as the most AI-centred layout)
- Typst web app (typst.app)
- VS Code with the LaTeX Workshop extension (the main "local" pattern)
- Cursor (for the AI-edits-as-diff pattern, not for LaTeX itself)
- TeXlyre and other open-source local-first / self-hosted LaTeX and Typst editors
  (Collabst, TINO, typst-web), which copy the Overleaf / Typst layout

## Sources
- [OL-REDESIGN] Overleaf docs, redesigned editor: https://docs.overleaf.com/getting-started/how-do-i-use-overleaf/redesigned-overleaf-editor
- [OL-COMPILE] Overleaf docs, recompiling your project: https://docs.overleaf.com/getting-started/recompiling-your-project
- [OL-LAYOUT] Overleaf docs, editor and PDF layout and sizing: https://docs.overleaf.com/navigating-in-the-editor/working-with-the-pdf-viewer/editor-and-pdf-layout-and-sizing
- [OL-PDFNAV] Overleaf docs, PDF viewer options and navigation: https://docs.overleaf.com/navigating-in-the-editor/working-with-the-pdf-viewer/pdf-viewer-options-and-navigation
- [OL-SYNC] Overleaf docs, moving between the editor and PDF (SyncTeX): https://docs.overleaf.com/navigating-in-the-editor/working-with-the-pdf-viewer/moving-between-the-editor-and-pdf
- [OL-ERRORS] Overleaf docs, fixing LaTeX errors: https://docs.overleaf.com/troubleshooting-and-support/fixing-latex-errors
- [OL-STOP] Overleaf docs / blog, stop on first error: https://docs.overleaf.com/troubleshooting-and-support/stop-on-first-error
- [OL-LOGSRC] Overleaf open-source commits on the errors UI (log levels, raw logs): https://plmlab.math.cnrs.fr/plmlatex/sharelatex-web/-/commit/ab3dfa0a836e502a24d1d9b314b89335900724cd
- [OL-GENFILES] Overleaf, view generated files / project menu: https://www.overleaf.com/learn/how-to/View_generated_files , https://www.overleaf.com/learn/how-to/Using_the_Overleaf_project_menu
- [OL-OUTLINE] Overleaf, using the file outline: https://overleaf.com/learn/how-to/Using_the_File_Outline_in_Overleaf
- [OL-NEW] Overleaf docs, your first project (New project menu): https://docs.overleaf.com/getting-started/your-first-project
- [OL-AI] Overleaf docs, AI assistant: https://docs.overleaf.com/integrations-and-add-ons/ai-features/ai-assistant
- [OL-EA] Overleaf docs, Error Assist: https://docs.overleaf.com/integrations-and-add-ons/ai-features/error-assist
- [PRISM] OpenAI, Introducing Prism: https://openai.com/index/introducing-prism/
- [PRISM-IQ] InfoQ, OpenAI Prism: https://infoq.com/news/2026/01/openai-prism
- [TYPST-APP] Typst docs, web app and concepts: https://typst.app/docs/web-app/ , https://typst.app/docs/web-app/concepts/
- [TYPST-BLOG] Typst blog, folders and reviews: https://typst.app/blog/2025/folders-reviews
- [LW] LaTeX Workshop (VS Code marketplace and README): https://marketplace.visualstudio.com/items/James-Yu.latex-workshop
- [CURSOR] Cursor docs, inline edit, and forum threads on diff review: https://cursor.com/docs/inline-edit , https://forum.cursor.com/t/bring-back-per-change-apply-inline-diff-review-you-re-throwing-away-your-best-ux-advantage/160856
- [OSS] Open-source clones: TeXlyre (https://codeberg.org/TeXlyre/texlyre), Collabst (https://forum.typst.app/t/introducing-collabst-a-self-hosted-collaborative-workspace-for-typst/8856), typst-preview (https://github.com/Enter-tainer/typst-preview)

Where a number is given below without a source, it is a common convention seen in these
products and their clones, not an official spec.

## Findings

### 1. The overall layout is fixed: source left, PDF right
- Overleaf: top bar, a vertical icon rail on the far left, the editing pane, and the PDF pane
  on the right; "Split view" is the default (src: [OL-REDESIGN], [OL-LAYOUT]).
- Prism: LaTeX source on the left, compiled paper on the right, the AI prompt floating over
  the workspace (src: [PRISM]).
- Typst web app: editor with live preview beside it; a sidebar with icons for files and
  settings (src: [TYPST-APP]). Open clones say their UI "closely resembles" the official app
  (src: [OSS]).
- VS Code / LaTeX Workshop: the PDF opens in a tab beside the source, built on PDF.js
  (src: [LW]).
- Conclusion: every leader shares "files | source | PDF". People expect it; do not
  rearrange it (inferred).

### 2. The left rail and side panels
- Overleaf's rail, top to bottom: File tree, Search, Integrations, Review (track changes,
  comments), Chat; Help and Settings at the bottom (src: [OL-REDESIGN]).
- The file outline (sections of the open file) sits under the file tree (src: [OL-OUTLINE]).
- Typst: a box icon opens the file panel; a cog opens settings (src: [TYPST-APP]).
- Typst distinguishes editable files (.typ, .csv, .json, .bib) from upload-only files
  (images, fonts) (src: [TYPST-APP]). Overleaf treats images similarly (preview, not edit)
  (inferred).

### 3. Top bar
- Overleaf: home icon back to the project list, File / Edit / View / Help menus, the project
  name with a project menu (download source, rename, copy), and on the right History, Share,
  Layout (src: [OL-REDESIGN]).
- A single-person local tool does not need Share or Chat; History is still useful (inferred).

### 4. Compiling
- Recompile button at the top-left of the PDF pane, a dropdown of options beside it
  (src: [OL-REDESIGN], [OL-COMPILE]).
- Shortcut Ctrl/Cmd+Enter recompiles; Ctrl/Cmd+Shift+Enter recompiles the whole document
  (src: [OL-COMPILE]). Ctrl/Cmd+S is a common recompile trigger in local tools
  (LaTeX Workshop "build on save") (src: [LW]).
- Options: Auto-compile (every few seconds), "Try to compile despite errors" (default) vs
  "Stop on first error", "Skip images (draft mode)", and "Clear cache and recompile"
  (src: [OL-COMPILE], [OL-STOP]).
- Compiler choice (pdfLaTeX default, XeLaTeX, LuaLaTeX), TeX Live version and main document
  live in settings / project menu (src: [OL-REDESIGN], [OL-GENFILES]).
- Typst recompiles on every keystroke; the preview is "live" (src: [TYPST-APP]). LaTeX is
  slower, so the leaders show an explicit compile state instead (inferred).

### 5. The PDF pane
- Toolbar: previous / next page, page number box, zoom out / in, zoom menu with fit width,
  fit height, presets 50-400%, presentation mode (src: [OL-PDFNAV]).
- The built-in viewer keeps the reader's position between compiles; the browser viewer
  jumps back to page 1 (src: [OL-PDFNAV]). Keeping position is the expected behaviour.
- The PDF can open in a separate browser tab for a second screen, with Recompile still
  available there (src: [OL-LAYOUT]).
- Layout modes: Split, Editor only, PDF only, Focus mode (Ctrl/Cmd+Shift+M hides chrome)
  (src: [OL-LAYOUT]). Dividers drag to resize; small arrow buttons on the divider collapse
  a pane (src: [OL-LAYOUT]).

### 6. Source <-> PDF jumping (SyncTeX)
- Overleaf puts two arrow buttons on the divider: jump from the code to the PDF location and
  back; double-clicking the PDF jumps to the source line (src: [OL-SYNC]).
- LaTeX Workshop: click in the PDF to jump to source and a command for the reverse
  (src: [LW]). Typst tools: click the preview to jump to code (src: [OSS]).
- Needs the `.synctex.gz` file from the compile (src: [OL-SYNC]).

### 7. Errors and logs
- A logs icon next to Recompile, with a count; it opens a pane listing errors, warnings and
  raw compiler output (src: [OL-REDESIGN], [OL-ERRORS]).
- Three levels with colours: errors red, warnings orange, box (badness) warnings blue;
  the raw log is a collapsed section at the end (src: [OL-ERRORS], [OL-LOGSRC]).
- Each entry has a file:line link that opens the file and highlights the line
  (src: [OL-ERRORS], [OL-LOGSRC]). Errors also show as markers in the editor margin
  (src: [OL-EA]).
- Advice shown to users: fix errors from the top; earlier errors cause later ones
  (src: [OL-EA]). Errors in generated files (.aux, .toc, .bbl) cannot link back
  (src: [OL-ERRORS]).
- As-you-type code check flags unmatched braces, undefined commands, missing \end
  (src: [OL-COMPILE]).
- Generated files (.aux, .log, .bbl) and the PDF download are reached from "Logs and output
  files" (src: [OL-GENFILES]).

### 8. AI beside the text
- Overleaf: an icon in the left rail opens the AI panel, which can sit left or right; chat
  box at the bottom; suggested prompts that change when text is selected; the selection is
  the context; it can search the project; history is not kept between sessions; a daily
  allowance shown in the panel (src: [OL-AI]).
- Error Assist: a "Suggest fix" button on a compile error in the logs; the fix is shown as
  removed lines in red and new lines in green; nothing is sent until the button is pressed
  (src: [OL-EA]).
- Prism: chat in context of the whole paper (structure, equations, references), direct
  in-place edits when asked, image-of-equation to LaTeX, citation search (src: [PRISM],
  [PRISM-IQ]). A reviewer found the AI the least useful part (src: [PRISM-IQ]).
- Cursor and Copilot: AI edits shown as an inline diff with per-change Keep / Undo; users
  complain loudly when edits are applied without review (src: [CURSOR]).
- Conclusion: AI edits must arrive as a reviewable diff against the source, never silently
  applied; the panel is a side panel, not a floating overlay (inferred).

### 9. Project list (dashboard)
- Overleaf "New project" menu: Blank project, Example project, Upload project (zip), Import
  from GitHub; templates as a separate gallery (src: [OL-NEW]).
- The list is a table: name, owner, last modified, actions (copy, download, archive, trash)
  (inferred from Overleaf and Typst dashboards; Typst lists rename, delete, share, Git per
  project (src: [TYPST-APP])).

### 10. Settings
- Overleaf settings: three tabs, Editor (auto-complete, code check, spell-check language),
  Compiler (engine, TeX Live version, main file), Appearance (theme, editor theme, font)
  (src: [OL-REDESIGN]).
- Typst: editor text size and font follow the account; theme is per device
  (src: [TYPST-APP]).

### 11. Local / private variants
- LaTeX Workshop and TeXlyre show that a local tool keeps the same layout and adds:
  save-to-disk status, the projects folder path, and no sharing (src: [LW], [OSS]).
- For a local tool, files live on disk; showing where they are saved is a trust signal
  (inferred).

## Where the products differ, and the better choice for a small personal tool
- Compile trigger: auto (Typst, Overleaf option) vs manual (Overleaf default). Better:
  compile on save / short pause after typing, with a clear "Compiling..." state and a
  manual Recompile always visible (inferred).
- AI placement: rail panel (Overleaf) vs floating prompt (Prism). Better: a docked right
  panel, collapsible, so the text, PDF and AI do not overlap (inferred).
- Visual (rich text) editor: Overleaf has one; others do not. For a personal tool, code
  editor only is fine (inferred).
