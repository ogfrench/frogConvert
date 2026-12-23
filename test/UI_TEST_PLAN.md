# UI test plan: frogConvert PR #223 (for Nimbus)

**Head to test:** `7d5ab29` or later. Check the preview has redeployed before starting.
**New:** https://deploy-preview-223--frogconvert.netlify.app
**Old (reference):** https://frogconvert.xyz (live site, built from `master`)
**Rule:** unless a line says otherwise, "expected" means **the new build behaves like the old one**. Run the step on both.

## How to report

For each failed line: ID, new or both builds, browser and version, width, theme, steps, what you saw, screenshot. Grade it **blocker**, **should fix** or **minor**. Mark every line `pass`, `fail` or `not run` with the reason. Do not mark a line you did not do.

## Test files

From `https://raw.githubusercontent.com/ogfrench/frogConvert/claude/react-migration/test/resources/`:
`colors_50x50.png`, `deck-4pages.pdf`, `word.docx`, `deck.pptx`, `sheet.xlsx`, `markdown.md`, `table.csv`, `gaster.mp3`, `doom.mp4`, `styled-page.html`, `wide-table.html`, `hostile.html`.

Make yourself: an empty file named `empty.png`; a text file renamed to `bad.png` and `bad.pdf`; a file with no extension; a `.zzz` file; a password-protected PDF; a 100+ MB video; 120 small PNGs; names with emoji, accents and 200 characters.

## Passes

Run sections 1 to 8 at **1280 px light**. Then repeat the lines marked **[R]** at: 1280 dark, 390 light, 390 dark, 320 light, and 200% zoom. Run section 10 once per browser: Chrome, Firefox, Safari, iOS Safari, Android Chrome.

## 1. Top bar, footer, navigation

- [ ] N01 [R] Logo goes home; skip link appears on first Tab and jumps to content.
- [ ] N02 [R] Mode menu: Converter, PDF Editor, Compress each switch; URL and page title change.
- [ ] N03 Browser Back and Forward after mode switches land on the right mode with its files.
- [ ] N04 [R] Theme toggle switches, survives reload, no flash of the wrong theme on load.
- [ ] N05 Format filter: Core, Core+, All. Each changes which categories and formats show; choice survives reload.
- [ ] N06 Conversion compression menu: every level selectable; hint text under each; choice survives reload.
- [ ] N07 [R] Phone menu (below 800 px): opens, every row works, Escape and outside tap close it.
- [ ] N08 Footer links (view docs, frogQuiz) and "Launch confetti!".
- [ ] N09 Floating frog: quips appear; it never covers a button you need.
- [ ] N10 Unknown URL shows the 404 page and its links work.

## 2. Converter: getting files in

- [ ] C01 [R] Click the drop zone; pick one file.
- [ ] C02 Drag one file, then many, from the desktop onto the zone and elsewhere on the page.
- [ ] C03 Paste an image from the clipboard.
- [ ] C04 Each category pill (Any, Image, Audio, Video, Document, Archive, Data, Font, Code, Other) narrows the picker and format list.
- [ ] C05 [R] One file, several files: label, file name, "+N more".
- [ ] C06 Pick again replaces the list.
- [ ] C07 Mixed types: popup offers which type to keep; "Go back" adds nothing.
- [ ] C08 Unsupported file, one and among good ones: message and summary.
- [ ] C09 `empty.png`, `bad.png`, no extension, `.zzz`, PNG renamed `.jpg`, emoji and 200-character names.
- [ ] C10 120 files, and a very large file: limit or size warning; "Go back" and "Convert anyway".
- [ ] C11 [R] Card buttons: Manage files, Replace all, Clear all (desktop); Manage files (phone).

## 3. File manager dialog (Converter and Compress)

- [ ] F01 [R] Opens with the right count; long names shortened with full name on hover.
- [ ] F02 Remove one, remove all one by one, Clear.
- [ ] F03 Replace one file; wrong type is refused with a message in Converter, allowed in Compress.
- [ ] F04 "Drop more files": click, keyboard Enter and Space, and drag into the dialog.
- [ ] F05 Pagination with 25+ files; removing the last row of a page goes back a page.
- [ ] F06 Replace all; close button; back button; Escape; outside click. Focus returns to "Manage files".
- [ ] F07 After Clear, reopen and reload: cleared files do not come back.

## 4. Converter: format, convert, result

- [ ] V01 [R] Format picker: search, category filtering, arrow keys, Enter, Escape, no-match state.
- [ ] V02 Convert with no format chosen: explanation popup.
- [ ] V03 Same source and target format: hint appears.
- [ ] V04 [R] PNG to WEBP: progress, result, Download, Done. Open the output.
- [ ] V05 Several files: zip or separate downloads; count and names correct.
- [ ] V06 One good plus one corrupt file: partial-success result.
- [ ] V07 All failing: clear error, app usable afterwards.
- [ ] V08 Stop during a large batch or video by button: files stay, convert again works. Then try Escape and report whether it stops (the author's run could not confirm it in either build).
- [ ] V09 Double-click Convert starts one job.
- [ ] V10 One conversion per family: DOCX, PPTX, XLSX to PDF; MD and CSV to another; MP3 to WAV; MP4 to WEBM and GIF; HTML "Save PDF"; `hostile.html` runs no script.
- [ ] V11 First Office conversion: engine download message, then "engines ready" and Dismiss.
- [ ] V12 Switch browser tab during a long job; come back.

## 5. Compress

- [ ] K01 [R] Add by click, drag, paste, each category pill.
- [ ] K02 Adding again appends; Replace all replaces; Clear all empties.
- [ ] K03 Text file or other unsupported type is refused.
- [ ] K04 Compression level dialog: every level; choice survives reload.
- [ ] K05 [R] Compress PNG, JPG, MP3, MP4, PDF, and a mixed batch: progress, results, sizes, Download, Done.
- [ ] K06 A file that cannot get smaller says so and downloads nothing misleading.
- [ ] K07 `empty.png`, `bad.png`, 120 files, same name twice.
- [ ] K08 Stop and Escape mid-batch; double-click Compress.

## 6. PDF editor: Merge and shared file list

- [ ] P01 [R] Add one and two PDFs by click and drag; file cards, thumbnails, page counts.
- [ ] P02 Remove one, "+ Add", Replace all, Clear all.
- [ ] P03 Reorder files by drag (mouse and touch); order shows in the output.
- [ ] P04 [R] Merge PDF with one and two files; open the output and check page order.
- [ ] P05 Split or multi-file selection: "Combined PDF" and "One file per page".
- [ ] P06 `bad.pdf`, empty PDF, PNG renamed `.pdf`, password-protected, one good plus one bad, same file twice.
- [ ] P07 Very large or many-page PDF: page or size limit message.

## 7. PDF editor: Organize

- [ ] O01 [R] All pages show as thumbnails with numbers.
- [ ] O02 Select by click, Ctrl/Cmd-click, Shift-range, Select all, Deselect all, Escape.
- [ ] O03 Drag to reorder one page and a selection.
- [ ] O04 [R] Rotate, delete (button and Delete/Backspace key), insert blank page.
- [ ] O05 Undo (Ctrl/Cmd+Z) and redo (Ctrl+Y or Ctrl+Shift+Z) after each of the above.
- [ ] O06 Page range box: `1-3`, `3-1`, `0,-1,abc,999`, empty.
- [ ] O07 Delete every page: export is blocked or explained; undo recovers.
- [ ] O08 "Select pages to extract" and Export PDF; verify pages, order and rotation in the file.
- [ ] O09 Reset to original pages.
- [ ] O10 Switch to Merge and back: edits kept.
- [ ] O11 [R] Phone: options tray, "More options", toolbar icons, tray closes and returns focus.

## 8. PDF editor: Watermark

- [ ] W01 [R] Preview shows the mark; wide and tall pages are not stretched.
- [ ] W02 Text: default, empty, emoji and non-Latin, 500 characters.
- [ ] W03 Customize: size, colour picker and hex, opacity, rotation, repeat. Typed and slider values agree.
- [ ] W04 Page selection: all, some, range.
- [ ] W05 Export PDF; open it and compare with the preview.

## 9. Dialogs, sessions, offline

- [ ] D01 [R] Every dialog: Tab stays inside, Escape closes or stops, focus returns, background does not scroll.
- [ ] D02 Running job dialogs do not close on an outside click.
- [ ] D03 Toasts appear, can be dismissed, do not block buttons.
- [ ] S01 Add files, reload: they come back (Converter, Compress, PDF).
- [ ] S02 Add files, close the tab, open a new one: "Resume" and "Start fresh" both work.
- [ ] S03 Two tabs at once do not take each other's files.
- [ ] S04 Private window, and storage blocked: the app still works.
- [ ] S05 Old to new: with a saved session on the old build, the new build restores it (needs one origin; skip if you cannot).
- [ ] O20 After one online use, go offline and reload: the same conversion, compression and PDF export work.
- [ ] O21 Offline with an engine never used: an understandable message (known weak, #230).
- [ ] O22 Install as an app (PWA), launch it, share a file into it.

## 10. Browsers and devices (nobody has done these)

- [ ] B01 Firefox: C01, V04, K05, P04, O03, W05, D01, S01.
- [ ] B02 Safari on macOS: the same, plus large files.
- [ ] B03 iOS Safari, real phone: the same, plus download, touch drag, on-screen keyboard over dialogs, rotate the phone with a dialog open.
- [ ] B04 Android Chrome, real phone: the same.
- [ ] B05 VoiceOver or NVDA: add a file, convert, download; organize and export a PDF.
- [ ] B06 Reduced motion on: dialogs open and close, nothing gets stuck.

## 11. Docs and landing pages

- [ ] L01 [R] `/docs/`: every sidebar entry, search if present, in-page links, code blocks, diagrams, theme.
- [ ] L02 [R] `/formats/` and three conversion landing pages: links open the app with the right mode.
- [ ] L03 No console errors or blocked-content warnings on any page (the Netlify preview toolbar is expected).

## 12. Memory (desktop Chrome only)

- [ ] M01 Add 3 large files, "Clear all" (card, then file manager), take a heap snapshot: no `File` entries named after them. Converter and Compress.
- [ ] M02 Ten convert-and-Done cycles: memory returns to about where it started.
- [ ] M03 PDF "Clear all": known to keep the buffers, in both builds.

## Known already: do not report

- Screen readers may read a progress or result title twice; the format picker is announced as a dialog.
- A tap outside an open menu only closes it. Tab does not reach a toast while a dialog is open.
- A failed engine download is retried once; where the browser caches the failure, a reload is needed (old build: no retry at all).
- Mixed-type and unsupported-file popups keep the picked files in memory (both builds). PDF "Clear all" too.
- #230: doubled docs link, card buttons over thumbnails at 320, fallback font in some rows, nested controls in upload zones, docs sidebar contrast, phone menu staying open after a mode pick, damaged file in Compress reported as already compressed, misleading offline message, silent file add for screen readers.
- `PdfWorkspace.ts` is still large (#26).
