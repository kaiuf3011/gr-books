// The page's side of the calculation engine: every call is sent to a Web Worker, which holds the workbook.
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
}

export interface SheetInfo {
  name: string;
  hidden: boolean;
}

export interface Opened {
  sheets: SheetInfo[];
  note: string;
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
  xlsx = () => this.call<Uint8Array>("xlsx");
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
  frozen = (sheet: number) => this.call<{ rows: number; cols: number }>("frozen", sheet);
}

export interface Cell2 {
  row: number;
  col: number;
}
