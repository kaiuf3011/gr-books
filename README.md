# GR Sheet

A spreadsheet that runs entirely in your browser and installs like an app. No server, no account, no analytics, no network calls after the page loads: files never leave your computer. The calculation engine is [IronCalc](https://github.com/ironcalc/IronCalc) (MIT/Apache-2.0) compiled to WebAssembly, running in a Web Worker.

## Use it on a Mac like Excel

1. Open the site in **Chrome or Edge** (they can install web apps; Safari 17+ can add it to the Dock with Share ▸ Add to Dock, but cannot open files from Finder).
2. Click **Install app** in the toolbar (or the install icon in the address bar). GR Sheet appears in your Applications folder (`~/Applications/Chrome Apps`) and the Dock, and opens in its own window, offline.
3. **Make it the default for spreadsheets:** in Finder select an `.xlsx` file ▸ ⌘I (Get Info) ▸ *Open with* ▸ choose **GR Sheet** ▸ **Change All…**. Do the same for `.csv`. The app declares itself as a handler for `.xlsx`, `.xlsm`, `.csv` and `.tsv` (the manifest's `file_handlers`), which is what makes it appear in that list. A web app cannot set itself as the default; macOS makes that your choice.
4. Double-clicking a spreadsheet now opens it in GR Sheet. Right-click the Dock icon for **New workbook** and **Open a file**.

## Keyboard shortcuts (⌘ on a Mac, Ctrl elsewhere; press ⌘/ in the app for the list)

| | |
|---|---|
| New, Open, Save, Save as | ⌘N, ⌘O, ⌘S, ⇧⌘S |
| Undo, Redo | ⌘Z, ⇧⌘Z or ⌘Y |
| Cut, Copy, Paste | ⌘X, ⌘C, ⌘V |
| Select all, Fill down, Fill right | ⌘A, ⌘D, ⌘R |
| Bold, Italic, Underline, Strikethrough | ⌘B, ⌘I, ⌘U, ⌘5 |
| Align left, centre | ⌘L, ⌘E |
| Number formats | ⌃⇧1 number, ⌃⇧2 time, ⌃⇧3 date, ⌃⇧4 currency, ⌃⇧5 percent, ⌃⇧6 scientific, ⌃⇧~ general |
| Find, Find and replace, Find next | ⌘F, ⌃H or ⇧⌘H, ⌘G |
| Today's date, Time now, AutoSum | ⌘;, ⇧⌘;, ⌥= |
| Insert, delete rows (columns if whole columns are selected) | ⌃⇧=, ⌃- |
| Move, extend, jump to the edge of the data | arrows, ⇧ + arrows, ⌘ + arrows (add ⇧ to select) |
| First cell, last cell, row start | ⌘Home, ⌘End, Home |
| Edit the cell, confirm, cancel | F2, Enter / Tab, Esc |
| Select the row, the column | ⇧Space, ⌃Space |

## What it does

- **Files:** open and save `.xlsx` (with the File System Access API in Chrome/Edge: Save writes back to the same file; elsewhere it downloads a new file), read `.csv`/`.tsv` (separator and encoding are guessed) and save a sheet as `.csv`. Drag a file onto the page to open it.
- **Calculation:** about 500 Excel functions, recalculated as you type, in a worker so the page never freezes. 100,000 rows sort in well under a second.
- **Editing:** type over a cell, F2 to edit, formula bar, name box (type `B2:D9` to select), undo and redo, cut/copy/paste (also to and from other programs, as text; inside the app formulas shift as in Excel and formatting comes along), fill down and right, insert and delete rows and columns, drag a column border (double-click to fit), several sheets (add, rename, duplicate, delete from the tabs).
- **Formatting:** bold, italic, underline, strikethrough, fill and text colour, alignment, number formats (with more/fewer decimals), borders, clear formats. Formatting, borders and column widths from files are drawn.
- **Data:** sort A→Z / Z→A (headings are detected), find and replace (match case, entire cell, whole workbook), a status line with the count, sum, average, minimum and maximum of the selection.
- **Safe:** an unsaved-changes warning on close, and a backup of the open workbook in the browser (restored after a crash or a closed tab).
- **Works offline** after the first visit (a service worker keeps the whole app on the device).



## Sheets, names and colours

- **Names…** (Insert tab): give cells a name such as `Sales` for `Sheet1!$B$2:$B$40`, use it in formulas (`=SUM(Sales)`) or type it in the name box to jump there. Names are kept in the .xlsx file (the engine writes and reads them; checked by a round trip, not in Excel).
- **Sheet tab menu** (right-click a tab): rename, duplicate, delete, **Tab colour…**, **Hide**, and **Show “…”** for hidden sheets. Hidden sheets are kept in the file. The engine does not write tab colours itself, so the app adds `tabColor` to each sheet when saving and sets it when opening (checked by a round trip, not in Excel; theme colours are not read, only plain RGB ones).

## Assistant (✦ Assist, ⇧⌘P)

One box that answers from your cells and finds any command by name. It is **not an AI language model**: nothing is downloaded (the app stays under 5 MB), nothing is sent anywhere, and it follows fixed rules, so it only understands the kinds of request below. It reads the table around the active cell (or your selection), with the headings in the first row, and finds a column by its heading or by “column C”.

- “sum / total / average / min / max / count *Sales*”: shows the exact value and, on Enter, writes the formula under the column.
- “sort by *Date* newest first”, “sort by *Name*”: sorts the table (Undo takes it back).
- “chart”, “pie chart”, “line chart”…: charts the table.
- “summarize” / “describe my data”: rows, columns, and for each column the kind of values, how many are different, the range and average, the most common value, blanks.
- “check my data”: repeated rows, blank cells, errors, numbers stored as text, mixed numbers and text, stray spaces. It only reports; it changes nothing.
- “explain this formula”: the functions in the active cell's formula with what they do, and the cells it reads.
- Anything else you type searches every button of the toolbar tabs.

Checked: unit tests of the rules, and a browser test (sum, sort, checks, command search, no outside requests). Not checked: how it copes with messy real-world tables; it reads at most the first 5,000 rows for summaries and checks.

## Everyday editing

- **Move cells:** point at the border of the selection (the pointer becomes a cross of arrows) and drag. It works like cut and paste (not checked: whether formulas elsewhere that point at the moved cells follow them), is one Undo step, and replaces what is at the destination without asking. Within one sheet only.
- **Format painter** (Home): copies the look of the selection onto the next cells you select. Esc cancels. It uses the same copy as Paste special, so it replaces what you copied before.
- **Zoom** (25%–400%): ⌘+ ⌘− ⌘0, the slider in the status bar, or pinch / Ctrl+wheel. It scales the sheet only; the zoom is not saved in files. Not checked on a real Mac trackpad.

- **Wrap text** (Home ▸ Wrap) breaks long text onto several lines inside the cell, and the rows grow to hold it (also when you type into a wrapped cell). Top, Middle and Bottom set where text sits in a tall cell. Double-click the line under a row number to fit that row to its text.
- **Fill handle:** drag the small square at the bottom right corner of the selection to continue a series (numbers, weekdays, months, dates, formulas) down, up, right or left. A dashed outline shows where it will go; Undo takes it back in one step.
- **Paste special** (Home ▸ Paste special, ⌃⌘V, or right-click): values only, formulas only, formats only, values and number formats, or transposed. It works on what you copied inside this workbook.
- **Formula suggestions:** while you type a formula (in the cell or the formula bar), function names are suggested (↑ ↓ to choose, Tab or Enter to take one, Esc to close the list), and a line under the cell shows the function's arguments with the one you are typing in green. About 190 common functions have a description; the engine knows more, and any function works when typed in full.

## Charts, tables and pivot tables

- **Charts** (Insert ▸ Chart): column, bar, line, area, pie, doughnut and scatter, made from the selected cells (the first row is read as series names and the first column of text as labels). The chart is drawn on the grid and follows the cells. Drag it to move it, drag its corner to resize it, double-click it (or right-click ▸ Edit chart) for the title, axis titles, legend, stacking and number labels, press Delete to remove it. Saved in `.xlsx` as a native chart. Not editable on screen: the cell ranges of each series and their colours (the engine keeps them from a file).
- **Tables** (Insert ▸ Table): the first row becomes the headings. Banded rows and a blue heading are drawn on screen; right-click a cell of the table for its name, style and options, or to turn it back into plain cells. Filter buttons of a table are saved in the file but not drawn or used on screen.
- **Pivot tables** (Insert ▸ Pivot table): choose the row field(s), an optional column field, the value field and how to summarise it (sum, count, average, min, max), with totals. The result is written to a new sheet as ordinary cells. A pivot table does not update by itself: use Data ▸ Refresh pivot tables on its sheet. You cannot yet change its layout after making it, filter it or drag fields; make a new one instead.

## Conditional formatting and data validation

- **Conditional formatting** (Home ▸ Conditional formatting): *Highlight cells…* (greater/less/between/equal, text contains/begins/ends, duplicates, unique, top/bottom N, above/below average, blanks, errors, or a formula) with six ready-made looks; data bars, colour scales and icon sets (3 arrows, traffic lights, symbols, 5 arrows, stars). Everything is drawn on the grid. *Manage rules…* lists the rules of the sheet with their order and deletes them; *Clear all rules* empties the sheet. Not on screen yet: editing a rule in place (delete it and add it again), your own colours and icons, and rules by date period. Rules from `.xlsx` files that the screen cannot make itself are still drawn and kept.
- **Data validation** (Data ▸ Data validation…): whole number, decimal, list (typed items or a range), date, time, text length or custom formula, with between/not between/equal/greater/less, an optional message when the cell is selected, and a stop, warning or information message for bad entries. Lists show an arrow in the cell (or ⌥↓) to pick from. It checks what is typed, not what is pasted or filled (as in Excel). Not on screen: circling invalid cells.

## Frozen panes, merged cells, row heights, hidden rows and columns

- **Freeze panes** (View ▸ Freeze panes): top row, first column, or everything above and left of the selected cell. Frozen rows and columns stay in view while the rest scrolls; they are saved in `.xlsx`. Charts anchored in a frozen part are drawn there.
- **Merge** (Home ▸ Merge): merge & centre, merge cells, merge across (one merge per row) and unmerge. Only the top left value is kept (you are asked first if values would be lost; Undo brings them back). A merged range is one cell for clicking, arrow keys and the name box.
- **Row height:** drag the bottom edge of a row number (several selected rows change together; double-click to go back to the default), or View ▸ Row height…. Column width the same way (View ▸ Column width…).
- **Hide and show** rows and columns: View buttons, the right-click menu on row numbers or column letters, or ⌃9 / ⌃0 and ⇧⌃9 / ⇧⌃0. Arrow keys skip hidden rows and columns. Changing more than 50,000 rows at once is refused.
- Not done: rows do not grow by themselves to fit wrapped text, merged cells do not wrap their text, and a merged range or chart that crosses the line of a frozen pane is drawn in two parts. Filters (which hide rows) are not built.

## Filters

Data ▸ Filter (⇧⌘L) puts a button on each heading cell of your data (the selection, or the block around the active cell; the first row is the heading row). A button opens: sort A→Z / Z→A, a text or number condition (equals, greater than, between, contains, begins with, is empty and more), and a searchable list of the values with their counts to tick or untick. Conditions on several columns all have to match. Rows that do not match are hidden, and the status line says “4 of 6 rows shown”. Data ▸ Clear filter shows all rows; Reapply filter checks the rows again after you change the data (a filter does not update by itself, as in Excel).

What is saved: the hidden rows, **and** the filter itself: its range, the values ticked and the conditions are written as Excel's own `autoFilter` (one per sheet, as Excel allows) and read back when a file is opened, so the buttons are there again. A column that has both ticked values and a condition keeps only the condition in the file (Excel has room for one). A filter on a range that is an Excel table is not written (a table has its own filter). Rules of other kinds in a file (top 10, by colour, by date, or two conditions joined with OR) are not applied here, but they are kept exactly as they were and written back when you save, and the rows stay hidden or shown as saved; the status line says so when you reapply (which would show those rows). Checked by a round trip and a browser test, not in Excel. Undo shows the rows again but the filter list keeps its conditions: use Clear filter. Sorting from the button sorts the whole data block with its heading and then filters again.

## Printing

File bar ▸ Print… (⌘P) shows the pages before anything is sent to a printer: this sheet, the selection, or the whole workbook; paper (A4, Letter, Legal, A3); upright or sideways; margins; fit all columns on a page, fit the sheet on one page, or a percentage; grid lines; row numbers and column letters; the first row repeated on every page; a footer with the file and sheet name, page number and date; centring. Pages go down first, then across (as Excel does). The Print… button then opens your browser's print window, where you choose a printer or **Save as PDF**. The cell formatting, colours, borders, merged cells, hidden rows and columns, row heights, tables and conditional formatting (colour scales, data bars, icons) are printed as you see them; the last settings are remembered.

Checked: the page breaks the preview shows are the same as the pages of the PDF that Chrome makes (6 pages for the test data), and I looked at a page of that PDF. Not checked: a real printer, Safari and Firefox. Charts and pictures are printed where they lie on the sheet (a chart is drawn the same way as on screen, in print colours; the printed area grows to hold ones that reach past the data, unless you print only a selection, where only the part inside the selection is printed). A chart or picture that crosses a page break is cut at it and continues on the next page. View tab: **Set print area**, **Insert page break** (above the active row and left of the active column; shown as dashed lines), and a **Gridlines** switch for the screen (per sheet, and saved in the .xlsx file). In the print dialog you can write your own header and footer text with &[Page], &[Pages], &[Date], &[File] and &[Sheet]. Print areas, page breaks, paper, direction, grid lines and header and footer text are **written into the .xlsx file** (as Excel's own print area, page breaks, page setup and header/footer) and read back when a file is opened. Paper, direction, grid lines and header/footer text are **kept per sheet**, as in Excel: the print dialog edits those of the sheet that is open (the others stay as they were), and printing the whole workbook uses each sheet's own paper and direction (checked in a real Chrome PDF: a landscape A4 page and a portrait Legal page in one print). Printing sheets of different sizes in one go uses CSS named pages, which Chrome supports; Safari and Firefox may print them all at the first size (not checked). The same goes for margins (normal, narrow, wide), size (fit the width, fit on one page, a percentage), row and column headings, centring, and “repeat the first row” (written as Excel's print titles, row 1 only): they are saved with the sheet and read back. A file's margins are taken over only when they are close to narrow or wide (Excel's usual ones are the default); print titles other than the first row are not shown. Not kept: custom margin sizes, header/footer margins, first-page and even-page headers, “fit to N pages wide” other than 1. Only text of the header and footer is kept (fonts, sizes, pictures and different first/even pages are dropped). Inside the app they are tied to the sheet's name, and rows or columns inserted later do not move the breaks. Checked: the file's XML is as the spec orders it and the engine opens it again; **not checked in real Excel**. A merged range that a page break cuts is printed cell by cell.

## Links, notes and pictures

- **Links** (Insert ▸ Link…, ⌘K, or right-click ▸ Link…): to a web address, an e-mail address (`mailto:`), a phone number (`tel:`) or a place in the workbook (`Sheet2!B3`). Linked cells show blue and underlined. ⌘-click a cell to follow it (Ctrl-click on Windows and Linux; on a Mac Ctrl-click is a right-click). Typing a plain address such as `https://example.com` or `www.example.com` into a cell makes it a link, as in Excel. **Only `http`, `https`, `mailto`, `tel` and `ftp` links are allowed**; a link that would run code (`javascript:`, `data:`…) is refused when you make it and again when you follow one from a file. Links are saved in `.xlsx` as real hyperlinks and are read from files. They move with their cells when rows and columns are inserted or deleted. On screen the blue colour is drawn by the editor; the cell's own format in the file is not changed, so Excel may show a linked cell as plain text with a working link.
- **Notes** (Insert ▸ Note, ⇧F2, or right-click): a red corner marks a cell with a note, and the note shows when the pointer rests on the cell. Notes are plain text (no bold, colours or size). Saved in `.xlsx` as comments with the drawing part Excel needs to show them (not checked in Excel). Notes from newer “threaded comments” in Excel files are read as the plain notes Excel keeps beside them.
- **Pictures** (Insert ▸ Picture…, or drop an image on the page): PNG, JPEG and GIF are kept as they are; other images the browser can read (WebP, BMP, AVIF, SVG) are converted to PNG when you add them (up to 15 MB). A picture can be moved, resized by its corner (it keeps its shape), given a description for screen readers (double-click it), deleted and brought back with Undo, and it moves with its cells. Saved in `.xlsx` as pictures in the sheet's drawing. **Pictures inside a file you open: PNG, JPEG and GIF are kept; WebP and BMP are turned into PNG when the file is opened (the status line says so). EMF and WMF pictures (what Excel makes from pasted drawings) cannot be shown by a browser and are dropped when you save. SVG pictures in files from recent Excel come with a PNG copy, which is the one that is read (not tried with a real file), so the vector original is lost on saving. and effects set in Excel are not kept. Cropping and rotation set in Excel are kept (the engine stores them and writes them back) and drawn on screen and in print; they can be changed with **Rotate ↻** (a quarter turn each time) and **Crop…** (percent off each side) in the Insert tab or the picture's right-click menu, **Flip ↔** and **Flip ↕** mirror it; each one is an Undo step. A turned picture is selected where it is drawn (a click on the empty corner of its old frame does not select it), its selection frame turns with it, and dragging its corner resizes along its own sides.** 

An older unsaved-work backup from before notes, links and pictures were added cannot be read by this version; the program says so and removes it.

## Not built yet

(Everything on the original list is built.) Opening an `.xls` or `.xlsb` file is refused (save it as `.xlsx` first).

## Checked, and not checked

Checked by automated tests (`npm run check`): CSV reading and writing; cell names; the engine (formulas, errors, lookups, `.xlsx` write and read back with values, formulas and formatting, tables, undo, 100,000-row sort); and, in a real Chromium, typing, formulas, formatting, undo and redo, copy and paste with shifted formulas, fill down, the shortcuts, save, reopen, sort, find, the manifest with its file handlers and shortcuts, icons, the offline copy, and that no request ever leaves the page's own address.

**Not checked:** no file written here has been opened in real Microsoft Excel; installing the app, the Finder "Open with" step and double-clicking files were not tried on a real Mac (headless browsers cannot install apps); Safari and Firefox were not tried; the system clipboard paste is checked only with the browser's paste event and the app's own copy.

## Develop

```
npm install          # once
npm run dev          # http://localhost:5173
npm run check        # type check, build, unit tests and browser tests
npx playwright install chromium   # once, for the browser tests (outside this folder)
```

Deploy: build with `npm run build` and serve the `dist` folder from any static host (for Vercel: root directory this folder, build command `npm run build`, output `dist`). Nothing runs on a server.

`src/engine-wasm/` is IronCalc 0.8.3 built to WebAssembly with extra functions for `.xlsx` reading and writing, undo, charts, tables and pivot tables. The Rust source of those changes lives in `../wasm-build/ironcalc` (not part of this folder).


See [INSTALL.md](INSTALL.md) for hosting the app, installing it on a Mac, setting it as the default for .xlsx, updates, and what has been checked.
