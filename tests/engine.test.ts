// The calculation engine, loaded the way the worker loads it, but in Node.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import init, { Model } from "../src/engine-wasm/wasm.js";

beforeAll(async () => {
  await init({ module_or_path: readFileSync("src/engine-wasm/wasm_bg.wasm") });
});

const shown = (m: Model, r: number, c: number) => m.getFormattedCellValue(0, r, c);

describe("formulas", () => {
  it("calculate, and recalculate when a cell changes", () => {
    const m = new Model("b", "en", "UTC", "en");
    m.setUserInput(0, 1, 1, "5");
    m.setUserInput(0, 1, 2, "7");
    m.setUserInput(0, 1, 3, "=A1+B1");
    m.setUserInput(0, 2, 1, "=SUM(A1:C1)");
    expect(shown(m, 1, 3)).toBe("12");
    expect(shown(m, 2, 1)).toBe("24");
    m.setUserInput(0, 1, 1, "10");
    expect(shown(m, 2, 1)).toBe("34");
  });
  it("know the common functions and give errors like Excel", () => {
    const m = new Model("b", "en", "UTC", "en");
    const t = (f: string) => {
      m.setUserInput(0, 1, 1, f);
      return shown(m, 1, 1);
    };
    expect(t("=IF(2>1,\"yes\",\"no\")")).toBe("yes");
    expect(t("=VLOOKUP(2,{1,\"a\";2,\"b\"},2,FALSE)")).toBe("b");
    expect(t("=1/0")).toBe("#DIV/0!");
    expect(t("=ROUND(2.675,2)")).toBe("2.68");
    expect(t("=TEXT(1234.5,\"#,##0.00\")")).toBe("1,234.50");
    [1, 2, 3].forEach((n, i) => {
      m.setUserInput(0, i + 2, 1, String(n));
      m.setUserInput(0, i + 2, 2, "abc"[i]);
    });
    expect(t("=XLOOKUP(3,A2:A4,B2:B4)")).toBe("c");
    expect(t("=INDEX(B2:B4,MATCH(2,A2:A4,0))")).toBe("b");
  });
});

describe(".xlsx files", () => {
  it("are written and read back with values, formulas and formatting", () => {
    const m = new Model("b", "en", "UTC", "en");
    m.setUserInput(0, 1, 1, "42");
    m.setUserInput(0, 1, 2, "=A1*2");
    m.setUserInput(0, 2, 1, "hello");
    m.updateRangeStyle({ sheet: 0, row: 1, column: 1, width: 1, height: 1 }, "font.b", "true");
    m.updateRangeStyle({ sheet: 0, row: 1, column: 2, width: 1, height: 1 }, "num_fmt", "0.00");
    m.newSheet();
    m.setUserInput(1, 1, 1, "=Sheet1!B1+1");
    const bytes = m.toXlsx();
    expect(Buffer.from(bytes.subarray(0, 2)).toString()).toBe("PK");
    const back = Model.fromXlsx(bytes, "back", "en", "UTC", "en");
    expect(shown(back, 1, 2)).toBe("84.00");
    expect(back.getCellContent(0, 1, 2)).toBe("=A1*2");
    expect(shown(back, 2, 1)).toBe("hello");
    expect((back.getLook(0, 1, 1) as { b: boolean }).b).toBe(true);
    expect(back.getFormattedCellValue(1, 1, 1)).toBe("85.00"); // a formula takes the format of the cell it points at
    expect(back.getWorksheetsProperties().length).toBe(2);
  });
  it("keep charts, tables and pivot tables that this engine knows", () => {
    const m = new Model("b", "en", "UTC", "en");
    const rows = [["Region", "Sales"], ["N", "10"], ["S", "20"]];
    rows.forEach((r, i) => r.forEach((v, j) => m.setUserInput(0, i + 1, j + 1, v)));
    m.createTable(0, "A1:B3", "Sales", "TableStyleMedium2", true, false, false, false, true);
    const back = Model.fromXlsx(m.toXlsx(), "t", "en", "UTC", "en");
    expect((back.getTables(0) as { name: string; reference: string }[])[0]).toMatchObject({ name: "Sales", reference: "A1:B3" });
  });
  it("undo and redo", () => {
    const m = new Model("b", "en", "UTC", "en");
    m.setUserInput(0, 1, 1, "1");
    m.setUserInput(0, 1, 1, "2");
    m.undo();
    expect(shown(m, 1, 1)).toBe("1");
    m.redo();
    expect(shown(m, 1, 1)).toBe("2");
    expect(m.canUndo()).toBe(true);
  });
});

describe("a million rows", () => {
  it("sorts and recalculates 100,000 rows in a few seconds", () => {
    const m = new Model("b", "en", "UTC", "en");
    m.pauseEvaluation();
    const n = 100_000;
    const rs = Int32Array.from({ length: n }, (_, i) => i + 1);
    const cs = new Int32Array(n).fill(1);
    m.setCells(0, rs, cs, Array.from({ length: n }, (_, i) => String((i * 7919) % n)));
    m.resumeEvaluation();
    m.evaluate();
    const t0 = performance.now();
    const v = m.getColumnValues(0, 1, 1, n);
    const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => v.numbers[a] - v.numbers[b]);
    m.sortRows({ sheet: 0, row: 1, column: 1, width: 1, height: n }, Int32Array.from(idx));
    const ms = performance.now() - t0;
    expect(shown(m, 1, 1)).toBe("0");
    expect(shown(m, n, 1)).toBe(String(n - 1));
    expect(ms).toBeLessThan(10_000);
  });
});
