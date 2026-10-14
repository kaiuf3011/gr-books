import { describe, expect, it } from "vitest";
import { niceAxis } from "../src/chartdraw";
import { pivot } from "../src/pivot";
import { parseRef, refText } from "../src/objects";

const data = [
  ["Region", "Product", "Sales"],
  ["North", "A", "10"],
  ["North", "B", "20"],
  ["South", "A", "5"],
  ["South", "A", "7"],
];
const nums = data.map((r) => r.map((v) => (v !== "" && !Number.isNaN(Number(v)) ? Number(v) : null)));

describe("pivot", () => {
  it("sums by rows and columns with totals", () => {
    const out = pivot(data, nums, { rows: [0], cols: [1], value: 2, aggregate: "sum", totals: true });
    expect(out).toEqual([
      ["Sum of Sales", "Product", "", ""],
      ["Region", "A", "B", "Total"],
      ["North", "10", "20", "30"],
      ["South", "12", "", "12"],
      ["Grand total", "22", "20", "42"],
    ]);
  });
  it("works with rows only", () => {
    const out = pivot(data, nums, { rows: [0], cols: [], value: 2, aggregate: "count", totals: true });
    expect(out).toEqual([["Region", "Count of Sales"], ["North", "2"], ["South", "2"], ["Grand total", "4"]]);
  });
  it("averages only the numbers", () => {
    const d = [["k", "v"], ["a", "2"], ["a", "x"], ["a", "4"]];
    const n = d.map((r) => r.map((v) => (v !== "" && !Number.isNaN(Number(v)) ? Number(v) : null)));
    const out = pivot(d, n, { rows: [0], cols: [], value: 1, aggregate: "average", totals: false });
    expect(out[1]).toEqual(["a", "3"]);
  });
});

describe("references", () => {
  it("round trips quoted sheet names", () => {
    const text = refText("My data", { r0: 1, c0: 1, r1: 8, c1: 1 });
    expect(text).toBe("'My data'!$B$2:$B$9");
    expect(parseRef(text)).toEqual({ sheet: "My data", range: { r0: 1, c0: 1, r1: 8, c1: 1 } });
    expect(parseRef("Sheet1!$A$1")?.range).toEqual({ r0: 0, c0: 0, r1: 0, c1: 0 });
    expect(parseRef("nonsense")).toBeNull();
  });
  it("makes a round axis", () => {
    const a = niceAxis(0, 97);
    expect(a.min).toBe(0);
    expect(a.max).toBeGreaterThanOrEqual(97);
    expect(a.step).toBe(20);
  });
});
