import "./style.css";
import type { ChartDef, ChartKind } from "./chartdraw";
import { ask, askText, form, info, showMenu } from "./dialog";
import { Engine, type Look, type SheetInfo, type TableInfo } from "./engine";
import { type FloatRef, Grid } from "./grid";
import { type Anchor, type Link, type PictureInfo, cleanAddress, cleanLocation, looksLikeLink, splitLocation } from "./extras";
import { ROW_SCALE } from "./layoutops";
import { textHeight, wrapLines } from "./wrap";
import { FUNCTION_DOCS, type FunctionDoc } from "./functions";
import { attachSuggest } from "./suggestui";
import { createFilterUi } from "./filterui";
import { adoptPrint, openPrint, printInfoFor } from "./printing";
import { createRulesUi } from "./rulesui";
import { AGGREGATES, type Aggregate } from "./pivot";
import { setupPwa } from "./pwa";
import { type Cell, type Range, MAX_COLS, MAX_ROWS, cellName, clamp, parseCell, parseRange, rangeName } from "./refs";
import { resolveName, showNames } from "./namesui";
import { openPalette } from "./palette";
import type { ReadPrint } from "./printxlsx";
import { addPageBreak, changeSetup, clearPageBreaks, onSetupChange, removePageBreak, resetSetups, setupOf } from "./printsetup";
import { FORMAT_KEYS, isMac, mod, shortcutList } from "./shortcuts";
import { clearBackup, loadBackup, saveBackup } from "./storage";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type Handle = FileSystemFileHandle;
interface Doc {
  name: string;
  /** The .xlsx file that Save writes back to (when the browser allows it). */
  handle: Handle | null;
  dirty: boolean;
}

const engine = new Engine();
let grid: Grid;
let sheets: SheetInfo[] = [{ name: "Sheet1", hidden: false }];
let active = 0;
let doc: Doc = { name: "Book1", handle: null, dirty: false };
let busy = false;
let clipText: string | null = null;
let clipCut: Range | null = null;
let pasteSeen = false;

const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function say(text: string, warn = false): void {
  const s = $("status");
  s.textContent = text;
  s.classList.toggle("warn", warn);
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ----- the document -----

function refreshTitle(): void {
  const d = $("docname");
  d.textContent = doc.handle || doc.name.endsWith(".xlsx") ? doc.name : doc.name;
  d.classList.toggle("dirty", doc.dirty);
  document.title = `${doc.dirty ? "• " : ""}${doc.name} – GR Sheet`;
}

let backupTimer: number | undefined;
function setDirty(dirty: boolean): void {
  doc.dirty = dirty;
  refreshTitle();
  window.clearTimeout(backupTimer);
  if (dirty) backupTimer = window.setTimeout(() => void backup(), 1500);
  else clearBackup().catch(() => {});
  void history();
}

async function backup(): Promise<void> {
  try {
    await saveBackup({ name: doc.name, savedAt: Date.now(), bytes: await engine.snapshot() });
  } catch (e) {
    say(`The browser backup failed (${message(e)}). Save the file to be safe.`, true);
  }
}

async function history(): Promise<void> {
  try {
    const h = await engine.history();
    $<HTMLButtonElement>("e-undo").disabled = !h.undo || busy;
    $<HTMLButtonElement>("e-redo").disabled = !h.redo || busy;
  } catch {
    /* no workbook yet */
  }
}

function renderTabs(): void {
  const nav = $("tabs");
  nav.replaceChildren();
  sheets.forEach((s, i) => {
    if (s.hidden) return;
    const b = document.createElement("button");
    b.textContent = s.name;
    if (s.color) b.style.boxShadow = `inset 0 -3px 0 ${s.color}`;
    b.setAttribute("aria-current", String(i === active));
    b.addEventListener("click", () => void showSheet(i));
    b.addEventListener("dblclick", () => void renameSheet(i));
    b.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      showMenu(e.clientX, e.clientY, [
        { label: "Rename…", run: () => void renameSheet(i) },
        { label: "Duplicate", run: () => void sheetOp(() => engine.duplicateSheet(i)) },
        { label: "Tab colour…", run: () => void pickTabColor(i) },
        { label: "No tab colour", run: () => void setTabColor(i, ""), disabled: !s.color },
        { label: "Hide", run: () => void sheetOp(async () => (await engine.hideSheet(i), engine.sheets())), disabled: sheets.filter((x) => !x.hidden).length < 2 },
        ...sheets.flatMap((h, k) => (h.hidden ? [{ label: `Show “${h.name}”`, run: () => void sheetOp(async () => (await engine.unhideSheet(k), engine.sheets())) }] : [])),
        { label: "Delete", run: () => void deleteSheet(i), disabled: sheets.filter((x) => !x.hidden).length < 2 },
      ]);
    });
    nav.append(b);
  });
  const add = document.createElement("button");
  add.textContent = "+";
  add.title = "Add a sheet";
  add.setAttribute("aria-label", "Add a sheet");
  add.addEventListener("click", () => void sheetOp(async () => {
    const s = await engine.addSheet();
    active = s.length - 1;
    return s;
  }));
  nav.append(add);
}

function pickTabColor(i: number): void {
  const input = document.createElement("input");
  input.type = "color";
  input.value = sheets[i]?.color ?? "#2e75b6";
  input.style.cssText = "position:fixed;left:-100px;top:0;opacity:0";
  input.addEventListener("change", () => void setTabColor(i, input.value).then(() => input.remove()));
  input.addEventListener("cancel", () => input.remove());
  document.body.append(input);
  input.click();
}

async function setTabColor(i: number, color: string): Promise<void> {
  await sheetOp(async () => (await engine.tabColor(i, color), engine.sheets()));
}

async function sheetOp(f: () => Promise<SheetInfo[]>): Promise<void> {
  try {
    if (grid.isEditing) grid.commit();
    sheets = await f();
    if (active >= sheets.length) active = sheets.length - 1;
    // hiding the sheet that is shown moves to the nearest sheet that shows
    if (sheets[active]?.hidden) active = Math.max(0, [...sheets.keys()].filter((k) => !sheets[k].hidden).sort((x, y) => Math.abs(x - active) - Math.abs(y - active))[0] ?? 0);
    renderTabs();
    await showSheet(active);
    setDirty(true);
  } catch (e) {
    say(message(e), true);
  }
}

async function renameSheet(i: number): Promise<void> {
  const name = await askText("Rename sheet", [], sheets[i].name, "Rename");
  if (name && name !== sheets[i].name) await sheetOp(() => engine.renameSheet(i, name.trim()));
}

async function deleteSheet(i: number): Promise<void> {
  const r = await ask(`Delete “${sheets[i].name}”?`, ["The sheet and everything on it will be removed. Undo brings it back."], [
    { label: "Cancel", value: "no" },
    { label: "Delete sheet", value: "yes", primary: true },
  ]);
  if (r === "yes") await sheetOp(() => engine.deleteSheet(i));
}

async function showSheet(i: number): Promise<void> {
  if (grid.isEditing) grid.commit();
  active = i;
  renderTabs();
  await grid.setSheet(i);
  void applyGridlines();
  void refreshObjects();
}

/** Each sheet remembers whether its grid lines show (and the file keeps it). */
async function applyGridlines(): Promise<void> {
  const sheet = active;
  const on = await engine.gridlines(sheet).catch(() => true);
  if (sheet !== active) return;
  grid.setGridlines(on);
  $("v-grid").setAttribute("aria-pressed", String(on));
}

/** A new workbook has been loaded into the engine: show it. */
async function show(opened: { sheets: SheetInfo[]; note: string; print?: ReadPrint }, d: Doc): Promise<void> {
  sheets = opened.sheets;
  resetSetups();
  filters.reset();
  doc = d;
  active = Math.max(0, sheets.findIndex((s) => !s.hidden));
  renderTabs();
  await grid.setSheet(active);
  void applyGridlines();
  void refreshObjects();
  setDirty(d.dirty);
  if (!d.dirty) refreshTitle();
  if (opened.print) adoptPrint(opened.print);
  if (opened.print?.filters) filters.load(opened.print.filters);
  if (opened.note) say(`Opened ${d.name}. ${opened.note}`);
  else say(`Opened ${d.name}.`);
  grid.focus();
}

// ----- files -----

function setBusy(on: boolean): void {
  busy = on;
  grid.locked = on;
  for (const id of ["b-new", "b-open", "b-save", "b-saveas", "b-csv"]) $<HTMLButtonElement>(id).disabled = on;
  void history();
}

async function discardOk(what: string): Promise<boolean> {
  if (!doc.dirty) return true;
  const r = await ask("Unsaved changes", [`“${doc.name}” has changes that are not saved. ${what} will replace it.`], [
    { label: "Keep working", value: "no" },
    { label: "Discard changes", value: "yes", primary: true },
  ]);
  return r === "yes";
}

async function newBook(): Promise<void> {
  if (busy || !(await discardOk("A new workbook"))) return;
  setBusy(true);
  try {
    await show(await engine.newBook(), { name: "Book1", handle: null, dirty: false });
    say("New workbook.");
  } catch (e) {
    say(message(e), true);
  } finally {
    setBusy(false);
  }
}

async function openBytes(name: string, bytes: Uint8Array, handle: Handle | null): Promise<void> {
  if (!(await discardOk("The file you are opening"))) return;
  setBusy(true);
  say(`Opening ${name}…`);
  try {
    const opened = await engine.open(name, bytes);
    const isXlsx = /\.(xlsx|xlsm)$/i.test(name);
    await show(opened, { name: name.replace(/\.(xlsm)$/i, ".xlsx"), handle: isXlsx ? handle : null, dirty: !isXlsx });
    if (!isXlsx) say(`Opened ${name}. ${opened.note} Save writes an .xlsx file.`);
  } catch (e) {
    say(`Could not open ${name}: ${message(e)}`, true);
    showNotice("The file could not be opened", message(e));
  } finally {
    setBusy(false);
  }
}

async function openFile(file: File, handle: Handle | null = null): Promise<void> {
  if (file.size > 400 * 1024 * 1024) {
    say("That file is larger than 400 MB, which this app does not open.", true);
    return;
  }
  await openBytes(file.name, new Uint8Array(await file.arrayBuffer()), handle);
}

async function pickAndOpen(): Promise<void> {
  if (busy) return;
  if ("showOpenFilePicker" in window) {
    try {
      const [h] = await window.showOpenFilePicker({
        types: [
          { description: "Spreadsheets", accept: { [MIME_XLSX]: [".xlsx", ".xlsm"], "text/csv": [".csv"], "text/tab-separated-values": [".tsv"], "text/plain": [".txt"] } },
        ],
      });
      await openFile(await h.getFile(), h);
    } catch (e) {
      if ((e as DOMException).name !== "AbortError") say(message(e), true);
    }
    return;
  }
  $<HTMLInputElement>("file-input").click();
}

function download(bytes: Uint8Array | string, filename: string, type: string): void {
  const blob = new Blob([bytes as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function save(forceNew: boolean): Promise<void> {
  if (busy) return;
  if (grid.isEditing) grid.commit();
  setBusy(true);
  try {
    const bytes = await engine.xlsx({ ...printInfoFor(sheets.map((s) => s.name)), filters: filters.snapshot() });
    const filename = `${doc.name.replace(/\.(xlsx|csv|tsv|txt)$/i, "")}.xlsx`;
    let handle: Handle | null = doc.handle;
    if (handle && !forceNew) {
      const w = await handle.createWritable();
      await w.write(bytes as BlobPart);
      await w.close();
      say(`Saved ${handle.name}.`);
    } else if ("showSaveFilePicker" in window) {
      try {
        handle = await window.showSaveFilePicker({ suggestedName: filename, types: [{ description: "Excel workbook", accept: { [MIME_XLSX]: [".xlsx"] } }] });
        const w = await handle.createWritable();
        await w.write(bytes as BlobPart);
        await w.close();
        doc.handle = handle;
        doc.name = handle.name;
        say(`Saved ${handle.name}.`);
      } catch (e) {
        if ((e as DOMException).name === "AbortError") {
          say("Not saved.");
          return;
        }
        throw e;
      }
    } else {
      download(bytes, filename, MIME_XLSX);
      doc.name = filename;
      say(`Saved ${filename} to your Downloads folder (this browser cannot save over the original).`);
    }
    setDirty(false);
  } catch (e) {
    say(`Not saved: ${message(e)}`, true);
    showNotice("The file was not saved", `${message(e)} Your changes are still open here and are backed up in this browser.`);
  } finally {
    setBusy(false);
  }
}

async function saveCsv(): Promise<void> {
  if (busy) return;
  if (grid.isEditing) grid.commit();
  try {
    const text = await engine.csv(active);
    download(text, `${sheets[active].name}.csv`, "text/csv");
    say(`Saved ${sheets[active].name}.csv (one sheet, values as shown; formulas and formatting are not kept in a CSV).`);
  } catch (e) {
    say(`Not saved: ${message(e)}`, true);
  }
}

function showNotice(title: string, text: string): void {
  const n = $("notice");
  const h = document.createElement("h2");
  h.textContent = title;
  const p = document.createElement("p");
  p.textContent = text;
  const b = document.createElement("button");
  b.textContent = "Dismiss";
  b.addEventListener("click", () => {
    n.hidden = true;
  });
  n.replaceChildren(h, p, b);
  n.hidden = false;
}

/** A new version of the app is ready: say so, and reload only when the person agrees. */
function showUpdate(apply: () => void): void {
  const n = $("notice");
  const h = document.createElement("h2");
  h.textContent = "A new version of GR Sheet is ready";
  const p = document.createElement("p");
  p.textContent = "It is already on this computer. Reloading takes a moment; if the workbook has unsaved changes you are asked first, and unsaved work is offered back afterwards.";
  const go = document.createElement("button");
  go.textContent = "Reload now";
  go.className = "primary";
  go.addEventListener("click", apply);
  const later = document.createElement("button");
  later.textContent = "Later";
  later.addEventListener("click", () => {
    n.hidden = true;
  });
  n.replaceChildren(h, p, go, later);
  n.hidden = false;
}

// ----- editing commands -----

const sel = (): Range => grid.range;
const wholeColumns = (r: Range) => r.r0 === 0 && r.r1 >= MAX_ROWS - 1;
const wholeRows = (r: Range) => r.c0 === 0 && r.c1 >= MAX_COLS - 1;

async function changed(): Promise<void> {
  setDirty(true);
  grid.invalidate();
  void refreshBar();
  void refreshSummary();
  await refreshObjects();
}

async function run(f: () => Promise<unknown>, doneMessage?: string): Promise<void> {
  if (busy) return;
  if (grid.isEditing) grid.commit();
  try {
    await f();
    await changed();
    if (doneMessage) say(doneMessage);
  } catch (e) {
    say(message(e), true);
  }
}

let barSeq = 0;
async function refreshBar(): Promise<void> {
  const seq = ++barSeq;
  const { row, col } = grid.anchor;
  try {
    const [text, look] = await Promise.all([engine.content(active, row, col), engine.look(active, row, col)]);
    if (seq !== barSeq) return;
    if (!grid.isEditing) $<HTMLInputElement>("formula").value = text;
    reflect(look);
  } catch {
    /* ignore */
  }
}

function reflect(look: Look): void {
  const pressed = (id: string, on: boolean) => $(id).setAttribute("aria-pressed", String(on));
  pressed("f-bold", look.b);
  pressed("f-italic", look.i);
  pressed("f-underline", look.u);
  pressed("f-strike", look.strike);
  pressed("f-left", look.h === "left");
  pressed("f-center", look.h === "center");
  pressed("f-right", look.h === "right");
  pressed("f-wrap", look.wrap);
  pressed("f-vtop", look.v === "top");
  pressed("f-vmid", look.v === "center");
  pressed("f-vbot", look.v === "bottom");
  const select = $<HTMLSelectElement>("f-numfmt");
  const known = FORMATS.find((f) => f[1].toLowerCase() === look.fmt.toLowerCase());
  select.value = known ? known[1] : "custom";
  if (!known) {
    const o = select.querySelector<HTMLOptionElement>('option[value="custom"]')!;
    o.textContent = look.fmt;
  }
  $("f-fill-icon").style.color = look.fill || "";
  $("f-color-icon").style.color = look.color || "";
}

let sumSeq = 0;
async function refreshSummary(): Promise<void> {
  const seq = ++sumSeq;
  const r = sel();
  const el = $("summary");
  if (r.r0 === r.r1 && r.c0 === r.c1) {
    el.textContent = "";
    return;
  }
  try {
    const s = await engine.stats(active, r);
    if (seq !== sumSeq) return;
    const f = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 6 });
    el.textContent = s.nums ? `Count ${f(s.count)}   Sum ${f(s.sum)}   Average ${f(s.sum / s.nums)}   Min ${f(s.min)}   Max ${f(s.max)}` : s.count ? `Count ${f(s.count)}` : "";
  } catch {
    el.textContent = "";
  }
}

const style = (path: string, value: string) => run(() => engine.style(active, sel(), path, value));

async function toggle(path: "font.b" | "font.i" | "font.u" | "font.strike", id: string): Promise<void> {
  const on = $(id).getAttribute("aria-pressed") !== "true";
  await style(path, String(on));
}

/** Makes rows as tall as their text needs (only taller, with `onlyGrow`). Wrapped text is broken into lines first. */
async function fitRows(r0: number, r1: number, onlyGrow = false): Promise<void> {
  const ext = await engine.extent(active);
  const cols = Math.min(ext.cols, 200);
  const last = Math.min(r1, r0 + 499, Math.max(0, ext.rows - 1));
  if (cols === 0 || last < r0) return;
  const b = await engine.window(active, r0, 0, last, cols - 1);
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return;
  const need: number[] = [];
  for (let r = r0; r <= last; r++) {
    let h = 22;
    for (let c = 0; c < cols; c++) {
      const i = (r - r0) * cols + c;
      const t = b.texts[i];
      if (!t) continue;
      const look = b.looks[b.styles[i]];
      const size = Math.max(6, look?.sz ?? 12);
      ctx.font = `${look?.i ? "italic " : ""}${look?.b ? "bold " : ""}${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      const lines = look?.wrap && b.kinds[i] === 2 ? wrapLines(t, Math.max(10, grid.columnWidth(c) - 10), (x) => ctx.measureText(x).width).length : 1;
      h = Math.max(h, lines > 1 || size > 12 ? textHeight(lines, size) : 22);
    }
    need.push(h);
  }
  // rows that change, grouped in runs of the same height
  let start = 0;
  while (start < need.length) {
    let end = start;
    while (end + 1 < need.length && need[end + 1] === need[start]) end++;
    const current = grid.rowHeight(r0 + start);
    const wanted = need[start];
    if (wanted !== current && !(onlyGrow && wanted < current)) await engine.setRowsHeight(active, r0 + start, r0 + end, wanted / ROW_SCALE);
    start = end + 1;
  }
}

async function copy(cut: boolean): Promise<void> {
  if (grid.isEditing) return;
  try {
    const text = await engine.copy(active, sel());
    clipText = text;
    clipCut = cut ? sel() : null;
    grid.setMarker(sel());
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* the browser refused: pasting inside the app still works */
    }
    say(cut ? "Cut: choose where to paste." : "Copied.");
  } catch (e) {
    say(message(e), true);
  }
}

async function paste(): Promise<void> {
  if (grid.isEditing || busy) return;
  let text = clipText ?? "";
  try {
    const t = await navigator.clipboard.readText();
    if (t) text = t;
  } catch {
    /* use the app's own copy */
  }
  if (!text) {
    say("There is nothing to paste.", true);
    return;
  }
  await pasteText(text);
}

async function pasteSpecial(kind: string, transpose = false, what = "Pasted"): Promise<void> {
  if (grid.isEditing || busy) return;
  const at = sel();
  await run(async () => {
    const r = await engine.pasteSpecial(active, at, kind, transpose);
    grid.selectRange({ row: r.r0, col: r.c0 }, { row: r.r1, col: r.c1 });
  }, `${what}. Undo takes it back.`);
}

// ----- format painter -----

let painting = false;

function stopPainter(): void {
  painting = false;
  $("e-painter").setAttribute("aria-pressed", "false");
  grid.setMarker(null);
}

async function startPainter(): Promise<void> {
  if (painting) return stopPainter();
  if (grid.isEditing || busy) return;
  try {
    await engine.copy(active, sel());
  } catch (e) {
    say(message(e), true);
    return;
  }
  painting = true;
  $("e-painter").setAttribute("aria-pressed", "true");
  grid.setMarker(sel());
  say("Format painter: drag over the cells that should get this look. Esc cancels.");
  $("grid").addEventListener(
    "pointerup",
    () => {
      setTimeout(() => {
        if (!painting) return;
        const at = sel();
        stopPainter();
        void run(async () => {
          await engine.pasteSpecial(active, at, "formats", false);
        }, "Applied the format. Undo takes it back.");
      }, 0);
    },
    { once: true },
  );
}

function pasteSpecialMenu(x: number, y: number): void {
  showMenu(x, y, [
    { label: "Values only", run: () => void pasteSpecial("values", false, "Pasted the values") },
    { label: "Formulas only", run: () => void pasteSpecial("formulas", false, "Pasted the formulas") },
    { label: "Formats only", run: () => void pasteSpecial("formats", false, "Pasted the formats") },
    { label: "Values and number formats", run: () => void pasteSpecial("valuesformats", false, "Pasted the values and number formats") },
    { separator: true },
    { label: "Transpose (rows become columns)", run: () => void pasteSpecial("all", true, "Pasted turned on its side") },
  ], "Paste special");
}

async function pasteText(text: string): Promise<void> {
  const at = sel();
  const cut = !!clipCut && text === clipText;
  await run(async () => {
    const r = await engine.paste(active, at.r0, at.c0, text, cut);
    if (cut) clipCut = null;
    grid.setMarker(null);
    if (r) grid.selectRange({ row: r.r0, col: r.c0 }, { row: r.r1, col: r.c1 });
  });
}

async function clearCells(): Promise<void> {
  await run(() => engine.clear(active, sel()));
}

function showAssist(): void {
  if (grid.isEditing) grid.commit();
  openPalette({
    engine,
    active: () => active,
    anchor: () => grid.anchor,
    selection: () => sel(),
    run: (f, m) => run(f, m),
    select: (r) => grid.selectRange({ row: r.r0, col: r.c0 }, { row: r.r1, col: r.c1 }),
    say: (m, error) => say(m, error),
  });
}

function showPrint(): void {
  if (grid.isEditing) grid.commit();
  openPrint({ engine, sheets: () => sheets, active: () => active, selection: () => sel(), docName: () => doc.name, say: (m, error) => say(m, error) });
}

async function undoRedo(kind: "undo" | "redo"): Promise<void> {
  if (busy || grid.isEditing) return;
  try {
    const h = await (kind === "undo" ? engine.undo() : engine.redo());
    sheets = await engine.sheets();
    if (active >= sheets.length) active = sheets.length - 1;
    renderTabs();
    grid.invalidate();
    setDirty(true);
    void refreshBar();
    void refreshObjects();
    $<HTMLButtonElement>("e-undo").disabled = !h.undo;
    $<HTMLButtonElement>("e-redo").disabled = !h.redo;
    say(kind === "undo" ? "Undone." : "Redone.");
  } catch (e) {
    say(message(e), true);
  }
}

async function insertRemove(kind: "insert" | "remove", axis?: "row" | "col"): Promise<void> {
  const r = sel();
  const a = axis ?? (wholeColumns(r) ? "col" : "row");
  const at = a === "row" ? r.r0 : r.c0;
  const count = a === "row" ? r.r1 - r.r0 + 1 : r.c1 - r.c0 + 1;
  await run(() => (kind === "insert" ? engine.insert(active, a, at, count) : engine.remove(active, a, at, count)), `${kind === "insert" ? "Inserted" : "Deleted"} ${count.toLocaleString()} ${a === "row" ? "row" : "column"}${count === 1 ? "" : "s"}.`);
}

async function fill(direction: "down" | "right"): Promise<void> {
  const r = sel();
  if (direction === "down" ? r.r1 === r.r0 : r.c1 === r.c0) {
    say(direction === "down" ? "Select two or more rows to fill down." : "Select two or more columns to fill right.", true);
    return;
  }
  await run(() => engine.fill(active, r, direction));
}

async function autoSum(): Promise<void> {
  const { row, col } = grid.anchor;
  await run(async () => {
    // numbers directly above the cell, or else directly to the left
    const probe = async (dr: number, dc: number) => {
      let n = 0;
      let r = row + dr;
      let c = col + dc;
      while (r >= 0 && c >= 0) {
        const b = await engine.window(active, r, c, r, c);
        if (b.kinds[0] !== 1) break;
        n++;
        r += dr;
        c += dc;
      }
      return n;
    };
    const up = await probe(-1, 0);
    const left = up ? 0 : await probe(0, -1);
    if (!up && !left) throw new Error("There are no numbers above or to the left to add up.");
    const a = up ? cellName(row - up, col) : cellName(row, col - left);
    const b = up ? cellName(row - 1, col) : cellName(row, col - 1);
    await engine.set(active, row, col, `=SUM(${a}:${b})`);
  });
}

async function setNow(kind: "date" | "time"): Promise<void> {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const text = kind === "date" ? `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` : `${p(d.getHours())}:${p(d.getMinutes())}`;
  const { row, col } = grid.anchor;
  await run(() => engine.set(active, row, col, text));
}

async function sort(ascending: boolean): Promise<void> {
  const r = sel();
  const { row, col } = grid.anchor;
  await run(async () => {
    let block: Range | null = r.r0 === r.r1 && r.c0 === r.c1 ? await engine.region(active, row, col) : r;
    if (!block) throw new Error("Select a cell inside your data first.");
    if (wholeColumns(block)) {
      const e = await engine.extent(active);
      block = { ...block, r1: Math.max(block.r0, e.rows - 1) };
    }
    if (block.r1 <= block.r0) throw new Error("There is only one row, so there is nothing to sort.");
    // a first row of text above numbers is taken as headings
    const top = await engine.window(active, block.r0, block.c0, Math.min(block.r0 + 1, block.r1), block.c1);
    const w = block.c1 - block.c0 + 1;
    const header = Array.from({ length: w }, (_, i) => top.kinds[i]).every((k) => k === 2 || k === 0) && Array.from({ length: w }, (_, i) => top.kinds[w + i]).some((k) => k === 1);
    const key = clamp(col, block.c0, block.c1);
    await engine.sort(active, block, key, ascending, header);
    say(`Sorted ${rangeName(block)} by column ${String.fromCharCode(65 + (key % 26))}, ${ascending ? "A to Z" : "Z to A"}${header ? " (first row kept as headings)" : ""}.`);
  });
}

// ----- number formats -----

const FORMATS: [string, string][] = [
  ["General", "General"],
  ["Number", "#,##0.00"],
  ["Integer", "0"],
  ["Currency", "$#,##0.00"],
  ["Percent", "0%"],
  ["Percent (2 decimals)", "0.00%"],
  ["Date", "d-mmm-yy"],
  ["Date (ISO)", "yyyy-mm-dd"],
  ["Time", "h:mm AM/PM"],
  ["Scientific", "0.00E+00"],
  ["Text", "@"],
];

/** The number format with one more or one fewer decimal place. */
export function withDecimals(fmt: string, delta: number): string {
  if (fmt === "General" || fmt === "general") return delta > 0 ? "0.0" : "0";
  const m = /^([^.]*?)(?:\.(0+))?(%?)$/.exec(fmt);
  if (!m) return fmt;
  const places = Math.max(0, (m[2]?.length ?? 0) + delta);
  return `${m[1]}${places ? "." + "0".repeat(places) : ""}${m[3]}`;
}

async function decimals(delta: number): Promise<void> {
  const { row, col } = grid.anchor;
  const look = await engine.look(active, row, col);
  await style("num_fmt", withDecimals(look.fmt, delta));
}

// ----- find and replace -----

let matches: { sheet: number; row: number; col: number }[] = [];
let matchIndex = -1;

function openFind(replace = false): void {
  const bar = $("findbar");
  bar.hidden = false;
  const input = $<HTMLInputElement>("find-text");
  const r = sel();
  if (r.r0 === r.r1 && r.c0 === r.c1 && !input.value) void engine.content(active, r.r0, r.c0).then((t) => t && !t.startsWith("=") && !input.value && (input.value = t.slice(0, 100)));
  (replace ? $<HTMLInputElement>("find-by") : input).focus();
  input.select();
}

function closeFind(): void {
  $("findbar").hidden = true;
  grid.setFound([]);
  matches = [];
  grid.focus();
}

async function findAll(): Promise<boolean> {
  const q = $<HTMLInputElement>("find-text").value;
  if (!q) {
    $("find-status").textContent = "";
    grid.setFound([]);
    matches = [];
    return false;
  }
  const book = $<HTMLInputElement>("find-book").checked;
  matches = await engine.find(q, $<HTMLInputElement>("find-case").checked, $<HTMLInputElement>("find-whole").checked, false, book ? null : active);
  grid.setFound(matches.filter((m) => m.sheet === active));
  $("find-status").textContent = matches.length ? `${matches.length.toLocaleString()} found` : "Nothing found";
  return matches.length > 0;
}

async function findStep(dir: 1 | -1): Promise<void> {
  if (!(await findAll())) return;
  const { row, col } = grid.anchor;
  const order = matches.map((m, i) => ({ m, i }));
  const here = (m: { sheet: number; row: number; col: number }) => (m.sheet - active) * 1e12 + m.row * 20000 + m.col;
  const cur = active * 0 * 1e12 + row * 20000 + col;
  let pick = dir === 1 ? order.find((o) => here(o.m) > cur) : [...order].reverse().find((o) => here(o.m) < cur);
  pick ??= dir === 1 ? order[0] : order[order.length - 1];
  matchIndex = pick.i;
  const m = pick.m;
  if (m.sheet !== active) await showSheet(m.sheet);
  grid.select({ row: m.row, col: m.col });
  $("find-status").textContent = `${matchIndex + 1} of ${matches.length.toLocaleString()}`;
}

async function replaceAll(): Promise<void> {
  const q = $<HTMLInputElement>("find-text").value;
  if (!q) return;
  await run(async () => {
    const n = await engine.replaceAll(q, $<HTMLInputElement>("find-by").value, $<HTMLInputElement>("find-case").checked, $<HTMLInputElement>("find-whole").checked, $<HTMLInputElement>("find-book").checked ? null : active);
    $("find-status").textContent = n ? `Replaced ${n.toLocaleString()}` : "Nothing to replace";
  });
  await findAll();
}

async function replaceOne(): Promise<void> {
  const { row, col } = grid.anchor;
  const q = $<HTMLInputElement>("find-text").value;
  if (!q) return;
  const content = await engine.content(active, row, col);
  const mc = $<HTMLInputElement>("find-case").checked;
  const hit = mc ? content.includes(q) : content.toLowerCase().includes(q.toLowerCase());
  if (hit) {
    const esc = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const by = $<HTMLInputElement>("find-by").value;
    const next = $<HTMLInputElement>("find-whole").checked ? by : content.replace(new RegExp(esc, mc ? "" : "i"), () => by);
    await run(() => engine.set(active, row, col, next));
  }
  await findStep(1);
}

// ----- zoom -----

const ZOOM_STEPS = [0.25, 0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 4];

function zoomBy(dir: number): void {
  const z = grid.zoomLevel;
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 0.001) : [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001);
  grid.setZoom(next ?? z);
}

function showZoom(z: number): void {
  $<HTMLInputElement>("zoom-range").value = String(Math.round(z * 100));
  $("zoom-val").textContent = `${Math.round(z * 100)}%`;
}

// ----- keyboard -----

function onKey(e: KeyboardEvent): void {
  const target = e.target as HTMLElement;
  const inField = target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA";
  const m = mod(e);
  const key = e.key.toLowerCase();

  // shortcuts that work everywhere
  if (m && !e.altKey) {
    const handled = (f: () => void) => {
      e.preventDefault();
      f();
    };
    if (key === "s") return handled(() => void save(e.shiftKey));
    if (key === "o") return handled(() => void pickAndOpen());
    if (key === "p" && !e.shiftKey) return handled(showPrint);
    if (key === "p" && e.shiftKey) return handled(showAssist);
    if (e.metaKey && !e.ctrlKey && (e.key === "=" || e.key === "+")) return handled(() => zoomBy(1));
    if (e.metaKey && !e.ctrlKey && (e.key === "-" || e.key === "_")) return handled(() => zoomBy(-1));
    if (e.metaKey && !e.ctrlKey && e.key === "0") return handled(() => grid.setZoom(1));
    if (key === "k" && !e.shiftKey && !inField) return handled(() => void linkDialog());
    if (key === "n" && !e.shiftKey) return handled(() => void newBook());
    if (key === "/" || key === "?") return handled(showKeys);
    if (key === "f" && !e.shiftKey) return handled(() => openFind(false));
    if (key === "h" && (e.shiftKey || e.ctrlKey)) return handled(() => openFind(true));
  }
  if (e.key === "F2" && e.shiftKey && !inField && !document.querySelector("dialog[open]")) {
    e.preventDefault();
    void noteDialog();
    return;
  }
  if (e.key === "F1") {
    e.preventDefault();
    showKeys();
    return;
  }
  if (inField) {
    if (target.id === "namebox" && e.key === "Enter") {
      e.preventDefault();
      goTo((target as HTMLInputElement).value);
    } else if (target.id === "formula") {
      if (e.key === "Enter") {
        e.preventDefault();
        void commitBar(0);
      } else if (e.key === "Escape") {
        e.preventDefault();
        void refreshBar().then(() => grid.focus());
      }
    } else if (target.closest("#findbar")) {
      if (e.key === "Escape") closeFind();
      else if (e.key === "Enter" && target.id === "find-text") {
        e.preventDefault();
        void findStep(e.shiftKey ? -1 : 1);
      }
    }
    return;
  }
  if (document.querySelector("dialog[open]") || document.querySelector(".menu")) return;
  if (grid.isEditing) return;
  void gridKey(e, m, key);
}

async function commitBar(dr: number): Promise<void> {
  const text = $<HTMLInputElement>("formula").value;
  const { row, col } = grid.anchor;
  await run(() => engine.set(active, row, col, text));
  grid.select({ row: clamp(row + dr, 0, MAX_ROWS - 1), col });
  grid.focus();
}

async function goTo(text: string): Promise<void> {
  let r = parseRange(text.trim());
  if (!r) {
    // a name given to cells (Names…) works here too
    const named = await resolveName(engine, sheets, active, text).catch(() => null);
    if (named) {
      if (named.sheet !== active) await showSheet(named.sheet);
      r = named.r;
    }
  }
  if (!r) {
    say(`“${text}” is not a cell such as B7, a range such as A1:C5, or a name from Names….`, true);
    void refreshNameBox();
    return;
  }
  grid.selectRange({ row: r.r0, col: r.c0 }, { row: r.r1, col: r.c1 });
  grid.reveal({ row: r.r0, col: r.c0 });
  grid.focus();
}

async function gridKey(e: KeyboardEvent, m: boolean, key: string): Promise<void> {
  const act = (f: () => unknown) => {
    e.preventDefault();
    void f();
  };
  const cur = grid.cursor;
  const move = async (dr: number, dc: number) => {
    e.preventDefault();
    const extend = e.shiftKey;
    const from = extend ? grid.cursor : grid.anchor;
    let next: Cell;
    if (m) {
      try {
        next = await engine.edge(active, from.row, from.col, dr, dc);
      } catch {
        next = from;
      }
    } else next = grid.step(from, dr, dc);
    grid.select(next, extend);
  };
  if (m && e.shiftKey && !e.altKey && key === "l") return act(() => filters.toggle());
  if (e.ctrlKey && !e.metaKey && !e.altKey && (e.code === "Digit9" || e.code === "Digit0")) {
    return act(() => hide(e.code === "Digit9" ? "row" : "col", !e.shiftKey));
  }
  if (m && !e.altKey) {
    switch (key) {
      case "z":
        return act(() => undoRedo(e.shiftKey ? "redo" : "undo"));
      case "y":
        return act(() => undoRedo("redo"));
      case "x":
        return act(() => copy(true));
      case "c":
        return act(() => copy(false));
      case "v":
        if ((e.ctrlKey && e.metaKey) || (e.ctrlKey && e.altKey)) {
          const box = $("e-pastespecial").getBoundingClientRect();
          return act(() => pasteSpecialMenu(box.left, box.bottom));
        }
        // the browser's paste event delivers the text; if none comes (some browsers hide it), the app's own copy is used
        pasteSeen = false;
        window.setTimeout(() => {
          if (!pasteSeen && clipText) void pasteText(clipText);
        }, 120);
        return;
      case "a":
        return act(() => grid.selectAll());
      case "b":
        return act(() => toggle("font.b", "f-bold"));
      case "i":
        return act(() => toggle("font.i", "f-italic"));
      case "u":
        return act(() => toggle("font.u", "f-underline"));
      case "5":
        return act(() => toggle("font.strike", "f-strike"));
      case "l":
        return act(() => style("alignment.horizontal", "left"));
      case "e":
        return act(() => style("alignment.horizontal", "center"));
      case "d":
        return act(() => fill("down"));
      case "r":
        return act(() => fill("right"));
      case "g":
        return act(() => findStep(e.shiftKey ? -1 : 1));
      case ";":
      case ":":
        return act(() => setNow(e.shiftKey ? "time" : "date"));
      case "-":
        return act(() => insertRemove("remove"));
      case "=":
      case "+":
        return e.shiftKey ? act(() => insertRemove("insert")) : undefined;
      case "home":
        return act(() => grid.select({ row: 0, col: 0 }, e.shiftKey));
      case "end":
        return act(async () => {
          const x = await engine.extent(active);
          grid.select({ row: Math.max(0, x.rows - 1), col: Math.max(0, x.cols - 1) }, e.shiftKey);
        });
    }
    if (e.ctrlKey && e.shiftKey && FORMAT_KEYS[e.code]) return act(() => style("num_fmt", FORMAT_KEYS[e.code]));
    if (e.code === "Backquote" && e.ctrlKey && e.shiftKey) return act(() => style("num_fmt", "General"));
  }
  if (e.ctrlKey && e.shiftKey && FORMAT_KEYS[e.code]) return act(() => style("num_fmt", FORMAT_KEYS[e.code]));
  if (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "-" || e.key === "_")) return act(() => insertRemove("remove"));
  if (e.ctrlKey && !e.metaKey && !e.altKey && e.shiftKey && (e.key === "+" || e.key === "=")) return act(() => insertRemove("insert"));
  if (e.altKey && (e.key === "=" || e.code === "Equal")) return act(autoSum);
  if (e.altKey && !m && e.key.length === 1 && !e.ctrlKey && key !== "enter") {
    /* option+letter on a Mac types special characters: let it start an edit */
  }
  switch (e.key) {
    case "ArrowUp":
      return void move(-1, 0);
    case "ArrowDown":
      if (e.altKey) return act(() => grid.openActiveList());
      return void move(1, 0);
    case "ArrowLeft":
      return void move(0, -1);
    case "ArrowRight":
      return void move(0, 1);
    case "Tab":
      return act(() => grid.select(grid.step(grid.anchor, 0, e.shiftKey ? -1 : 1)));
    case "Enter":
      return act(() => (e.altKey ? undefined : grid.select(grid.step(grid.anchor, e.shiftKey ? -1 : 1, 0))));
    case "F2":
      return act(() => grid.startEdit(false));
    case "Home":
      return act(() => grid.select({ row: e.shiftKey ? cur.row : grid.anchor.row, col: 0 }, e.shiftKey));
    case "End":
      return;
    case "PageDown":
      return act(() => grid.select(grid.step(grid.anchor, grid.pageRows(), 0), e.shiftKey));
    case "PageUp":
      return act(() => grid.select(grid.step(grid.anchor, -grid.pageRows(), 0), e.shiftKey));
    case "Delete":
    case "Backspace":
      if (grid.selectedFloat !== null) return act(() => deleteFloat(grid.selectedFloat!));
      return act(clearCells);
    case "Escape":
      return act(() => {
        if (painting) stopPainter();
        grid.selectFloat(null);
        grid.setMarker(null);
        clipCut = null;
      });
    case " ":
      if (e.shiftKey) return act(() => grid.selectRange({ row: grid.anchor.row, col: 0 }, { row: grid.cursor.row, col: MAX_COLS - 1 }));
      if (e.ctrlKey) return act(() => grid.selectRange({ row: 0, col: grid.anchor.col }, { row: MAX_ROWS - 1, col: grid.cursor.col }));
      break;
  }
  // typing a character starts an edit that replaces the content
  if (!m && !e.altKey && e.key.length === 1) {
    e.preventDefault();
    void grid.startEdit(true, e.key);
  }
}

function showKeys(): void {
  info("Keyboard shortcuts", shortcutList());
}

async function refreshNameBox(): Promise<void> {
  const r = sel();
  const m = grid.mergeAt(r.r0, r.c0);
  const single = (r.r0 === r.r1 && r.c0 === r.c1) || (m !== undefined && m.r0 === r.r0 && m.r1 === r.r1 && m.c0 === r.c0 && m.c1 === r.c1);
  $<HTMLInputElement>("namebox").value = single ? cellName(grid.anchor.row, grid.anchor.col) : rangeName(r);
}

// ----- context menu -----

function contextMenu(x: number, y: number): void {
  const r = sel();
  const table = tableAtCursor();
  const rows = wholeRows(r);
  const cols = wholeColumns(r);
  const merged = grid.mergeAt(r.r0, r.c0) !== undefined;
  showMenu(x, y, [
    { label: "Cut", hint: isMac ? "⌘X" : "Ctrl+X", run: () => void copy(true) },
    { label: "Copy", hint: isMac ? "⌘C" : "Ctrl+C", run: () => void copy(false) },
    { label: "Paste", hint: isMac ? "⌘V" : "Ctrl+V", run: () => void paste() },
    { label: "Paste special…", hint: isMac ? "⌃⌘V" : "Ctrl+Alt+V", run: () => pasteSpecialMenu(x + 24, y + 24) },
    { separator: true },
    { label: cols ? "Insert columns" : "Insert rows", run: () => void insertRemove("insert", cols ? "col" : "row") },
    { label: cols ? "Delete columns" : "Delete rows", run: () => void insertRemove("remove", cols ? "col" : "row") },
    ...(!rows && !cols ? [{ label: "Insert columns", run: () => void insertRemove("insert", "col") }, { label: "Delete columns", run: () => void insertRemove("remove", "col") }] : []),
    { separator: true },
    { label: "Clear contents", hint: "Delete", run: () => void clearCells() },
    { label: "Clear formats", run: () => void run(() => engine.clearFormats(active, sel())) },
    { separator: true },
    { label: "Sort A to Z", run: () => void sort(true) },
    { label: "Sort Z to A", run: () => void sort(false) },
    ...(rows || cols
      ? [
          { separator: true },
          { label: rows ? "Row height…" : "Column width…", run: () => void (rows ? rowHeightDialog() : columnWidthDialog()) },
          { label: rows ? "Hide rows" : "Hide columns", hint: rows ? "⌃9" : "⌃0", run: () => void hide(rows ? "row" : "col", true) },
          { label: rows ? "Show hidden rows" : "Show hidden columns", hint: rows ? "⇧⌃9" : "⇧⌃0", run: () => void hide(rows ? "row" : "col", false) },
        ]
      : []),
    ...(merged ? [{ separator: true }, { label: "Unmerge cells", run: () => void mergeCells("unmerge") }] : []),
    { separator: true },
    ...(grid.linkAt(r.r0, r.c0) ? [{ label: "Open link", hint: isMac ? "⌘-click" : "Ctrl-click", run: () => void followLink(grid.linkAt(r.r0, r.c0)!) }] : []),
    { label: grid.linkAt(r.r0, r.c0) ? "Edit link…" : "Link…", hint: "⌘K", run: () => void linkDialog() },
    { label: grid.noteAt(r.r0, r.c0) !== undefined ? "Edit note…" : "New note…", hint: "⇧F2", run: () => void noteDialog() },
    ...(grid.noteAt(r.r0, r.c0) !== undefined ? [{ label: "Delete note", run: () => void deleteNote() }] : []),
    ...(table
      ? [{ separator: true }, { label: `Table options (${table.name})…`, run: () => void tableOptions(table) }, { label: "Convert table to plain cells", run: () => void removeTable(table) }]
      : []),
  ]);
}

// ----- filters -----

const filters = createFilterUi({
  engine,
  sheet: () => active,
  run: (f, done) => run(f, done),
  say: (m, error) => say(m, error),
  dataBlock: () => dataBlock(),
  show: (st) => {
    grid.setFilter(st ? { row: st.range.r0, c0: st.range.c0, c1: st.range.c1, active: [...st.columns.keys()] } : null);
    const b = document.getElementById("d-filter");
    if (b) b.setAttribute("aria-pressed", String(st !== null));
  },
  focus: () => grid.focus(),
});

// ----- frozen panes, merged cells, row heights, hidden rows and columns -----

async function freezePanes(kind: "row" | "col" | "at" | "none"): Promise<void> {
  const { row, col } = grid.anchor;
  if (kind === "at" && row === 0 && col === 0) {
    say("Select the cell below and to the right of what should stay in view first. For example, B2 keeps row 1 and column A in view.", true);
    return;
  }
  const f = kind === "row" ? { rows: 1, cols: 0 } : kind === "col" ? { rows: 0, cols: 1 } : kind === "at" ? { rows: row, cols: col } : { rows: 0, cols: 0 };
  await run(() => engine.freeze(active, f.rows, f.cols), kind === "none" ? "Panes unfrozen." : `Frozen: ${f.rows} row${f.rows === 1 ? "" : "s"} and ${f.cols} column${f.cols === 1 ? "" : "s"} stay in view while you scroll.`);
}

async function mergeCells(mode: "merge" | "center" | "across" | "unmerge"): Promise<void> {
  const r = sel();
  if (wholeRows(r) || wholeColumns(r)) {
    say("Select a smaller range of cells to merge (not whole rows or columns).", true);
    return;
  }
  if (mode === "unmerge") {
    if (!(await engine.layout(active, 1)).merges.some((m) => m.r0 <= r.r1 && m.r1 >= r.r0 && m.c0 <= r.c1 && m.c1 >= r.c0)) {
      say("There are no merged cells in the selection.", true);
      return;
    }
    await run(() => engine.unmerge(active, r), "Cells unmerged.");
    return;
  }
  if (r.r0 === r.r1 && r.c0 === r.c1) {
    say("Select two or more cells to merge.", true);
    return;
  }
  if (mode === "across" && r.c0 === r.c1) {
    say("Merge across needs two or more columns.", true);
    return;
  }
  const all = await engine.stats(active, r);
  const first = await engine.stats(active, { r0: r.r0, c0: r.c0, r1: mode === "across" ? r.r1 : r.r0, c1: mode === "across" ? r.c0 : r.c0 });
  if (all.count > first.count) {
    const choice = await ask("Merge these cells?", ["Only the value in the top left cell is kept; the other values are removed. Undo brings them back."], [
      { label: "Cancel", value: "no" },
      { label: "Merge", value: "yes", primary: true },
    ]);
    if (choice !== "yes") return;
  }
  await run(async () => {
    if (mode === "across") {
      if (r.r1 - r.r0 > 2000) throw new Error("Select fewer rows to merge across.");
      for (let row = r.r0; row <= r.r1; row++) await engine.merge(active, { ...r, r0: row, r1: row });
    } else {
      await engine.merge(active, r);
      if (mode === "center") await engine.style(active, r, "alignment.horizontal", "center");
    }
  }, "Cells merged.");
}

async function askNumber(title: string, label: string, value: number, min: number, max: number): Promise<number | null> {
  const v = await form(title, [], [{ key: "n", label, type: "text", value: String(value) }], "OK");
  if (!v) return null;
  const n = Number(String(v.n).replace(",", "."));
  if (!(n >= min && n <= max)) {
    say(`Type a number from ${min} to ${max}.`, true);
    return null;
  }
  return n;
}

async function rowHeightDialog(): Promise<void> {
  const r = sel();
  const n = await askNumber("Row height", "Height in pixels", Math.round(grid.rowHeight(r.r0)) || 22, 1, 400);
  if (n === null) return;
  const last = wholeColumns(r) ? Math.min(r.r1, 9999) : r.r1;
  await run(() => engine.setRowsHeight(active, r.r0, last, n / ROW_SCALE), `Row height set to ${n} pixels.`);
}

async function columnWidthDialog(): Promise<void> {
  const r = sel();
  const n = await askNumber("Column width", "Width in pixels", Math.round(grid.columnWidth(r.c0)) || 90, 1, 800);
  if (n === null) return;
  const last = wholeRows(r) ? Math.min(r.c1, 511) : r.c1;
  await run(() => engine.setWidth(active, r.c0, last, n), `Column width set to ${n} pixels.`);
}

async function hide(axis: "row" | "col", hidden: boolean): Promise<void> {
  const r = sel();
  const [a, b] = axis === "row" ? [r.r0, r.r1] : [r.c0, r.c1];
  const [lo, hi] = hidden ? [a, b] : [Math.max(0, a - 1), b + 1];
  if (hidden && ((axis === "row" && wholeColumns(r)) || (axis === "col" && wholeRows(r)))) {
    say(`Select ${axis === "row" ? "rows" : "columns"} first (click their numbers or letters).`, true);
    return;
  }
  const cap = axis === "row" ? Math.min(hi, a + 49999, MAX_ROWS - 1) : Math.min(hi, MAX_COLS - 1);
  await run(() => (axis === "row" ? engine.hideRows(active, lo, cap, hidden) : engine.hideCols(active, lo, cap, hidden)), `${hidden ? "Hid" : "Showed"} the ${axis === "row" ? "rows" : "columns"}${hidden ? "" : " in and next to the selection"}.`);
}

// ----- conditional formatting and data validation -----

const rulesUi = createRulesUi({
  engine,
  sheet: () => active,
  selection: () => sel(),
  run: (f, done) => run(f, done),
  refresh: () => refreshObjects(),
});

/** The message of a data validation, when its cell is selected. */
function showInputMessage(): void {
  const { row, col } = grid.anchor;
  const v = grid.ruleAt(row, col);
  if (v?.showInputMessage && (v.prompt || v.promptTitle)) say(v.promptTitle ? `${v.promptTitle}: ${v.prompt}` : v.prompt);
}

async function openList(row: number, col: number, x: number, y: number): Promise<void> {
  try {
    const items = await engine.validationList(active, row, col);
    if (!items.length) {
      say("The list is empty.", true);
      return;
    }
    showMenu(x, y, items.map((label) => ({ label, run: () => void run(() => engine.set(active, row, col, label)) })), "List");
  } catch (e) {
    say(message(e), true);
  }
}

// ----- links, notes and pictures -----

const pictureBitmaps = new Map<string, ImageBitmap>();
const pictureLoading = new Set<string>();
let latestPictures: { sheet: number; infos: PictureInfo[] } = { sheet: 0, infos: [] };

const pictureKey = (sheet: number, i: number, info: PictureInfo) => `${sheet}:${i}:${info.key}`;

/** Puts the pictures of the sheet on the grid, and decodes the ones that are not decoded yet. */
function showPictures(sheet: number, infos: PictureInfo[]): void {
  latestPictures = { sheet, infos };
  const live = new Set(infos.map((p, i) => pictureKey(sheet, i, p)));
  for (const [k, b] of pictureBitmaps) {
    if (!live.has(k)) {
      b.close();
      pictureBitmaps.delete(k);
    }
  }
  const apply = () => grid.setPictures(latestPictures.infos.map((info, i) => ({ info, bitmap: pictureBitmaps.get(pictureKey(latestPictures.sheet, i, info)) ?? null })));
  apply();
  infos.forEach((info, i) => {
    const k = pictureKey(sheet, i, info);
    if (pictureBitmaps.has(k) || pictureLoading.has(k)) return;
    pictureLoading.add(k);
    void engine
      .pictureData(sheet, i)
      .then((data) => createImageBitmap(new Blob([data as BlobPart], { type: `image/${info.format}` })))
      .then((bmp) => {
        if (latestPictures.sheet !== sheet || pictureKey(sheet, i, latestPictures.infos[i] ?? info) !== k) {
          bmp.close();
          return;
        }
        pictureBitmaps.set(k, bmp);
        apply();
      })
      .catch(() => say(`The picture “${info.name}” could not be shown (its data may be damaged).`, true))
      .finally(() => pictureLoading.delete(k));
  });
}

/** The selected picture, if a picture is selected. */
function selectedPicture(): { index: number; info: PictureInfo } | null {
  const f = grid.selectedFloat;
  const info = f && f.kind === "picture" ? latestPictures.infos[f.index] : undefined;
  return f && info ? { index: f.index, info } : null;
}

const lookOf = (i: PictureInfo) => ({ cropLeft: i.cropLeft ?? 0, cropTop: i.cropTop ?? 0, cropRight: i.cropRight ?? 0, cropBottom: i.cropBottom ?? 0, rotation: i.rotation ?? 0, flipH: i.flipH ?? false, flipV: i.flipV ?? false });

async function rotatePicture(): Promise<void> {
  const p = selectedPicture();
  if (!p) return say("Select a picture first (click on it).", true);
  const look = lookOf(p.info);
  await run(() => engine.setPictureLook(active, p.index, { ...look, rotation: (look.rotation + 5_400_000) % 21_600_000 }), "Picture turned. Undo takes it back.");
}

async function flipPicture(which: "h" | "v"): Promise<void> {
  const p = selectedPicture();
  if (!p) return say("Select a picture first (click on it).", true);
  const look = lookOf(p.info);
  await run(() => engine.setPictureLook(active, p.index, which === "h" ? { ...look, flipH: !look.flipH } : { ...look, flipV: !look.flipV }), "Picture flipped. Undo takes it back.");
}

async function cropPicture(): Promise<void> {
  const p = selectedPicture();
  if (!p) return say("Select a picture first (click on it).", true);
  const look = lookOf(p.info);
  const pct = (n: number) => String(Math.round(n / 100) / 10);
  const v = await form(
    "Crop the picture",
    ["How much to cut off each side, in percent of the picture (0 to 95). Leave all at 0 to show the whole picture."],
    [
      { key: "l", label: "Left", type: "text", value: pct(look.cropLeft) },
      { key: "t", label: "Top", type: "text", value: pct(look.cropTop) },
      { key: "r", label: "Right", type: "text", value: pct(look.cropRight) },
      { key: "b", label: "Bottom", type: "text", value: pct(look.cropBottom) },
    ],
    "Crop",
  );
  if (!v) return;
  const n = (s: string | boolean) => Math.round(Number(String(s).replace(",", ".").replace("%", "")) * 1000);
  const [l, t, r, b] = [v.l, v.t, v.r, v.b].map(n);
  if ([l, t, r, b].some((x) => Number.isNaN(x) || x < 0 || x > 95_000) || l + r >= 95_000 || t + b >= 95_000) {
    say("Each side must be a number from 0 to 95, and two opposite sides together must leave some of the picture.", true);
    return;
  }
  await run(() => engine.setPictureLook(active, p.index, { ...look, cropLeft: l, cropTop: t, cropRight: r, cropBottom: b }), "Picture cropped. Undo takes it back.");
}

async function moveFloat(ref: FloatRef, anchor: Anchor): Promise<void> {
  if (ref.kind === "chart") {
    const list = await engine.charts(active);
    const def = list[ref.index]?.def;
    if (def) await run(() => engine.saveChart(active, ref.index, { ...def, ...anchor }));
  } else {
    const info = latestPictures.infos[ref.index];
    if (info) await run(() => engine.setPicturePlace(active, ref.index, { name: info.name, description: info.description, format: info.format, ...anchor }));
  }
}

async function deleteFloat(ref: FloatRef): Promise<void> {
  if (ref.kind === "chart") await deleteChart(ref.index);
  else await deletePicture(ref.index);
}

async function deletePicture(index: number): Promise<void> {
  grid.selectFloat(null);
  await run(() => engine.removePicture(active, index), "Picture deleted. Undo brings it back.");
}

async function pictureText(index: number): Promise<void> {
  const info = latestPictures.infos[index];
  if (!info) return;
  const v = await form("Picture", ["A short description, for people who use a screen reader."], [{ key: "d", label: "Description", type: "text", value: info.description }], "OK");
  if (!v) return;
  const { name, format } = info;
  await run(() => engine.setPicturePlace(active, index, { ...info, name, format, description: String(v.d) }), "Picture description saved.");
}

const MAX_PICTURE = 15 * 1024 * 1024;

/** The format of image bytes by their first bytes, or null when they are another kind of image. */
function sniff(b: Uint8Array): "png" | "jpeg" | "gif" | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "gif";
  return null;
}

async function addPictureFile(file: File): Promise<void> {
  if (file.size > MAX_PICTURE) {
    say("That picture is too big (the limit is 15 MB).", true);
    return;
  }
  if (grid.isEditing) grid.commit();
  try {
    let bytes = new Uint8Array(await file.arrayBuffer());
    let format = sniff(bytes);
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: file.type }));
    let converted = false;
    if (!format) {
      // another kind of image (WebP, BMP, AVIF…): files only keep PNG, JPEG and GIF, so it is saved as a PNG
      const canvas = document.createElement("canvas");
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      canvas.getContext("2d")?.drawImage(bmp, 0, 0);
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
      if (!blob) throw new Error("This image could not be converted.");
      bytes = new Uint8Array(await blob.arrayBuffer());
      format = "png";
      converted = true;
    }
    const k = Math.min(1, 480 / bmp.width, 360 / bmp.height);
    const w = Math.max(8, Math.round(bmp.width * k));
    const h = Math.max(8, Math.round(bmp.height * k));
    bmp.close();
    const { row, col } = grid.anchor;
    const place = { name: file.name.replace(/\.[^.]+$/, "") || "Picture", description: "", format, ...grid.anchorAt(row, col, w, h) };
    let index = -1;
    await run(async () => {
      index = await engine.addPicture(active, place, bytes);
    }, converted ? "Picture added (it was converted to PNG). Drag it to move it, drag its corner to resize it." : "Picture added. Drag it to move it, drag its corner to resize it.");
    if (index >= 0) {
      await refreshObjects();
      grid.selectFloat({ kind: "picture", index });
    }
  } catch (e) {
    say(`That file could not be used as a picture: ${message(e)}`, true);
  }
}

async function linkDialog(): Promise<void> {
  if (grid.isEditing) grid.commit();
  const r = sel();
  const { row, col } = grid.anchor;
  const existing = grid.linkAt(row, col);
  const single = r.r0 === r.r1 && r.c0 === r.c1;
  const shown = single ? await engine.content(active, row, col) : "";
  const kinds: [string, string][] = [["web", "A web page, e-mail address or phone number"], ["doc", "A place in this workbook"]];
  if (existing) kinds.push(["none", "No link (remove it)"]);
  const v = await form(existing ? "Edit link" : "Link", [single ? "" : `The link is put on all the cells of ${rangeName(r)}.`].filter(Boolean), [
    { key: "kind", label: "Link to", type: "select", value: existing && existing.location && !existing.target ? "doc" : "web", options: kinds },
    { key: "to", label: "Address, or place", type: "text", value: existing ? existing.target || existing.location : "" },
    ...(single ? [{ key: "text", label: "Text to show", type: "text" as const, value: existing?.display || shown }] : []),
    { key: "tip", label: "Hint when you point at it", type: "text", value: existing?.tooltip ?? "" },
  ], "OK");
  if (!v) return;
  const range = rangeName(r);
  if (v.kind === "none") {
    await run(() => engine.setLink(active, range, null), "Link removed.");
    return;
  }
  const to = String(v.to);
  const link: Link = { cellRef: "", target: "", location: "", display: single ? String(v.text) : "", tooltip: String(v.tip) };
  if (v.kind === "doc") {
    const loc = cleanLocation(to);
    if (!loc) {
      say("Type a place such as B3 or Sheet2!B3.", true);
      return;
    }
    link.location = loc;
  } else {
    const url = cleanAddress(to);
    if (!url) {
      say("That is not an address that can be linked to. Use a web address, an e-mail address, or mailto:, tel: and http(s): links. (Links that run code are not allowed.)", true);
      return;
    }
    link.target = url;
  }
  const text = single ? String(v.text).trim() : "";
  await run(async () => {
    if (single && (text !== shown.trim() || shown === "")) await engine.set(active, row, col, text || link.target || link.location);
    await engine.setLink(active, range, { ...link, display: text || link.target || link.location });
  }, `Link saved. ${isMac ? "⌘-click" : "Ctrl-click"} the cell to follow it.`);
}

async function followLink(link: Link): Promise<void> {
  if (link.target) {
    const url = cleanAddress(link.target);
    if (!url) {
      say("This link points somewhere that is not allowed, so it was not opened.", true);
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  const { sheet, cell } = splitLocation(link.location);
  let at = active;
  if (sheet !== null) {
    at = sheets.findIndex((s) => s.name.toLowerCase() === sheet.toLowerCase());
    if (at < 0) {
      say(`The link points to the sheet “${sheet}”, which does not exist.`, true);
      return;
    }
  }
  const c = parseCell(cell);
  if (!c) {
    say("The link points to a place that does not exist.", true);
    return;
  }
  if (at !== active) await showSheet(at);
  grid.select(c);
  grid.focus();
}

async function noteDialog(): Promise<void> {
  if (grid.isEditing) grid.commit();
  const { row, col } = grid.anchor;
  const name = cellName(row, col);
  const existing = grid.noteAt(row, col);
  const v = await form(existing === undefined ? "New note" : "Edit note", [`A note on ${name}. Leave it empty to delete the note.`], [{ key: "text", label: "", type: "area", value: existing ?? "" }], "OK");
  if (!v) return;
  const text = String(v.text);
  await run(() => engine.setNote(active, name, text, ""), text === "" ? "Note deleted. Undo brings it back." : "Note saved. Point at the red corner of the cell to read it.");
}

async function deleteNote(): Promise<void> {
  const { row, col } = grid.anchor;
  await run(() => engine.setNote(active, cellName(row, col), "", ""), "Note deleted. Undo brings it back.");
}

let noteTip: HTMLElement | null = null;
let noteTimer = 0;
/** Shows the note of the cell under the pointer after a short wait; null hides it. */
function showNoteTip(text: string | null, x: number, y: number): void {
  window.clearTimeout(noteTimer);
  noteTip?.remove();
  noteTip = null;
  if (text === null) return;
  noteTimer = window.setTimeout(() => {
    const tip = document.createElement("div");
    tip.className = "note-tip";
    tip.setAttribute("role", "tooltip");
    tip.textContent = text;
    document.body.append(tip);
    tip.style.left = `${Math.max(4, Math.min(x + 14, window.innerWidth - tip.offsetWidth - 4))}px`;
    tip.style.top = `${Math.max(4, Math.min(y + 14, window.innerHeight - tip.offsetHeight - 4))}px`;
    noteTip = tip;
  }, 350);
}

// ----- charts, tables and pivot tables -----

let tables: TableInfo[] = [];

function applyPageMarks(): void {
  const s = setupOf(sheets[active]?.name ?? "");
  grid.setPageMarks(s.rows, s.cols, s.area);
}

function pageSetup(what: "area" | "noarea" | "break" | "nobreak" | "nobreaks"): void {
  const name = sheets[active]?.name ?? "";
  const r = sel();
  if (what === "area") changeSetup(name, (s) => ({ ...s, area: r }));
  else if (what === "noarea") changeSetup(name, (s) => ({ ...s, area: null }));
  else if (what === "break") addPageBreak(name, r.r0, r.c0);
  else if (what === "nobreak") removePageBreak(name, r.r0, r.c0);
  else clearPageBreaks(name);
  say(
    {
      area: "Print area set. Only these cells are printed (not saved in the file).",
      noarea: "The whole sheet prints again.",
      break: "Page break inserted above this row and left of this column (not saved in the file; rows added later do not move it).",
      nobreak: "Page break removed.",
      nobreaks: "All page breaks of this sheet removed.",
    }[what],
  );
}

onSetupChange(applyPageMarks);

async function refreshObjects(): Promise<void> {
  applyPageMarks();
  const sheet = active;
  try {
    const [charts, t, rules, lay, links, notes, pics] = await Promise.all([engine.charts(sheet), engine.tables(sheet), engine.validations(sheet), engine.layout(sheet, 512), engine.links(sheet), engine.notes(sheet), engine.pictures(sheet)]);
    if (sheet !== active) return;
    grid.setLinksAndNotes(links, notes);
    showPictures(sheet, pics);
    const rows = new Map<number, number>();
    for (const [r, h] of lay.heights) rows.set(r, h === 0 ? 0 : Math.max(2, Math.round(h * ROW_SCALE)));
    grid.setLayout(rows, lay.frozen, lay.merges);
    grid.setWidths(lay.widths);
    filters.refresh();
    tables = t;
    grid.setObjects(charts, t);
    grid.setValidations(rules);
  } catch (e) {
    say(message(e), true);
  }
}

function tableAtCursor(): TableInfo | undefined {
  const { row, col } = grid.anchor;
  return tables.find((t) => {
    const r = parseRange(t.reference.includes("!") ? t.reference.split("!").pop()! : t.reference);
    return r && row >= r.r0 && row <= r.r1 && col >= r.c0 && col <= r.c1;
  });
}

/** The cells to build a chart, table or pivot table from: the selection, or the block of data around the cell. */
async function dataBlock(): Promise<Range> {
  const r = sel();
  const { row, col } = grid.anchor;
  let block: Range | null = r.r0 === r.r1 && r.c0 === r.c1 ? await engine.region(active, row, col) : r;
  if (!block) throw new Error("Select some cells with data in them first.");
  if (wholeColumns(block)) {
    const e = await engine.extent(active);
    block = { ...block, r1: Math.max(block.r0, e.rows - 1) };
  }
  return block;
}

const CHART_KINDS: [ChartKind, string][] = [
  ["column", "Column"],
  ["bar", "Bar"],
  ["line", "Line"],
  ["area", "Area"],
  ["pie", "Pie"],
  ["doughnut", "Doughnut"],
  ["scatter", "Scatter (X and Y)"],
];

function chartMenu(): void {
  const b = $("s-chart").getBoundingClientRect();
  showMenu(b.left, b.bottom, CHART_KINDS.map(([kind, label]) => ({ label, run: () => void makeChart(kind) })), "Chart type");
}

async function makeChart(kind: ChartKind): Promise<void> {
  let index = -1;
  await run(async () => {
    const block = await dataBlock();
    index = await engine.makeChart(active, block, kind);
  }, "Chart added next to your data. Drag it to move it, drag its corner to resize it, double-click to edit it.");
  if (index >= 0) {
    await refreshObjects();
    grid.selectFloat({ kind: "chart", index });
  }
}

async function deleteChart(index: number): Promise<void> {
  grid.selectFloat(null);
  await run(() => engine.removeChart(active, index), "Chart deleted. Undo brings it back.");
  await refreshObjects();
}

async function editChart(index: number): Promise<void> {
  const list = await engine.charts(active);
  const def = list[index]?.def;
  if (!def) return;
  const values = await form("Chart", [], [
    { key: "kind", label: "Type", type: "select", value: def.kind, options: CHART_KINDS },
    { key: "title", label: "Title", type: "text", value: def.title },
    { key: "xTitle", label: "Horizontal axis title", type: "text", value: def.xTitle },
    { key: "yTitle", label: "Vertical axis title", type: "text", value: def.yTitle },
    { key: "grouping", label: "Stacking", type: "select", value: def.grouping, options: [["standard", "None"], ["stacked", "Stacked"], ["percent", "Stacked to 100%"]] },
    { key: "legend", label: "Legend", type: "select", value: def.legend, options: [["none", "None"], ["right", "Right"], ["left", "Left"], ["top", "Top"], ["bottom", "Bottom"]] },
    { key: "dataLabels", label: "Show the numbers on the chart", type: "check", value: def.dataLabels },
  ], "Apply");
  if (!values) return;
  const next: ChartDef = {
    ...def,
    kind: values.kind as ChartKind,
    title: String(values.title),
    xTitle: String(values.xTitle),
    yTitle: String(values.yTitle),
    grouping: values.grouping as ChartDef["grouping"],
    legend: values.legend as ChartDef["legend"],
    dataLabels: values.dataLabels === true,
  };
  await run(() => engine.saveChart(active, index, next), "Chart updated.");
  await refreshObjects();
}

async function makeTable(): Promise<void> {
  await run(async () => {
    const block = await dataBlock();
    if (block.r1 <= block.r0) throw new Error("A table needs a row of headings and at least one row of data below it.");
    if (tableAtCursor()) throw new Error("These cells are already in a table.");
    await engine.makeTable(active, block);
  }, "Table made. The first row holds the headings. Right-click a cell of the table for its options.");
  await refreshObjects();
}

const TABLE_STYLES: [string, string][] = [
  ["TableStyleMedium2", "Blue"],
  ["TableStyleMedium3", "Orange"],
  ["TableStyleMedium4", "Grey"],
  ["TableStyleMedium7", "Green"],
  ["TableStyleLight1", "Light"],
];

async function tableOptions(t: TableInfo): Promise<void> {
  const s = t.styleInfo;
  const v = await form(`Table ${t.name}`, ["The colours drawn on screen are always blue; the style you pick is saved in the file for other programs."], [
    { key: "name", label: "Name", type: "text", value: t.name },
    { key: "style", label: "Style", type: "select", value: s.name ?? "TableStyleMedium2", options: TABLE_STYLES },
    { key: "rows", label: "Banded rows", type: "check", value: s.showRowStripes },
    { key: "cols", label: "Banded columns", type: "check", value: s.showColumnStripes },
    { key: "first", label: "First column", type: "check", value: s.showFirstColumn },
    { key: "last", label: "Last column", type: "check", value: s.showLastColumn },
    { key: "filter", label: "Filter buttons on the headings", type: "check", value: t.filterButtons },
  ], "Apply");
  if (!v) return;
  await run(() => engine.tableOptions(t.name, String(v.name), String(v.style), v.rows === true, v.cols === true, v.first === true, v.last === true, v.filter === true), "Table updated.");
  await refreshObjects();
}

async function removeTable(t: TableInfo): Promise<void> {
  await run(() => engine.removeTable(t.name), `${t.name} is now plain cells again. Undo brings it back.`);
  await refreshObjects();
}

async function makePivot(): Promise<void> {
  let block: Range;
  try {
    block = await dataBlock();
    if (block.r1 <= block.r0) throw new Error("A pivot table needs a row of headings and at least one row of data below it.");
  } catch (e) {
    say(message(e), true);
    return;
  }
  const names = await engine.fields(active, block);
  const fields: [string, string][] = names.map((n, i) => [String(i), n]);
  const none: [string, string][] = [["-1", "(none)"], ...fields];
  const v = await form("Pivot table", [`From ${rangeName(block)}. The result goes on a new sheet.`], [
    { key: "row", label: "Rows", type: "select", value: "0", options: fields },
    { key: "row2", label: "Then by", type: "select", value: "-1", options: none },
    { key: "col", label: "Columns", type: "select", value: "-1", options: none },
    { key: "value", label: "Values", type: "select", value: String(Math.min(1, names.length - 1)), options: fields },
    { key: "agg", label: "Summarise by", type: "select", value: "sum", options: AGGREGATES },
    { key: "totals", label: "Totals", type: "check", value: true },
  ], "Make pivot table");
  if (!v) return;
  const n = (x: string | boolean) => Number(x);
  const layout = {
    rows: [n(v.row), n(v.row2)].filter((x) => x >= 0),
    cols: [n(v.col)].filter((x) => x >= 0),
    value: n(v.value),
    aggregate: v.agg as Aggregate,
    totals: v.totals === true,
  };
  if (grid.isEditing) grid.commit();
  try {
    const at = await engine.makePivot(active, block, layout);
    sheets = await engine.sheets();
    setDirty(true);
    await showSheet(at);
    say("Pivot table made on a new sheet. If you change the source cells, use Data ▸ Refresh pivot tables.");
  } catch (e) {
    say(message(e), true);
  }
}

async function refreshPivots(): Promise<void> {
  let count = 0;
  await run(async () => {
    count = await engine.refreshPivots(active);
    if (!count) throw new Error("There is no pivot table on this sheet. Switch to the sheet that holds one.");
  });
  if (count) say(`Calculated ${count} pivot table${count === 1 ? "" : "s"} again.`);
}

// ----- start -----

function setup(): void {
  const host = $("grid");
  grid = new Grid(host, engine, {
    select(cell, range) {
      void refreshNameBox();
      showInputMessage();
      if (range.r0 === range.r1 && range.c0 === range.c1) void refreshBar();
      else void refreshBar();
      void refreshSummary();
      grid.linked = $("formula");
      cell;
    },
    changed() {
      setDirty(true);
      void refreshBar();
      void refreshObjects();
    },
    editing(on) {
      if (on) $<HTMLInputElement>("formula").value = grid.editText;
    },
    error(m) {
      say(`Something went wrong: ${m}`, true);
    },
    fillDragged(source, direction, to) {
      void run(async () => {
        await engine.fillTo(active, source, direction, to);
        const extended = direction === "rows" ? { ...source, r0: Math.min(source.r0, to), r1: Math.max(source.r1, to) } : { ...source, c0: Math.min(source.c0, to), c1: Math.max(source.c1, to) };
        grid.selectRange({ row: extended.r0, col: extended.c0 }, { row: extended.r1, col: extended.c1 });
      }, "Filled. Undo takes it back.");
    },
    rowFit(row) {
      void run(() => fitRows(row, row), "Row height fitted to its text.");
    },
    rowResized(r0, r1, height) {
      void run(() => engine.setRowsHeight(active, r0, r1, height / ROW_SCALE));
    },
    columnResized(c0, c1, width) {
      void engine.setWidth(active, c0, c1, width).then(() => setDirty(true));
    },
    contextMenu,
    floatSelected(ref) {
      const pic = ref !== null && ref.kind === "picture";
      $<HTMLButtonElement>("s-picrot").disabled = !pic;
      $<HTMLButtonElement>("s-piccrop").disabled = !pic;
      $<HTMLButtonElement>("s-picfliph").disabled = !pic;
      $<HTMLButtonElement>("s-picflipv").disabled = !pic;
    },
    floatMoved(ref, anchor) {
      void moveFloat(ref, anchor);
    },
    floatMenu(ref, x, y) {
      showMenu(x, y, ref.kind === "chart"
        ? [
            { label: "Edit chart…", run: () => void editChart(ref.index) },
            { label: "Delete chart", hint: "⌫", run: () => void deleteChart(ref.index) },
          ]
        : [
            { label: "Rotate ↻", run: () => void rotatePicture() },
            { label: "Flip left–right", run: () => void flipPicture("h") },
            { label: "Flip top–bottom", run: () => void flipPicture("v") },
            { label: "Crop…", run: () => void cropPicture() },
            { label: "Description for screen readers…", run: () => void pictureText(ref.index) },
            { label: "Delete picture", hint: "⌫", run: () => void deletePicture(ref.index) },
          ], ref.kind === "chart" ? "Chart" : "Picture");
    },
    floatOpen(ref) {
      if (ref.kind === "chart") void editChart(ref.index);
      else void pictureText(ref.index);
    },
    openLink(link) {
      void followLink(link);
    },
    noteHover(text, x, y) {
      showNoteTip(text, x, y);
    },
    cellsMoved(source, row, col) {
      void run(async () => {
        const r = await engine.move(active, source, row, col);
        grid.selectRange({ row: r.r0, col: r.c0 }, { row: r.r1, col: r.c1 });
      }, "Moved the cells. Undo takes it back.");
    },
    zoomed(z) {
      showZoom(z);
    },
    entered(cell, input) {
      void engine.look(active, cell.row, cell.col).then((look) => {
        if (look.wrap && input.length > 0) void run(() => fitRows(cell.row, cell.row, true));
      });
      const url = looksLikeLink(input);
      if (!url || grid.linkAt(cell.row, cell.col)) return;
      void run(() => engine.setLink(active, cellName(cell.row, cell.col), { cellRef: "", target: url, location: "", display: input.trim(), tooltip: "" }));
    },
    filterButton(col, x, y) {
      void filters.open(col, x, y);
    },
    openList(cell, x, y) {
      void openList(cell.row, cell.col, x, y);
    },
  });
  grid.linked = $("formula");
  const editor = grid.editor;
  // function names are suggested while a formula is typed (in the cell or in the formula bar), once the engine has said which it knows
  let functionDocs: FunctionDoc[] = FUNCTION_DOCS;
  void engine.supportedFunctions(FUNCTION_DOCS.map((d) => d.name)).then((known) => {
    const set = new Set(known);
    functionDocs = FUNCTION_DOCS.filter((d) => set.has(d.name));
  }).catch(() => undefined);
  attachSuggest(editor, () => functionDocs);
  attachSuggest($<HTMLInputElement>("formula"), () => functionDocs);
  editor.addEventListener("input", () => ($<HTMLInputElement>("formula").value = editor.value));
  $<HTMLInputElement>("formula").addEventListener("input", (e) => {
    if (grid.isEditing) editor.value = (e.target as HTMLInputElement).value;
  });

  // number format list
  const select = $<HTMLSelectElement>("f-numfmt");
  for (const [label, value] of FORMATS) select.append(new Option(label, value));
  select.append(new Option("Custom", "custom"));
  select.addEventListener("change", () => {
    if (select.value !== "custom") void style("num_fmt", select.value);
  });

  const click = (id: string, f: () => unknown) => $(id).addEventListener("click", () => void f());
  click("b-assist", async () => showAssist());
  click("b-new", newBook);
  click("b-open", pickAndOpen);
  click("b-save", () => save(false));
  click("b-saveas", () => save(true));
  click("b-csv", saveCsv);
  click("b-print", showPrint);
  click("b-keys", showKeys);
  click("e-undo", () => undoRedo("undo"));
  click("e-redo", () => undoRedo("redo"));
  click("e-cut", () => copy(true));
  click("e-copy", () => copy(false));
  click("e-paste", paste);
  click("e-painter", startPainter);
  $("e-pastespecial").addEventListener("click", (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    pasteSpecialMenu(r.left, r.bottom);
  });
  click("f-bold", () => toggle("font.b", "f-bold"));
  click("f-italic", () => toggle("font.i", "f-italic"));
  click("f-underline", () => toggle("font.u", "f-underline"));
  click("f-strike", () => toggle("font.strike", "f-strike"));
  click("f-nofill", () => style("fill.color", ""));
  click("f-autocolor", () => style("font.color", ""));
  click("f-left", () => style("alignment.horizontal", "left"));
  click("f-center", () => style("alignment.horizontal", "center"));
  click("f-right", () => style("alignment.horizontal", "right"));
  click("f-dec-more", () => decimals(1));
  click("f-dec-less", () => decimals(-1));
  click("f-clear", () => run(() => engine.clearFormats(active, sel())));
  click("f-sum", autoSum);
  click("f-wrap", async () => {
    const on = $("f-wrap").getAttribute("aria-pressed") !== "true";
    await style("alignment.wrap_text", String(on));
    const r = sel();
    if (!wholeColumns(r) && !wholeRows(r)) await run(() => fitRows(r.r0, r.r1));
  });
  click("f-vtop", () => style("alignment.vertical", "top"));
  click("f-vmid", () => style("alignment.vertical", "center"));
  click("f-vbot", () => style("alignment.vertical", "bottom"));
  $("f-border").addEventListener("click", (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const item = (label: string, type: string) => ({ label, run: () => void run(() => engine.border(active, sel(), type)) });
    showMenu(r.left, r.bottom, [item("All borders", "All"), item("Outside borders", "Outer"), item("Inside borders", "Inner"), { separator: true }, item("Bottom border", "Bottom"), item("Top border", "Top"), item("Left border", "Left"), item("Right border", "Right"), { separator: true }, item("No border", "None")], "Borders");
  });
  $<HTMLInputElement>("f-fill").addEventListener("input", (e) => void style("fill.color", (e.target as HTMLInputElement).value));
  $<HTMLInputElement>("f-color").addEventListener("input", (e) => void style("font.color", (e.target as HTMLInputElement).value));
  click("s-insrow", () => insertRemove("insert", "row"));
  click("s-delrow", () => insertRemove("remove", "row"));
  click("s-inscol", () => insertRemove("insert", "col"));
  click("s-delcol", () => insertRemove("remove", "col"));
  click("s-fillv", () => fill("down"));
  click("s-fillh", () => fill("right"));
  $("f-cf").addEventListener("click", (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    rulesUi.menu(r.left, r.bottom);
  });
  click("d-filter", () => filters.toggle());
  click("d-clearfilter", () => filters.clear(false));
  click("d-reapply", () => filters.reapply());
  click("d-valid", () => rulesUi.validationDialog(grid.ruleAt(grid.anchor.row, grid.anchor.col)));
  $("f-merge").addEventListener("click", (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    showMenu(r.left, r.bottom, [
      { label: "Merge & centre", run: () => void mergeCells("center") },
      { label: "Merge cells", run: () => void mergeCells("merge") },
      { label: "Merge across (each row)", run: () => void mergeCells("across") },
      { separator: true },
      { label: "Unmerge cells", run: () => void mergeCells("unmerge") },
    ], "Merge");
  });
  click("v-area", async () => pageSetup("area"));
  click("v-noarea", async () => pageSetup("noarea"));
  click("v-pbreak", async () => pageSetup("break"));
  click("v-nopbreak", async () => pageSetup("nobreak"));
  click("v-nopbreaks", async () => pageSetup("nobreaks"));
  click("v-grid", async () => {
    const on = !grid.showsGridlines;
    await engine.setGridlines(active, on);
    grid.setGridlines(on);
    $("v-grid").setAttribute("aria-pressed", String(on));
    setDirty(true);
  });
  click("s-picrot", rotatePicture);
  click("s-piccrop", cropPicture);
  click("s-picfliph", () => flipPicture("h"));
  click("s-picflipv", () => flipPicture("v"));
  click("s-names", () => showNames({ engine, sheets: () => sheets, active: () => active, selection: () => sel(), changed, say: (m, e) => say(m, e) }));
  $("v-freeze").addEventListener("click", (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    showMenu(r.left, r.bottom, [
      { label: "Freeze top row", run: () => void freezePanes("row") },
      { label: "Freeze first column", run: () => void freezePanes("col") },
      { label: "Freeze panes above and left of the selected cell", run: () => void freezePanes("at") },
      { separator: true },
      { label: "Unfreeze panes", run: () => void freezePanes("none") },
    ], "Freeze panes");
  });
  click("v-rowh", rowHeightDialog);
  click("v-colw", columnWidthDialog);
  click("v-hiderows", () => hide("row", true));
  click("v-showrows", () => hide("row", false));
  click("v-hidecols", () => hide("col", true));
  click("v-showcols", () => hide("col", false));
  click("s-link", linkDialog);
  click("s-note", noteDialog);
  click("s-picture", () => $<HTMLInputElement>("pic-input").click());
  $<HTMLInputElement>("pic-input").addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = "";
    if (f) void addPictureFile(f);
  });
  click("s-chart", () => chartMenu());
  click("s-table", makeTable);
  click("s-pivot", makePivot);
  click("d-pivot", refreshPivots);
  click("s-date", () => setNow("date"));
  click("s-time", () => setNow("time"));
  click("d-sortaz", () => sort(true));
  click("d-sortza", () => sort(false));
  click("d-find", () => openFind(false));
  click("find-next", () => findStep(1));
  click("find-prev", () => findStep(-1));
  click("find-all", replaceAll);
  click("find-replace", replaceOne);
  click("find-close", closeFind);
  for (const id of ["find-case", "find-whole", "find-book"]) $(id).addEventListener("change", () => void findAll());
  $("find-text").addEventListener("input", () => void findAll());

  // toolbar tabs
  const tabs = [...document.querySelectorAll<HTMLButtonElement>(".ribbon-tabs [role=tab]")];
  const showTab = (name: string, focus = false) => {
    for (const t of tabs) {
      const on = t.dataset.tab === name;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      const p = document.getElementById(`tab-${t.dataset.tab}`);
      if (p) p.hidden = !on;
      if (on && focus) t.focus();
    }
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => showTab(t.dataset.tab ?? "home"));
    t.addEventListener("keydown", (e) => {
      const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
      if (to === null) return;
      e.preventDefault();
      showTab(tabs[(to + tabs.length) % tabs.length].dataset.tab ?? "home", true);
    });
  });

  // the name box takes a click to select all of it
  $("namebox").addEventListener("focus", (e) => (e.target as HTMLInputElement).select());
  document.addEventListener("keydown", onKey);

const zoomRange = $<HTMLInputElement>("zoom-range");
const zoomVal = $("zoom-val");
zoomRange.addEventListener("input", () => grid.setZoom(Number(zoomRange.value) / 100));
$("zoom-in").addEventListener("click", () => zoomBy(1));
$("zoom-out").addEventListener("click", () => zoomBy(-1));
zoomVal.addEventListener("click", () => grid.setZoom(1));
// pinching on a trackpad (or ctrl + wheel) zooms the sheet, not the page
$("grid").addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    grid.setZoom(grid.zoomLevel * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)));
  },
  { passive: false },
);
  // pasting: the browser's own paste event carries the text
  document.addEventListener("paste", (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT" || grid.isEditing) return;
    const text = e.clipboardData?.getData("text/plain");
    pasteSeen = true;
    if (text) {
      e.preventDefault();
      void pasteText(text);
    }
  });
  document.addEventListener("copy", (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT" || grid.isEditing) return;
    e.preventDefault();
    void copy(false);
  });
  document.addEventListener("cut", (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT" || grid.isEditing) return;
    e.preventDefault();
    void copy(true);
  });
  // dropping a file opens it
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files[0];
    if (!f) return;
    if (f.type.startsWith("image/")) void addPictureFile(f);
    else void openFile(f);
  });
  $<HTMLInputElement>("file-input").addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = "";
    if (f) void openFile(f);
  });
  window.addEventListener("beforeunload", (e) => {
    if (doc.dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  // files opened from Finder or the Dock
  window.launchQueue?.setConsumer(async (params) => {
    const h = params.files[0];
    if (h) {
      launchedWithFile = true;
      await openFile(await h.getFile(), h);
    }
  });
  setupPwa($("badge"), $<HTMLButtonElement>("b-install"), say, showUpdate);
}

/** The page was started by opening a file from Finder: that file is shown, not the backup. */
let launchedWithFile = false;

async function start(): Promise<void> {
  setup();
  renderTabs();
  try {
    const opened = await engine.newBook();
    sheets = opened.sheets;
    renderTabs();
    await grid.setSheet(0);
    refreshTitle();
    say("Ready. Type into a cell, open a file with Open or drop one on the page. Press ⌘/ for the keyboard shortcuts.");
  } catch (e) {
    say(`The calculation engine did not start: ${message(e)}`, true);
    return;
  }
  const params = new URLSearchParams(location.search);
  if (params.has("open")) void pickAndOpen();
  try {
    const saved = await loadBackup();
    if (saved && !launchedWithFile) {
      const when = new Date(saved.savedAt).toLocaleString();
      const r = await ask("Unsaved work was found", [`“${saved.name}” was open and had changes that were not saved (backed up ${when}). Restore it?`], [
        { label: "Discard it", value: "no" },
        { label: "Restore it", value: "yes", primary: true },
      ]);
      if (r === "yes") {
        let opened;
        try {
          opened = await engine.restore(saved.bytes);
        } catch {
          // a backup made by an older version of the program may not be readable by this one
          await clearBackup();
          say("The backup could not be read (it was made by an older version of this program), so it was removed.", true);
          return;
        }
        await show(opened, { name: saved.name, handle: null, dirty: true });
        say(`Restored unsaved work from ${when}. Save it to keep it.`);
      } else await clearBackup();
    }
  } catch {
    /* no backup available */
  }
}

void start();
void parseCell;
