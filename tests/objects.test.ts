// Charts, tables and pivot tables on the real engine, including a save and reopen.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import init, { Model } from "../src/engine-wasm/wasm.js";
import { makeObjectOps } from "../src/objects";

beforeAll(async () => {
  await init({ module_or_path: readFileSync("src/engine-wasm/wasm_bg.wasm") });
});

function book() {
  const m = new Model("b", "en", "UTC", "en");
  const rows = [
    ["Region", "Q1", "Q2"],
    ["North", "10", "20"],
    ["South", "5", "7"],
    ["North", "3", "4"],
  ];
  rows.forEach((r, i) => r.forEach((v, j) => m.setUserInput(0, i + 1, j + 1, v)));
  const names = () => (m.getWorksheetsProperties() as { name: string }[]).map((s) => s.name);
  return { m, ops: makeObjectOps(() => m, names), names };
}

describe("charts", () => {
  it("builds a chart from cells, reads its numbers, and keeps it in an xlsx file", () => {
    const { m, ops } = book();
    const at = ops.makeChart(0, { r0: 0, c0: 0, r1: 3, c1: 2 }, "column");
    expect(at).toBe(0);
    const [chart] = ops.charts(0);
    expect(chart.def.series).toHaveLength(2);
    expect(chart.data[0]).toEqual({ name: "Q1", labels: ["North", "South", "North"], values: [10, 5, 3] });
    expect(chart.data[1].values).toEqual([20, 7, 4]);
    // the numbers follow the cells
    m.setUserInput(0, 2, 2, "99");
    expect(ops.charts(0)[0].data[0].values[0]).toBe(99);
    const back = Model.fromXlsx(m.toXlsx(), "b", "en", "UTC", "en");
    expect(back.getCharts(0)).toHaveLength(1);
    // editing and deleting
    ops.saveChart(0, 0, { ...chart.def, title: "Sales", kind: "line" });
    expect(ops.charts(0)[0].def.title).toBe("Sales");
    ops.removeChart(0, 0);
    expect(ops.charts(0)).toHaveLength(0);
    m.undo();
    expect(ops.charts(0)).toHaveLength(1);
  });
  it("makes a pie of the first column of numbers, and refuses a block without numbers", () => {
    const { ops } = book();
    ops.makeChart(0, { r0: 0, c0: 0, r1: 3, c1: 2 }, "pie");
    expect(ops.charts(0)[0].def.series).toHaveLength(1);
    expect(() => ops.makeChart(0, { r0: 0, c0: 0, r1: 0, c1: 0 }, "column")).toThrow();
  });
});

describe("tables", () => {
  it("makes a table, names it, and turns it back into cells", () => {
    const { m, ops } = book();
    const name = ops.makeTable(0, { r0: 0, c0: 0, r1: 3, c1: 2 });
    expect(name).toBe("Table1");
    expect(ops.tables(0)[0].reference).toContain("A1:C4");
    expect(ops.makeTable(0, { r0: 6, c0: 0, r1: 8, c1: 1 })).toBe("Table2");
    const back = Model.fromXlsx(m.toXlsx(), "b", "en", "UTC", "en");
    expect(back.getTables(0)).toHaveLength(2);
    ops.removeTable("Table1");
    expect(ops.tables(0)).toHaveLength(1);
    expect(() => ops.makeTable(0, { r0: 0, c0: 0, r1: 0, c1: 2 })).toThrow();
  });
});

describe("pivot tables", () => {
  it("makes a pivot table on a new sheet and calculates it again after a change", () => {
    const { m, ops, names } = book();
    const at = ops.makePivot(0, { r0: 0, c0: 0, r1: 3, c1: 2 }, { rows: [0], cols: [], value: 1, aggregate: "sum", totals: true });
    expect(names()[at]).toBe("Pivot1");
    const cell = (r: number, c: number) => m.getFormattedCellValue(at, r, c);
    expect(cell(1, 1)).toBe("Region");
    expect(cell(1, 2)).toBe("Sum of Q1");
    expect(cell(2, 1)).toBe("North");
    expect(cell(2, 2)).toBe("13");
    expect(cell(3, 2)).toBe("5");
    expect(cell(4, 2)).toBe("18");
    m.setUserInput(0, 2, 2, "100");
    expect(ops.refreshPivots(at)).toBe(1);
    expect(cell(2, 2)).toBe("103");
    expect(cell(4, 1)).toBe("Grand total");
    expect(cell(4, 2)).toBe("108");
    const back = Model.fromXlsx(m.toXlsx(), "b", "en", "UTC", "en");
    expect(back.getPivots(at)).toHaveLength(1);
  });
});
