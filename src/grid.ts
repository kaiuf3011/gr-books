// The grid: draws only the cells in view on a canvas, so a million rows scroll smoothly. Native scrollbars come
// from a scroller element whose content has the full size of the sheet.
import { drawPicture, radians, sourceRect, turnPoint } from "./picdraw";
import { type ChartDef, type ChartColors, type SeriesData, drawChart } from "./chartdraw";
import type { Block, Deco, Engine, Kind, Look, TableInfo } from "./engine";
import type { Anchor, Link, Note, PictureInfo } from "./extras";
import { ask } from "./dialog";
import { lineHeight, wrapLines } from "./wrap";
import type { Validation } from "./rules";
import { rects } from "./rules";
import { type Cell, type Range, MAX_COLS, MAX_ROWS, clamp, colName, normalize, parseRange } from "./refs";

export const HEADER_W = 54;
export const HEADER_H = 26;
export const ROW_H = 22;
const DEFAULT_W = 90;
const LOADED_COLS = 512;
const PAD = 5;
const EMU = 9525;
/** On a Mac Ctrl-click is a right click, so only ⌘ follows a link there; elsewhere Ctrl does. */
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const followKey = (e: { metaKey: boolean; ctrlKey: boolean }) => e.metaKey || (e.ctrlKey && !IS_MAC);
const MIN_CHART = 80;
const TABLE_BLUE = "#4472c4";

export const GLYPHS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowRight: "→",
  ArrowDown: "↓",
  ArrowAngleUp: "↗",
  ArrowAngleDown: "↘",
  Circle: "●",
  TriangleUp: "▲",
  TriangleDown: "▼",
  TriangleUpFilled: "▲",
  TriangleDownFilled: "▼",
  FlatRectangle: "▬",
  Rhombus: "◆",
  Flag: "⚑",
  Check: "✔",
  Cross: "✖",
  Exclamation: "!",
  Star: "★",
  Heart: "♥",
  ThumbsUp: "👍",
  ThumbsDown: "👎",
};

/** A part of the sheet drawn on its own: where it is, which cells it shows, and the rectangle of the page it fills. */
interface Pane {
  key: string;
  r0: number;
  r1: number;
  c0: number;
  c1: number;
  /** Whether it scrolls up and down, and sideways. */
  sr: boolean;
  sc: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Loaded = Block & { decoMap: Map<number, Deco> };

export interface PlacedChart {
  def: ChartDef;
  data: SeriesData[];
}

/** A picture on the sheet, with the decoded image once it is ready. */
export interface PlacedPicture {
  info: PictureInfo;
  bitmap: ImageBitmap | null;
}

/** A chart or a picture floating over the sheet. */
export interface FloatRef {
  kind: "chart" | "picture";
  index: number;
}

interface Palette {
  bg: string;
  grid: string;
  text: string;
  header: string;
  headerText: string;
  headerActive: string;
  accent: string;
  error: string;
  link: string;
}

/** A rounded box as the current path (roundRect is not in every browser that is still around). */
function roundedBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function palette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => css.getPropertyValue(n).trim();
  return { bg: v("--cell-bg"), grid: v("--grid-line"), text: v("--text"), header: v("--header-bg"), headerText: v("--header-text"), headerActive: v("--header-active"), accent: v("--accent"), error: v("--error"), link: v("--link") || "#0563c1" };
}

export interface GridEvents {
  /** The zoom changed (1 = 100%). */
  zoomed?(zoom: number): void;
  select(cell: Cell, range: Range): void;
  /** A cell was typed into. */
  changed(): void;
  editing(on: boolean): void;
  error(message: string): void;
  columnResized(c0: number, c1: number, width: number): void;
  rowResized(r0: number, r1: number, height: number): void;
  /** The fill handle was dragged: fill the cells of `source` on to row `to` (down or up) or column `to` (right or left). */
  /** Selected cells were dragged by their border to a new place (its top left corner). */
  cellsMoved?(source: Range, row: number, col: number): void;
  fillDragged(source: Range, direction: "rows" | "cols", to: number): void;
  /** The bottom edge of a row number was double-clicked: make the row as tall as its text needs. */
  rowFit(row: number): void;
  contextMenu(x: number, y: number): void;
  /** A chart or picture was selected (or none: null). */
  floatSelected(ref: FloatRef | null): void;
  /** A chart or picture was moved or resized by hand. */
  floatMoved(ref: FloatRef, anchor: Anchor): void;
  floatMenu(ref: FloatRef, x: number, y: number): void;
  floatOpen(ref: FloatRef): void;
  /** A link was followed (⌘ or Ctrl and a click). */
  openLink(link: Link): void;
  /** The pointer is over a cell with a note (text) or left it (null); (x, y) is where the pointer is on the page. */
  noteHover(text: string | null, x: number, y: number): void;
  /** Something was typed into a cell and written. */
  entered(cell: Cell, input: string): void;
  /** The arrow of a list cell was pressed; (x, y) is the bottom left of the cell on the page. */
  openList(cell: Cell, x: number, y: number): void;
  /** A filter button was pressed; (x, y) is the bottom left of the heading cell on the page. */
  filterButton(col: number, x: number, y: number): void;
}

export class Grid {
  private readonly scroller = document.createElement("div");
  private readonly spacer = document.createElement("div");
  private readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;
  readonly editor = document.createElement("input");
  private widths: number[] = Array(MAX_COLS).fill(DEFAULT_W);
  private starts = new Float64Array(MAX_COLS + 1);
  private pal = palette();
  private dpr = window.devicePixelRatio || 1;
  private zoom = 1;
  private gridlines = true;
  private pageMarks: { rows: number[]; cols: number[]; area: Range | null } = { rows: [], cols: [], area: null };
  private width = 0;
  private height = 0;
  private frame = 0;
  private blocks = new Map<string, Block>();
  /** Heights (in pixels) of the rows that are not the default; 0 means hidden. */
  private rowOver = new Map<number, number>();
  private spRows: number[] = [];
  private spCum: number[] = [];
  private frozenRows = 0;
  private frozenCols = 0;
  private merges: Range[] = [];
  private rowResizing: { row: number; startY: number; startH: number; first: number; last: number } | null = null;
  private inflight = false;
  private version = 0;
  private stale = false;
  private sheet = 0;
  anchor: Cell = { row: 0, col: 0 };
  cursor: Cell = { row: 0, col: 0 };
  private selecting = false;
  private resizing: { col: number; startX: number; startW: number; first: number; last: number } | null = null;
  private editing: Cell | null = null;
  private marker: Range | null = null;
  /** The cells found by Find, drawn with a tint. */
  private found = new Set<number>();
  private charts: PlacedChart[] = [];
  private tableRects: { r: Range; name: string }[] = [];
  private pictures: PlacedPicture[] = [];
  private floatSel: FloatRef | null = null;
  private links = new Map<number, Link>();
  private notes = new Map<number, string>();
  private hoverNote = -1;
  private rules: { r: Range; v: Validation }[] = [];
  private validating = false;
  private moveDrag: { source: Range; grab: Cell; preview: Range; moved: boolean } | null = null;
  private fillDrag: { source: Range; preview: Range; direction: "rows" | "cols"; to: number } | null = null;
  private filter: { row: number; c0: number; c1: number; active: Set<number> } | null = null;
  private drag: { ref: FloatRef; mode: "move" | "size"; x: number; y: number; anchor: Anchor; moved: boolean } | null = null;
  locked = false;
  /** Another input that edits the same text (the formula bar); moving focus to it keeps the edit. */
  linked: HTMLElement | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly engine: Engine,
    private readonly events: GridEvents,
  ) {
    host.classList.add("grid-host");
    this.scroller.className = "grid-scroller";
    this.scroller.tabIndex = 0;
    this.scroller.setAttribute("role", "grid");
    this.scroller.setAttribute("aria-label", "Spreadsheet");
    this.spacer.className = "grid-spacer";
    this.scroller.append(this.spacer);
    this.canvas.className = "grid-canvas";
    this.editor.className = "grid-editor";
    this.editor.hidden = true;
    this.editor.spellcheck = false;
    this.editor.autocomplete = "off";
    this.editor.setAttribute("aria-label", "Cell editor");
    host.append(this.scroller, this.canvas, this.editor);
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot draw the grid (no 2D canvas).");
    this.ctx = ctx;
    this.layoutColumns();
    this.scroller.addEventListener("scroll", () => {
      this.clearNoteHover();
      this.redraw();
    });
    this.scroller.addEventListener("pointerleave", () => this.clearNoteHover());
    this.scroller.addEventListener("pointerdown", (e) => this.onDown(e));
    this.scroller.addEventListener("pointermove", (e) => this.onMove(e));
    this.scroller.addEventListener("pointerup", () => this.onUp());
    this.scroller.addEventListener("dblclick", (e) => this.onDouble(e));
    this.scroller.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const h = this.hit(e);
      const fl = this.floatAt(e);
      if (fl !== null) {
        this.selectFloat(fl);
        this.events.floatMenu(fl, e.clientX, e.clientY);
        return;
      }
      if (h?.cell && !this.inSelection(h.cell)) this.select(h.cell);
      this.events.contextMenu(e.clientX, e.clientY);
    });
    this.editor.addEventListener("keydown", (e) => this.onEditorKey(e));
    this.editor.addEventListener("blur", (e) => {
      if (this.editing && e.relatedTarget !== this.linked) this.commit();
    });
    new ResizeObserver(() => this.resize()).observe(host);
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.refreshColors());
    this.resize();
  }

  private clearNoteHover(): void {
    if (this.hoverNote === -1) return;
    this.hoverNote = -1;
    this.events.noteHover(null, 0, 0);
  }

  refreshColors(): void {
    this.pal = palette();
    this.redraw();
  }

  // ----- layout -----

  private layoutColumns(): void {
    for (let c = 0; c < MAX_COLS; c++) this.starts[c + 1] = this.starts[c] + this.widths[c];
    this.spacer.style.width = `${Math.round((HEADER_W + this.starts[MAX_COLS]) * this.zoom)}px`;
    this.spacer.style.height = `${Math.round((HEADER_H + this.rowTop(MAX_ROWS)) * this.zoom)}px`;
  }

  /** The distance from the top of the sheet to the top of a row (a row number up to the end of the sheet). */
  private rowTop(r: number): number {
    let lo = 0;
    let hi = this.spRows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.spRows[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return r * ROW_H + (lo > 0 ? this.spCum[lo - 1] : 0);
  }

  private rowH(r: number): number {
    return this.rowOver.get(r) ?? ROW_H;
  }

  /** The row at a distance from the top of the sheet. */
  private rowAt(y: number): number {
    let lo = 0;
    let hi = MAX_ROWS - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.rowTop(mid) <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** Sets the rows that are not the default height (0 = hidden), the frozen panes and the merged cells of the sheet. */
  setLayout(rows: Map<number, number>, frozen: { rows: number; cols: number }, merges: Range[]): void {
    this.rowOver = rows;
    this.spRows = [...rows.keys()].sort((a, b) => a - b);
    let sum = 0;
    this.spCum = this.spRows.map((r) => (sum += (rows.get(r) ?? ROW_H) - ROW_H));
    this.frozenRows = frozen.rows;
    this.frozenCols = frozen.cols;
    this.merges = merges;
    this.layoutColumns();
    this.redraw();
  }

  get frozen(): { rows: number; cols: number } {
    return { rows: this.frozenRows, cols: this.frozenCols };
  }

  /** The merged range that holds a cell, if any. */
  mergeAt(row: number, col: number): Range | undefined {
    return this.merges.find((m) => row >= m.r0 && row <= m.r1 && col >= m.c0 && col <= m.c1);
  }

  /** Replaces the widths of the first columns (after an undo, or hiding columns). */
  setWidths(w: number[]): void {
    for (let c = 0; c < w.length; c++) this.widths[c] = w[c];
    this.layoutColumns();
    this.redraw();
  }

  private colAt(x: number): number {
    let lo = 0;
    let hi = MAX_COLS - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid] <= x) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    const z = this.zoom;
    this.width = this.host.clientWidth / z;
    this.height = this.host.clientHeight / z;
    this.canvas.width = Math.max(1, Math.floor(this.host.clientWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.host.clientHeight * this.dpr));
    this.canvas.style.width = `${this.host.clientWidth}px`;
    this.canvas.style.height = `${this.host.clientHeight}px`;
    this.redraw();
  }

  /** Shows or hides the lines between cells. */
  setGridlines(on: boolean): void {
    this.gridlines = on;
    this.redraw();
  }

  get showsGridlines(): boolean {
    return this.gridlines;
  }

  /** The manual page breaks (a row or column number each) and the print area, drawn as dashed lines. */
  setPageMarks(rows: number[], cols: number[], area: Range | null): void {
    this.pageMarks = { rows, cols, area };
    this.redraw();
  }

  /** The zoom factor (1 = 100%). Everything inside the grid is measured at 100% and scaled when it is drawn. */
  get zoomLevel(): number {
    return this.zoom;
  }

  setZoom(z: number): void {
    z = clamp(Math.round(z * 100) / 100, 0.25, 4);
    if (z === this.zoom) return;
    const v = this.view();
    this.zoom = z;
    this.layoutColumns();
    this.scroller.scrollLeft = v.x * z;
    this.scroller.scrollTop = v.y * z;
    this.resize();
    this.events.zoomed?.(z);
  }

  /** The position of a mouse event inside the grid, at 100%. */
  private pt(e: { clientX: number; clientY: number }): { px: number; py: number } {
    const rect = this.scroller.getBoundingClientRect();
    return { px: (e.clientX - rect.left) / this.zoom, py: (e.clientY - rect.top) / this.zoom };
  }

  /** The place on screen (in page pixels) of a point of the grid at 100%. */
  private screen(x: number, y: number): { x: number; y: number } {
    const rect = this.scroller.getBoundingClientRect();
    return { x: rect.left + x * this.zoom, y: rect.top + y * this.zoom };
  }

  private view() {
    const z = this.zoom;
    return { x: this.scroller.scrollLeft / z, y: this.scroller.scrollTop / z, w: this.scroller.clientWidth / z - HEADER_W, h: this.scroller.clientHeight / z - HEADER_H };
  }

  /** Where a column starts on the page; the frozen columns do not scroll. */
  private colX(c: number, sx: number): number {
    return HEADER_W + this.starts[c] - (c < this.frozenCols ? 0 : sx);
  }
  private rowY(r: number, sy: number): number {
    return HEADER_H + this.rowTop(r) - (r < this.frozenRows ? 0 : sy);
  }
  private colEnd(c: number, sx: number): number {
    return this.colX(c, sx) + this.widths[c];
  }
  private rowEnd(r: number, sy: number): number {
    return this.rowY(r, sy) + this.rowH(r);
  }
  /** The place on the page of a distance from the left (or top) of the sheet. */
  private pageX(x: number, sx: number): number {
    return HEADER_W + x - (x < this.starts[this.frozenCols] ? 0 : sx);
  }
  private pageY(y: number, sy: number): number {
    return HEADER_H + y - (y < this.rowTop(this.frozenRows) ? 0 : sy);
  }
  /** The distance from the left (or top) of the sheet of a place on the page (given without the headers). */
  private sheetX(px: number, sx: number): number {
    return px < this.starts[this.frozenCols] ? px : px + sx;
  }
  private sheetY(py: number, sy: number): number {
    return py < this.rowTop(this.frozenRows) ? py : py + sy;
  }

  /** Shows a sheet of the open workbook, from the top left. */
  async setSheet(index: number): Promise<void> {
    this.sheet = index;
    this.cancel();
    this.anchor = this.cursor = { row: 0, col: 0 };
    this.blocks.clear();
    this.setLayout(new Map(), { rows: 0, cols: 0 }, []);
    this.found.clear();
    this.scroller.scrollTop = this.scroller.scrollLeft = 0;
    try {
      const w = await this.engine.widths(index, LOADED_COLS);
      this.widths = [...w, ...Array(MAX_COLS - w.length).fill(DEFAULT_W)];
      this.layoutColumns();
    } catch (e) {
      this.events.error(String(e));
    }
    this.events.select(this.anchor, this.range);
    this.redraw();
  }

  get sheetIndex(): number {
    return this.sheet;
  }

  rowHeight(r: number): number {
    return this.rowH(r);
  }

  columnWidth(c: number): number {
    return this.widths[c];
  }

  setColumnWidth(c0: number, c1: number, w: number): void {
    for (let c = c0; c <= c1; c++) this.widths[c] = w;
    this.layoutColumns();
    this.redraw();
  }

  /** The cells have changed: read them again. */
  invalidate(): void {
    this.version++;
    this.stale = true;
    this.redraw();
  }

  setFound(cells: { row: number; col: number }[]): void {
    this.found = new Set(cells.map((c) => c.row * MAX_COLS + c.col));
    this.redraw();
  }

  setMarker(r: Range | null): void {
    this.marker = r;
    this.redraw();
  }

  focus(): void {
    this.scroller.focus({ preventScroll: true });
  }

  /** The selected cells, widened to hold every merged range they touch. */
  get range(): Range {
    let r = normalize(this.anchor, this.cursor);
    for (let grew = this.merges.length > 0; grew; ) {
      grew = false;
      for (const m of this.merges) {
        const touches = m.r0 <= r.r1 && m.r1 >= r.r0 && m.c0 <= r.c1 && m.c1 >= r.c0;
        if (touches && (m.r0 < r.r0 || m.r1 > r.r1 || m.c0 < r.c0 || m.c1 > r.c1)) {
          r = { r0: Math.min(r.r0, m.r0), c0: Math.min(r.c0, m.c0), r1: Math.max(r.r1, m.r1), c1: Math.max(r.c1, m.c1) };
          grew = true;
        }
      }
    }
    return r;
  }

  get isEditing(): boolean {
    return this.editing !== null;
  }

  get editText(): string {
    return this.editor.value;
  }

  // ----- selection -----

  private inSelection(c: Cell): boolean {
    const r = this.range;
    return c.row >= r.r0 && c.row <= r.r1 && c.col >= r.c0 && c.col <= r.c1;
  }

  select(cell: Cell, extend = false): void {
    if (this.floatSel) this.selectFloat(null);
    const c = { row: clamp(cell.row, 0, MAX_ROWS - 1), col: clamp(cell.col, 0, MAX_COLS - 1) };
    if (extend) this.cursor = c;
    else {
      const m = this.mergeAt(c.row, c.col);
      this.anchor = this.cursor = m ? { row: m.r0, col: m.c0 } : c;
    }
    this.reveal(extend ? this.cursor : this.anchor);
    this.events.select(this.anchor, this.range);
    this.redraw();
  }

  /** The cell a move of (dr, dc) cells leads to: merged ranges count as one cell, hidden rows and columns are skipped. */
  step(from: Cell, dr: number, dc: number): Cell {
    const m = this.mergeAt(from.row, from.col);
    let row = m ? (dr > 0 ? m.r1 : dr < 0 ? m.r0 : from.row) : from.row;
    let col = m ? (dc > 0 ? m.c1 : dc < 0 ? m.c0 : from.col) : from.col;
    row = clamp(row + dr, 0, MAX_ROWS - 1);
    col = clamp(col + dc, 0, MAX_COLS - 1);
    const sr = Math.sign(dr) || 1;
    const sc = Math.sign(dc) || 1;
    if (dr !== 0) {
      while (this.rowH(row) === 0 && row + sr >= 0 && row + sr < MAX_ROWS) row += sr;
      while (this.rowH(row) === 0 && row - sr >= 0 && row - sr < MAX_ROWS) row -= sr;
    }
    if (dc !== 0) {
      while (this.widths[col] === 0 && col + sc >= 0 && col + sc < MAX_COLS) col += sc;
      while (this.widths[col] === 0 && col - sc >= 0 && col - sc < MAX_COLS) col -= sc;
    }
    return { row, col };
  }

  selectRange(a: Cell, b: Cell): void {
    if (this.floatSel) this.selectFloat(null);
    this.anchor = a;
    this.cursor = b;
    this.events.select(this.anchor, this.range);
    this.redraw();
  }

  selectAll(): void {
    this.selectRange({ row: 0, col: 0 }, { row: MAX_ROWS - 1, col: MAX_COLS - 1 });
  }

  /** Scrolls so that a cell is in view (the frozen rows and columns are always in view). */
  reveal(c: Cell): void {
    const s = this.scroller;
    const v = this.view();
    const fh = this.rowTop(this.frozenRows);
    const fw = this.starts[this.frozenCols];
    if (c.row >= this.frozenRows) {
      const top = this.rowTop(c.row) - fh;
      const bottom = this.rowTop(c.row + 1) - fh;
      if (top < v.y) s.scrollTop = top * this.zoom;
      else if (bottom > v.y + v.h - fh) s.scrollTop = (bottom - (v.h - fh)) * this.zoom;
    }
    if (c.col >= this.frozenCols) {
      const left = this.starts[c.col] - fw;
      const right = this.starts[c.col + 1] - fw;
      if (left < v.x) s.scrollLeft = left * this.zoom;
      else if (right > v.x + v.w - fw) s.scrollLeft = (right - (v.w - fw)) * this.zoom;
    }
  }

  /** Cells in a page. */
  pageRows(): number {
    return Math.max(1, Math.floor((this.view().h - this.rowTop(this.frozenRows)) / ROW_H) - 1);
  }

  // ----- charts and tables -----

  setObjects(charts: PlacedChart[], tables: TableInfo[]): void {
    this.charts = charts;
    this.tableRects = tables.flatMap((t) => {
      const r = parseRange(t.reference.includes("!") ? t.reference.split("!").pop()! : t.reference);
      return r ? [{ r, name: t.name }] : [];
    });
    const sel = this.floatSel;
    if (sel && sel.kind === "chart" && sel.index >= charts.length) this.selectFloat(null);
    this.redraw();
  }

  setPictures(list: PlacedPicture[]): void {
    this.pictures = list;
    const sel = this.floatSel;
    if (sel && sel.kind === "picture" && sel.index >= list.length) this.selectFloat(null);
    this.redraw();
  }

  /** Links and notes of the sheet, to show them (blue underlined text, a red corner). */
  setLinksAndNotes(links: Link[], notes: Note[]): void {
    const cells = (ref: string): [number, number, number, number] | null => {
      const m = /^\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(ref.trim());
      if (!m) return null;
      const col = (t: string) => [...t.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const r0 = Number(m[2]) - 1;
      const c0 = col(m[1]);
      return [r0, c0, Number(m[4] ?? m[2]) - 1, col(m[3] ?? m[1])];
    };
    this.links = new Map();
    let budget = 100_000;
    for (const l of links) {
      const r = cells(l.cellRef);
      if (!r) continue;
      for (let row = r[0]; row <= r[2] && budget > 0; row++) for (let col = r[1]; col <= r[3] && budget > 0; col++, budget--) this.links.set(row * MAX_COLS + col, l);
    }
    this.notes = new Map();
    for (const n of notes) {
      const r = cells(n.cellRef);
      if (r) this.notes.set(r[0] * MAX_COLS + r[1], n.text);
    }
    this.redraw();
  }

  linkAt(row: number, col: number): Link | undefined {
    return this.links.get(row * MAX_COLS + col);
  }

  noteAt(row: number, col: number): string | undefined {
    return this.notes.get(row * MAX_COLS + col);
  }

  /** The corners for a rectangle of `w` by `h` pixels whose top left is the top left of a cell. */
  anchorAt(row: number, col: number, w: number, h: number): Anchor {
    const a = this.place({ fromCol: 0, fromRow: 0, fromColOff: 0, fromRowOff: 0, toCol: 0, toRow: 0, toColOff: 0, toRowOff: 0 }, this.starts[clamp(col, 0, MAX_COLS - 1)], this.rowTop(clamp(row, 0, MAX_ROWS - 1)), w, h);
    return a;
  }

  /** Shows filter buttons on a heading row (null takes them away); `active` are the columns that are filtering. */
  setFilter(f: { row: number; c0: number; c1: number; active: number[] } | null): void {
    this.filter = f ? { row: f.row, c0: f.c0, c1: f.c1, active: new Set(f.active) } : null;
    this.redraw();
  }

  /** Whether a point of the heading row is on a filter button, and which column's. */
  private filterColAt(h: { cell: Cell; header: string | null }, e: { clientX: number; clientY: number }): number | null {
    const f = this.filter;
    if (!f || h.header || h.cell.row !== f.row || h.cell.col < f.c0 || h.cell.col > f.c1) return null;
    const x = this.sheetX(this.pt(e).px - HEADER_W, this.view().x);
    return x >= this.starts[h.cell.col + 1] - 20 ? h.cell.col : null;
  }

  setValidations(list: Validation[]): void {
    this.rules = list.flatMap((v) => rects(v.range).map((r) => ({ r, v })));
    this.redraw();
  }

  /** The data validation of a cell, if it has one. */
  ruleAt(row: number, col: number): Validation | undefined {
    return this.rules.find((x) => row >= x.r.r0 && row <= x.r.r1 && col >= x.r.c0 && col <= x.r.c1)?.v;
  }

  /** Whether the active cell shows a list arrow. */
  private listArrow(): boolean {
    const a = this.anchor;
    const v = this.ruleAt(a.row, a.col);
    return !!v && v.kind === "list" && v.showDropdown && !this.editing && this.range.r0 === this.range.r1 && this.range.c0 === this.range.c1;
  }

  /** Opens the list of the active cell (⌥↓ or its arrow). */
  openActiveList(): void {
    if (!this.listArrow()) return;
    const v = this.view();
    const a = this.anchor;
    const at = this.screen(this.colX(a.col, v.x), this.rowEnd(a.row, v.y));
    this.events.openList(a, at.x, at.y);
  }

  get selectedFloat(): FloatRef | null {
    return this.floatSel;
  }

  selectFloat(ref: FloatRef | null): void {
    const a = this.floatSel;
    if (a === ref || (a && ref && a.kind === ref.kind && a.index === ref.index)) return;
    this.floatSel = ref;
    this.events.floatSelected(ref);
    this.redraw();
  }

  /** The chart's place in the sheet, in pixels from the top left of cell A1. */
  private chartBox(d: Anchor) {
    const x0 = this.starts[clamp(d.fromCol, 0, MAX_COLS - 1)] + d.fromColOff / EMU;
    const y0 = this.rowTop(clamp(d.fromRow, 0, MAX_ROWS - 1)) + d.fromRowOff / EMU;
    const x1 = this.starts[clamp(d.toCol, 0, MAX_COLS - 1)] + d.toColOff / EMU;
    const y1 = this.rowTop(clamp(d.toRow, 0, MAX_ROWS - 1)) + d.toRowOff / EMU;
    // a chart is at least MIN_CHART across; a picture may be as small as its image
    const min = "series" in d ? MIN_CHART : 8;
    return { x: x0, y: y0, w: Math.max(min, x1 - x0), h: Math.max(min, y1 - y0) };
  }

  /** Puts a chart at a place given in pixels (from the top left of cell A1). */
  private place<T extends Anchor>(d: T, x: number, y: number, w: number, h: number): T {
    const at = (px: number) => {
      const c = this.colAt(Math.max(0, px));
      return { c, off: Math.round((Math.max(0, px) - this.starts[c]) * EMU) };
    };
    const row = (py: number) => {
      const r = this.rowAt(Math.max(0, py));
      return { r, off: Math.round((Math.max(0, py) - this.rowTop(r)) * EMU) };
    };
    const a = at(x);
    const b = at(x + w);
    const c = row(y);
    const e = row(y + h);
    return { ...d, fromCol: a.c, fromColOff: a.off, toCol: b.c, toColOff: b.off, fromRow: c.r, fromRowOff: c.off, toRow: e.r, toRowOff: e.off };
  }

  /** The chart or picture under a point of the page, the top one first (pictures lie over charts). */
  private floatAt(e: { clientX: number; clientY: number }): FloatRef | null {
    const { px, py } = this.pt(e);
    if (px < HEADER_W || py < HEADER_H) return null;
    const v = this.view();
    const inside = (a: Anchor, angle = 0) => {
      const b = this.chartBox(a);
      const x = this.pageX(b.x, v.x);
      const y = this.pageY(b.y, v.y);
      // a turned picture is hit where it is drawn: the point is turned back into the picture's own frame
      const t = angle ? turnPoint(px - (x + b.w / 2), py - (y + b.h / 2), -angle) : { x: px - (x + b.w / 2), y: py - (y + b.h / 2) };
      return Math.abs(t.x) <= b.w / 2 && Math.abs(t.y) <= b.h / 2;
    };
    for (let i = this.pictures.length - 1; i >= 0; i--) if (inside(this.pictures[i].info, radians(this.pictures[i].info))) return { kind: "picture", index: i };
    for (let i = this.charts.length - 1; i >= 0; i--) if (inside(this.charts[i].def)) return { kind: "chart", index: i };
    return null;
  }

  private anchorOf(ref: FloatRef): Anchor {
    return ref.kind === "chart" ? this.charts[ref.index].def : this.pictures[ref.index].info;
  }

  private tableAt(r: number, c: number) {
    for (const t of this.tableRects) if (r >= t.r.r0 && r <= t.r.r1 && c >= t.r.c0 && c <= t.r.c1) return t;
    return undefined;
  }

  /** Which pane a chart belongs to: the one that holds its top left corner. */
  private chartPane(b: { x: number; y: number }): string {
    const left = b.x < this.starts[this.frozenCols];
    const top = b.y < this.rowTop(this.frozenRows);
    return left && top ? "corner" : left ? "left" : top ? "top" : "main";
  }

  private paintCharts(v: { x: number; y: number }, pane: string): void {
    const { ctx, pal: p } = this;
    const colors: ChartColors = { bg: p.bg, text: p.text, grid: p.grid, accent: p.accent };
    const visible = (a: Anchor) => {
      const b = this.chartBox(a);
      if (this.chartPane(b) !== pane) return null;
      const x = this.pageX(b.x, v.x);
      const y = this.pageY(b.y, v.y);
      if (x > this.width || y > this.height || x + b.w < HEADER_W || y + b.h < HEADER_H) return null;
      return { x, y, w: b.w, h: b.h };
    };
    // the frame of a selected chart or picture; a turned picture's frame turns with it
    const frame = (box: { x: number; y: number; w: number; h: number }, angle = 0) => {
      ctx.save();
      if (angle) {
        ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
        ctx.rotate(angle);
        ctx.translate(-box.x - box.w / 2, -box.y - box.h / 2);
      }
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(box.x, box.y, box.w, box.h);
      ctx.fillStyle = p.accent;
      ctx.fillRect(box.x + box.w - 6, box.y + box.h - 6, 10, 10);
      ctx.restore();
    };
    const sel = this.floatSel;
    this.charts.forEach((ch, i) => {
      const box = visible(ch.def);
      if (!box) return;
      drawChart(ctx, ch.def, ch.data, box.x, box.y, box.w, box.h, colors);
      if (sel && sel.kind === "chart" && sel.index === i) frame(box);
    });
    this.pictures.forEach((pic, i) => {
      const box = visible(pic.info);
      if (!box) return;
      if (pic.bitmap) drawPicture(ctx, pic.bitmap, pic.info, box.x, box.y, box.w, box.h);
      else {
        ctx.fillStyle = p.header;
        ctx.fillRect(box.x, box.y, box.w, box.h);
        ctx.strokeStyle = p.grid;
        ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
      }
      if (sel && sel.kind === "picture" && sel.index === i) frame(box, radians(pic.info));
    });
  }

  /** The cell under a point of the page, and what part of the grid it is. */
  private hit(e: { clientX: number; clientY: number }) {
    const { px, py } = this.pt(e);
    const v = this.view();
    const x = this.sheetX(px - HEADER_W, v.x);
    const y = this.sheetY(py - HEADER_H, v.y);
    if (px > this.width || py > this.height) return null;
    const col = this.colAt(Math.max(0, x));
    const row = this.rowAt(Math.max(0, y));
    const header = px < HEADER_W && py < HEADER_H ? "all" : py < HEADER_H ? "col" : px < HEADER_W ? "row" : null;
    let edge: number | null = null;
    let redge: number | null = null;
    if (header === "col") {
      for (const c of [col, col - 1]) {
        if (c >= 0 && Math.abs(this.starts[c + 1] - x) <= 4) edge = c;
      }
    }
    if (header === "row") {
      for (const r of [row, row - 1]) {
        if (r >= 0 && Math.abs(this.rowTop(r + 1) - y) <= 3) redge = r;
      }
    }
    return { cell: { row, col }, header, edge, redge };
  }

  /** Whether a point is on the fill handle (the small square at the corner of the selection). */
  private onFillHandle(e: { clientX: number; clientY: number }): boolean {
    if (this.locked || this.editing) return false;
    const r = this.range;
    if (r.r1 >= MAX_ROWS - 1 || r.c1 >= MAX_COLS - 1) return false;
    const v = this.view();
    const hx = this.colEnd(r.c1, v.x);
    const hy = this.rowEnd(r.r1, v.y);
    const { px, py } = this.pt(e);
    return px > HEADER_W && py > HEADER_H && Math.abs(px - hx) <= 5 && Math.abs(py - hy) <= 5;
  }

  /** Whether a point is on the border of the selection, where it can be grabbed and moved. */
  private onBorder(e: { clientX: number; clientY: number }): boolean {
    if (this.locked || this.editing) return false;
    const r = this.range;
    if (r.r1 >= MAX_ROWS - 1 || r.c1 >= MAX_COLS - 1) return false;
    const v = this.view();
    const x0 = this.colX(r.c0, v.x);
    const y0 = this.rowY(r.r0, v.y);
    const x1 = this.colEnd(r.c1, v.x);
    const y1 = this.rowEnd(r.r1, v.y);
    const { px, py } = this.pt(e);
    if (px <= HEADER_W || py <= HEADER_H) return false;
    const t = 3;
    const outer = px >= x0 - t && px <= x1 + t && py >= y0 - t && py <= y1 + t;
    const inner = px > x0 + t && px < x1 - t && py > y0 + t && py < y1 - t;
    return outer && !inner && !this.onFillHandle(e);
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0 || this.locked) return;
    const h = this.hit(e);
    if (!h) return;
    if (this.editing) this.commit();
    this.focus();
    e.preventDefault();
    if (this.onFillHandle(e)) {
      const source = this.range;
      this.fillDrag = { source, preview: source, direction: "rows", to: source.r1 };
      this.scroller.setPointerCapture(e.pointerId);
      return;
    }
    if (!h.header && this.floatAt(e) === null && this.onBorder(e)) {
      this.moveDrag = { source: this.range, grab: h.cell, preview: this.range, moved: false };
      this.scroller.setPointerCapture(e.pointerId);
      return;
    }
    const fcol = this.floatAt(e) === null ? this.filterColAt(h, e) : null;
    if (fcol !== null) {
      const v = this.view();
      const at = this.screen(this.colX(fcol, v.x), this.rowEnd(h.cell.row, v.y));
      this.events.filterButton(fcol, at.x, at.y);
      return;
    }
    if (!h.header && followKey(e) && this.floatAt(e) === null) {
      const link = this.linkAt(h.cell.row, h.cell.col);
      if (link) {
        this.select(h.cell);
        this.events.openLink(link);
        return;
      }
    }
    if (!h.header && this.floatAt(e) === null && this.listArrow() && h.cell.row === this.anchor.row && h.cell.col === this.anchor.col) {
      const x = this.sheetX(this.pt(e).px - HEADER_W, this.view().x);
      if (x >= this.starts[h.cell.col + 1] - 18) {
        this.openActiveList();
        return;
      }
    }
    const fl = h.header ? null : this.floatAt(e);
    if (fl !== null) {
      this.selectFloat(fl);
      const d = this.anchorOf(fl);
      const b = this.chartBox(d);
      const { px: x, py: y } = this.pt(e);
      const bx = this.pageX(b.x, this.view().x);
      const by = this.pageY(b.y, this.view().y);
      const angle = fl.kind === "picture" ? radians(this.pictures[fl.index].info) : 0;
      const t = angle ? turnPoint(x - (bx + b.w / 2), y - (by + b.h / 2), -angle) : { x: x - (bx + b.w / 2), y: y - (by + b.h / 2) };
      const corner = t.x >= b.w / 2 - 12 && t.y >= b.h / 2 - 12;
      this.drag = { ref: fl, mode: corner ? "size" : "move", x: e.clientX, y: e.clientY, anchor: { ...d }, moved: false };
      this.scroller.setPointerCapture(e.pointerId);
      return;
    }
    this.selectFloat(null);
    if (h.edge !== null && e.detail < 2) {
      const sel = this.range;
      const whole = sel.r0 === 0 && sel.r1 >= MAX_ROWS - 1 && h.edge >= sel.c0 && h.edge <= sel.c1;
      this.resizing = { col: h.edge, startX: e.clientX, startW: this.widths[h.edge], first: whole ? sel.c0 : h.edge, last: whole ? sel.c1 : h.edge };
      this.scroller.setPointerCapture(e.pointerId);
      return;
    }
    if (h.redge !== null && e.detail < 2) {
      const sel = this.range;
      const whole = sel.c0 === 0 && sel.c1 >= MAX_COLS - 1 && h.redge >= sel.r0 && h.redge <= sel.r1 && sel.r1 - sel.r0 < 20000;
      this.rowResizing = { row: h.redge, startY: e.clientY, startH: this.rowH(h.redge), first: whole ? sel.r0 : h.redge, last: whole ? sel.r1 : h.redge };
      this.scroller.setPointerCapture(e.pointerId);
      return;
    }
    this.selecting = true;
    if (h.header === "all") this.selectAll();
    else if (h.header === "col") {
      const from = e.shiftKey ? this.anchor.col : h.cell.col;
      this.selectRange({ row: 0, col: from }, { row: MAX_ROWS - 1, col: h.cell.col });
    } else if (h.header === "row") {
      const from = e.shiftKey ? this.anchor.row : h.cell.row;
      this.selectRange({ row: from, col: 0 }, { row: h.cell.row, col: MAX_COLS - 1 });
    } else {
      this.select(h.cell, e.shiftKey);
      this.scroller.setPointerCapture(e.pointerId);
    }
  }

  private onMove(e: PointerEvent): void {
    if (this.moveDrag) {
      const m = this.moveDrag;
      const h = this.hit(e);
      if (!h || h.header) return;
      const s = m.source;
      const dr = clamp(h.cell.row - m.grab.row, -s.r0, MAX_ROWS - 1 - s.r1);
      const dc = clamp(h.cell.col - m.grab.col, -s.c0, MAX_COLS - 1 - s.c1);
      m.preview = { r0: s.r0 + dr, r1: s.r1 + dr, c0: s.c0 + dc, c1: s.c1 + dc };
      m.moved = dr !== 0 || dc !== 0;
      this.redraw();
      return;
    }
    if (this.fillDrag) {
      const f = this.fillDrag;
      const h = this.hit(e);
      if (!h || h.header) return;
      const s = f.source;
      const dr = h.cell.row > s.r1 ? h.cell.row - s.r1 : h.cell.row < s.r0 ? h.cell.row - s.r0 : 0;
      const dc = h.cell.col > s.c1 ? h.cell.col - s.c1 : h.cell.col < s.c0 ? h.cell.col - s.c0 : 0;
      if (dr === 0 && dc === 0) {
        f.preview = s;
        f.to = s.r1;
        f.direction = "rows";
      } else if (Math.abs(dr) >= Math.abs(dc)) {
        f.direction = "rows";
        f.to = h.cell.row;
        f.preview = dr > 0 ? { ...s, r1: h.cell.row } : { ...s, r0: h.cell.row };
      } else {
        f.direction = "cols";
        f.to = h.cell.col;
        f.preview = dc > 0 ? { ...s, c1: h.cell.col } : { ...s, c0: h.cell.col };
      }
      this.redraw();
      return;
    }
    if (this.drag) {
      const d = this.drag;
      let dx = (e.clientX - d.x) / this.zoom;
      let dy = (e.clientY - d.y) / this.zoom;
      if (d.mode === "size" && d.ref.kind === "picture") {
        // the corner of a turned picture is dragged along the picture's own sides
        const own = turnPoint(dx, dy, -radians(this.pictures[d.ref.index].info));
        dx = own.x;
        dy = own.y;
      }
      if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      d.moved = true;
      const b = this.chartBox(d.anchor);
      let w = Math.max(MIN_CHART, b.w + dx);
      let hgt = Math.max(MIN_CHART, b.h + dy);
      const pic = d.ref.kind === "picture" ? this.pictures[d.ref.index] : null;
      if (pic?.bitmap && d.mode === "size") {
        // a picture keeps its shape
        const src = sourceRect(pic.info, pic.bitmap.width, pic.bitmap.height);
        const ratio = src.sh / src.sw;
        w = Math.max(30, b.w + dx);
        hgt = Math.max(30, w * ratio);
      }
      const next = d.mode === "move" ? this.place(d.anchor, b.x + dx, b.y + dy, b.w, b.h) : this.place(d.anchor, b.x, b.y, w, hgt);
      if (d.ref.kind === "chart") this.charts[d.ref.index] = { ...this.charts[d.ref.index], def: { ...this.charts[d.ref.index].def, ...next } };
      else this.pictures[d.ref.index] = { ...this.pictures[d.ref.index], info: { ...this.pictures[d.ref.index].info, ...next } };
      this.redraw();
      return;
    }
    if (this.resizing) {
      const r = this.resizing;
      this.setColumnWidth(r.first, r.last, clamp(Math.round(r.startW + (e.clientX - r.startX) / this.zoom), 12, 800));
      return;
    }
    if (this.rowResizing) {
      const r = this.rowResizing;
      this.setRowHeight(r.first, r.last, clamp(Math.round(r.startH + (e.clientY - r.startY) / this.zoom), 4, 400));
      return;
    }
    const h = this.hit(e);
    const overHandle = this.onFillHandle(e);
    const overLink = !!h && !h.header && followKey(e) && this.linkAt(h.cell.row, h.cell.col) !== undefined;
    this.scroller.style.cursor = overHandle ? "crosshair" : !h?.header && this.onBorder(e) ? "move" : h?.edge != null ? "col-resize" : h?.redge != null ? "row-resize" : overLink ? "pointer" : "";
    const nk = h && !h.header && this.floatAt(e) === null && this.notes.has(h.cell.row * MAX_COLS + h.cell.col) ? h.cell.row * MAX_COLS + h.cell.col : -1;
    if (nk !== this.hoverNote) {
      this.hoverNote = nk;
      this.events.noteHover(nk >= 0 ? (this.notes.get(nk) ?? null) : null, e.clientX, e.clientY);
    }
    if (!this.selecting || !h || h.header) return;
    if (h.cell.row !== this.cursor.row || h.cell.col !== this.cursor.col) this.select(h.cell, true);
  }

  private onUp(): void {
    if (this.moveDrag) {
      const m = this.moveDrag;
      this.moveDrag = null;
      if (m.moved) this.events.cellsMoved?.(m.source, m.preview.r0, m.preview.c0);
      this.redraw();
      return;
    }
    if (this.fillDrag) {
      const f = this.fillDrag;
      this.fillDrag = null;
      const grew = f.preview.r0 !== f.source.r0 || f.preview.r1 !== f.source.r1 || f.preview.c0 !== f.source.c0 || f.preview.c1 !== f.source.c1;
      if (grew) this.events.fillDragged(f.source, f.direction, f.to);
      this.redraw();
      return;
    }
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      if (d.moved) this.events.floatMoved(d.ref, this.anchorOf(d.ref));
      return;
    }
    if (this.resizing) {
      const r = this.resizing;
      this.resizing = null;
      this.events.columnResized(r.first, r.last, this.widths[r.col]);
    }
    if (this.rowResizing) {
      const r = this.rowResizing;
      this.rowResizing = null;
      this.events.rowResized(r.first, r.last, this.rowH(r.row));
    }
    this.selecting = false;
  }

  private onDouble(e: MouseEvent): void {
    const h = this.hit(e);
    if (!h || this.locked) return;
    const fl = h.header ? null : this.floatAt(e);
    if (fl !== null) {
      this.events.floatOpen(fl);
      return;
    }
    if (h.edge !== null) {
      this.events.columnResized(h.edge, h.edge, this.fitWidth(h.edge));
      this.setColumnWidth(h.edge, h.edge, this.fitWidth(h.edge));
      return;
    }
    if (h.redge !== null) {
      this.events.rowFit(h.redge);
      return;
    }
    if (!h.header) this.startEdit(false);
  }

  /** Sets the height of some rows on screen (the workbook is told by the caller). */
  setRowHeight(r0: number, r1: number, h: number): void {
    const map = new Map(this.rowOver);
    for (let r = r0; r <= r1; r++) {
      if (h === ROW_H) map.delete(r);
      else map.set(r, h);
    }
    this.setLayout(map, this.frozen, this.merges);
  }

  /** A width that fits the text in view in a column. */
  private fitWidth(col: number): number {
    const b = this.blocks.get("main");
    if (!b || col < b.c0 || col > b.c1) return DEFAULT_W;
    this.ctx.font = "12px sans-serif";
    let w = 40;
    for (let r = b.r0; r <= b.r1; r++) {
      const t = b.texts[(r - b.r0) * (b.c1 - b.c0 + 1) + (col - b.c0)];
      if (t) w = Math.max(w, this.ctx.measureText(t).width + 2 * PAD + 4);
    }
    return Math.min(500, Math.ceil(w));
  }

  // ----- editing -----

  /** Starts editing the active cell. `replace` starts with an empty editor (typing over); otherwise the cell's content is edited. */
  async startEdit(replace: boolean, first = ""): Promise<void> {
    if (this.locked || this.editing) return;
    const cell = this.anchor;
    this.editing = cell;
    let text = first;
    if (!replace) {
      try {
        text = await this.engine.content(this.sheet, cell.row, cell.col);
      } catch {
        text = "";
      }
    }
    if (this.editing !== cell) return;
    const v = this.view();
    const x = this.colX(cell.col, v.x);
    const y = this.rowY(cell.row, v.y);
    this.editor.style.transformOrigin = "0 0";
    this.editor.style.transform = this.zoom === 1 ? "" : `scale(${this.zoom})`;
    this.editor.style.left = `${x * this.zoom}px`;
    this.editor.style.top = `${y * this.zoom}px`;
    const m = this.mergeAt(cell.row, cell.col);
    this.editor.style.minWidth = `${m ? this.starts[m.c1 + 1] - this.starts[m.c0] : this.widths[cell.col]}px`;
    this.editor.style.height = `${m ? this.rowTop(m.r1 + 1) - this.rowTop(m.r0) : this.rowH(cell.row)}px`;
    this.editor.value = text;
    this.editor.hidden = false;
    this.editor.focus();
    if (replace) this.editor.setSelectionRange(text.length, text.length);
    this.events.editing(true);
  }

  commit(move?: { dr: number; dc: number }): void {
    const cell = this.editing;
    if (!cell || this.validating) return;
    const input = this.editor.value;
    if (this.ruleAt(cell.row, cell.col)) {
      void this.commitChecked(cell, input, move);
      return;
    }
    this.finish(cell, input, move);
  }

  /** Checks an entry against the data validation of its cell before it is written. */
  private async commitChecked(cell: Cell, input: string, move?: { dr: number; dc: number }): Promise<void> {
    this.validating = true;
    let result: { valid: boolean; alert: string; title: string; message: string } = { valid: true, alert: "stop", title: "", message: "" };
    try {
      result = await this.engine.validate(this.sheet, cell.row, cell.col, input);
    } catch {
      /* an entry that cannot be checked is let through */
    }
    if (result.valid) {
      this.validating = false;
      if (this.editing === cell) this.finish(cell, input, move);
      return;
    }
    const stop = result.alert === "stop";
    const choice = await ask(result.title && result.title !== "Microsoft Excel" ? result.title : stop ? "This entry is not allowed" : "Check this entry", [result.message], stop
      ? [{ label: "Discard the entry", value: "discard" }, { label: "Try again", value: "retry", primary: true }]
      : [{ label: "Keep it anyway", value: "keep" }, { label: "Edit it", value: "retry", primary: true }]);
    this.validating = false;
    if (this.editing !== cell) return;
    if (choice === "keep") this.finish(cell, input, move);
    else if (choice === "discard") this.cancel();
    else this.editor.focus();
  }

  private finish(cell: Cell, input: string, move?: { dr: number; dc: number }): void {
    this.editing = null;
    this.editor.hidden = true;
    this.events.editing(false);
    this.focus();
    const next = move ? this.step(cell, move.dr, move.dc) : cell;
    // the selection moves at once; the cell is written (in order, the worker answers one request at a time) in the background
    this.select(next);
    this.engine
      .set(this.sheet, cell.row, cell.col, input)
      .then(() => {
        this.events.changed();
        this.events.entered(cell, input);
        this.invalidate();
      })
      .catch((e) => {
        this.events.error(e instanceof Error ? e.message : String(e));
        this.invalidate();
      });
  }

  cancel(): void {
    if (!this.editing) return;
    this.editing = null;
    this.editor.hidden = true;
    this.events.editing(false);
    this.focus();
  }

  private onEditorKey(e: KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      this.commit({ dr: e.shiftKey ? -1 : 1, dc: 0 });
    } else if (e.key === "Tab") {
      e.preventDefault();
      this.commit({ dr: 0, dc: e.shiftKey ? -1 : 1 });
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.cancel();
    }
  }

  // ----- drawing -----

  redraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private look(b: Block, r: number, c: number): Look | undefined {
    return b.looks[b.styles[(r - b.r0) * (b.c1 - b.c0 + 1) + (c - b.c0)]];
  }

  /** The parts of the sheet in view: the scrolling part, and the frozen rows and columns beside it. */
  private panes(v: { x: number; y: number; w: number; h: number }): Pane[] {
    const fc = this.frozenCols;
    const fr = this.frozenRows;
    const fw = this.starts[fc];
    const fh = this.rowTop(fr);
    const sc0 = this.colAt(fw + v.x);
    const sc1 = this.colAt(v.w + v.x);
    const sr0 = this.rowAt(fh + v.y);
    const sr1 = Math.min(MAX_ROWS - 1, this.rowAt(v.h + v.y));
    const W = this.width;
    const H = this.height;
    const list: Pane[] = [{ key: "main", r0: sr0, r1: sr1, c0: sc0, c1: sc1, sr: true, sc: true, x0: HEADER_W + fw, y0: HEADER_H + fh, x1: W, y1: H }];
    if (fr > 0) list.push({ key: "top", r0: 0, r1: fr - 1, c0: sc0, c1: sc1, sr: false, sc: true, x0: HEADER_W + fw, y0: HEADER_H, x1: W, y1: HEADER_H + fh });
    if (fc > 0) list.push({ key: "left", r0: sr0, r1: sr1, c0: 0, c1: fc - 1, sr: true, sc: false, x0: HEADER_W, y0: HEADER_H + fh, x1: HEADER_W + fw, y1: H });
    if (fr > 0 && fc > 0) list.push({ key: "corner", r0: 0, r1: fr - 1, c0: 0, c1: fc - 1, sr: false, sc: false, x0: HEADER_W, y0: HEADER_H, x1: HEADER_W + fw, y1: HEADER_H + fh });
    return list;
  }

  private ensureBlocks(panes: Pane[]): void {
    const missing: Pane[] = [];
    for (const q of panes) {
      const b = this.blocks.get(q.key);
      const n = q.r1 - q.r0 + 1;
      const covers =
        b !== undefined &&
        b.sheet === this.sheet &&
        !this.stale &&
        b.r0 <= (q.sr ? Math.max(0, q.r0 - n) : q.r0) &&
        b.r1 >= (q.sr ? Math.min(MAX_ROWS - 1, q.r1 + n) : q.r1) &&
        b.c0 <= (q.sc ? Math.max(0, q.c0 - 2) : q.c0) &&
        b.c1 >= (q.sc ? q.c1 + 2 : q.c1);
      if (!covers) missing.push(q);
    }
    if (!missing.length || this.inflight) return;
    this.inflight = true;
    const sent = this.version;
    const sheet = this.sheet;
    Promise.all(
      missing.map((q) => {
        const n = q.r1 - q.r0 + 1;
        return this.engine.window(
          sheet,
          q.sr ? Math.max(0, q.r0 - 3 * n) : q.r0,
          q.sc ? Math.max(0, q.c0 - 4) : q.c0,
          q.sr ? Math.min(MAX_ROWS - 1, q.r1 + 3 * n) : q.r1,
          q.sc ? Math.min(MAX_COLS - 1, q.c1 + 4) : q.c1,
        );
      }),
    )
      .then((list) => {
        this.inflight = false;
        if (sheet !== this.sheet) return;
        missing.forEach((q, i) => {
          const blk = list[i] as Loaded;
          blk.decoMap = new Map(blk.deco.map((d) => [d.i, d]));
          this.blocks.set(q.key, blk);
        });
        this.stale = sent !== this.version;
        this.redraw();
      })
      .catch((e) => {
        this.inflight = false;
        this.events.error(e instanceof Error ? e.message : String(e));
      });
  }

  /** What a cell shows, from whichever loaded part of the sheet holds it. */
  private cellInfo(r: number, c: number): { b: Loaded; i: number } | undefined {
    for (const b of this.blocks.values()) {
      if (b.sheet === this.sheet && r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1) return { b: b as Loaded, i: (r - b.r0) * (b.c1 - b.c0 + 1) + (c - b.c0) };
    }
    return undefined;
  }

  private draw(): void {
    const { ctx, pal: p } = this;
    const v = this.view();
    ctx.setTransform(this.dpr * this.zoom, 0, 0, this.dpr * this.zoom, 0, 0);
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, this.width, this.height);
    const panes = this.panes(v);
    this.ensureBlocks(panes);
    for (const q of panes) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(q.x0, q.y0, q.x1 - q.x0, q.y1 - q.y0);
      ctx.clip();
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let r = q.r0; r <= q.r1; r++) {
        if (this.rowH(r) === 0) continue;
        const y = Math.round(this.rowEnd(r, v.y)) - 0.5;
        ctx.moveTo(q.x0, y);
        ctx.lineTo(q.x1, y);
      }
      for (let c = q.c0; c <= q.c1; c++) {
        if (this.widths[c] === 0) continue;
        const x = Math.round(this.colEnd(c, v.x)) - 0.5;
        ctx.moveTo(x, q.y0);
        ctx.lineTo(x, q.y1);
      }
      if (this.gridlines) ctx.stroke();
      const b = this.blocks.get(q.key) as Loaded | undefined;
      const near = this.merges.filter((m) => m.r0 <= q.r1 && m.r1 >= q.r0 && m.c0 <= q.c1 && m.c1 >= q.c0);
      if (b && b.sheet === this.sheet) this.paintCells(b, q, v, near);
      this.paintMerges(near, v);
      this.paintFilter(q, v);
      this.paintSelection(v);
      this.paintCharts(v, q.key);
      ctx.restore();
    }
    if (this.frozenCols > 0 || this.frozenRows > 0) {
      ctx.strokeStyle = p.headerText;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (this.frozenCols > 0) {
        const x = Math.round(HEADER_W + this.starts[this.frozenCols]) - 0.5;
        ctx.moveTo(x, HEADER_H);
        ctx.lineTo(x, this.height);
      }
      if (this.frozenRows > 0) {
        const y = Math.round(HEADER_H + this.rowTop(this.frozenRows)) - 0.5;
        ctx.moveTo(HEADER_W, y);
        ctx.lineTo(this.width, y);
      }
      ctx.stroke();
    }
    this.paintPageMarks(v);
    this.paintHeaders(panes, v);
  }

  /** Manual page breaks and the print area, as dashed lines over the cells. */
  private paintPageMarks(v: { x: number; y: number }): void {
    const { ctx, pal: p } = this;
    const m = this.pageMarks;
    if (!m.rows.length && !m.cols.length && !m.area) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(HEADER_W, HEADER_H, this.width - HEADER_W, this.height - HEADER_H);
    ctx.clip();
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    for (const r of m.rows) {
      const y = Math.round(this.rowY(r, v.y)) - 0.5;
      ctx.moveTo(HEADER_W, y);
      ctx.lineTo(this.width, y);
    }
    for (const c of m.cols) {
      const x = Math.round(this.colX(c, v.x)) - 0.5;
      ctx.moveTo(x, HEADER_H);
      ctx.lineTo(x, this.height);
    }
    ctx.stroke();
    if (m.area) {
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 2;
      const a = m.area;
      const x0 = this.colX(a.c0, v.x);
      const y0 = this.rowY(a.r0, v.y);
      ctx.strokeRect(x0, y0, this.colEnd(a.c1, v.x) - x0, this.rowEnd(a.r1, v.y) - y0);
    }
    ctx.restore();
  }

  private paintCells(b: Loaded, q: Pane, v: { x: number; y: number }, merged: Range[]): void {
    const { ctx, pal: p } = this;
    const w = b.c1 - b.c0 + 1;
    const lo = Math.max(q.r0, b.r0);
    const hi = Math.min(q.r1, b.r1);
    const cl = Math.max(q.c0, b.c0);
    const ch = Math.min(q.c1, b.c1);
    const inMerge = (r: number, c: number) => merged.length > 0 && merged.some((m) => r >= m.r0 && r <= m.r1 && c >= m.c0 && c <= m.c1);
    // fills and find tint, then borders, then text
    for (let r = lo; r <= hi; r++) {
      const rh = this.rowH(r);
      if (rh === 0) continue;
      const y = this.rowY(r, v.y);
      for (let c = cl; c <= ch; c++) {
        const cw = this.widths[c];
        if (cw === 0 || inMerge(r, c)) continue;
        const look = this.look(b, r, c);
        const x = this.colX(c, v.x);
        const t = look?.fill ? undefined : this.tableAt(r, c);
        if (t) {
          if (r === t.r.r0) ctx.fillStyle = TABLE_BLUE;
          else if ((r - t.r.r0) % 2 === 1) ctx.fillStyle = "rgba(68, 114, 196, 0.16)";
          else ctx.fillStyle = "rgba(68, 114, 196, 0.04)";
          ctx.fillRect(x, y, cw, rh);
        }
        if (look?.fill) {
          ctx.fillStyle = look.fill;
          ctx.fillRect(x, y, cw, rh);
        }
        const deco = b.decoMap.get((r - b.r0) * w + (c - b.c0));
        if (deco?.fill) {
          ctx.fillStyle = deco.fill;
          ctx.fillRect(x, y, cw, rh);
        }
        if (deco?.bar) {
          const bar = deco.bar;
          const bw = cw - 4;
          const from = Math.min(bar.axis, bar.value);
          const len = Math.abs(bar.value - bar.axis) * bw;
          const color = bar.value >= bar.axis ? bar.positive : bar.negative;
          if (len > 0) {
            const bx = x + 2 + from * bw;
            if (bar.gradient && /^#[0-9a-f]{6}$/i.test(color)) {
              const g = ctx.createLinearGradient(bx, 0, bx + len, 0);
              g.addColorStop(0, color);
              g.addColorStop(1, color + "55");
              ctx.fillStyle = g;
            } else ctx.fillStyle = color;
            ctx.fillRect(bx, y + 3, len, rh - 6);
          }
        }
        if (this.found.has(r * MAX_COLS + c)) {
          ctx.fillStyle = "rgba(255, 213, 0, 0.45)";
          ctx.fillRect(x, y, cw, rh);
        }
        if (this.notes.size > 0 && this.notes.has(r * MAX_COLS + c)) this.paintNoteMark(x + cw, y);
      }
    }
    for (let r = lo; r <= hi; r++) {
      const rh = this.rowH(r);
      if (rh === 0) continue;
      const y = this.rowY(r, v.y);
      for (let c = cl; c <= ch; c++) {
        const cw = this.widths[c];
        const look = this.look(b, r, c);
        if (!look || cw === 0) continue;
        const x = this.colX(c, v.x);
        const line = (edge: { s: string; c: string }, x0: number, y0: number, x1: number, y1: number) => {
          if (!edge.s) return;
          ctx.strokeStyle = edge.c || p.text;
          ctx.lineWidth = /thick/.test(edge.s) ? 3 : /medium/.test(edge.s) ? 2 : 1;
          ctx.setLineDash(/dash/i.test(edge.s) ? [4, 3] : /dot/i.test(edge.s) ? [1, 2] : []);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
          ctx.setLineDash([]);
        };
        line(look.bt, x, Math.round(y) + 0.5, x + cw, Math.round(y) + 0.5);
        line(look.bb, x, Math.round(y + rh) - 0.5, x + cw, Math.round(y + rh) - 0.5);
        line(look.bl, Math.round(x) + 0.5, y, Math.round(x) + 0.5, y + rh);
        line(look.br, Math.round(x + cw) - 0.5, y, Math.round(x + cw) - 0.5, y + rh);
      }
    }
    for (let r = lo; r <= hi; r++) {
      const rh = this.rowH(r);
      if (rh === 0) continue;
      const y = this.rowY(r, v.y);
      for (let c = cl; c <= ch; c++) {
        const cw = this.widths[c];
        if (cw === 0 || inMerge(r, c)) continue;
        if (this.editing && this.editing.row === r && this.editing.col === c) continue;
        this.paintText(b, (r - b.r0) * w + (c - b.c0), r, c, this.colX(c, v.x), y, cw, rh);
      }
    }
  }

  /** The text (and icon) of one cell, in a box of the given place and size. */
  private paintText(b: Loaded, i: number, r: number, c: number, x: number, y: number, cw: number, rh: number): void {
    const { ctx, pal: p } = this;
    const deco = b.decoMap.get(i);
    if (deco?.icon || deco?.rating) this.paintMark(deco, x, y, rh);
    const t = deco?.bar && !deco.bar.show ? "" : deco?.icon && !deco.icon.show ? "" : deco?.rating && !deco.rating.show ? "" : b.texts[i];
    if (!t) return;
    const look = b.looks[b.styles[i]];
    const kind: Kind = b.kinds[i];
    ctx.textBaseline = "middle";
    ctx.font = `${look?.i ? "italic " : ""}${look?.b ? "bold " : ""}${Math.max(6, look?.sz ?? 12)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const tbl = this.tableAt(r, c);
    const inHeader = tbl !== undefined && r === tbl.r.r0 && !look?.fill;
    if (inHeader) ctx.font = ctx.font.replace(/^(italic )?(bold )?/, "$1bold ");
    const isLink = this.links.has(r * MAX_COLS + c);
    ctx.fillStyle = kind === 4 ? p.error : inHeader && !look?.color ? "#ffffff" : look?.color || (isLink ? p.link : p.text);
    const size = Math.max(6, look?.sz ?? 12);
    const side = look?.h === "left" || look?.h === "right" || look?.h === "center" ? look.h : kind === 1 ? "right" : kind === 3 || kind === 4 ? "center" : "left";
    const iconRoom = deco?.icon ? 16 : 0;
    // wrapped text breaks into lines the width of the cell; other text is one line (cut at the edge of the cell)
    const lines = look?.wrap && kind === 2 ? wrapLines(t, cw - 2 * PAD - iconRoom, (s) => ctx.measureText(s).width) : [t];
    const lh = lineHeight(size);
    const block = lines.length * lh;
    const vertical = look?.v === "top" || look?.v === "center" ? look.v : "bottom";
    const top = vertical === "top" ? y + 3 : vertical === "center" ? y + (rh - block) / 2 : y + rh - block - 3;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, cw - 1, rh - 1);
    ctx.clip();
    lines.forEach((line, k) => {
      const tw = ctx.measureText(line).width;
      const align = lines.length === 1 && tw > cw - 2 * PAD ? "left" : side;
      ctx.textAlign = align;
      const shift = deco?.icon && align === "left" ? iconRoom : 0;
      const tx = (align === "right" ? x + cw - PAD : align === "center" ? x + cw / 2 : x + PAD) + shift;
      const mid = top + k * lh + lh / 2 + 1;
      ctx.fillText(line, tx, mid);
      if (line && (look?.u || look?.strike || isLink)) {
        const left = align === "right" ? tx - tw : align === "center" ? tx - tw / 2 : tx;
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (look?.u || isLink) {
          ctx.moveTo(left, Math.round(mid + 7) + 0.5);
          ctx.lineTo(left + tw, Math.round(mid + 7) + 0.5);
        }
        if (look?.strike) {
          ctx.moveTo(left, Math.round(mid - 1) + 0.5);
          ctx.lineTo(left + tw, Math.round(mid - 1) + 0.5);
        }
        ctx.stroke();
      }
    });
    ctx.restore();
  }

  /** Merged ranges: one box without the lines between its cells, showing the text of its top left cell. */
  private paintMerges(list: Range[], v: { x: number; y: number }): void {
    const { ctx, pal: p } = this;
    for (const m of list) {
      const x = this.colX(m.c0, v.x);
      const y = this.rowY(m.r0, v.y);
      const w = this.starts[m.c1 + 1] - this.starts[m.c0];
      const h = this.rowTop(m.r1 + 1) - this.rowTop(m.r0);
      if (w <= 0 || h <= 0) continue;
      const info = this.cellInfo(m.r0, m.c0);
      const look = info ? info.b.looks[info.b.styles[info.i]] : undefined;
      const deco = info?.b.decoMap.get(info.i);
      ctx.fillStyle = look?.fill || p.bg;
      ctx.fillRect(x, y, w, h);
      if (deco?.fill) {
        ctx.fillStyle = deco.fill;
        ctx.fillRect(x, y, w, h);
      }
      if (this.found.has(m.r0 * MAX_COLS + m.c0)) {
        ctx.fillStyle = "rgba(255, 213, 0, 0.45)";
        ctx.fillRect(x, y, w, h);
      }
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, w - 1, h - 1);
      if (info && !(this.editing && this.editing.row === m.r0 && this.editing.col === m.c0)) this.paintText(info.b, info.i, m.r0, m.c0, x, y, w, h);
      if (this.notes.has(m.r0 * MAX_COLS + m.c0)) this.paintNoteMark(x + w, y);
    }
  }

  /** The little red triangle in the top right corner of a cell that has a note. */
  private paintNoteMark(right: number, top: number): void {
    const { ctx } = this;
    ctx.fillStyle = "#d32f2f";
    ctx.beginPath();
    ctx.moveTo(right - 7, top + 1);
    ctx.lineTo(right - 1, top + 1);
    ctx.lineTo(right - 1, top + 7);
    ctx.closePath();
    ctx.fill();
  }

  /** An icon (or a row of rating symbols) at the left of a cell. */
  private paintMark(d: Deco, x: number, y: number, rh: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    if (d.icon) {
      ctx.font = '13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = d.icon.color || "#888";
      ctx.fillText(GLYPHS[d.icon.icon] ?? "●", x + PAD - 1, y + rh / 2 + 1);
    } else if (d.rating) {
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      for (let k = 0; k < d.rating.max; k++) {
        ctx.fillStyle = k < d.rating.count ? d.rating.color || "#e6b800" : "#bbbbbb";
        ctx.fillText(GLYPHS[d.rating.icon] ?? "★", x + PAD + k * 12, y + rh / 2 + 1);
      }
    }
    ctx.restore();
  }

  /** The buttons on the heading cells of a filter. */
  private paintFilter(q: Pane, v: { x: number; y: number }): void {
    const f = this.filter;
    if (!f || f.row < q.r0 || f.row > q.r1) return;
    const { ctx, pal: p } = this;
    const y = this.rowY(f.row, v.y) + Math.max(1, (this.rowH(f.row) - 16) / 2);
    for (let c = Math.max(q.c0, f.c0); c <= Math.min(q.c1, f.c1); c++) {
      if (this.widths[c] < 24) continue;
      const x = this.colEnd(c, v.x) - 18;
      const on = f.active.has(c);
      ctx.fillStyle = on ? p.accent : p.header;
      ctx.fillRect(x, y, 16, 16);
      ctx.strokeStyle = on ? p.accent : p.grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, 15, 15);
      ctx.fillStyle = on ? "#ffffff" : p.text;
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 6);
      ctx.lineTo(x + 12, y + 6);
      ctx.lineTo(x + 8, y + 11);
      ctx.closePath();
      ctx.fill();
    }
  }

  private paintSelection(v: { x: number; y: number }): void {
    const { ctx, pal: p } = this;
    const r = this.range;
    const x0 = this.colX(r.c0, v.x);
    const y0 = this.rowY(r.r0, v.y);
    const x1 = this.colEnd(r.c1, v.x);
    const y1 = this.rowEnd(r.r1, v.y);
    const single = r.r0 === r.r1 && r.c0 === r.c1;
    const merged = this.mergeAt(r.r0, r.c0);
    if (!single && !(merged && merged.r0 === r.r0 && merged.r1 === r.r1 && merged.c0 === r.c0 && merged.c1 === r.c1)) {
      // the whole selection is tinted except the active cell, which stays clear (as in Excel)
      const am = this.mergeAt(this.anchor.row, this.anchor.col);
      const ax0 = this.colX(am ? am.c0 : this.anchor.col, v.x);
      const ay0 = this.rowY(am ? am.r0 : this.anchor.row, v.y);
      const ax1 = this.colEnd(am ? am.c1 : this.anchor.col, v.x);
      const ay1 = this.rowEnd(am ? am.r1 : this.anchor.row, v.y);
      ctx.save();
      ctx.fillStyle = p.accent;
      ctx.globalAlpha = 0.13;
      ctx.beginPath();
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.rect(ax0, ay0, ax1 - ax0, ay1 - ay0);
      ctx.fill("evenodd");
      ctx.restore();
    }
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2);
    if (!this.editing && !this.locked && r.r1 < MAX_ROWS - 1 && r.c1 < MAX_COLS - 1) {
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      roundedBox(ctx, x1 - 4, y1 - 4, 8, 8, 2);
      ctx.fill();
      ctx.strokeStyle = p.bg;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      roundedBox(ctx, x1 - 4, y1 - 4, 8, 8, 2);
      ctx.stroke();
    }
    const dragged = this.fillDrag?.preview ?? (this.moveDrag?.moved ? this.moveDrag.preview : null);
    if (dragged) {
      const q = dragged;
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(this.colX(q.c0, v.x) + 0.5, this.rowY(q.r0, v.y) + 0.5, this.colEnd(q.c1, v.x) - this.colX(q.c0, v.x), this.rowEnd(q.r1, v.y) - this.rowY(q.r0, v.y));
      ctx.setLineDash([]);
    }
    if (this.listArrow()) {
      const a = this.anchor;
      const ax = this.colEnd(a.col, v.x) - 18;
      const ay = this.rowY(a.row, v.y) + 2;
      const rh = this.rowH(a.row);
      ctx.fillStyle = p.header;
      ctx.fillRect(ax, ay, 16, rh - 4);
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(ax + 0.5, ay + 0.5, 15, rh - 5);
      ctx.fillStyle = p.text;
      ctx.beginPath();
      ctx.moveTo(ax + 4, ay + 6);
      ctx.lineTo(ax + 12, ay + 6);
      ctx.lineTo(ax + 8, ay + 11);
      ctx.closePath();
      ctx.fill();
    }
    if (this.marker) {
      const m = this.marker;
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(this.colX(m.c0, v.x) + 0.5, this.rowY(m.r0, v.y) + 0.5, this.colEnd(m.c1, v.x) - this.colX(m.c0, v.x), this.rowEnd(m.r1, v.y) - this.rowY(m.r0, v.y));
      ctx.setLineDash([]);
    }
  }

  private paintHeaders(panes: Pane[], v: { x: number; y: number }): void {
    const { ctx, pal: p } = this;
    const sel = this.range;
    ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = p.header;
    ctx.fillRect(0, 0, this.width, HEADER_H);
    ctx.fillRect(0, 0, HEADER_W, this.height);
    // the columns of each pane (the scrolling one and the frozen one), then the rows
    const colPanes = panes.filter((q) => q.key === "main" || q.key === "left");
    for (const q of colPanes) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(q.x0, 0, q.x1 - q.x0, HEADER_H);
      ctx.clip();
      for (let c = q.c0; c <= q.c1; c++) {
        const w = this.widths[c];
        if (w === 0) {
          // a thick mark where columns are hidden
          ctx.strokeStyle = p.accent;
          ctx.lineWidth = 2;
          const hx = Math.round(this.colX(c, v.x)) + 0.5;
          ctx.beginPath();
          ctx.moveTo(hx, 4);
          ctx.lineTo(hx, HEADER_H - 4);
          ctx.stroke();
          continue;
        }
        const x = this.colX(c, v.x);
        const active = c >= sel.c0 && c <= sel.c1;
        const whole = active && sel.r0 === 0 && sel.r1 >= MAX_ROWS - 1;
        if (active) {
          ctx.fillStyle = whole ? p.accent : p.headerActive;
          ctx.fillRect(x, 0, w, HEADER_H);
          if (!whole) {
            ctx.fillStyle = p.accent;
            ctx.fillRect(x, HEADER_H - 2, w, 2);
          }
        }
        ctx.fillStyle = whole ? p.bg : active ? p.accent : p.headerText;
        ctx.fillText(colName(c), x + w / 2, HEADER_H / 2);
        ctx.strokeStyle = p.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x + w) - 0.5, 0);
        ctx.lineTo(Math.round(x + w) - 0.5, HEADER_H);
        ctx.stroke();
      }
      ctx.restore();
    }
    const rowPanes = panes.filter((q) => q.key === "main" || q.key === "top");
    for (const q of rowPanes) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, q.y0, HEADER_W, q.y1 - q.y0);
      ctx.clip();
      for (let r = q.r0; r <= q.r1; r++) {
        const rh = this.rowH(r);
        const y = this.rowY(r, v.y);
        if (rh === 0) {
          ctx.strokeStyle = p.accent;
          ctx.lineWidth = 2;
          const hy = Math.round(y) + 0.5;
          ctx.beginPath();
          ctx.moveTo(6, hy);
          ctx.lineTo(HEADER_W - 6, hy);
          ctx.stroke();
          continue;
        }
        const active = r >= sel.r0 && r <= sel.r1;
        const whole = active && sel.c0 === 0 && sel.c1 >= MAX_COLS - 1;
        if (active) {
          ctx.fillStyle = whole ? p.accent : p.headerActive;
          ctx.fillRect(0, y, HEADER_W, rh);
          if (!whole) {
            ctx.fillStyle = p.accent;
            ctx.fillRect(HEADER_W - 2, y, 2, rh);
          }
        }
        ctx.fillStyle = whole ? p.bg : active ? p.accent : p.headerText;
        ctx.fillText(String(r + 1), HEADER_W / 2, y + rh / 2);
        ctx.strokeStyle = p.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y + rh) - 0.5);
        ctx.lineTo(HEADER_W, Math.round(y + rh) - 0.5);
        ctx.stroke();
      }
      ctx.restore();
    }
    // the corner: a small triangle that selects everything, filled when everything is selected
    const all = sel.r0 === 0 && sel.c0 === 0 && sel.r1 >= MAX_ROWS - 1 && sel.c1 >= MAX_COLS - 1;
    ctx.fillStyle = all ? p.accent : p.headerText;
    ctx.globalAlpha = all ? 1 : 0.45;
    ctx.beginPath();
    ctx.moveTo(HEADER_W - 5, HEADER_H - 14);
    ctx.lineTo(HEADER_W - 5, HEADER_H - 5);
    ctx.lineTo(HEADER_W - 14, HEADER_H - 5);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(HEADER_W - 0.5, 0);
    ctx.lineTo(HEADER_W - 0.5, this.height);
    ctx.moveTo(0, HEADER_H - 0.5);
    ctx.lineTo(this.width, HEADER_H - 0.5);
    ctx.stroke();
  }
}
