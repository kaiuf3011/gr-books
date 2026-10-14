// Frozen panes, merged cells, row heights and hidden rows and columns on the real engine, including a save and reopen.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import init, { Model } from "../src/engine-wasm/wasm.js";
import { ROW_SCALE, makeLayoutOps } from "../src/layoutops";

beforeAll(async () => {
  await init({ module_or_path: readFileSync("src/engine-wasm/wasm_bg.wasm") });
});

const fresh = () => {
  const m = new Model("b", "en", "UTC", "en");
  m.setUserInput(0, 1, 1, "top");
  m.setUserInput(0, 1, 2, "other");
  return { m, ops: makeLayoutOps(() => m) };
};

describe("layout", () => {
  it("sets row heights and hides rows and columns, and reports them from zero", () => {
    const { m, ops } = fresh();
    ops.setRowsHeight(0, 1, 2, 50);
    ops.hideRows(0, 4, 5, true);
    ops.hideCols(0, 2, 2, true);
    const l = ops.layout(0, 5);
    expect(l.heights).toEqual(expect.arrayContaining([[1, 50], [2, 50], [4, 0], [5, 0]]));
    expect(l.widths[2]).toBe(0);
    expect(l.widths[3]).toBe(90);
    expect(Math.round(25 * ROW_SCALE)).toBe(22);
    ops.hideRows(0, 4, 5, false);
    expect(ops.layout(0, 1).heights.some(([, h]) => h === 0)).toBe(false);
    m.undo();
    expect(ops.layout(0, 1).heights.filter(([, h]) => h === 0)).toHaveLength(2);
  });
  it("refuses to change an enormous number of rows", () => {
    const { ops } = fresh();
    expect(() => ops.setRowsHeight(0, 0, 1_000_000, 30)).toThrow(/too many/);
  });
  it("merges and unmerges, keeping the top left value", () => {
    const { m, ops } = fresh();
    ops.merge(0, { r0: 0, c0: 0, r1: 1, c1: 1 });
    expect(ops.layout(0, 1).merges).toEqual([{ r0: 0, c0: 0, r1: 1, c1: 1 }]);
    expect(m.getFormattedCellValue(0, 1, 1)).toBe("top");
    expect(m.getFormattedCellValue(0, 1, 2)).toBe("");
    ops.unmerge(0, { r0: 0, c0: 0, r1: 0, c1: 0 });
    expect(ops.layout(0, 1).merges).toEqual([]);
  });
  it("freezes panes and keeps everything in an xlsx file", () => {
    const { m, ops } = fresh();
    m.setFrozen(0, 2, 1);
    ops.setRowsHeight(0, 6, 6, 60);
    ops.hideRows(0, 8, 8, true);
    ops.hideCols(0, 3, 3, true);
    ops.merge(0, { r0: 10, c0: 0, r1: 10, c1: 2 });
    const back = Model.fromXlsx(m.toXlsx(), "b", "en", "UTC", "en");
    const l = makeLayoutOps(() => back).layout(0, 5);
    expect(l.frozen).toEqual({ rows: 2, cols: 1 });
    expect(l.merges).toEqual([{ r0: 10, c0: 0, r1: 10, c1: 2 }]);
    expect(l.heights).toEqual(expect.arrayContaining([[6, 60], [8, 0]]));
    expect(l.widths[3]).toBe(0);
  });
});
