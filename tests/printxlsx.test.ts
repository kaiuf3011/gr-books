// Print settings written into a real .xlsx made by the engine, read back, and the file opened by the engine again.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import init, { Model } from "../src/engine-wasm/wasm.js";
import { DEFAULT_PRINT } from "../src/paging";
import { type PrintInfo, parseArea, readPrint, splitHeader, toExcelText, writePrint } from "../src/printxlsx";
import { readZip, textOf, writeZip } from "../src/zip";

beforeAll(async () => {
  await init({ module_or_path: readFileSync("src/engine-wasm/wasm_bg.wasm") });
});

const look = { ...DEFAULT_PRINT };

describe("zip", () => {
  it("writes and reads files back", async () => {
    const files = new Map([["a.txt", new TextEncoder().encode("hello hello hello")], ["d/b.xml", new TextEncoder().encode("<x/>")]]);
    const z = await readZip(await writeZip({ names: ["a.txt", "d/b.xml"], files }));
    expect(textOf(z.files.get("a.txt")!)).toBe("hello hello hello");
    expect(z.names).toEqual(["a.txt", "d/b.xml"]);
  });
});

describe("header text", () => {
  it("goes to and from Excel's codes", () => {
    expect(toExcelText("Page &[Page] of &[Pages] & more")).toBe("Page &P of &N && more");
    expect(splitHeader("&L&F&CPage &P of &N&R&D")).toEqual(["&[File]", "Page &[Page] of &[Pages]", "&[Date]"]);
    expect(splitHeader('&C&"Arial,Bold"&12Title')).toEqual(["", "Title", ""]);
    expect(splitHeader("Plain")).toEqual(["", "Plain", ""]);
  });
  it("reads print areas", () => {
    expect(parseArea("'My Sheet'!$B$2:$D$9")).toEqual({ r0: 1, c0: 1, r1: 8, c1: 3 });
    expect(parseArea("Sheet1!$A$1")).toEqual({ r0: 0, c0: 0, r1: 0, c1: 0 });
  });
});

describe("print settings in a file", () => {
  it("are written, read back, and the file still opens", async () => {
    const m = new Model("Book", "en", "UTC", "en");
    m.setUserInput(0, 1, 1, "1");
    m.setUserInput(0, 2, 1, "2");
    m.newSheet();
    m.setUserInput(1, 1, 1, "x");
    const plain = m.toXlsx();
    const info: PrintInfo = {
      sheets: [{ name: "Sheet1", area: { r0: 0, c0: 0, r1: 4, c1: 2 }, rows: [3], cols: [2] }],
      options: { ...look, orientation: "landscape", paper: "letter", gridlines: true, headerC: "Report &[Sheet]", footerL: "Mine", footer: true },
    };
    const out = await writePrint(plain, info);
    expect(out.length).toBeGreaterThan(plain.length - 200);
    // the engine can still open it
    const again = Model.fromXlsx(out, "Book", "en", "UTC", "en");
    expect(again.getFormattedCellValue(0, 2, 1)).toBe("2");
    const sheet1 = textOf((await readZip(out)).files.get("xl/worksheets/sheet1.xml")!);
    expect(sheet1).toContain('<rowBreaks count="1"');
    expect(sheet1.indexOf("<pageMargins")).toBeLessThan(sheet1.indexOf("<pageSetup"));
    expect(sheet1.indexOf("<pageSetup")).toBeLessThan(sheet1.indexOf("<rowBreaks"));
    const read = await readPrint(out);
    expect(read.sheets).toEqual([{ name: "Sheet1", area: { r0: 0, c0: 0, r1: 4, c1: 2 }, rows: [3], cols: [2] }]);
    expect(read.options).toMatchObject({ orientation: "landscape", paper: "letter", gridlines: true, headerC: "Report &[Sheet]", footerL: "Mine" });
  });
  it("leave a plain file as it was", async () => {
    const m = new Model("Book", "en", "UTC", "en");
    const plain = m.toXlsx();
    const out = await writePrint(plain, { sheets: [], options: look });
    expect(out).toBe(plain);
    expect(await readPrint(plain)).toEqual({ sheets: [], options: {} });
  });
});
