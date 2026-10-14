import { describe, expect, it } from "vitest";
import { FUNCTION_DOCS } from "../src/functions";
import { argSpan, callAt, nameAt, suggestions } from "../src/suggest";

describe("the table of functions", () => {
  it("has a name and a sentence for each, and no name twice", () => {
    const names = FUNCTION_DOCS.map((d) => d.name);
    expect(new Set(names).size).toBe(names.length);
    expect(FUNCTION_DOCS.every((d) => /^[A-Z][A-Z0-9.]*$/.test(d.name) && d.about.length > 3)).toBe(true);
    expect(names).toContain("VLOOKUP");
  });
});

describe("the name being typed", () => {
  it("is found after operators and brackets, not in text or in references", () => {
    expect(nameAt("=su", 3)).toEqual({ start: 1, typed: "su" });
    expect(nameAt("=1+SUM(a", 8)).toEqual({ start: 7, typed: "a" });
    expect(nameAt("=IF(A1>1,VL", 11)).toEqual({ start: 9, typed: "VL" });
    expect(nameAt("=\"su", 4)).toBeNull();
    expect(nameAt("su", 2)).toBeNull(); // not a formula
    expect(nameAt("=Sheet2!A", 9)).toBeNull();
    expect(nameAt("=A1+", 4)).toBeNull();
  });
  it("is matched to functions, shorter names first", () => {
    const names = suggestions("su", FUNCTION_DOCS).map((d) => d.name);
    expect(names[0]).toBe("SUM");
    expect(names).toContain("SUMIF");
    expect(suggestions("", FUNCTION_DOCS)).toEqual([]);
    expect(suggestions("zzz", FUNCTION_DOCS)).toEqual([]);
    expect(suggestions("su", FUNCTION_DOCS, 2)).toHaveLength(2);
  });
});

describe("the call the cursor is in", () => {
  it("is found with its argument number, through brackets and texts", () => {
    expect(callAt("=SUM(A1,", 8)).toEqual({ name: "SUM", arg: 1 });
    expect(callAt("=IF(A1>1,SUM(B1,B2),", 20)).toEqual({ name: "IF", arg: 2 });
    expect(callAt("=IF(A1>1,SUM(B1,B2),", 16)).toEqual({ name: "SUM", arg: 1 });
    expect(callAt('=TEXT(A1,"a,b', 13)).toEqual({ name: "TEXT", arg: 1 });
    expect(callAt("=A1+(2", 6)).toBeNull();
    expect(callAt("=SUM(A1)", 8)).toBeNull();
  });
  it("points at the argument in the signature", () => {
    const args = "lookup, table, column, [exact]";
    const [a, b] = argSpan(args, 2)!;
    expect(args.slice(a, b)).toBe("column");
    const [c, d] = argSpan("number1, [number2], …", 7)!;
    expect("number1, [number2], …".slice(c, d)).toBe("…");
    expect(argSpan("", 0)).toBeNull();
  });
});
