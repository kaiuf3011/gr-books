// The grid: draws only the cells in view on a canvas, so a million rows scroll smoothly. Native scrollbars come
// from a scroller element whose content has the full size of the sheet.
import { type ChartDef, type ChartColors, type SeriesData, drawChart } from "./chartdraw";
import type { Block, Deco, Engine, Kind, Look, TableInfo } from "./engine";
import { ask } from "./dialog";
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
const MIN_CHART = 80;
const TABLE_BLUE = "#4472c4";

const GLYPHS: Record<string, string> = {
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

export interface PlacedChart {
  def: ChartDef;
  data: SeriesData[];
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
}

function palette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (n: string) => css.getPropertyValue(n).trim();
  return { bg: v("--cell-bg"), grid: v("--grid-line"), text: v("--text"), header: v("--header-bg"), headerText: v("--header-text"), headerActive: v("--header-active"), accent: v("--accent"), error: v("--error") };
}

export interface GridEvents {
  select(cell: Cell, range: Range): void;
  /** A cell was typed into. */
  changed(): void;
  editing(on: boolean): void;
  error(message: string): void;
  columnResized(c0: number, c1: number, width: number): void;
  contextMenu(x: number, y: number): void;
  /** A chart was selected (or none: null). */
  chartSelected(index: number | null): void;
  /** A chart was moved or resized by hand. */
  chartMoved(index: number, def: ChartDef): void;
  chartMenu(index: number, x: number, y: number): void;
  chartOpen(index: number): void;
  /** The arrow of a list cell was pressed; (x, y) is the bottom left of the cell on the page. */
  openList(cell: Cell, x: number, y: number): void;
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
  private width = 0;
  private height = 0;
  private frame = 0;
  private block: Block | null = null;
  private decos = new Map<number, Deco>();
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
  private chartSel: number | null = null;
  private rules: { r: Range; v: Validation }[] = [];
  private validating = false;
  private drag: { index: number; mode: "move" | "size"; x: number; y: number; def: ChartDef; moved: boolean } | null = null;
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
    this.scroller.addEventListener("scroll", () => this.redraw());
    this.scroller.addEventListener("pointerdown", (e) => this.onDown(e));
    this.scroller.addEventListener("pointermove", (e) => this.onMove(e));
    this.scroller.addEventListener("pointerup", () => this.onUp());
    this.scroller.addEventListener("dblclick", (e) => this.onDouble(e));
    this.scroller.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const h = this.hit(e);
      const ci = this.chartAt(e);
      if (ci !== null) {
        this.selectChart(ci);
        this.events.chartMenu(ci, e.clientX, e.clientY);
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

  refreshColors(): void {
    this.pal = palette();
    this.redraw();
  }

  // ----- layout -----

  private layoutColumns(): void {
    for (let c = 0; c < MAX_COLS; c++) this.starts[c + 1] = this.starts[c] + this.widths[c];
    this.spacer.style.width = `${Math.round(HEADER_W + this.starts[MAX_COLS])}px`;
    this.spacer.style.height = `${HEADER_H + MAX_ROWS * ROW_H}px`;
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
    this.width = this.host.clientWidth;
    this.height = this.host.clientHeight;
    this.canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * this.dpr));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.redraw();
  }

  private view() {
    return { x: this.scroller.scrollLeft, y: this.scroller.scrollTop, w: this.scroller.clientWidth - HEADER_W, h: this.scroller.clientHeight - HEADER_H };
  }

  private colX(c: number, sx: number): number {
    return HEADER_W + this.starts[c] - sx;
  }
  private rowY(r: number, sy: number): number {
    return HEADER_H + r * ROW_H - sy;
  }

  /** Shows a sheet of the open workbook, from the top left. */
  async setSheet(index: number): Promise<void> {
    this.sheet = index;
    this.cancel();
    this.anchor = this.cursor = { row: 0, col: 0 };
    this.block = null;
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

  get range(): Range {
    return normalize(this.anchor, this.cursor);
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
    const c = { row: clamp(cell.row, 0, MAX_ROWS - 1), col: clamp(cell.col, 0, MAX_COLS - 1) };
    if (extend) this.cursor = c;
    else this.anchor = this.cursor = c;
    this.reveal(extend ? this.cursor : this.anchor);
    this.events.select(this.anchor, this.range);
    this.redraw();
  }

  selectRange(a: Cell, b: Cell): void {
    this.anchor = a;
    this.cursor = b;
    this.events.select(this.anchor, this.range);
    this.redraw();
  }

  selectAll(): void {
    this.selectRange({ row: 0, col: 0 }, { row: MAX_ROWS - 1, col: MAX_COLS - 1 });
  }

  /** Scrolls so that a cell is in view. */
  reveal(c: Cell): void {
    const s = this.scroller;
    const v = this.view();
    const top = c.row * ROW_H;
    if (top < v.y) s.scrollTop = top;
    else if (top + ROW_H > v.y + v.h) s.scrollTop = top + ROW_H - v.h;
    const left = this.starts[c.col];
    const right = this.starts[c.col + 1];
    if (left < v.x) s.scrollLeft = left;
    else if (right > v.x + v.w) s.scrollLeft = right - v.w;
  }

  /** Cells in a page. */
  pageRows(): number {
    return Math.max(1, Math.floor(this.view().h / ROW_H) - 1);
  }

  // ----- charts and tables -----

  setObjects(charts: PlacedChart[], tables: TableInfo[]): void {
    this.charts = charts;
    this.tableRects = tables.flatMap((t) => {
      const r = parseRange(t.reference.includes("!") ? t.reference.split("!").pop()! : t.reference);
      return r ? [{ r, name: t.name }] : [];
    });
    if (this.chartSel !== null && this.chartSel >= charts.length) this.selectChart(null);
    this.redraw();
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
    const rect = this.scroller.getBoundingClientRect();
    const a = this.anchor;
    this.events.openList(a, rect.left + this.colX(a.col, v.x), rect.top + this.rowY(a.row + 1, v.y));
  }

  get chartIndex(): number | null {
    return this.chartSel;
  }

  selectChart(index: number | null): void {
    if (this.chartSel === index) return;
    this.chartSel = index;
    this.events.chartSelected(index);
    this.redraw();
  }

  /** The chart's place in the sheet, in pixels from the top left of cell A1. */
  private chartBox(d: ChartDef) {
    const x0 = this.starts[clamp(d.fromCol, 0, MAX_COLS - 1)] + d.fromColOff / EMU;
    const y0 = d.fromRow * ROW_H + d.fromRowOff / EMU;
    const x1 = this.starts[clamp(d.toCol, 0, MAX_COLS - 1)] + d.toColOff / EMU;
    const y1 = d.toRow * ROW_H + d.toRowOff / EMU;
    return { x: x0, y: y0, w: Math.max(MIN_CHART, x1 - x0), h: Math.max(MIN_CHART, y1 - y0) };
  }

  /** Puts a chart at a place given in pixels (from the top left of cell A1). */
  private place(d: ChartDef, x: number, y: number, w: number, h: number): ChartDef {
    const at = (px: number) => {
      const c = this.colAt(Math.max(0, px));
      return { c, off: Math.round((Math.max(0, px) - this.starts[c]) * EMU) };
    };
    const row = (py: number) => ({ r: Math.max(0, Math.floor(py / ROW_H)), off: Math.round((Math.max(0, py) % ROW_H) * EMU) });
    const a = at(x);
    const b = at(x + w);
    const c = row(y);
    const e = row(y + h);
    return { ...d, fromCol: a.c, fromColOff: a.off, toCol: b.c, toColOff: b.off, fromRow: c.r, fromRowOff: c.off, toRow: e.r, toRowOff: e.off };
  }

  /** The chart under a point of the page, the top one first. */
  private chartAt(e: { clientX: number; clientY: number }): number | null {
    const rect = this.scroller.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    if (px < HEADER_W || py < HEADER_H) return null;
    const v = this.view();
    const x = px - HEADER_W + v.x;
    const y = py - HEADER_H + v.y;
    for (let i = this.charts.length - 1; i >= 0; i--) {
      const b = this.chartBox(this.charts[i].def);
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return i;
    }
    return null;
  }

  private tableAt(r: number, c: number) {
    for (const t of this.tableRects) if (r >= t.r.r0 && r <= t.r.r1 && c >= t.r.c0 && c <= t.r.c1) return t;
    return undefined;
  }

  private paintCharts(v: { x: number; y: number }): void {
    const { ctx, pal: p } = this;
    const colors: ChartColors = { bg: p.bg, text: p.text, grid: p.grid, accent: p.accent };
    this.charts.forEach((ch, i) => {
      const b = this.chartBox(ch.def);
      const x = HEADER_W + b.x - v.x;
      const y = HEADER_H + b.y - v.y;
      if (x > this.width || y > this.height || x + b.w < HEADER_W || y + b.h < HEADER_H) return;
      drawChart(ctx, ch.def, ch.data, x, y, b.w, b.h, colors);
      if (i === this.chartSel) {
        ctx.strokeStyle = p.accent;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, b.w, b.h);
        ctx.fillStyle = p.accent;
        ctx.fillRect(x + b.w - 6, y + b.h - 6, 10, 10);
      }
    });
  }

  /** The cell under a point of the page, and what part of the grid it is. */
  private hit(e: { clientX: number; clientY: number }) {
    const rect = this.scroller.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const v = this.view();
    const x = px - HEADER_W + v.x;
    const y = py - HEADER_H + v.y;
    if (px > this.scroller.clientWidth || py > this.scroller.clientHeight) return null;
    const col = this.colAt(Math.max(0, x));
    const row = clamp(Math.floor(Math.max(0, y) / ROW_H), 0, MAX_ROWS - 1);
    const header = px < HEADER_W && py < HEADER_H ? "all" : py < HEADER_H ? "col" : px < HEADER_W ? "row" : null;
    let edge: number | null = null;
    if (header === "col") {
      for (const c of [col, col - 1]) {
        if (c >= 0 && Math.abs(this.starts[c + 1] - x) <= 4) edge = c;
      }
    }
    return { cell: { row, col }, header, edge };
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0 || this.locked) return;
    const h = this.hit(e);
    if (!h) return;
    if (this.editing) this.commit();
    this.focus();
    e.preventDefault();
    if (!h.header && this.chartAt(e) === null && this.listArrow() && h.cell.row === this.anchor.row && h.cell.col === this.anchor.col) {
      const rect = this.scroller.getBoundingClientRect();
      const x = e.clientX - rect.left - HEADER_W + this.scroller.scrollLeft;
      if (x >= this.starts[h.cell.col + 1] - 18) {
        this.openActiveList();
        return;
      }
    }
    const ci = h.header ? null : this.chartAt(e);
    if (ci !== null) {
      this.selectChart(ci);
      const d = this.charts[ci].def;
      const b = this.chartBox(d);
      const rect = this.scroller.getBoundingClientRect();
      const x = e.clientX - rect.left - HEADER_W + this.scroller.scrollLeft;
      const y = e.clientY - rect.top - HEADER_H + this.scroller.scrollTop;
      const corner = x >= b.x + b.w - 12 && y >= b.y + b.h - 12;
      this.drag = { index: ci, mode: corner ? "size" : "move", x: e.clientX, y: e.clientY, def: d, moved: false };
      this.scroller.setPointerCapture(e.pointerId);
      return;
    }
    this.selectChart(null);
    if (h.edge !== null && e.detail < 2) {
      const sel = this.range;
      const whole = sel.r0 === 0 && sel.r1 >= MAX_ROWS - 1 && h.edge >= sel.c0 && h.edge <= sel.c1;
      this.resizing = { col: h.edge, startX: e.clientX, startW: this.widths[h.edge], first: whole ? sel.c0 : h.edge, last: whole ? sel.c1 : h.edge };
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
    if (this.drag) {
      const d = this.drag;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      d.moved = true;
      const b = this.chartBox(d.def);
      const next = d.mode === "move" ? this.place(d.def, b.x + dx, b.y + dy, b.w, b.h) : this.place(d.def, b.x, b.y, Math.max(MIN_CHART, b.w + dx), Math.max(MIN_CHART, b.h + dy));
      this.charts[d.index] = { ...this.charts[d.index], def: next };
      this.redraw();
      return;
    }
    if (this.resizing) {
      const r = this.resizing;
      this.setColumnWidth(r.first, r.last, clamp(Math.round(r.startW + e.clientX - r.startX), 12, 800));
      return;
    }
    const h = this.hit(e);
    this.scroller.style.cursor = h?.edge != null ? "col-resize" : "";
    if (!this.selecting || !h || h.header) return;
    if (h.cell.row !== this.cursor.row || h.cell.col !== this.cursor.col) this.select(h.cell, true);
  }

  private onUp(): void {
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      if (d.moved) this.events.chartMoved(d.index, this.charts[d.index].def);
      return;
    }
    if (this.resizing) {
      const r = this.resizing;
      this.resizing = null;
      this.events.columnResized(r.first, r.last, this.widths[r.col]);
    }
    this.selecting = false;
  }

  private onDouble(e: MouseEvent): void {
    const h = this.hit(e);
    if (!h || this.locked) return;
    const ci = h.header ? null : this.chartAt(e);
    if (ci !== null) {
      this.events.chartOpen(ci);
      return;
    }
    if (h.edge !== null) {
      this.events.columnResized(h.edge, h.edge, this.fitWidth(h.edge));
      this.setColumnWidth(h.edge, h.edge, this.fitWidth(h.edge));
      return;
    }
    if (!h.header) this.startEdit(false);
  }

  /** A width that fits the text in view in a column. */
  private fitWidth(col: number): number {
    const b = this.block;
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
    this.editor.style.left = `${x}px`;
    this.editor.style.top = `${y}px`;
    this.editor.style.minWidth = `${this.widths[cell.col]}px`;
    this.editor.style.height = `${ROW_H}px`;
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
    const next = move ? { row: clamp(cell.row + move.dr, 0, MAX_ROWS - 1), col: clamp(cell.col + move.dc, 0, MAX_COLS - 1) } : cell;
    // the selection moves at once; the cell is written (in order, the worker answers one request at a time) in the background
    this.select(next);
    this.engine
      .set(this.sheet, cell.row, cell.col, input)
      .then(() => {
        this.events.changed();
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

  private ensureBlock(r0: number, r1: number, c0: number, c1: number): void {
    const b = this.block;
    const here = b !== null && b.sheet === this.sheet;
    const covers = (a: number, z: number, x: number, y: number) => here && a >= b.r0 && z <= b.r1 && x >= b.c0 && y <= b.c1;
    const rows = r1 - r0 + 1;
    if (covers(Math.max(0, r0 - rows), Math.min(MAX_ROWS - 1, r1 + rows), Math.max(0, c0 - 2), c1 + 2) && !this.stale) return;
    if (this.inflight) return;
    this.inflight = true;
    const sent = this.version;
    const sheet = this.sheet;
    this.engine
      .window(sheet, Math.max(0, r0 - 3 * rows), Math.max(0, c0 - 4), Math.min(MAX_ROWS - 1, r1 + 3 * rows), Math.min(MAX_COLS - 1, c1 + 4))
      .then((blk) => {
        this.inflight = false;
        if (sheet !== this.sheet) return;
        this.block = blk;
        this.decos = new Map(blk.deco.map((d) => [d.i, d]));
        this.stale = sent !== this.version;
        this.redraw();
      })
      .catch((e) => {
        this.inflight = false;
        this.events.error(e instanceof Error ? e.message : String(e));
      });
  }

  private draw(): void {
    const { ctx, pal: p } = this;
    const v = this.view();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, this.width, this.height);
    const r0 = Math.floor(v.y / ROW_H);
    const r1 = Math.min(MAX_ROWS - 1, Math.floor((v.y + v.h) / ROW_H));
    const c0 = this.colAt(v.x);
    const c1 = this.colAt(v.x + v.w);
    this.ensureBlock(r0, r1, c0, c1);

    ctx.save();
    ctx.beginPath();
    ctx.rect(HEADER_W, HEADER_H, this.width - HEADER_W, this.height - HEADER_H);
    ctx.clip();
    // grid lines
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = r0; r <= r1 + 1; r++) {
      const y = Math.round(this.rowY(r, v.y)) + 0.5;
      ctx.moveTo(HEADER_W, y);
      ctx.lineTo(this.width, y);
    }
    for (let c = c0; c <= c1 + 1; c++) {
      const x = Math.round(this.colX(c, v.x)) + 0.5;
      ctx.moveTo(x, HEADER_H);
      ctx.lineTo(x, this.height);
    }
    ctx.stroke();

    const b = this.block && this.block.sheet === this.sheet ? this.block : null;
    if (b) this.paintCells(b, r0, r1, c0, c1, v);
    this.paintSelection(v);
    this.paintCharts(v);
    ctx.restore();
    this.paintHeaders(r0, r1, c0, c1, v);
  }

  private paintCells(b: Block, r0: number, r1: number, c0: number, c1: number, v: { x: number; y: number }): void {
    const { ctx, pal: p } = this;
    const w = b.c1 - b.c0 + 1;
    const lo = Math.max(r0, b.r0);
    const hi = Math.min(r1, b.r1);
    const cl = Math.max(c0, b.c0);
    const ch = Math.min(c1, b.c1);
    // fills and find tint, then borders, then text
    for (let r = lo; r <= hi; r++) {
      const y = this.rowY(r, v.y);
      for (let c = cl; c <= ch; c++) {
        const look = this.look(b, r, c);
        const x = this.colX(c, v.x);
        const t = look?.fill ? undefined : this.tableAt(r, c);
        if (t) {
          if (r === t.r.r0) ctx.fillStyle = TABLE_BLUE;
          else if ((r - t.r.r0) % 2 === 1) ctx.fillStyle = "rgba(68, 114, 196, 0.16)";
          else ctx.fillStyle = "rgba(68, 114, 196, 0.04)";
          ctx.fillRect(x, y, this.widths[c], ROW_H);
        }
        if (look?.fill) {
          ctx.fillStyle = look.fill;
          ctx.fillRect(x, y, this.widths[c], ROW_H);
        }
        const deco = this.decos.get((r - b.r0) * w + (c - b.c0));
        if (deco?.fill) {
          ctx.fillStyle = deco.fill;
          ctx.fillRect(x, y, this.widths[c], ROW_H);
        }
        if (deco?.bar) {
          const bar = deco.bar;
          const bw = this.widths[c] - 4;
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
            ctx.fillRect(bx, y + 3, len, ROW_H - 6);
          }
        }
        if (this.found.has(r * MAX_COLS + c)) {
          ctx.fillStyle = "rgba(255, 213, 0, 0.45)";
          ctx.fillRect(x, y, this.widths[c], ROW_H);
        }
      }
    }
    for (let r = lo; r <= hi; r++) {
      const y = this.rowY(r, v.y);
      for (let c = cl; c <= ch; c++) {
        const look = this.look(b, r, c);
        if (!look) continue;
        const x = this.colX(c, v.x);
        const cw = this.widths[c];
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
        line(look.bb, x, Math.round(y + ROW_H) - 0.5, x + cw, Math.round(y + ROW_H) - 0.5);
        line(look.bl, Math.round(x) + 0.5, y, Math.round(x) + 0.5, y + ROW_H);
        line(look.br, Math.round(x + cw) - 0.5, y, Math.round(x + cw) - 0.5, y + ROW_H);
      }
    }
    ctx.textBaseline = "middle";
    for (let r = lo; r <= hi; r++) {
      const y = this.rowY(r, v.y);
      for (let c = cl; c <= ch; c++) {
        if (this.editing && this.editing.row === r && this.editing.col === c) continue;
        const i = (r - b.r0) * w + (c - b.c0);
        const deco = this.decos.get(i);
        if (deco?.icon || deco?.rating) this.paintMark(deco, this.colX(c, v.x), y);
        const t = deco?.bar && !deco.bar.show ? "" : deco?.icon && !deco.icon.show ? "" : deco?.rating && !deco.rating.show ? "" : b.texts[i];
        if (!t) continue;
        const look = this.look(b, r, c);
        const kind: Kind = b.kinds[i];
        const x = this.colX(c, v.x);
        const cw = this.widths[c];
        ctx.font = `${look?.i ? "italic " : ""}${look?.b ? "bold " : ""}${Math.max(6, look?.sz ?? 12)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        const tbl = this.tableAt(r, c);
        const inHeader = tbl !== undefined && r === tbl.r.r0 && !look?.fill;
        if (inHeader) ctx.font = ctx.font.replace(/^(italic )?(bold )?/, "$1bold ");
        ctx.fillStyle = kind === 4 ? p.error : inHeader && !look?.color ? "#ffffff" : look?.color || p.text;
        const side = look?.h === "left" || look?.h === "right" || look?.h === "center" ? look.h : kind === 1 ? "right" : kind === 3 || kind === 4 ? "center" : "left";
        const tw = ctx.measureText(t).width;
        const fits = tw <= cw - 2 * PAD;
        const align = fits ? side : "left";
        ctx.textAlign = align;
        const shift = deco?.icon && align === "left" ? 16 : 0;
        const tx = (align === "right" ? x + cw - PAD : align === "center" ? x + cw / 2 : x + PAD) + shift;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 1, y + 1, cw - 1, ROW_H - 1);
        ctx.clip();
        ctx.fillText(t, tx, y + ROW_H / 2 + 1);
        if (look?.u || look?.strike) {
          const left = align === "right" ? tx - tw : align === "center" ? tx - tw / 2 : tx;
          ctx.strokeStyle = ctx.fillStyle;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (look.u) {
            ctx.moveTo(left, Math.round(y + ROW_H / 2 + 8) + 0.5);
            ctx.lineTo(left + tw, Math.round(y + ROW_H / 2 + 8) + 0.5);
          }
          if (look.strike) {
            ctx.moveTo(left, Math.round(y + ROW_H / 2) + 0.5);
            ctx.lineTo(left + tw, Math.round(y + ROW_H / 2) + 0.5);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  /** An icon (or a row of rating symbols) at the left of a cell. */
  private paintMark(d: Deco, x: number, y: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    if (d.icon) {
      ctx.font = '13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = d.icon.color || "#888";
      ctx.fillText(GLYPHS[d.icon.icon] ?? "●", x + PAD - 1, y + ROW_H / 2 + 1);
    } else if (d.rating) {
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      for (let k = 0; k < d.rating.max; k++) {
        ctx.fillStyle = k < d.rating.count ? d.rating.color || "#e6b800" : "#bbbbbb";
        ctx.fillText(GLYPHS[d.rating.icon] ?? "★", x + PAD + k * 12, y + ROW_H / 2 + 1);
      }
    }
    ctx.restore();
  }

  private paintSelection(v: { x: number; y: number }): void {
    const { ctx, pal: p } = this;
    const r = this.range;
    const x0 = this.colX(r.c0, v.x);
    const y0 = this.rowY(r.r0, v.y);
    const x1 = this.colX(r.c1 + 1, v.x);
    const y1 = this.rowY(r.r1 + 1, v.y);
    const single = r.r0 === r.r1 && r.c0 === r.c1;
    if (!single) {
      ctx.fillStyle = p.accent;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2);
    if (this.listArrow()) {
      const a = this.anchor;
      const ax = this.colX(a.col + 1, v.x) - 18;
      const ay = this.rowY(a.row, v.y) + 2;
      ctx.fillStyle = p.header;
      ctx.fillRect(ax, ay, 16, ROW_H - 4);
      ctx.strokeStyle = p.grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(ax + 0.5, ay + 0.5, 15, ROW_H - 5);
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
      ctx.strokeRect(this.colX(m.c0, v.x) + 0.5, this.rowY(m.r0, v.y) + 0.5, this.colX(m.c1 + 1, v.x) - this.colX(m.c0, v.x), this.rowY(m.r1 + 1, v.y) - this.rowY(m.r0, v.y));
      ctx.setLineDash([]);
    }
  }

  private paintHeaders(r0: number, r1: number, c0: number, c1: number, v: { x: number; y: number }): void {
    const { ctx, pal: p } = this;
    const sel = this.range;
    ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = p.header;
    ctx.fillRect(0, 0, this.width, HEADER_H);
    ctx.fillRect(0, 0, HEADER_W, this.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(HEADER_W, 0, this.width - HEADER_W, HEADER_H);
    ctx.clip();
    for (let c = c0; c <= c1; c++) {
      const x = this.colX(c, v.x);
      const active = c >= sel.c0 && c <= sel.c1;
      if (active) {
        ctx.fillStyle = p.headerActive;
        ctx.fillRect(x, 0, this.widths[c], HEADER_H);
      }
      ctx.fillStyle = active ? p.accent : p.headerText;
      ctx.fillText(colName(c), x + this.widths[c] / 2, HEADER_H / 2 + 1);
      ctx.strokeStyle = p.grid;
      ctx.beginPath();
      ctx.moveTo(Math.round(x + this.widths[c]) - 0.5, 0);
      ctx.lineTo(Math.round(x + this.widths[c]) - 0.5, HEADER_H);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, HEADER_H, HEADER_W, this.height - HEADER_H);
    ctx.clip();
    for (let r = r0; r <= r1; r++) {
      const y = this.rowY(r, v.y);
      const active = r >= sel.r0 && r <= sel.r1;
      if (active) {
        ctx.fillStyle = p.headerActive;
        ctx.fillRect(0, y, HEADER_W, ROW_H);
      }
      ctx.fillStyle = active ? p.accent : p.headerText;
      ctx.fillText(String(r + 1), HEADER_W / 2, y + ROW_H / 2 + 1);
      ctx.strokeStyle = p.grid;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y + ROW_H) - 0.5);
      ctx.lineTo(HEADER_W, Math.round(y + ROW_H) - 0.5);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = p.grid;
    ctx.beginPath();
    ctx.moveTo(HEADER_W - 0.5, 0);
    ctx.lineTo(HEADER_W - 0.5, this.height);
    ctx.moveTo(0, HEADER_H - 0.5);
    ctx.lineTo(this.width, HEADER_H - 0.5);
    ctx.stroke();
  }
}
