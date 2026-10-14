import { describe, expect, it } from "vitest";
import { DEFAULT_PRINT, chooseScale, cut, geometry, paginate } from "../src/paging";

describe("page geometry", () => {
  it("puts A4 in pixels with Excel's normal margins", () => {
    const g = geometry(DEFAULT_PRINT);
    expect(Math.round(g.pageW)).toBe(794);
    expect(Math.round(g.pageH)).toBe(1123);
    expect(Math.round(g.contentW)).toBe(659);
    const l = geometry({ ...DEFAULT_PRINT, orientation: "landscape" });
    expect(Math.round(l.pageW)).toBe(1123);
  });
  it("scales to the width, never above 100%, or to a percentage", () => {
    const g = geometry(DEFAULT_PRINT);
    expect(chooseScale(DEFAULT_PRINT, g, g.contentW * 2, 100)).toBeCloseTo(0.5);
    expect(chooseScale(DEFAULT_PRINT, g, 100, 100)).toBe(1);
    expect(chooseScale({ ...DEFAULT_PRINT, scaleMode: "percent", percent: 150 }, g, 100, 100)).toBe(1.5);
    expect(chooseScale({ ...DEFAULT_PRINT, scaleMode: "page" }, g, g.contentW, g.contentH * 4)).toBeCloseTo(0.25);
  });
});

describe("page breaks", () => {
  it("cuts into runs that fit, with at least one item each", () => {
    expect(cut([40, 40, 40, 40, 40], 100)).toEqual([[0, 1], [2, 3], [4, 4]]);
    expect(cut([500, 10], 100)).toEqual([[0, 0], [1, 1]]);
    expect(cut([], 100)).toEqual([]);
  });
  it("goes down first and repeats the title row on the later pages", () => {
    const pages = paginate([100, 100, 100], Array(10).fill(30), 220, 100, 0, 0, 30);
    // columns: [0,1] and [2]; rows: 3 rows fit on the first page (90), then 2 more each (70 left after the title)
    expect(pages.map((p) => [p.cols, p.rows, p.repeatTitle])).toEqual([
      [[0, 1], [0, 2], false],
      [[0, 1], [3, 4], true],
      [[0, 1], [5, 6], true],
      [[0, 1], [7, 8], true],
      [[0, 1], [9, 9], true],
      [[2, 2], [0, 2], false],
      [[2, 2], [3, 4], true],
      [[2, 2], [5, 6], true],
      [[2, 2], [7, 8], true],
      [[2, 2], [9, 9], true],
    ]);
  });
  it("leaves room for the headings", () => {
    const pages = paginate([100, 100], Array(4).fill(30), 150, 100, 40, 20, 0);
    expect(pages).toHaveLength(4); // one column per page (110 left), rows: 2 per page (80)
    expect(pages[0].rows).toEqual([0, 1]);
  });
});
