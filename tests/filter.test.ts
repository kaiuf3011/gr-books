// Filters: the checks of a cell, and hiding rows on the real engine.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import init, { Model } from "../src/engine-wasm/wasm.js";
import { BLANK, compile, describeCond, sortValues } from "../src/filter";
import { makeFilterOps } from "../src/filterops";

beforeAll(async () => {
  await init({ module_or_path: readFileSync("src/engine-wasm/wasm_bg.wasm") });
});

describe("conditions", () => {
  it("compare numbers as numbers and text without regard to case", () => {
    expect(compile({ cond: { op: "gt", a: "10" } })("25", 25)).toBe(true);
    expect(compile({ cond: { op: "gt", a: "10" } })("9", 9)).toBe(false);
    expect(compile({ cond: { op: "gt", a: "10" } })("abc", null)).toBe(false);
    expect(compile({ cond: { op: "between", a: "5", b: "1" } })("3", 3)).toBe(true);
    expect(compile({ cond: { op: "contains", a: "AB" } })("xabx", null)).toBe(true);
    expect(compile({ cond: { op: "eq", a: "north" } })("North", null)).toBe(true);
    expect(compile({ cond: { op: "ne", a: "2" } })("2", 2)).toBe(false);
    expect(compile({ cond: { op: "blank", a: "" } })("", null)).toBe(true);
  });
  it("combine a list of values with a condition", () => {
    const t = compile({ values: ["a", BLANK], cond: { op: "nonblank", a: "" } });
    expect(t("a", null)).toBe(true);
    expect(t("", null)).toBe(false);
    expect(t("b", null)).toBe(false);
  });
  it("describe themselves and order values", () => {
    expect(describeCond({ op: "between", a: "1", b: "9" })).toBe("is between 1 and 9");
    expect(sortValues(["b", "10", BLANK, "2", "A"])).toEqual(["2", "10", "A", "b", BLANK]);
  });
});

describe("filtering rows", () => {
  const book = () => {
    const m = new Model("b", "en", "UTC", "en");
    const rows = [["Region", "Sales"], ["North", "10"], ["South", "25"], ["North", "40"], ["East", ""], ["West", "5"]];
    rows.forEach((r, i) => r.forEach((v, j) => v && m.setUserInput(0, i + 1, j + 1, v)));
    return { m, ops: makeFilterOps(() => m) };
  };
  const hidden = (m: Model) => Array.from(m.getHiddenRows(0));
  it("lists the values of a column with their counts", () => {
    const { ops } = book();
    expect(ops.filterValues(0, 0, 1, 5).values).toEqual([
      { v: "East", n: 1 },
      { v: "North", n: 2 },
      { v: "South", n: 1 },
      { v: "West", n: 1 },
    ]);
    expect(ops.filterValues(0, 1, 1, 5).values.map((x) => x.v)).toEqual(["5", "10", "25", "40", BLANK]);
  });
  it("hides the rows that fail, shows them again, and can be undone", () => {
    const { m, ops } = book();
    expect(ops.applyFilter(0, 0, 5, [[0, { values: ["North"] }]])).toEqual({ shown: 2, total: 5 });
    expect(hidden(m)).toEqual([3, 5, 6]);
    expect(ops.applyFilter(0, 0, 5, [[0, { values: ["North", "South"] }], [1, { cond: { op: "gt", a: "20" } }]])).toEqual({ shown: 2, total: 5 });
    expect(hidden(m)).toEqual([2, 5, 6]);
    expect(ops.applyFilter(0, 0, 5, [])).toEqual({ shown: 5, total: 5 });
    expect(hidden(m)).toEqual([]);
    m.undo();
    expect(hidden(m)).toEqual([2, 5, 6]);
  });
});
