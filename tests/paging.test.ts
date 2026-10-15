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

import { floatBox, makeColStart, makeRowTop, placeOnPage } from "../src/paging";

describe("charts and pictures on a page", () => {
  it("find their place on the sheet, with hidden rows and columns taking no room", () => {
    const col = makeColStart([90, 0, 90, 50]);
    expect([col(0), col(1), col(2), col(3), col(4), col(6)]).toEqual([0, 90, 90, 180, 230, 230 + 2 * 90]);
    const row = makeRowTop(new Map([[1, 0], [3, 60]]));
    expect([row(0), row(1), row(2), row(3), row(4)]).toEqual([0, 22, 22, 44, 44 + 60]);
    const box = floatBox({ fromCol: 2, fromRow: 2, fromColOff: 9525 * 10, fromRowOff: 0, toCol: 3, toRow: 4, toColOff: 0, toRowOff: 9525 * 5 }, col, row, 8);
    expect(box).toEqual({ x: 100, y: 22, w: 80, h: 44 + 60 + 5 - 22 });
    expect(floatBox({ fromCol: 0, fromRow: 0, fromColOff: 0, fromRowOff: 0, toCol: 0, toRow: 0, toColOff: 0, toRowOff: 0 }, col, row, 8)).toEqual({ x: 0, y: 0, w: 8, h: 8 });
  });
  it("land on the pages they touch, and are left off the ones they miss", () => {
    const page = { x0: 200, y0: 100, width: 300, height: 200, headW: 0, headH: 0, titleH: 0 };
    expect(placeOnPage({ x: 250, y: 130, w: 50, h: 40 }, page)).toEqual({ left: 50, top: 30 });
    expect(placeOnPage({ x: 0, y: 0, w: 100, h: 100 }, page)).toBeNull();
    // one that starts on an earlier page still shows its end here
    expect(placeOnPage({ x: 150, y: 130, w: 100, h: 40 }, page)).toEqual({ left: -50, top: 30 });
    // below a repeated title row
    expect(placeOnPage({ x: 250, y: 100, w: 50, h: 40 }, { ...page, titleH: 22, headH: 20 })).toEqual({ left: 50, top: 42 });
  });
});

import { breakIndexes, cut as cutRuns, fillTokens } from "../src/paging";

describe("manual page breaks and header text", () => {
  it("starts a new page at a forced break even when there is room", () => {
    expect(cutRuns([10, 10, 10, 10], 1000, 0, 0, new Set([2]))).toEqual([[0, 1], [2, 3]]);
  });
  it("finds where the breaks fall among the rows that show", () => {
    // rows 3 and 4 are hidden: a break above row 4 falls before the first row shown after it
    expect([...breakIndexes([4, 7], [0, 1, 2, 5, 6, 7, 8])]).toEqual([3, 5]);
    expect(breakIndexes([0], [0, 1]).size).toBe(0);
  });
  it("fills in the page number, date and names", () => {
    const v = { page: 2, pages: 5, date: "1/2/2026", file: "Sales", sheet: "Q1" };
    expect(fillTokens("&[File] – &[Sheet]: &[Page]/&[Pages] &[Date]", v)).toBe("Sales – Q1: 2/5 1/2/2026");
  });
});
