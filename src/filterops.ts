// Filters on the worker side: the values of a column, and hiding the rows that do not pass.
import type { Model } from "./engine-wasm/wasm.js";
import { BLANK, type Criteria, compile, sortValues } from "./filter";

export const MAX_FILTER_VALUES = 3000;

export function makeFilterOps(m: () => Model) {
  return {
    /** The different texts in a column of rows r0..r1 (0-based), with how many cells show each. */
    filterValues: (sheet: number, col: number, r0: number, r1: number): { values: { v: string; n: number }[]; truncated: boolean } => {
      const x = m();
      const counts = new Map<string, number>();
      let truncated = false;
      for (let r = r0; r <= r1; r++) {
        const t = x.getFormattedCellValue(sheet, r + 1, col + 1);
        const key = t === "" ? BLANK : t;
        const n = counts.get(key);
        if (n !== undefined) counts.set(key, n + 1);
        else if (counts.size >= MAX_FILTER_VALUES) truncated = true;
        else counts.set(key, 1);
      }
      return { values: sortValues([...counts.keys()]).map((v) => ({ v, n: counts.get(v) ?? 0 })), truncated };
    },
    /** Hides the rows below the heading row (r0) down to r1 that fail any column's criteria, and shows the others. */
    applyFilter: (sheet: number, r0: number, r1: number, columns: [number, Criteria][]): { shown: number; total: number } => {
      const x = m();
      const first = r0 + 1;
      const total = Math.max(0, r1 - r0);
      if (total === 0) return { shown: 0, total: 0 };
      const keep = new Uint8Array(total).fill(1);
      for (const [col, crit] of columns) {
        const test = compile(crit);
        const vals = x.getColumnValues(sheet, col + 1, first + 1, r1 + 1);
        for (let i = 0; i < total; i++) {
          if (!keep[i]) continue;
          const text = x.getFormattedCellValue(sheet, first + i + 1, col + 1);
          const num = vals.kinds[i] === 1 ? vals.numbers[i] : null;
          if (!test(text, num)) keep[i] = 0;
        }
      }
      const hidden: number[] = [];
      let shown = 0;
      for (let i = 0; i < total; i++) {
        if (keep[i]) shown++;
        else hidden.push(first + i + 1);
      }
      x.setRowFilter(sheet, first + 1, r1 + 1, hidden as never);
      return { shown, total };
    },
  };
}
