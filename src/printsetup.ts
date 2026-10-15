// What is set for printing a sheet apart from the print dialog: its print area and manual page breaks.
// These are kept while the workbook is open, by sheet name; they are not saved in the file.
import type { PrintLook } from "./printxlsx";
import type { Range } from "./refs";

export interface Setup {
  area: Range | null;
  /** A page break lies above each of these rows and to the left of each of these columns (0-based). */
  rows: number[];
  cols: number[];
  /** What this sheet sets for itself of paper, direction, grid lines, header and footer (the rest comes from the print dialog). */
  page: Partial<PrintLook>;
}

const setups = new Map<string, Setup>();
const listeners: (() => void)[] = [];

export const setupOf = (sheet: string): Setup => setups.get(sheet) ?? { area: null, rows: [], cols: [], page: {} };

export function changeSetup(sheet: string, f: (s: Setup) => Setup): void {
  setups.set(sheet, f(setupOf(sheet)));
  for (const l of listeners) l();
}

/** A new workbook was opened: forget everything. */
export function resetSetups(): void {
  setups.clear();
  for (const l of listeners) l();
}

export function onSetupChange(f: () => void): void {
  listeners.push(f);
}

const add = (list: number[], n: number): number[] => (n > 0 && !list.includes(n) ? [...list, n].sort((a, b) => a - b) : list);

/** Puts a page break above a row and to the left of a column (not at the first row or column). */
export function addPageBreak(sheet: string, row: number, col: number): void {
  changeSetup(sheet, (x) => ({ ...x, rows: add(x.rows, row), cols: add(x.cols, col) }));
}

/** Takes away the page breaks at a row and a column. */
export function removePageBreak(sheet: string, row: number, col: number): void {
  changeSetup(sheet, (x) => ({ ...x, rows: x.rows.filter((r) => r !== row), cols: x.cols.filter((c) => c !== col) }));
}

export function clearPageBreaks(sheet: string): void {
  changeSetup(sheet, (x) => ({ ...x, rows: [], cols: [] }));
}

/** Sets some of what a sheet prints with (paper, direction, …). */
export function setPage(sheet: string, patch: Partial<PrintLook>): void {
  changeSetup(sheet, (x) => ({ ...x, page: { ...x.page, ...patch } }));
}
