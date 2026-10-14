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
};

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

const MARGIN_IN: Record<Margins, { lr: number; tb: number }> = {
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
export function cut(sizes: number[], limit: number, takenLater = 0, takenFirst = 0): [number, number][] {
  const runs: [number, number][] = [];
  let start = 0;
  let used = takenFirst;
  for (let i = 0; i < sizes.length; i++) {
    if (i > start && used + sizes[i] > limit) {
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
export function paginate(widths: number[], heights: number[], availW: number, availH: number, headW: number, headH: number, titleH: number): PageSpec[] {
  const colRuns = cut(widths, availW - headW, 0, 0);
  const rowRuns = cut(heights, availH - headH, titleH, 0);
  const pages: PageSpec[] = [];
  for (const cols of colRuns) {
    rowRuns.forEach((rows, k) => pages.push({ rows, cols, repeatTitle: k > 0 && titleH > 0 }));
  }
  return pages;
}

export const totalOf = sum;
