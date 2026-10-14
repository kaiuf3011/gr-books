import { describe, expect, it } from "vitest";
import { lineHeight, textHeight, wrapLines } from "../src/wrap";

const six = (t: string) => t.length * 6; // every character 6 pixels wide

describe("wrapping text", () => {
  it("breaks at spaces", () => {
    expect(wrapLines("the quick brown fox", 60, six)).toEqual(["the quick", "brown fox"]);
    expect(wrapLines("a b c", 600, six)).toEqual(["a b c"]);
  });
  it("keeps line breaks, and empty lines", () => {
    expect(wrapLines("one\ntwo\n\nthree", 600, six)).toEqual(["one", "two", "", "three"]);
  });
  it("breaks a word wider than the cell", () => {
    const lines = wrapLines("supercalifragilistic", 60, six);
    expect(lines.join("")).toBe("supercalifragilistic");
    expect(lines.every((l) => six(l) <= 60)).toBe(true);
    expect(lines.length).toBe(2);
  });
  it("gives text with nothing in it one empty line, and never loops on a very narrow cell", () => {
    expect(wrapLines("", 60, six)).toEqual([""]);
    expect(wrapLines("abc", 1, six).join("")).toBe("abc");
  });
  it("works out the height of the lines", () => {
    expect(lineHeight(12)).toBe(15);
    expect(textHeight(1, 12)).toBe(21);
    expect(textHeight(3, 12)).toBe(51);
  });
});
