import { describe, expect, it } from "vitest";
import { decode, guessSeparator, parse, stringify } from "../src/csv";
import { cellName, colName, parseCell, parseRange, rangeName } from "../src/refs";

describe("csv", () => {
  it("reads quotes, doubled quotes and line breaks inside quotes", () => {
    expect(parse('a,"b,c","d ""x"""\r\n1,2,3\n')).toEqual([["a", "b,c", 'd "x"'], ["1", "2", "3"]]);
    expect(parse('"two\nlines",x')).toEqual([["two\nlines", "x"]]);
    expect(parse("a,,c")).toEqual([["a", "", "c"]]);
    expect(parse("")).toEqual([]);
  });
  it("writes what it reads", () => {
    const rows = [["a,b", 'q"', "line\nbreak"], ["", "x", "y"]];
    expect(parse(stringify(rows))).toEqual(rows);
  });
  it("guesses the separator and the encoding", () => {
    expect(guessSeparator("a;b;c\n1;2;3")).toBe(";");
    expect(guessSeparator("a\tb\n1\t2")).toBe("\t");
    expect(guessSeparator("a,b\n1,2")).toBe(",");
    expect(decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]))).toBe("hi");
    expect(decode(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe("café");
  });
});

describe("cell names", () => {
  it("converts both ways", () => {
    expect(colName(0)).toBe("A");
    expect(colName(25)).toBe("Z");
    expect(colName(26)).toBe("AA");
    expect(colName(16383)).toBe("XFD");
    expect(cellName(2, 1)).toBe("B3");
    expect(parseCell("$B$3")).toEqual({ row: 2, col: 1 });
    expect(parseCell("xfd1048576")).toEqual({ row: 1048575, col: 16383 });
    expect(parseCell("nope")).toBeUndefined();
    expect(parseRange("C3:A1")).toEqual({ r0: 0, c0: 0, r1: 2, c1: 2 });
    expect(rangeName({ r0: 0, c0: 0, r1: 0, c1: 0 })).toBe("A1");
    expect(rangeName({ r0: 0, c0: 0, r1: 4, c1: 2 })).toBe("A1:C5");
  });
});
