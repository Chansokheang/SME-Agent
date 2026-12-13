# Site guide: LATEX EDITOR (write LaTeX or similar markup, see the typeset PDF, ask an AI beside it)

Studied: Overleaf, Prism, Typst, Visual Studio Code, Cursor, TeXlyre

People come to a LaTeX editor to write a paper, thesis, CV or report as source text and see
the typeset PDF update next to it, fix compile errors quickly, and (now) ask an AI to draft,
fix or explain without leaving the page. The leaders (Overleaf, OpenAI's Prism, the Typst web
app, VS Code with LaTeX Workshop, and open clones like TeXlyre) all put the WORK first: the
site opens on a list of projects, and a project opens straight into a three-part workspace,
files | source | PDF, with the AI as a docked side panel. There is no marketing page, no hero.
Follow this layout people already know; make it the owner's own through style, not by
rearranging it. Research: `out/research/latex-editor-research.md` (December 2026).
Never copy a product's name, logo, wording or exact look.

## What the first screen shows
- **Projects page (home)**: a slim top bar (app name left; Settings and Help on the right),
  then a page title "Projects", a primary **New project** button and a search box on one
  row, then the list. No welcome banner once there is at least one project.
- **The list is a table or dense list**, newest first: name, last edited ("2 hours ago"),
  main engine (pdfLaTeX / XeLaTeX / LuaLaTeX), and a "..." menu (rename, duplicate, download
  .zip, open folder location, delete). A whole row opens the project. 48-56px rows.
  Card grids with thumbnails are optional; a first-page thumbnail helps when there are few
  projects, but a table scales better.
- **New project** is a menu or small dialog: Blank, From a template (article, report,
  thesis, letter, CV, slides), Import a .zip (for example an Overleaf export), Open an
  existing folder. Then ask only a name; open the editor right after.
- **Empty state** (no projects yet): one sentence and the same four ways to start as large
  quiet tiles, with "Blank" or "Article" pre-highlighted. Nothing else.

## The main flow, step by step
1. Open or create a project -> the editor opens on the main .tex file, the PDF of the last
   compile already shown on the right (never a blank PDF pane if one exists).
2. Write -> the source is saved automatically (a small "Saved" / "Saving..." status), and
   the document compiles on save or after a short pause (about 1-2s idle), or on
   Ctrl/Cmd+Enter. A manual **Recompile** button is always visible.
3. See the result -> the PDF updates IN PLACE, keeping the page and scroll position the
   reader was on.
4. Jump between them -> double-click (or Ctrl/Cmd+click) in the PDF goes to the source line;
   a "Show in PDF" action (button and shortcut) goes the other way, briefly highlighting
   the spot.
5. Fix errors -> a count on the logs button, red markers in the editor margin; clicking an
   error opens the file at that line. Each error can ask the AI "Explain / Suggest fix".
6. Ask the AI -> select text (or not), type in the side panel; the answer arrives in the
   panel, and any change to the source comes back as a DIFF the writer accepts or rejects.
7. Finish -> Download PDF (one click from the PDF toolbar) or Download source (.zip) from
   the project menu.

## Navigation and structure
- **Pages**: Projects (home), Editor (one per project), Settings, Help. That is all; the
  editor is a full-screen app with no site navigation in it.
- **Editor top bar (40-48px)**: back to Projects (icon + project name), the project menu
  (rename, download source, download PDF, settings for this project: engine, main file),
  a save status, and on the right: History (if offered), Layout switch, Settings.
- **Left icon rail (44-48px wide)**, icons with tooltips, top to bottom: Files, Outline,
  Search (in all files), and at the bottom Help and Settings. Each opens a side panel of
  about 220-280px, resizable; clicking the active icon closes it.
  - **Files**: a tree with folders, the main file marked, the open file highlighted;
    actions on hover (new file, new folder, upload, rename, delete) and drag-and-drop to
    upload images. Images and fonts open a preview, not the text editor.
  - **Outline**: the section / subsection headings of the open file; click to jump; the
    current section highlighted as you scroll.
- **Workspace**: source editor (flexible, at least about 480px) | PDF pane (about 40-50%) |
  AI panel (about 340-420px, docked right, collapsible). Dividers drag to resize, with a
  small collapse arrow on each. Sizes are remembered per project.
- **Layout modes**: Split (default), Source only, PDF only, and Focus (hide rail, panels
  and top bar; Ctrl/Cmd+Shift+M is the known shortcut). Option to open the PDF in its own
  window for a second screen.
- **Phones and narrow windows**: this is a desktop tool; below about 900px, show one pane
  at a time with a tab bar (Files / Source / PDF / AI), the PDF still reachable in one tap.
  The projects list works fully on phones (read, download).

## The key components
- **Source editor**: monospace, line numbers, syntax colouring for commands, math and
  comments, bracket matching, folding of environments, auto-close of `\begin{...}`,
  autocomplete for commands, `\ref`/`\cite` keys and file names, spell-check on prose only.
  As-you-type checks for unmatched braces and missing `\end` as wavy underlines.
- **Compile control**: at the top-left of the PDF pane: a **Recompile** button with a
  dropdown (Auto-compile on/off, Stop on first error vs Try despite errors, Draft mode:
  skip images, Clear cache and recompile, engine shortcut), and next to it the **logs
  button with a count badge** (red for errors, otherwise amber for warnings).
- **PDF toolbar**: page "3 / 12" with an editable number, previous / next, zoom out / in,
  a zoom menu (Fit width, Fit page, 50-400%), Download PDF. The PDF renders crisp at any
  zoom (canvas or text layer), on a neutral backdrop with the page as a white sheet and a
  faint shadow, 16-24px gutters.
- **Sync arrows**: two small arrow buttons on the divider between source and PDF ("Show
  in PDF", "Show in source"), plus double-click in the PDF.
- **Logs panel** (slides over the PDF pane, or a bottom drawer): a summary line ("2 errors,
  5 warnings"), then entries grouped by level: **errors** (red), **warnings** (amber),
  **layout / box warnings** (blue or grey, collapsed by default, "usually safe to
  ignore"). Each entry: a short message in plain words, the file and line as a link, the
  original log text folded below, and "Ask AI to fix". The full raw log at the end,
  collapsed, with Copy. Generated files (.aux, .bbl, .log) downloadable here.
- **AI panel**: header with the current provider / model (a small picker) and "New chat";
  the conversation as in the chat page pattern (your message in a quiet bubble, answers as
  plain text); a context line above the box showing what the AI can see ("Selection:
  lines 40-52 of intro.tex" or "Whole project"); suggested actions that change with the
  selection (Explain, Fix grammar, Make shorter, Turn into a table, Write the equation).
  Code in answers has Copy and **Insert at cursor**.
- **AI edits as a diff**: when the AI proposes a change to the source, show it inside the
  editor as removed lines (red tint) and added lines (green tint) with **Accept** and
  **Reject** per change, plus Accept all / Reject all in the panel; nothing is written
  until accepted; Undo works after accepting. This is the pattern from code editors that
  writers already trust.
- **Projects table**, **New project dialog**, **template picker** (name + a first-page
  thumbnail + one line of what it is for).

## States and messages
- **Compiling**: the Recompile button shows a spinner and "Compiling..."; the OLD PDF
  stays visible (dimmed slightly at most) until the new one is ready. Never blank the PDF.
- **Compiled with warnings**: the PDF updates; the logs badge shows the count; no pop-up.
- **Compile failed**: keep the last good PDF with a slim bar on top: "Couldn't compile:
  2 errors. The last working version is shown." with "View errors" and "Ask AI". If there
  was never a PDF: an empty pane with the first error in plain words and the line link.
- **Timeout / stuck**: "This compile is taking long" after about 20-30s with Stop; suggest
  Draft mode or Stop on first error.
- **Missing package / engine mismatch**: say which package or which engine is needed and
  offer the switch (e.g. "This uses fontspec: switch to XeLaTeX?").
- **Saving**: "Saving..." then "Saved" in the top bar; on a write failure a persistent red
  note "Not saved: [reason]" that does not go away by itself, and the text stays editable.
- **AI not set up**: the AI panel shows one sentence and a button "Connect an AI in
  Settings", never an error stack. **AI unreachable** (local model off, key wrong): inline
  in the panel with Retry and a link to the setting; the typed question is kept.
- **AI working**: a status line ("Reading intro.tex...", "Writing...") and a Stop button;
  the source stays editable while it works.
- **Empty project file**: the template's skeleton, never a truly empty main file.
- **Import**: progress, then a summary ("23 files imported, main file: main.tex") and any
  file that was skipped, by name.
- **Delete project**: a confirm dialog that names the project and says whether files on
  disk are removed.

## What the leaders get right / the common mistakes to avoid
Right:
- The same three-part workspace everywhere, so no one has to learn the layout.
- The PDF keeps its scroll position across compiles; the last good PDF stays up on error.
- Errors are links to the line, ordered from the top, with the advice "fix the first one
  first".
- One shortcut to compile (Ctrl/Cmd+Enter; Ctrl/Cmd+S also compiles in local tools).
- AI help attached to errors ("Suggest fix") is the most useful AI feature; the change is
  shown as red/green before it is applied.
Mistakes:
- Applying AI edits straight into the file without a diff (the most complained-about
  behaviour in AI editors).
- A floating AI box that covers the source or the PDF.
- Jumping the PDF back to page 1 on each compile; flashing a blank pane while compiling.
- Dumping the raw TeX log as the only error view.
- Hiding Download PDF in a menu.
- Toolbars of formatting buttons (bold, italic) as the main UI: LaTeX writers type.
- Marketing pages, onboarding carousels or a "welcome" splash in front of the projects.

## Style: what this kind usually looks like, and where there is room to be different
- **Usual look**: a calm, dense tool UI. Neutral greys, a light and a designed dark theme
  (the editor theme can differ from the app theme), one accent colour for primary buttons,
  focus and the active item, red / amber / blue reserved for compile messages. UI text
  13-14px, editor 13-15px monospace with 1.5 line-height, thin 1px dividers, 6-8px radii,
  almost no shadows except the PDF page and popovers. Icons outline-style, 16-18px.
- **The PDF is the hero**: keep the area around it plain so the typeset page reads as paper.
- **Room to be different**: a warmer "writing desk" palette (paper-white or soft ink-dark)
  instead of IDE grey; a good serif for the projects page title and empty states; a
  calmer AI panel that reads like notes in a margin; template thumbnails as the one rich
  visual. Keep the layout, shortcuts and colours of errors conventional.
- **Motion**: panels slide 150-200ms, the PDF cross-fades to the new version (about 150ms)
  instead of flashing, diff tints fade in; no bouncing, no animated backgrounds. Respect
  reduced motion.
- **Accessibility**: every rail icon and PDF control has a label and tooltip with its
  shortcut; the compile result is announced once in a polite live region ("Compiled",
  "2 errors"); the editor never traps Tab without a way out (Esc then Tab); error colours
  always come with an icon and a word, not colour alone; Korean / Japanese input methods
  work in the editor and the AI box (Enter ignored while composing).
