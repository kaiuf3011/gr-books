// Frozen panes, merged cells, row heights and hidden rows and columns on the worker side.
import type { Model } from "./engine-wasm/wasm.js";
import { type Range, parseRange } from "./refs";

/** The engine counts a default row as 25 pixels; the screen draws it 22 pixels tall. */
export const ROW_SCALE = 22 / 25;

export interface Layout {
  /** The rows whose height is not the default: [row, height in engine pixels] pairs (0-based rows), hidden rows with height 0. */
  heights: [number, number][];
  merges: Range[];
  frozen: { rows: number; cols: number };
  widths: number[];
}

/** Rows (or columns) are changed one at a time by the engine: more than this is refused. */
export const MAX_SPAN = 50_000;

export function makeLayoutOps(m: () => Model) {
  const span = (a: number, b: number, what: string) => {
    if (b - a + 1 > MAX_SPAN) throw new Error(`That is too many ${what} to change at once (more than ${MAX_SPAN.toLocaleString()}). Select fewer.`);
  };
  return {
    layout: (sheet: number, columns: number): Layout => {
      const x = m();
      const pairs = Array.from(x.getRowHeights(sheet));
      const heights: [number, number][] = [];
      for (let i = 0; i + 1 < pairs.length; i += 2) heights.push([pairs[i] - 1, pairs[i + 1]]);
      for (const r of x.getHiddenRows(sheet)) heights.push([r - 1, 0]);
      const widths: number[] = [];
      for (let c = 0; c < columns; c++) widths.push(x.getColumnWidth(sheet, c + 1));
      const merges = x.getMergedCells(sheet).flatMap((t) => {
        const r = parseRange(t);
        return r ? [r] : [];
      });
      return { heights, merges, frozen: { rows: x.getFrozenRowsCount(sheet), cols: x.getFrozenColumnsCount(sheet) }, widths };
    },
    setRowsHeight: (sheet: number, r0: number, r1: number, height: number) => {
      span(r0, r1, "rows");
      m().setRowsHeight(sheet, r0 + 1, r1 + 1, height);
    },
    hideRows: (sheet: number, r0: number, r1: number, hidden: boolean) => {
      span(r0, r1, "rows");
      m().setRowsHidden(sheet, r0 + 1, r1 + 1, hidden);
    },
    hideCols: (sheet: number, c0: number, c1: number, hidden: boolean) => {
      span(c0, c1, "columns");
      m().setColumnsHidden(sheet, c0 + 1, c1 + 1, hidden);
    },
    merge: (sheet: number, r: Range) => m().mergeCells({ sheet, row: r.r0 + 1, column: r.c0 + 1, width: r.c1 - r.c0 + 1, height: r.r1 - r.r0 + 1 } as never),
    unmerge: (sheet: number, r: Range) => m().unmergeCells({ sheet, row: r.r0 + 1, column: r.c0 + 1, width: r.c1 - r.c0 + 1, height: r.r1 - r.r0 + 1 } as never),
  };
}
