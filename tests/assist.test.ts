import { describe, expect, it } from "vitest";
import { duplicateRows, explainFormula, findColumn, parse, problemsIn, profileColumn } from "../src/assist";
import { FUNCTION_DOCS } from "../src/functions";

const headers = ["Name", "Unit Price", "Sales", "Date"];

describe("understanding a request", () => {
  it("finds the column that is named, the longest heading first", () => {
    expect(findColumn("average unit price", headers)).toBe(1);
    expect(findColumn("total sales please", headers)).toBe(2);
    expect(findColumn("sum column C", headers, 0)).toBe(2);
    expect(findColumn("sum of nothing", headers)).toBe(-1);
  });
  it("reads statistics, sorting, charts and checks", () => {
    expect(parse("sum Sales", headers)).toEqual({ kind: "stat", fn: "sum", col: 2 });
    expect(parse("What is the average of unit prices?", headers)).toEqual({ kind: "stat", fn: "average", col: 1 });
    expect(parse("sort by Date newest first, descending", headers)).toEqual({ kind: "sort", col: 3, desc: true });
    expect(parse("sort by name", headers)).toEqual({ kind: "sort", col: 0, desc: false });
    expect(parse("make a pie chart", headers)).toEqual({ kind: "chart", chart: "pie" });
    expect(parse("check my data for problems", headers)).toEqual({ kind: "problems" });
    expect(parse("summarize this", headers)).toEqual({ kind: "profile" });
    expect(parse("explain this formula", headers)).toEqual({ kind: "explain" });
  });
  it("takes \"total\" as the kind of answer when another column is named too", () => {
    const h = ["ID", "Qty", "Total"];
    expect(parse("total qty", h)).toEqual({ kind: "stat", fn: "sum", col: 1 });
    expect(parse("sum total", h)).toEqual({ kind: "stat", fn: "sum", col: 2 });
    expect(parse("total", h)).toEqual({ kind: "stat", fn: "sum", col: 2 });
  });
  it("does not guess when a column is missing or the request is unknown", () => {
    expect(parse("sum", headers)).toBeNull();
    expect(parse("tell me a joke", headers)).toBeNull();
  });
});

describe("looking at the data", () => {
  it("profiles a column", () => {
    const p = profileColumn("Qty", ["1", "2", "2", "", "x", " 7"], [1, 1, 1, 0, 2, 2]);
    expect(p).toMatchObject({ filled: 5, blanks: 1, numbers: 3, texts: 2, distinct: 4, numericText: 1, untrimmed: 1 });
    expect(p.top).toEqual(["2", 2]);
  });
  it("counts repeated rows and reports problems in words", () => {
    const rows = [["a", "1"], ["b", "2"], ["a", "1"], ["", ""]];
    expect(duplicateRows(rows)).toBe(1);
    const found = problemsIn([profileColumn("Qty", ["1", "", "3"], [1, 0, 1])], rows);
    expect(found.some((l) => l.includes("repeat"))).toBe(true);
    expect(found.some((l) => l.includes("Qty: 1 blank cell"))).toBe(true);
  });
  it("explains a formula in plain words", () => {
    const lines = explainFormula('=IF(SUM(A1:A9)>$B$1,"big","small")', FUNCTION_DOCS);
    expect(lines.join("\n")).toContain("SUM(");
    expect(lines.join("\n")).toContain("A1:A9");
    expect(lines.join("\n")).toContain("$ in a reference");
    expect(explainFormula("12", FUNCTION_DOCS)[0]).toContain("not a formula");
  });
});
