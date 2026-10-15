// The page's side of the calculation engine: every call is sent to a Web Worker, which holds the workbook.
import type { ChartDef, ChartKind, SeriesData } from "./chartdraw";
import type { Criteria } from "./filter";
import type { Anchor, Link, Note, PictureInfo } from "./extras";
import type { Layout } from "./layoutops";
import type { PivotLayout } from "./pivot";
import type { CfRuleInput, CfView, Validation, ValidationResult } from "./rules";
import type { PictureLook } from "./picdraw";
import type { PrintInfo, ReadPrint } from "./printxlsx";
import type { NameInfo } from "./sheetops";
import type { Range } from "./refs";

export interface Look {
  fill: string;
  color: string;
  b: boolean;
  i: boolean;
  u: boolean;
  strike: boolean;
  sz: number;
  name: string;
  h: string;
  v: string;
  wrap: boolean;
  fmt: string;
  bl: { s: string; c: string };
  br: { s: string; c: string };
  bt: { s: string; c: string };
  bb: { s: string; c: string };
}

/** 0 empty, 1 number, 2 text, 3 logical, 4 error. */
export type Kind = 0 | 1 | 2 | 3 | 4;

/** What conditional formatting adds to one cell: a colour-scale fill, a data bar, an icon or a rating. */
export interface Deco {
  /** Position of the cell in the window (row by row). */
  i: number;
  fill?: string;
  bar?: { positive: string; negative: string; gradient: boolean; value: number; axis: number; show: boolean };
  icon?: { icon: string; color: string; show: boolean };
  rating?: { icon: string; count: number; max: number; color: string; show: boolean };
}

export interface Block {
  sheet: number;
  r0: number;
  c0: number;
  r1: number;
  c1: number;
  texts: string[];
  kinds: Kind[];
  styles: number[];
  looks: Look[];
  deco: Deco[];
}

export interface SheetInfo {
  name: string;
  hidden: boolean;
  /** The colour of the sheet's tab, "#RRGGBB". */
  color?: string;
}

export interface Opened {
  sheets: SheetInfo[];
  note: string;
  /** What an opened .xlsx file says about printing. */
  print?: ReadPrint;
}

export interface Match {
  sheet: number;
  row: number;
  col: number;
}

export class Engine {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private next = 1;
  private pending = new Map<number, { ok: (v: never) => void; fail: (e: Error) => void }>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; value?: unknown; error?: string }>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.ok) p.ok(e.data.value as never);
      else p.fail(new Error(e.data.error));
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.fail(new Error(e.message));
      this.pending.clear();
    };
  }

  private call<T>(op: string, ...args: unknown[]): Promise<T> {
    return new Promise<T>((ok, fail) => {
      const id = this.next++;
      this.pending.set(id, { ok: ok as (v: never) => void, fail });
      this.worker.postMessage({ id, op, args });
    });
  }

  newBook = () => this.call<Opened>("newBook");
  open = (name: string, bytes: Uint8Array) => this.call<Opened>("open", name, bytes);
  restore = (bytes: Uint8Array) => this.call<Opened>("restore", bytes);
  snapshot = () => this.call<Uint8Array>("snapshot");
  xlsx = (print?: PrintInfo) => this.call<Uint8Array>("xlsx", print);
  csv = (sheet: number) => this.call<string>("csv", sheet);
  sheets = () => this.call<SheetInfo[]>("sheets");
  stats = (sheet: number, r: Range) => this.call<{ count: number; nums: number; sum: number; min: number; max: number }>("stats", sheet, r);
  window = (sheet: number, r0: number, c0: number, r1: number, c1: number) => this.call<Block>("window", sheet, r0, c0, r1, c1);
  widths = (sheet: number, count: number) => this.call<number[]>("widths", sheet, count);
  content = (sheet: number, row: number, col: number) => this.call<string>("content", sheet, row, col);
  look = (sheet: number, row: number, col: number) => this.call<Look>("look", sheet, row, col);
  set = (sheet: number, row: number, col: number, input: string) => this.call<void>("set", sheet, row, col, input);
  clear = (sheet: number, r: Range) => this.call<void>("clear", sheet, r);
  style = (sheet: number, r: Range, path: string, value: string) => this.call<void>("style", sheet, r, path, value);
  border = (sheet: number, r: Range, type: string) => this.call<void>("border", sheet, r, type);
  clearFormats = (sheet: number, r: Range) => this.call<void>("clearFormats", sheet, r);
  undo = () => this.call<{ undo: boolean; redo: boolean }>("undo");
  redo = () => this.call<{ undo: boolean; redo: boolean }>("redo");
  history = () => this.call<{ undo: boolean; redo: boolean }>("history");
  insert = (sheet: number, kind: "row" | "col", at: number, count: number) => this.call<void>("insert", sheet, kind, at, count);
  remove = (sheet: number, kind: "row" | "col", at: number, count: number) => this.call<void>("remove", sheet, kind, at, count);
  setWidth = (sheet: number, c0: number, c1: number, width: number) => this.call<void>("setWidth", sheet, c0, c1, width);
  copy = (sheet: number, r: Range) => this.call<string>("copy", sheet, r);
  paste = (sheet: number, row: number, col: number, text: string, cut: boolean) => this.call<Range | null>("paste", sheet, row, col, text, cut);
  fill = (sheet: number, r: Range, direction: "down" | "right") => this.call<void>("fill", sheet, r, direction);
  sort = (sheet: number, r: Range, key: number, ascending: boolean, header: boolean) => this.call<void>("sort", sheet, r, key, ascending, header);
  find = (query: string, matchCase: boolean, whole: boolean, values: boolean, sheet: number | null) => this.call<Match[]>("find", query, matchCase, whole, values, sheet);
  replaceAll = (query: string, by: string, matchCase: boolean, whole: boolean, sheet: number | null) => this.call<number>("replaceAll", query, by, matchCase, whole, sheet);
  addSheet = () => this.call<SheetInfo[]>("addSheet");
  renameSheet = (i: number, name: string) => this.call<SheetInfo[]>("renameSheet", i, name);
  deleteSheet = (i: number) => this.call<SheetInfo[]>("deleteSheet", i);
  duplicateSheet = (i: number) => this.call<SheetInfo[]>("duplicateSheet", i);
  extent = (sheet: number) => this.call<{ rows: number; cols: number }>("extent", sheet);
  edge = (sheet: number, row: number, col: number, dr: number, dc: number) => this.call<Cell2>("edge", sheet, row, col, dr, dc);
  region = (sheet: number, row: number, col: number) => this.call<Range | null>("region", sheet, row, col);
  freeze = (sheet: number, rows: number, cols: number) => this.call<void>("freeze", sheet, rows, cols);
  charts = (sheet: number) => this.call<{ def: ChartDef; data: SeriesData[] }[]>("charts", sheet);
  chartData = (sheet: number, def: ChartDef) => this.call<SeriesData[]>("chartData", sheet, def);
  makeChart = (sheet: number, r: Range, kind: ChartKind) => this.call<number>("makeChart", sheet, r, kind);
  saveChart = (sheet: number, index: number, def: ChartDef) => this.call<void>("saveChart", sheet, index, def);
  removeChart = (sheet: number, index: number) => this.call<void>("removeChart", sheet, index);
  tables = (sheet: number) => this.call<TableInfo[]>("tables", sheet);
  makeTable = (sheet: number, r: Range) => this.call<string>("makeTable", sheet, r);
  removeTable = (name: string) => this.call<void>("removeTable", name);
  tableOptions = (name: string, newName: string, style: string, rowStripes: boolean, columnStripes: boolean, firstColumn: boolean, lastColumn: boolean, filterButtons: boolean) =>
    this.call<void>("tableOptions", name, newName, style, rowStripes, columnStripes, firstColumn, lastColumn, filterButtons);
  pivots = (sheet: number) => this.call<PivotInfo[]>("pivots", sheet);
  fields = (sheet: number, r: Range) => this.call<string[]>("fields", sheet, r);
  makePivot = (sheet: number, r: Range, layout: PivotLayout) => this.call<number>("makePivot", sheet, r, layout);
  refreshPivots = (sheet: number) => this.call<number>("refreshPivots", sheet);
  filterValues = (sheet: number, col: number, r0: number, r1: number) => this.call<{ values: { v: string; n: number }[]; truncated: boolean }>("filterValues", sheet, col, r0, r1);
  applyFilter = (sheet: number, r0: number, r1: number, columns: [number, Criteria][]) => this.call<{ shown: number; total: number }>("applyFilter", sheet, r0, r1, columns);
  notes = (sheet: number) => this.call<Note[]>("notes", sheet);
  setNote = (sheet: number, cell: string, text: string, author: string) => this.call<void>("setNote", sheet, cell, text, author);
  links = (sheet: number) => this.call<Link[]>("links", sheet);
  setLink = (sheet: number, range: string, link: Link | null) => this.call<void>("setLink", sheet, range, link);
  pictures = (sheet: number) => this.call<PictureInfo[]>("pictures", sheet);
  pictureData = (sheet: number, index: number) => this.call<Uint8Array>("pictureData", sheet, index);
  addPicture = (sheet: number, place: Anchor & { name: string; description: string; format: string }, data: Uint8Array) => this.call<number>("addPicture", sheet, place, data);
  setPicturePlace = (sheet: number, index: number, place: Anchor & { name: string; description: string; format: string }) => this.call<void>("setPicturePlace", sheet, index, place);
  setPictureLook = (sheet: number, index: number, look: PictureLook) => this.call<void>("setPictureLook", sheet, index, look);
  removePicture = (sheet: number, index: number) => this.call<void>("removePicture", sheet, index);
  layout = (sheet: number, columns: number) => this.call<Layout>("layout", sheet, columns);
  setRowsHeight = (sheet: number, r0: number, r1: number, height: number) => this.call<void>("setRowsHeight", sheet, r0, r1, height);
  hideRows = (sheet: number, r0: number, r1: number, hidden: boolean) => this.call<void>("hideRows", sheet, r0, r1, hidden);
  hideCols = (sheet: number, c0: number, c1: number, hidden: boolean) => this.call<void>("hideCols", sheet, c0, c1, hidden);
  merge = (sheet: number, r: Range) => this.call<void>("merge", sheet, r);
  unmerge = (sheet: number, r: Range) => this.call<void>("unmerge", sheet, r);
  cfList = (sheet: number) => this.call<CfView[]>("cfList", sheet);
  cfAdd = (sheet: number, range: string, rule: CfRuleInput) => this.call<void>("cfAdd", sheet, range, rule);
  cfUpdate = (sheet: number, index: number, range: string, rule: CfRuleInput) => this.call<void>("cfUpdate", sheet, index, range, rule);
  cfDelete = (sheet: number, index: number) => this.call<void>("cfDelete", sheet, index);
  cfMove = (sheet: number, index: number, up: boolean) => this.call<void>("cfMove", sheet, index, up);
  cfClear = (sheet: number) => this.call<number>("cfClear", sheet);
  validations = (sheet: number) => this.call<Validation[]>("validations", sheet);
  setValidation = (sheet: number, range: string, rule: Validation | null) => this.call<void>("setValidation", sheet, range, rule);
  validate = (sheet: number, row: number, col: number, input: string) => this.call<ValidationResult>("validate", sheet, row, col, input);
  validationList = (sheet: number, row: number, col: number) => this.call<string[]>("validationList", sheet, row, col);
  move = (sheet: number, r: Range, row: number, col: number) => this.call<Range>("move", sheet, r, row, col);
  pasteSpecial = (sheet: number, r: Range, kind: string, transpose: boolean) => this.call<Range>("pasteSpecial", sheet, r, kind, transpose);
  supportedFunctions = (names: string[]) => this.call<string[]>("supportedFunctions", names);
  fillTo = (sheet: number, r: Range, direction: "rows" | "cols", to: number) => this.call<void>("fillTo", sheet, r, direction, to);
  names = () => this.call<NameInfo[]>("names");
  addName = (name: string, scope: number | null, formula: string) => this.call<void>("addName", name, scope, formula);
  deleteName = (name: string, scope: number | null) => this.call<void>("deleteName", name, scope);
  tabColor = (sheet: number, color: string) => this.call<void>("tabColor", sheet, color);
  hideSheet = (sheet: number) => this.call<void>("hideSheet", sheet);
  unhideSheet = (sheet: number) => this.call<void>("unhideSheet", sheet);
  gridlines = (sheet: number) => this.call<boolean>("gridlines", sheet);
  setGridlines = (sheet: number, on: boolean) => this.call<void>("setGridlines", sheet, on);
  frozen = (sheet: number) => this.call<{ rows: number; cols: number }>("frozen", sheet);
}

export interface Cell2 {
  row: number;
  col: number;
}

export interface TableInfo {
  name: string;
  reference: string;
  styleInfo: { name: string | null; showRowStripes: boolean; showColumnStripes: boolean; showFirstColumn: boolean; showLastColumn: boolean };
  filterButtons: boolean;
}

export interface PivotInfo {
  name: string;
  source: string;
  definition: string;
  row: number;
  column: number;
  rows: number;
  columns: number;
}
