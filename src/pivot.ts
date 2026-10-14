// Pivot tables: the layout the user picks, and the calculation that turns the source cells into a result grid.

export type Aggregate = "sum" | "count" | "average" | "min" | "max";

export interface PivotLayout {
  /** Field numbers (columns of the source, 0-based). */
  rows: number[];
  cols: number[];
  value: number;
  aggregate: Aggregate;
  /** Show a total row and column. */
  totals: boolean;
}

export const AGGREGATES: [Aggregate, string][] = [
  ["sum", "Sum"],
  ["count", "Count"],
  ["average", "Average"],
  ["min", "Min"],
  ["max", "Max"],
];

interface Acc {
  n: number;
  sum: number;
  min: number;
  max: number;
}

const blank = (): Acc => ({ n: 0, sum: 0, min: Infinity, max: -Infinity });

function add(a: Acc, v: number | null): void {
  a.n++;
  if (v !== null) {
    a.sum += v;
    a.min = Math.min(a.min, v);
    a.max = Math.max(a.max, v);
  }
}

function result(a: Acc | undefined, agg: Aggregate, numbers: number): string {
  if (!a || a.n === 0) return "";
  if (agg === "count") return String(a.n);
  if (numbers === 0 || a.min === Infinity) return "";
  const v = agg === "sum" ? a.sum : agg === "average" ? a.sum / numbers : agg === "min" ? a.min : a.max;
  return String(Math.round(v * 1e9) / 1e9);
}

const KEY = "\u0001";

/** Counts the numbers in a group (needed for the average, which ignores text). */
interface Group extends Acc {
  nums: number;
}

/**
 * Builds the result of a pivot table. `data` holds the source cells as text (the first row has the field names);
 * `numbers[r][c]` is the number of a cell, or null when it is not one. The result is a grid of cell inputs.
 */
export function pivot(data: string[][], numbers: (number | null)[][], layout: PivotLayout): string[][] {
  const head = data[0] ?? [];
  const body = data.slice(1);
  const rowKeys = new Map<string, string[]>();
  const colKeys = new Map<string, string[]>();
  const cells = new Map<string, Group>();
  const rowTot = new Map<string, Group>();
  const colTot = new Map<string, Group>();
  const grand: Group = { ...blank(), nums: 0 };
  const bump = (m: Map<string, Group>, k: string, v: number | null) => {
    let g = m.get(k);
    if (!g) m.set(k, (g = { ...blank(), nums: 0 }));
    add(g, v);
    if (v !== null) g.nums++;
  };
  body.forEach((row, i) => {
    const rk = layout.rows.map((c) => row[c] ?? "");
    const ck = layout.cols.map((c) => row[c] ?? "");
    const rs = rk.join(KEY);
    const cs = ck.join(KEY);
    if (!rowKeys.has(rs)) rowKeys.set(rs, rk);
    if (!colKeys.has(cs)) colKeys.set(cs, ck);
    const v = numbers[i + 1]?.[layout.value] ?? null;
    bump(cells, rs + "\u0002" + cs, v);
    bump(rowTot, rs, v);
    bump(colTot, cs, v);
    add(grand, v);
    if (v !== null) grand.nums++;
  });
  const order = (m: Map<string, string[]>) =>
    [...m.entries()].sort((a, b) => {
      for (let i = 0; i < a[1].length; i++) {
        const x = a[1][i];
        const y = b[1][i];
        const nx = Number(x);
        const ny = Number(y);
        const d = x !== "" && y !== "" && !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
        if (d !== 0) return d;
      }
      return 0;
    });
  const rowList = order(rowKeys);
  const colList = order(colKeys);
  const agg = layout.aggregate;
  const title = `${AGGREGATES.find((a) => a[0] === agg)?.[1] ?? "Sum"} of ${head[layout.value] ?? ""}`;
  const out: string[][] = [];
  const rowHead = layout.rows.map((c) => head[c] ?? "");
  const hasCols = layout.cols.length > 0;
  const g = (x: Group | undefined) => result(x, agg, x?.nums ?? 0);
  const rw = Math.max(1, layout.rows.length);
  // header row(s)
  if (hasCols) {
    const top = [...Array(rw).fill("")];
    top[0] = title;
    const names = layout.cols.map((c) => head[c] ?? "").join(" / ");
    out.push([...top, names, ...Array(colList.length - 1 + (layout.totals ? 1 : 0)).fill("")]);
    const second = rowHead.length ? rowHead : [""];
    out.push([...second, ...colList.map(([, k]) => k.join(" / ")), ...(layout.totals ? ["Total"] : [])]);
  } else {
    const first = rowHead.length ? rowHead : [""];
    out.push([...first, title]);
  }
  for (const [rs, rk] of rowList) {
    const left = rk.length ? rk : [""];
    if (hasCols) {
      out.push([...left, ...colList.map(([cs]) => g(cells.get(rs + "\u0002" + cs))), ...(layout.totals ? [g(rowTot.get(rs))] : [])]);
    } else {
      out.push([...left, g(cells.get(rs + "\u0002" + ""))]);
    }
  }
  if (layout.totals) {
    const left = [...Array(rw).fill("")];
    left[0] = "Grand total";
    if (hasCols) out.push([...left, ...colList.map(([cs]) => g(colTot.get(cs))), g(grand)]);
    else out.push([...left, g(grand)]);
  }
  return out;
}
