// The worker: holds the open workbook and the calculation engine so that the page never freezes.
/// <reference lib="webworker" />
import init, { Model } from "./engine-wasm/wasm.js";
import wasmUrl from "./engine-wasm/wasm_bg.wasm?url";
import { decode, guessSeparator, parse, stringify } from "./csv";
import type { Block, Deco, Kind, Look, Opened, SheetInfo } from "./engine";
import { maxOf } from "./numbers";
import { fixMedia } from "./mediafix";
import { makeObjectOps } from "./objects";
import { makeSheetOps } from "./sheetops";
import { makeExtraOps } from "./extraops";
import { makeFilterOps } from "./filterops";
import { makeLayoutOps } from "./layoutops";
import { makeRuleOps } from "./ruleops";
import { DEFAULT_PRINT } from "./paging";
import { type PrintInfo, readPrint, writePrint } from "./printxlsx";
import type { Range } from "./refs";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let model: Model | null = null;
let ready: Promise<unknown> | null = null;
let clip: { sheet: number; range: [number, number, number, number]; data: never; text: string } | null = null;

const MAX_ROWS = 1_048_576;
const KIND: Record<number, Kind> = { 1: 1, 2: 2, 4: 3, 16: 4 };

function m(): Model {
  if (!model) throw new Error("No workbook is open.");
  return model;
}

function sheetsOf(): SheetInfo[] {
  return (m().getWorksheetsProperties() as { name: string; state: string; color?: string }[]).map((s) => ({ name: s.name, hidden: s.state !== "visible", color: s.color || undefined }));
}

const area = (sheet: number, r: Range) => ({ sheet, row: r.r0 + 1, column: r.c0 + 1, width: r.c1 - r.c0 + 1, height: r.r1 - r.r0 + 1 });

function fresh(next: Model, note = ""): Opened {
  model = next;
  clip = null;
  return { sheets: sheetsOf(), note };
}

/** Rebuilds the workbook from its own bytes so that building it cell by cell leaves nothing to undo. */
function withoutHistory(x: Model): Model {
  const bytes = x.toBytes();
  x.free();
  return Model.from_bytes(bytes, "en");
}

function openCsv(name: string, bytes: Uint8Array): Opened {
  const text = decode(bytes);
  const sep = guessSeparator(text);
  const rows = parse(text, sep);
  const x = new Model(name, "en", "UTC", "en");
  x.pauseEvaluation();
  const rs: number[] = [];
  const cs: number[] = [];
  const inputs: string[] = [];
  let cols = 0;
  rows.forEach((row, r) => {
    cols = Math.max(cols, row.length);
    row.forEach((v, c) => {
      if (v !== "") {
        rs.push(r + 1);
        cs.push(c + 1);
        inputs.push(v);
      }
    });
  });
  if (inputs.length) x.setCells(0, Int32Array.from(rs), Int32Array.from(cs), inputs);
  x.resumeEvaluation();
  x.evaluate();
  return fresh(withoutHistory(x), `Read as text, fields separated by “${sep === "\t" ? "tab" : sep}”: ${rows.length.toLocaleString()} rows, ${cols} columns.`);
}

const isZip = (b: Uint8Array) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b;

const text = (sheet: number, r: number, c: number) => m().getFormattedCellValue(sheet, r + 1, c + 1);

function matches(s: string, q: string, matchCase: boolean, whole: boolean): boolean {
  const a = matchCase ? s : s.toLowerCase();
  const b = matchCase ? q : q.toLowerCase();
  return whole ? a === b : a.includes(b);
}

function replaceIn(s: string, q: string, by: string, matchCase: boolean, whole: boolean): string {
  if (whole) return matches(s, q, matchCase, true) ? by : s;
  const esc = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return s.replace(new RegExp(esc, matchCase ? "g" : "gi"), () => by);
}

const ops: Record<string, (...a: never[]) => unknown> = {
  newBook: () => fresh(new Model("Book1", "en", "UTC", "en")),
  open: async (name: string, bytes: Uint8Array) => {
    if (!isZip(bytes) && /\.(xlsx|xlsm)$/i.test(name)) throw new Error("This is not a valid .xlsx file (it is not an Excel workbook, or it is damaged).");
    if (isZip(bytes)) {
      const fixed = await fixMedia(bytes);
      bytes = fixed.bytes;
      let opened = fresh(Model.fromXlsx(bytes, name.replace(/\.[^.]+$/, ""), "en", "UTC", "en"));
      const print = await readPrint(bytes);
      if (print.tabColors?.some(Boolean)) {
        // the engine does not read tab colours from a file: they are set now, and are not an Undo step
        print.tabColors.forEach((c, i) => c && m().setSheetColor(i, c as never));
        model = withoutHistory(m());
        opened = { ...opened, sheets: sheetsOf() };
      }
      if (fixed.converted) opened = { ...opened, note: `${opened.note} ${fixed.converted} picture${fixed.converted === 1 ? " was" : "s were"} in WebP or BMP form and ${fixed.converted === 1 ? "was" : "were"} turned into PNG.`.trim() };
      return { ...opened, print };
    }
    return openCsv(name, bytes);
  },
  restore: (bytes: Uint8Array) => fresh(Model.from_bytes(bytes, "en")),
  snapshot: () => m().toBytes(),
  xlsx: async (print?: PrintInfo) => {
    m().fixTableHeadings();
    const bytes = m().toXlsx();
    const tabColors = (m().getWorksheetsProperties() as { color?: string }[]).map((s) => s.color || undefined);
    // Excel allows no sheet-level filter on a table (a table has its own): those are left out
    const onTable = (sheet: number, r: Range) =>
      (m().getTables(sheet) as unknown as { reference: string }[]).some((t) => {
        const a = /([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(t.reference);
        if (!a) return false;
        const col = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        return r.r0 <= Number(a[4]) - 1 && r.r1 >= Number(a[2]) - 1 && r.c0 <= col(a[3]) && r.c1 >= col(a[1]);
      });
    const filters = print?.filters?.filter((f) => !onTable(f.sheet, f.range));
    return writePrint(bytes, { ...(print ?? { sheets: [], options: { ...DEFAULT_PRINT } }), tabColors, filters });
  },
  csv: (sheet: number) => {
    const [rows, cols] = m().getUsedExtent(sheet);
    const out: string[][] = [];
    for (let r = 0; r < rows; r++) {
      const row: string[] = [];
      for (let c = 0; c < cols; c++) row.push(text(sheet, r, c));
      while (row.length && row[row.length - 1] === "") row.pop();
      out.push(row);
    }
    return "﻿" + stringify(out);
  },
  sheets: () => sheetsOf(),
  stats: (sheet: number, r: Range) => {
    const x = m();
    const [er, ec] = x.getUsedExtent(sheet);
    const r1 = Math.min(r.r1, er - 1);
    const c1 = Math.min(r.c1, ec - 1);
    let count = 0;
    let nums = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    if (r1 >= r.r0) {
      for (let c = r.c0; c <= c1; c++) {
        const v = x.getColumnValues(sheet, c + 1, r.r0 + 1, r1 + 1);
        v.kinds.forEach((k, i) => {
          if (k !== 0) count++;
          if (k === 1) {
            nums++;
            sum += v.numbers[i];
            min = Math.min(min, v.numbers[i]);
            max = Math.max(max, v.numbers[i]);
          }
        });
      }
    }
    return { count, nums, sum, min: nums ? min : 0, max: nums ? max : 0 };
  },
  extent: (sheet: number) => {
    const [rows, cols] = m().getUsedExtent(sheet);
    return { rows, cols };
  },
  window: (sheet: number, r0: number, c0: number, r1: number, c1: number): Block => {
    r0 = Math.max(0, r0);
    c0 = Math.max(0, c0);
    r1 = Math.min(MAX_ROWS - 1, r1);
    const texts: string[] = [];
    const kinds: Kind[] = [];
    const x = m();
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const t = x.getFormattedCellValue(sheet, r + 1, c + 1);
        texts.push(t);
        kinds.push(t === "" ? 0 : (KIND[x.getCellType(sheet, r + 1, c + 1)] ?? 2));
      }
    }
    const w = x.getStyleWindow(sheet, r0 + 1, c0 + 1, r1 + 1, c1 + 1) as { indices: number[]; looks: Look[]; deco?: Deco[] };
    return { sheet, r0, c0, r1, c1, texts, kinds, styles: w.indices, looks: w.looks, deco: w.deco ?? [] };
  },
  widths: (sheet: number, count: number) => {
    const w: number[] = [];
    for (let c = 0; c < count; c++) w.push(m().getColumnWidth(sheet, c + 1));
    return w;
  },
  content: (sheet: number, row: number, col: number) => m().getCellContent(sheet, row + 1, col + 1),
  look: (sheet: number, row: number, col: number) => m().getLook(sheet, row + 1, col + 1),
  set: (sheet: number, row: number, col: number, input: string) => m().setUserInput(sheet, row + 1, col + 1, input),
  clear: (sheet: number, r: Range) => m().rangeClearContents(sheet, r.r0 + 1, r.c0 + 1, r.r1 + 1, r.c1 + 1),
  border: (sheet: number, r: Range, type: string) =>
    m().setAreaWithBorder(area(sheet, r), { item: { style: "thin", color: "#000000" }, type } as never),
  clearFormats: (sheet: number, r: Range) => m().rangeClearFormatting(sheet, r.r0 + 1, r.c0 + 1, r.r1 + 1, r.c1 + 1),
  style: (sheet: number, r: Range, path: string, value: string) => m().updateRangeStyle(area(sheet, r), path, value),
  undo: () => {
    m().undo();
    return { undo: m().canUndo(), redo: m().canRedo() };
  },
  redo: () => {
    m().redo();
    return { undo: m().canUndo(), redo: m().canRedo() };
  },
  history: () => ({ undo: m().canUndo(), redo: m().canRedo() }),
  insert: (sheet: number, kind: string, at: number, count: number) => (kind === "row" ? m().insertRows(sheet, at + 1, count) : m().insertColumns(sheet, at + 1, count)),
  remove: (sheet: number, kind: string, at: number, count: number) => (kind === "row" ? m().deleteRows(sheet, at + 1, count) : m().deleteColumns(sheet, at + 1, count)),
  setWidth: (sheet: number, c0: number, c1: number, width: number) => m().setColumnsWidth(sheet, c0 + 1, c1 + 1, width),
  /** Fills the cells of `r` on to row (or column) `to` (0-based), up or down (or left or right), continuing series like Excel does. */
  fillTo: (sheet: number, r: Range, direction: "rows" | "cols", to: number) => {
    if (direction === "rows") m().autoFillRows(area(sheet, r), to + 1);
    else m().autoFillColumns(area(sheet, r), to + 1);
  },
  /** Which of these function names this engine knows (a name it does not know gives #NAME?). */
  supportedFunctions: (names: string[]) => {
    const scratch = new Model("probe", "en", "UTC", "en");
    const known = names.filter((n) => {
      scratch.setUserInput(0, 1, 1, `=${n}()`);
      return scratch.getFormattedCellValue(0, 1, 1) !== "#NAME?";
    });
    scratch.free();
    return known;
  },
  freeze: (sheet: number, rows: number, cols: number) => m().setFrozen(sheet, rows, cols),
  frozen: (sheet: number) => ({ rows: m().getFrozenRowsCount(sheet), cols: m().getFrozenColumnsCount(sheet) }),
  copy: (sheet: number, r: Range) => {
    const x = m();
    x.setSelectedSheet(sheet);
    x.setSelectedCell(r.r0 + 1, r.c0 + 1);
    x.setSelectedRange(r.r0 + 1, r.c0 + 1, r.r1 + 1, r.c1 + 1);
    const c = x.copyToClipboard() as unknown as { data: never; sheet: number; range: [number, number, number, number] };
    const rows: string[][] = [];
    const [er, ec] = x.getUsedExtent(sheet);
    for (let row = r.r0; row <= Math.min(r.r1, Math.max(er - 1, r.r0)); row++) {
      const line: string[] = [];
      for (let col = r.c0; col <= Math.min(r.c1, Math.max(ec - 1, r.c0)); col++) line.push(row < er && col < ec ? text(sheet, row, col) : "");
      rows.push(line);
    }
    const t = stringify(rows, "\t").replace(/\r\n/g, "\n").replace(/\n$/, "");
    clip = { sheet, range: [r.r0 + 1, r.c0 + 1, r.r1 + 1, r.c1 + 1], data: c.data, text: t };
    return t;
  },
  paste: (sheet: number, row: number, col: number, t: string, cut: boolean) => {
    const x = m();
    if (clip && clip.text === t) {
      x.setSelectedSheet(sheet);
      x.setSelectedCell(row + 1, col + 1);
      x.pasteFromClipboard(clip.sheet, clip.range, clip.data, cut);
      const h = clip.range[2] - clip.range[0];
      const w = clip.range[3] - clip.range[1];
      if (cut) clip = null;
      return { r0: row, c0: col, r1: row + h, c1: col + w };
    }
    const rows = parse(t.replace(/\r?\n$/, ""), "\t");
    if (!rows.length) return null;
    x.pasteGrid({ sheet, row: row + 1, column: col + 1, width: 1, height: 1 }, rows);
    return { r0: row, c0: col, r1: row + rows.length - 1, c1: col + maxOf(rows.map((r) => r.length)) - 1 };
  },
  /** Moves cells to another place on the sheet like cut and paste, without touching the copied cells. */
  move: (sheet: number, r: Range, row: number, col: number) => {
    const x = m();
    const saved = clip;
    x.setSelectedSheet(sheet);
    x.setSelectedCell(r.r0 + 1, r.c0 + 1);
    x.setSelectedRange(r.r0 + 1, r.c0 + 1, r.r1 + 1, r.c1 + 1);
    const c = x.copyToClipboard() as unknown as { data: never };
    x.setSelectedCell(row + 1, col + 1);
    x.pasteFromClipboard(sheet, [r.r0 + 1, r.c0 + 1, r.r1 + 1, r.c1 + 1], c.data, true);
    clip = saved;
    return { r0: row, c0: col, r1: row + r.r1 - r.r0, c1: col + r.c1 - r.c0 };
  },
  /** Pastes what was copied in the app with only some of it: its values, formulas, formats, or turned on its side. */
  pasteSpecial: (sheet: number, r: Range, kind: string, transpose: boolean) => {
    if (!clip) throw new Error("Copy some cells in this workbook first: Paste special works on cells copied here.");
    const x = m();
    x.setSelectedSheet(sheet);
    x.setSelectedCell(r.r0 + 1, r.c0 + 1);
    x.pasteSpecial(clip.sheet, clip.range, clip.data, kind, transpose, area(sheet, r));
    const h = clip.range[2] - clip.range[0];
    const wd = clip.range[3] - clip.range[1];
    return { r0: r.r0, c0: r.c0, r1: r.r0 + (transpose ? wd : h), c1: r.c0 + (transpose ? h : wd) };
  },
  fill: (sheet: number, r: Range, direction: string) => {
    if (direction === "down") m().autoFillRows(area(sheet, { ...r, r1: r.r0 }), r.r1 + 1);
    else m().autoFillColumns(area(sheet, { ...r, c1: r.c0 }), r.c1 + 1);
  },
  sort: (sheet: number, r: Range, key: number, ascending: boolean, header: boolean) => {
    const x = m();
    const first = r.r0 + (header ? 1 : 0);
    if (r.r1 <= first) return;
    const v = x.getColumnValues(sheet, key + 1, first + 1, r.r1 + 1);
    const n = r.r1 - first + 1;
    const idx = Array.from({ length: n }, (_, i) => i);
    const rank = (i: number) => (v.kinds[i] === 0 ? 9 : v.kinds[i] === 1 ? 0 : v.kinds[i] === 2 ? 1 : v.kinds[i] === 3 ? 2 : 3);
    idx.sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra === 9 || rb === 9) return ra === rb ? a - b : ra === 9 ? 1 : -1; // empty cells stay last either way
      let d = ra - rb;
      if (d === 0) d = ra === 0 || ra === 2 ? v.numbers[a] - v.numbers[b] : ra === 1 ? v.texts[a].toLowerCase().localeCompare(v.texts[b].toLowerCase()) : 0;
      return d === 0 ? a - b : ascending ? d : -d;
    });
    x.sortRows({ sheet, row: first + 1, column: r.c0 + 1, width: r.c1 - r.c0 + 1, height: n }, Int32Array.from(idx));
  },
  find: (query: string, matchCase: boolean, whole: boolean, values: boolean, sheet: number | null) => {
    const x = m();
    const out: { sheet: number; row: number; col: number }[] = [];
    const sheets = sheet === null ? sheetsOf().map((_, i) => i) : [sheet];
    for (const s of sheets) {
      const [rows, cols] = x.getUsedExtent(s);
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const t = values ? text(s, r, c) : x.getCellContent(s, r + 1, c + 1);
          if (t !== "" && matches(t, query, matchCase, whole)) {
            out.push({ sheet: s, row: r, col: c });
            if (out.length >= 50000) return out;
          }
        }
    }
    return out;
  },
  replaceAll: (query: string, by: string, matchCase: boolean, whole: boolean, sheet: number | null) => {
    const x = m();
    const rs: number[] = [];
    const cs: number[] = [];
    const inputs: string[] = [];
    let changed = 0;
    for (const s of sheet === null ? sheetsOf().map((_, i) => i) : [sheet]) {
      const [rows, cols] = x.getUsedExtent(s);
      rs.length = cs.length = inputs.length = 0;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const t = x.getCellContent(s, r + 1, c + 1);
          if (t === "" || !matches(t, query, matchCase, whole)) continue;
          const next = replaceIn(t, query, by, matchCase, whole);
          if (next !== t) {
            rs.push(r + 1);
            cs.push(c + 1);
            inputs.push(next);
          }
        }
      if (inputs.length) x.setCells(s, Int32Array.from(rs), Int32Array.from(cs), inputs);
      changed += inputs.length;
    }
    return changed;
  },
  addSheet: () => {
    m().newSheet();
    return sheetsOf();
  },
  renameSheet: (i: number, name: string) => {
    m().renameSheet(i, name);
    return sheetsOf();
  },
  deleteSheet: (i: number) => {
    m().deleteSheet(i);
    return sheetsOf();
  },
  duplicateSheet: (i: number) => {
    m().duplicateSheet(i);
    return sheetsOf();
  },
  edge: (sheet: number, row: number, col: number, dr: number, dc: number) => {
    const x = m();
    const [er, ec] = x.getUsedExtent(sheet);
    const filled = (r: number, c: number) => r >= 0 && c >= 0 && r < MAX_ROWS && c < 16384 && x.getCellContent(sheet, r + 1, c + 1) !== "";
    const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < MAX_ROWS && c < 16384;
    if (!inside(row + dr, col + dc)) return { row, col };
    let r = row + dr;
    let c = col + dc;
    const here = filled(row, col);
    const next = filled(r, c);
    if (here && next) {
      while (inside(r + dr, c + dc) && filled(r + dr, c + dc)) {
        r += dr;
        c += dc;
      }
    } else {
      while (inside(r + dr, c + dc) && !filled(r, c) && r <= Math.max(er, row) + 1 && c <= Math.max(ec, col) + 1) {
        r += dr;
        c += dc;
      }
      if (!filled(r, c)) {
        r = dr > 0 ? Math.min(MAX_ROWS - 1, Math.max(er - 1, row)) : dr < 0 ? 0 : r;
        c = dc > 0 ? Math.min(16383, Math.max(ec - 1, col)) : dc < 0 ? 0 : c;
        if (dr !== 0 && dc === 0) c = col;
        if (dc !== 0 && dr === 0) r = row;
      }
    }
    return { row: r, col: c };
  },
  region: (sheet: number, row: number, col: number) => {
    const x = m();
    const [er, ec] = x.getUsedExtent(sheet);
    const filled = (r: number, c: number) => r >= 0 && c >= 0 && r < er && c < ec && x.getCellContent(sheet, r + 1, c + 1) !== "";
    if (!filled(row, col)) return null;
    let [r0, r1, c0, c1] = [row, row, col, col];
    const rowHas = (r: number) => {
      for (let c = Math.max(0, c0 - 1); c <= c1 + 1; c++) if (filled(r, c)) return true;
      return false;
    };
    const colHas = (c: number) => {
      for (let r = Math.max(0, r0 - 1); r <= r1 + 1; r++) if (filled(r, c)) return true;
      return false;
    };
    for (let grew = true; grew; ) {
      grew = false;
      if (r0 > 0 && rowHas(r0 - 1)) (r0--, (grew = true));
      if (r1 < er - 1 && rowHas(r1 + 1)) (r1++, (grew = true));
      if (c0 > 0 && colHas(c0 - 1)) (c0--, (grew = true));
      if (c1 < ec - 1 && colHas(c1 + 1)) (c1++, (grew = true));
    }
    return { r0, c0, r1, c1 };
  },
};

Object.assign(ops, makeObjectOps(m, () => sheetsOf().map((s) => s.name)), makeRuleOps(m), makeLayoutOps(m), makeFilterOps(m), makeExtraOps(m), makeSheetOps(m));

ctx.onmessage = async (e: MessageEvent<{ id: number; op: string; args: unknown[] }>) => {
  const { id, op, args } = e.data;
  try {
    ready ??= init({ module_or_path: wasmUrl });
    await ready;
    const fn = ops[op];
    if (!fn) throw new Error(`Unknown request: ${op}`);
    const value = await (fn as (...a: unknown[]) => unknown)(...args);
    ctx.postMessage({ id, ok: true, value }, value instanceof Uint8Array ? [value.buffer] : []);
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
