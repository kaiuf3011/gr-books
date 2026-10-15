// Printing, the calculation part: paper sizes and where the page breaks fall (no screen, no engine).
export type Paper = "a4" | "letter" | "legal" | "a3";
export type Margins = "normal" | "narrow" | "wide";
export type ScaleMode = "width" | "page" | "percent";

export interface PrintOptions {
  scope: "sheet" | "selection" | "book";
  orientation: "portrait" | "landscape";
  paper: Paper;
  margins: Margins;
  scaleMode: ScaleMode;
  percent: number;
  gridlines: boolean;
  headings: boolean;
  titleRow: boolean;
  footer: boolean;
  centre: boolean;
  /** Print only the print area of a sheet, when it has one. */
  useArea: boolean;
  /** Text of the header and the footer: &[Page] &[Pages] &[Date] &[File] &[Sheet] are filled in. */
  headerL: string;
  headerC: string;
  headerR: string;
  footerL: string;
  footerC: string;
  footerR: string;
}

export const DEFAULT_PRINT: PrintOptions = {
  scope: "sheet",
  orientation: "portrait",
  paper: "a4",
  margins: "normal",
  scaleMode: "width",
  percent: 100,
  gridlines: false,
  headings: false,
  titleRow: true,
  footer: true,
  centre: false,
  useArea: true,
  headerL: "",
  headerC: "",
  headerR: "",
  footerL: "&[File] – &[Sheet]",
  footerC: "Page &[Page] of &[Pages]",
  footerR: "&[Date]",
};

/** Fills in the page number, date and names in the text of a header or footer. */
export function fillTokens(text: string, v: { page: number; pages: number; date: string; file: string; sheet: string }): string {
  return text
    .replace(/&\[Pages\]/g, String(v.pages))
    .replace(/&\[Page\]/g, String(v.page))
    .replace(/&\[Date\]/g, v.date)
    .replace(/&\[File\]/g, v.file)
    .replace(/&\[Sheet\]/g, v.sheet);
}

/** Where manual page breaks fall in a list of the rows (or columns) that show: the index of the first item at or after each break. */
export function breakIndexes(breaks: number[], shown: number[]): Set<number> {
  const out = new Set<number>();
  for (const b of breaks) {
    const i = shown.findIndex((x) => x >= b);
    if (i > 0) out.add(i);
  }
  return out;
}

/** Paper sizes in millimetres (portrait). */
export const PAPER_MM: Record<Paper, [number, number]> = {
  a4: [210, 297],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
  a3: [297, 420],
};

export const PAPER_NAMES: [Paper, string][] = [
  ["a4", "A4"],
  ["letter", "Letter"],
  ["legal", "Legal"],
  ["a3", "A3"],
];

export const MARGIN_IN: Record<Margins, { lr: number; tb: number }> = {
  normal: { lr: 0.7, tb: 0.75 },
  narrow: { lr: 0.25, tb: 0.75 },
  wide: { lr: 1, tb: 1 },
};

export const mmToPx = (mm: number): number => (mm / 25.4) * 96;

export interface Geometry {
  pageMm: [number, number];
  pageW: number;
  pageH: number;
  left: number;
  top: number;
  contentW: number;
  contentH: number;
}

/** The page in pixels (96 to the inch) and the space inside its margins. Room is kept at the bottom for the footer. */
export function geometry(o: PrintOptions): Geometry {
  const [w, h] = PAPER_MM[o.paper];
  const pageMm: [number, number] = o.orientation === "landscape" ? [h, w] : [w, h];
  const pageW = mmToPx(pageMm[0]);
  const pageH = mmToPx(pageMm[1]);
  const m = MARGIN_IN[o.margins];
  const left = m.lr * 96;
  const top = m.tb * 96;
  return { pageMm, pageW, pageH, left, top, contentW: Math.max(50, pageW - 2 * left), contentH: Math.max(50, pageH - 2 * top) };
}

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** The scale (1 = 100%) that the options ask for, given the total size of what is printed (with headings). */
export function chooseScale(o: PrintOptions, g: Geometry, totalW: number, totalH: number): number {
  const byWidth = totalW > 0 ? g.contentW / totalW : 1;
  const byHeight = totalH > 0 ? g.contentH / totalH : 1;
  const s = o.scaleMode === "percent" ? o.percent / 100 : o.scaleMode === "width" ? Math.min(1, byWidth) : Math.min(1, byWidth, byHeight);
  return Math.max(0.1, Math.min(4, s));
}

/** Cuts a list of sizes into runs that each fit in `limit` (a run has at least one item). `first` is room already taken. */
export function cut(sizes: number[], limit: number, takenLater = 0, takenFirst = 0, forced?: ReadonlySet<number>): [number, number][] {
  const runs: [number, number][] = [];
  let start = 0;
  let used = takenFirst;
  for (let i = 0; i < sizes.length; i++) {
    if (i > start && (used + sizes[i] > limit || forced?.has(i))) {
      runs.push([start, i - 1]);
      start = i;
      used = takenLater;
    }
    used += sizes[i];
  }
  if (sizes.length) runs.push([start, sizes.length - 1]);
  return runs;
}

export interface PageSpec {
  /** Indexes into the lists of visible rows and columns. */
  rows: [number, number];
  cols: [number, number];
  /** Whether the first row is repeated at the top (it is not the first run of rows). */
  repeatTitle: boolean;
}

/**
 * Where the pages fall. Sizes are in unscaled pixels. Pages go down first, then across (as Excel does).
 * `headW` and `headH` are the size of the row and column headings (0 when they are off); `titleH` is the first row's height when it repeats.
 */
export function paginate(widths: number[], heights: number[], availW: number, availH: number, headW: number, headH: number, titleH: number, rowBreaks?: ReadonlySet<number>, colBreaks?: ReadonlySet<number>): PageSpec[] {
  const colRuns = cut(widths, availW - headW, 0, 0, colBreaks);
  const rowRuns = cut(heights, availH - headH, titleH, 0, rowBreaks);
  const pages: PageSpec[] = [];
  for (const cols of colRuns) {
    rowRuns.forEach((rows, k) => pages.push({ rows, cols, repeatTitle: k > 0 && titleH > 0 }));
  }
  return pages;
}

export const totalOf = sum;

// ----- charts and pictures on a page -----

const EMU_PX = 9525;

export interface FloatCorners {
  fromCol: number;
  fromRow: number;
  fromColOff: number;
  fromRowOff: number;
  toCol: number;
  toRow: number;
  toColOff: number;
  toRowOff: number;
}

/** The distance from the left of the sheet to the left of each column, given the widths of the first columns (0 = hidden). */
export function makeColStart(widths: number[], fallback = 90): (c: number) => number {
  const starts = [0];
  for (const w of widths) starts.push(starts[starts.length - 1] + w);
  return (c) => (c < starts.length ? starts[Math.max(0, c)] : starts[starts.length - 1] + (c - starts.length + 1) * fallback);
}

/** The distance from the top of the sheet to the top of each row, given the rows that are not the default height (0 = hidden). */
export function makeRowTop(over: Map<number, number>, rowPx = 22): (r: number) => number {
  const rows = [...over.keys()].sort((a, b) => a - b);
  let sum = 0;
  const cum = rows.map((r) => (sum += (over.get(r) ?? rowPx) - rowPx));
  return (r) => {
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return r * rowPx + (lo > 0 ? cum[lo - 1] : 0);
  };
}

/** Where a chart or picture lies on the sheet, in pixels from the top left of the sheet. */
export function floatBox(a: FloatCorners, colStart: (c: number) => number, rowTop: (r: number) => number, min: number): { x: number; y: number; w: number; h: number } {
  const x = colStart(a.fromCol) + a.fromColOff / EMU_PX;
  const y = rowTop(a.fromRow) + a.fromRowOff / EMU_PX;
  const x1 = colStart(a.toCol) + a.toColOff / EMU_PX;
  const y1 = rowTop(a.toRow) + a.toRowOff / EMU_PX;
  return { x, y, w: Math.max(min, x1 - x), h: Math.max(min, y1 - y) };
}

/** The part of a page's table (in sheet pixels) that a box falls on, as a place inside the printed body; null if it misses. */
export function placeOnPage(
  box: { x: number; y: number; w: number; h: number },
  page: { x0: number; y0: number; width: number; height: number; headW: number; headH: number; titleH: number },
): { left: number; top: number } | null {
  const bodyW = page.width;
  const bodyH = page.height;
  const left = page.headW + (box.x - page.x0);
  const top = page.headH + page.titleH + (box.y - page.y0);
  if (left >= bodyW || top >= bodyH || left + box.w <= page.headW || top + box.h <= page.headH + page.titleH) return null;
  return { left, top };
}
