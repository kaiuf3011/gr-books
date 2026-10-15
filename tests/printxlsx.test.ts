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
      sheets: [
        { name: "Sheet1", area: { r0: 0, c0: 0, r1: 4, c1: 2 }, rows: [3], cols: [2], page: { orientation: "landscape", paper: "letter", gridlines: true, headerC: "Report &[Sheet]", footerL: "Mine", footer: true } },
        { name: "Sheet2", area: null, rows: [], cols: [], page: { paper: "legal" } },
      ],
      options: { ...look },
    };
    const out = await writePrint(plain, info);
    // the engine can still open it
    const again = Model.fromXlsx(out, "Book", "en", "UTC", "en");
    expect(again.getFormattedCellValue(0, 2, 1)).toBe("2");
    const sheet1 = textOf((await readZip(out)).files.get("xl/worksheets/sheet1.xml")!);
    expect(sheet1).toContain('<rowBreaks count="1"');
    expect(sheet1.indexOf("<pageMargins")).toBeLessThan(sheet1.indexOf("<pageSetup"));
    expect(sheet1.indexOf("<pageSetup")).toBeLessThan(sheet1.indexOf("<rowBreaks"));
    const read = await readPrint(out);
    expect(read.sheets).toHaveLength(2);
    expect(read.sheets[0]).toMatchObject({ name: "Sheet1", area: { r0: 0, c0: 0, r1: 4, c1: 2 }, rows: [3], cols: [2], page: { orientation: "landscape", paper: "letter", gridlines: true, headerC: "Report &[Sheet]", footerL: "Mine" } });
    // each sheet keeps its own: the second has legal paper (and no grid lines or header)
    expect(read.sheets[1]).toMatchObject({ name: "Sheet2", page: { paper: "legal" } });
    expect(read.sheets[1].page).not.toHaveProperty("gridlines");
  });
  it("leave a plain file as it was", async () => {
    const m = new Model("Book", "en", "UTC", "en");
    const plain = m.toXlsx();
    const out = await writePrint(plain, { sheets: [], options: look });
    expect(out).toBe(plain);
    expect(await readPrint(plain)).toEqual({ sheets: [], options: {} });
  });
});

describe("tab colours", () => {
  it("are written into the file and read back (the engine drops them by itself)", async () => {
    const m = new Model("Book", "en", "UTC", "en");
    m.newSheet();
    m.setSheetColor(1, "#2E75B6" as never);
    const plain = m.toXlsx();
    expect(await readPrint(plain)).toEqual({ sheets: [], options: {} }); // lost by the engine
    const props = (m.getWorksheetsProperties() as { color?: string }[]).map((x) => x.color || undefined);
    expect(props).toEqual([undefined, "#2E75B6"]);
    const out = await writePrint(plain, { sheets: [], options: look, tabColors: props });
    expect(textOf((await readZip(out)).files.get("xl/worksheets/sheet2.xml")!)).toContain('<tabColor rgb="FF2E75B6"/>');
    expect((await readPrint(out)).tabColors).toEqual([undefined, "#2E75B6"]);
    expect(Model.fromXlsx(out, "Book", "en", "UTC", "en").getFormattedCellValue(0, 1, 1)).toBe("");
  });
  it("can be cleared with an empty colour, and names survive a save", () => {
    const m = new Model("Book", "en", "UTC", "en");
    m.setSheetColor(0, "#FF0000" as never);
    m.setSheetColor(0, "" as never);
    expect((m.getWorksheetsProperties() as { color?: string }[])[0].color || undefined).toBeUndefined();
    m.newDefinedName("Total", null, "Sheet1!$A$1:$A$3");
    const again = Model.fromXlsx(m.toXlsx(), "Book", "en", "UTC", "en");
    expect(again.getDefinedNameList()).toEqual([{ name: "Total", formula: "Sheet1!$A$1:$A$3" }]);
  });
});

import { autoFilterXml, parseAutoFilter } from "../src/printxlsx";
import { BLANK, type Criteria } from "../src/filter";

describe("filters in a file", () => {
  const range = { r0: 0, c0: 1, r1: 9, c1: 4 };
  const columns: [number, Criteria][] = [
    [1, { values: ["a", "b & c", BLANK] }],
    [2, { cond: { op: "gt", a: "5" } }],
    [3, { cond: { op: "between", a: "1", b: "9" } }],
    [4, { cond: { op: "contains", a: "x" } }],
  ];
  it("are written as Excel's autoFilter and read back the same", () => {
    const xml = autoFilterXml({ sheet: 0, range, columns });
    expect(xml).toContain('<autoFilter ref="B1:E10">');
    expect(xml).toContain('<filterColumn colId="0"><filters blank="1"><filter val="a"/><filter val="b &amp; c"/></filters>');
    expect(xml).toContain('<customFilter operator="greaterThan" val="5"/>');
    expect(xml).toContain('<customFilter val="*x*"/>');
    expect(parseAutoFilter(`<sheetData/>${xml}`, 0)).toEqual({ sheet: 0, range, columns });
  });
  it("cover every condition", () => {
    const all = (["eq", "ne", "gt", "ge", "lt", "le", "contains", "notContains", "begins", "ends"] as const).map((op, i): [number, Criteria] => [i, { cond: { op, a: "7" } }]);
    all.push([10, { cond: { op: "blank", a: "" } }], [11, { cond: { op: "nonblank", a: "" } }]);
    const f = { sheet: 0, range: { r0: 0, c0: 0, r1: 3, c1: 11 }, columns: all };
    expect(parseAutoFilter(autoFilterXml(f), 0)).toEqual(f);
  });
  it("keep rules of other kinds as Excel wrote them (top 10, dates, an OR of two conditions) and write them back", () => {
    const src = '<autoFilter ref="A1:D9"><filterColumn colId="0"><top10 top="1" percent="0" val="3"/></filterColumn>' +
      '<filterColumn colId="1"><dynamicFilter type="thisMonth"/></filterColumn>' +
      '<filterColumn colId="2"><customFilters><customFilter operator="lessThan" val="2"/><customFilter operator="greaterThan" val="8"/></customFilters></filterColumn>' +
      '<filterColumn colId="3"><filters><filter val="x"/></filters></filterColumn></autoFilter>';
    const f = parseAutoFilter(src, 0)!;
    expect(f.columns.map(([c, k]) => [c, Object.keys(k)])).toEqual([[0, ["raw"]], [1, ["raw"]], [2, ["raw"]], [3, ["values"]]]);
    const out = autoFilterXml(f);
    expect(out).toContain('<top10 top="1" percent="0" val="3"/>');
    expect(out).toContain('<dynamicFilter type="thisMonth"/>');
    expect(out).toContain('<customFilter operator="greaterThan" val="8"/>');
    expect(parseAutoFilter(out, 0)).toEqual(f);
  });
  it("go into a real file, which the engine still opens", async () => {
    const m = new Model("Book", "en", "UTC", "en");
    m.setUserInput(0, 1, 1, "Name");
    m.setUserInput(0, 2, 1, "x");
    const out = await writePrint(m.toXlsx(), { sheets: [], options: look, filters: [{ sheet: 0, range: { r0: 0, c0: 0, r1: 1, c1: 0 }, columns: [[0, { values: ["x"] }]] }] });
    const sheet = textOf((await readZip(out)).files.get("xl/worksheets/sheet1.xml")!);
    expect(sheet.indexOf("</sheetData>")).toBeLessThan(sheet.indexOf("<autoFilter"));
    expect(Model.fromXlsx(out, "Book", "en", "UTC", "en").getFormattedCellValue(0, 2, 1)).toBe("x");
    expect((await readPrint(out)).filters).toEqual([{ sheet: 0, range: { r0: 0, c0: 0, r1: 1, c1: 0 }, columns: [[0, { values: ["x"] }]] }]);
  });
});

describe("margins, scale, headings, centring and title row in a file", () => {
  const sheets = (page: NonNullable<PrintInfo["sheets"][number]["page"]>): PrintInfo => ({ sheets: [{ name: "Sheet1", area: null, rows: [], cols: [], page }], options: { ...look } });
  const make = async (info: PrintInfo) => {
    const m = new Model("Book", "en", "UTC", "en");
    m.setUserInput(0, 1, 1, "a");
    const out = await writePrint(m.toXlsx(), info);
    expect(Model.fromXlsx(out, "Book", "en", "UTC", "en").getFormattedCellValue(0, 1, 1)).toBe("a"); // the engine still opens it
    return out;
  };
  it("fit to the width of a page", async () => {
    const out = await make(sheets({ ...look, margins: "narrow", scaleMode: "width", headings: true, centre: true, titleRow: true }));
    const z = await readZip(out);
    const xml = textOf(z.files.get("xl/worksheets/sheet1.xml")!);
    expect(xml).toContain('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    expect(xml).toContain('fitToWidth="1" fitToHeight="0"');
    expect(xml).toContain('<pageMargins left="0.25" right="0.25" top="0.75" bottom="0.75"');
    expect(xml).toContain('horizontalCentered="1" headings="1"');
    expect(textOf(z.files.get("xl/workbook.xml")!)).toContain("_xlnm.Print_Titles");
    const read = (await readPrint(out)).sheets[0].page!;
    expect(read).toMatchObject({ margins: "narrow", scaleMode: "width", headings: true, centre: true, titleRow: true });
  });
  it("a percentage, and the whole sheet on one page", async () => {
    const pct = (await readPrint(await make(sheets({ ...look, scaleMode: "percent", percent: 80 })))).sheets[0].page!;
    expect(pct).toMatchObject({ scaleMode: "percent", percent: 80 });
    const one = (await readPrint(await make(sheets({ ...look, scaleMode: "page" })))).sheets[0].page!;
    expect(one.scaleMode).toBe("page");
  });
  it("leave margins alone when none are chosen, and do not invent any when reading a plain file", async () => {
    const out = await make(sheets({ ...look, orientation: "landscape" }));
    expect(textOf((await readZip(out)).files.get("xl/worksheets/sheet1.xml")!)).toContain('<pageMargins left="0.7"');
    expect((await readPrint(out)).sheets[0].page).not.toHaveProperty("margins");
  });
});
