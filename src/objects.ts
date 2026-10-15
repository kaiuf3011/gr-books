// Charts, tables and pivot tables on the worker side: reading what they point at, and building them from a selection.
import type { Model } from "./engine-wasm/wasm.js";
import { maxOf } from "./numbers";
import type { ChartDef, ChartKind, SeriesData } from "./chartdraw";
import { type PivotLayout, pivot } from "./pivot";
import { type Range, colName, parseCell, rangeName } from "./refs";

export interface Ref {
  sheet: string;
  range: Range;
}

/** Splits a reference like `'My data'!$B$2:$B$9` into a sheet name and a range. */
export function parseRef(text: string): Ref | null {
  const m = /^(?:'((?:[^']|'')+)'|([^!']+))!(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?$/.exec(text.trim());
  if (!m) return null;
  const a = parseCell(m[3]);
  const b = parseCell(m[4] ?? m[3]);
  if (!a || !b) return null;
  return {
    sheet: (m[1] ?? m[2]).replace(/''/g, "'"),
    range: { r0: Math.min(a.row, b.row), c0: Math.min(a.col, b.col), r1: Math.max(a.row, b.row), c1: Math.max(a.col, b.col) },
  };
}

const abs = (row: number, col: number) => `$${colName(col)}$${row + 1}`;

/** Writes a reference such as `Sheet1!$B$2:$B$9`. */
export function refText(sheet: string, r: Range): string {
  const name = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(sheet) ? sheet : `'${sheet.replace(/'/g, "''")}'`;
  return r.r0 === r.r1 && r.c0 === r.c1 ? `${name}!${abs(r.r0, r.c0)}` : `${name}!${abs(r.r0, r.c0)}:${abs(r.r1, r.c1)}`;
}

export const CHART_COLS = 8;
export const CHART_ROWS = 16;

export function makeObjectOps(m: () => Model, sheetNames: () => string[]) {
  const sheetIndex = (name: string) => sheetNames().findIndex((n) => n.toLowerCase() === name.toLowerCase());

  /** The cells a reference points at, row by row. */
  const cells = (ref: string): { texts: string[]; numbers: number[] } => {
    const p = parseRef(ref);
    const texts: string[] = [];
    const numbers: number[] = [];
    if (!p) return { texts, numbers };
    const s = sheetIndex(p.sheet);
    if (s < 0) return { texts, numbers };
    const x = m();
    const cols: { kinds: number[]; numbers: number[] }[] = [];
    for (let c = p.range.c0; c <= p.range.c1; c++) cols.push(x.getColumnValues(s, c + 1, p.range.r0 + 1, p.range.r1 + 1));
    for (let r = p.range.r0; r <= p.range.r1; r++) {
      for (let c = p.range.c0; c <= p.range.c1; c++) {
        texts.push(x.getFormattedCellValue(s, r + 1, c + 1));
        const col = cols[c - p.range.c0];
        const i = r - p.range.r0;
        numbers.push(col.kinds[i] === 1 ? col.numbers[i] : NaN);
      }
    }
    return { texts, numbers };
  };

  const dataOf = (def: ChartDef): SeriesData[] =>
    def.series.map((s) => {
      const v = cells(s.values);
      const labels = s.categories ? cells(s.categories).texts : [];
      const name = s.nameRef ? (cells(s.nameRef).texts[0] ?? "") : s.name;
      return { name, labels, values: v.numbers };
    });

  const chartsOf = (sheet: number) => m().getCharts(sheet) as unknown as ChartDef[];

  /** Looks at a block of cells: is the first row a heading, is the first column labels? */
  const shape = (sheet: number, r: Range) => {
    const x = m();
    const rows = r.r1 - r.r0 + 1;
    const cols = r.c1 - r.c0 + 1;
    const kinds = (row: number) => Array.from({ length: cols }, (_, i) => x.getCellType(sheet, row + 1, r.c0 + i + 1));
    const isNum = (k: number) => k === 1 || k === 4;
    const top = kinds(r.r0);
    const next = rows > 1 ? kinds(r.r0 + 1) : [];
    const header = rows > 1 && top.some((k) => k !== 0) && !top.some((k) => isNum(k) && k === 1) && next.some((k) => k === 1);
    const labelCol = cols > 1 && next.length > 0 && next[0] !== 1;
    return { header, labelCol, cols };
  };

  return {
    charts: (sheet: number): { def: ChartDef; data: SeriesData[] }[] => chartsOf(sheet).map((def) => ({ def, data: dataOf(def) })),
    chartData: (_sheet: number, def: ChartDef): SeriesData[] => dataOf({ ...def, series: def.series }),
    /** Makes a chart from a block of cells, beside it. Returns its number. */
    makeChart: (sheet: number, r: Range, kind: ChartKind): number => {
      const sheetName = sheetNames()[sheet];
      const { header, labelCol, cols } = shape(sheet, r);
      const first = r.r0 + (header ? 1 : 0);
      if (first > r.r1) throw new Error("Select some cells with numbers in them first.");
      const firstValue = r.c0 + (labelCol ? 1 : 0);
      const series: ChartDef["series"] = [];
      const labels = labelCol ? refText(sheetName, { r0: first, c0: r.c0, r1: r.r1, c1: r.c0 }) : "";
      if (kind === "scatter" && !labelCol && cols > 1) throw new Error("A scatter chart needs the X numbers in the first column.");
      const numberStart = kind === "scatter" && !labelCol ? r.c0 + 1 : firstValue;
      for (let c = numberStart; c <= r.c1; c++) {
        series.push({
          name: header ? "" : `Series ${series.length + 1}`,
          nameRef: header ? refText(sheetName, { r0: r.r0, c0: c, r1: r.r0, c1: c }) : "",
          categories: labels,
          values: refText(sheetName, { r0: first, c0: c, r1: r.r1, c1: c }),
          color: "",
        });
      }
      const numeric = series.filter((x) => cells(x.values).numbers.some((v) => Number.isFinite(v)));
      if (!numeric.length) throw new Error("There are no numbers in those cells to draw. Select the cells with the numbers (and the labels beside them).");
      const pie = kind === "pie" || kind === "doughnut";
      const use = pie ? numeric.slice(0, 1) : numeric;
      const def: ChartDef = {
        kind,
        grouping: "standard",
        title: "",
        xTitle: "",
        yTitle: "",
        legend: use.length > 1 || pie ? "right" : "none",
        dataLabels: false,
        series: use,
        fromCol: r.c1 + 2,
        fromRow: r.r0,
        fromColOff: 0,
        fromRowOff: 0,
        toCol: r.c1 + 2 + CHART_COLS,
        toRow: r.r0 + CHART_ROWS,
        toColOff: 0,
        toRowOff: 0,
      };
      const list = chartsOf(sheet);
      m().setCharts(sheet, [...list, def] as never);
      return list.length;
    },
    saveChart: (sheet: number, index: number, def: ChartDef) => {
      const list = chartsOf(sheet);
      if (!list[index]) throw new Error("That chart no longer exists.");
      list[index] = def;
      m().setCharts(sheet, list as never);
    },
    removeChart: (sheet: number, index: number) => {
      const list = chartsOf(sheet);
      list.splice(index, 1);
      m().setCharts(sheet, list as never);
    },
    /** The block of cells that a chart's first series points at, for the "data" part of its dialog. */
    sourceOf: (sheet: number, index: number): string => {
      const s = chartsOf(sheet)[index]?.series ?? [];
      return s.map((x) => x.values).join(", ");
    },

    tables: (sheet: number) => m().getTables(sheet) as unknown as { name: string; reference: string; styleInfo: { name: string | null; showRowStripes: boolean; showColumnStripes: boolean; showFirstColumn: boolean; showLastColumn: boolean }; filterButtons: boolean }[],
    makeTable: (sheet: number, r: Range): string => {
      const x = m();
      const used = new Set((x.getTables(sheet) as unknown as { name: string }[]).map((t) => t.name.toLowerCase()));
      for (let s = 0; s < sheetNames().length; s++) for (const t of x.getTables(s) as unknown as { name: string }[]) used.add(t.name.toLowerCase());
      let n = 1;
      while (used.has(`table${n}`)) n++;
      return x.createTable(sheet, rangeName(r), `Table${n}`, "TableStyleMedium2", true, false, false, false, true);
    },
    removeTable: (name: string) => m().deleteTable(name),
    tableOptions: (name: string, newName: string, style: string, rowStripes: boolean, columnStripes: boolean, firstColumn: boolean, lastColumn: boolean, filterButtons: boolean) =>
      m().setTableOptions(name, newName, style, rowStripes, columnStripes, firstColumn, lastColumn, filterButtons),

    pivots: (sheet: number) => m().getPivots(sheet) as unknown as { name: string; source: string; definition: string; row: number; column: number; rows: number; columns: number }[],
    /** The field names of a block of cells (its first row). */
    fields: (sheet: number, r: Range): string[] => {
      const x = m();
      return Array.from({ length: r.c1 - r.c0 + 1 }, (_, i) => x.getFormattedCellValue(sheet, r.r0 + 1, r.c0 + i + 1) || `Column ${colName(r.c0 + i)}`);
    },
    /** Makes a pivot table of a block of cells on a new sheet. Returns the number of the new sheet. */
    makePivot: (sheet: number, r: Range, layout: PivotLayout): number => {
      const x = m();
      const source = refText(sheetNames()[sheet], r);
      const grid = compute(source, layout);
      x.newSheet();
      const at = sheetNames().length - 1;
      const used = new Set(sheetNames().map((n) => n.toLowerCase()));
      let n = 1;
      while (used.has(`pivot${n}`)) n++;
      x.renameSheet(at, `Pivot${n}`);
      write(at, `PivotTable${n}`, source, layout, grid, null);
      return at;
    },
    /** Calculates the pivot tables of a sheet again from their source cells. Returns how many were refreshed. */
    refreshPivots: (sheet: number): number => {
      const list = m().getPivots(sheet) as unknown as { name: string; source: string; definition: string; row: number; column: number; rows: number; columns: number }[];
      const next = list.map((p) => {
        const layout = JSON.parse(p.definition) as PivotLayout;
        return { p, layout, grid: compute(p.source, layout) };
      });
      if (!next.length) return 0;
      const pivots = next.map(({ p, grid }) => ({ ...p, rows: grid.length, columns: maxOf(grid.map((r) => r.length)) }));
      const clear = list.map((p) => [p.row, p.column, p.row + p.rows - 1, p.column + p.columns - 1]);
      const out: [number, number, string][] = [];
      next.forEach(({ p, grid }) => grid.forEach((row, r) => row.forEach((v, c) => v !== "" && out.push([p.row + r, p.column + c, v]))));
      m().setPivots(sheet, pivots as never, clear as never, out as never);
      return list.length;
    },
  };

  function compute(source: string, layout: PivotLayout): string[][] {
    const p = parseRef(source);
    if (!p) throw new Error("The source of the pivot table is not a range of cells.");
    const s = sheetIndex(p.sheet);
    if (s < 0) throw new Error(`The sheet “${p.sheet}” of the pivot table's source no longer exists.`);
    const { texts, numbers } = cells(source);
    const w = p.range.c1 - p.range.c0 + 1;
    const rows = p.range.r1 - p.range.r0 + 1;
    const data: string[][] = [];
    const nums: (number | null)[][] = [];
    for (let r = 0; r < rows; r++) {
      data.push(texts.slice(r * w, (r + 1) * w));
      nums.push(numbers.slice(r * w, (r + 1) * w).map((v) => (Number.isNaN(v) ? null : v)));
    }
    if (rows < 2) throw new Error("A pivot table needs a row of headings and at least one row of data.");
    return pivot(data, nums, layout);
  }

  function write(sheet: number, name: string, source: string, layout: PivotLayout, grid: string[][], clear: number[][] | null): void {
    const cols = maxOf(grid.map((r) => r.length));
    const out: [number, number, string][] = [];
    grid.forEach((row, r) => row.forEach((v, c) => v !== "" && out.push([1 + r, 1 + c, v])));
    m().setPivots(sheet, [{ name, source, definition: JSON.stringify(layout), row: 1, column: 1, rows: grid.length, columns: cols }] as never, (clear ?? []) as never, out as never);
  }
}

export type ObjectOps = ReturnType<typeof makeObjectOps>;
