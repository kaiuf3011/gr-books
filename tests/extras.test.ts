import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import init, { Model } from "../src/engine-wasm/wasm.js";
import { cleanAddress, cleanLocation, looksLikeLink, splitLocation } from "../src/extras";
import { makeExtraOps } from "../src/extraops";

beforeAll(async () => {
  await init({ module_or_path: readFileSync("src/engine-wasm/wasm_bg.wasm") });
});

describe("addresses", () => {
  it("are completed when that is safe and refused when it is not", () => {
    expect(cleanAddress("example.com")).toBe("https://example.com");
    expect(cleanAddress("example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(cleanAddress("https://example.com/x")).toBe("https://example.com/x");
    expect(cleanAddress("a@b.com")).toBe("mailto:a@b.com");
    expect(cleanAddress("mailto:a@b.com")).toBe("mailto:a@b.com");
    expect(cleanAddress("tel:+441234")).toBe("tel:+441234");
    expect(cleanAddress("javascript:alert(1)")).toBeNull();
    expect(cleanAddress("JavaScript:alert(1)")).toBeNull();
    expect(cleanAddress("data:text/html,<b>x</b>")).toBeNull();
    expect(cleanAddress("file:///etc/passwd")).toBeNull();
    expect(cleanAddress("vbscript:x")).toBeNull();
    expect(cleanAddress("not an address")).toBeNull();
    expect(cleanAddress("")).toBeNull();
  });
  it("become links as they are typed only when they plainly are addresses", () => {
    expect(looksLikeLink("https://example.com")).toBe("https://example.com");
    expect(looksLikeLink("www.example.com")).toBe("https://www.example.com");
    expect(looksLikeLink("see https://example.com")).toBeNull();
    expect(looksLikeLink("example")).toBeNull();
  });
  it("name places in the workbook", () => {
    expect(cleanLocation("Sheet2!B3")).toBe("Sheet2!B3");
    expect(cleanLocation("#B3")).toBe("B3");
    expect(cleanLocation("'My sheet'!A1:B2")).toBe("'My sheet'!A1:B2");
    expect(cleanLocation("nonsense")).toBeNull();
    expect(splitLocation("'My ''x'' sheet'!$B$3")).toEqual({ sheet: "My 'x' sheet", cell: "B3" });
    expect(splitLocation("B3")).toEqual({ sheet: null, cell: "B3" });
  });
});

describe("notes, links and pictures on the engine", () => {
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const place = { name: "Picture 1", description: "", format: "png", fromCol: 1, fromRow: 1, fromColOff: 0, fromRowOff: 0, toCol: 3, toRow: 4, toColOff: 0, toRowOff: 0 };
  it("keep a note and a link, and undo them", () => {
    const m = new Model("b", "en", "UTC", "en");
    const ops = makeExtraOps(() => m);
    ops.setNote(0, "B2", "hello", "Ann");
    expect(ops.notes(0).map((n) => [n.cellRef, n.text, n.authorName])).toEqual([["B2", "hello", "Ann"]]);
    ops.setLink(0, "A1:A2", { cellRef: "", target: "https://example.com", location: "", display: "x", tooltip: "" });
    expect(ops.links(0)[0].cellRef).toBe("A1:A2");
    ops.setLink(0, "A2", null);
    expect(ops.links(0)).toHaveLength(0);
    m.undo();
    expect(ops.links(0)).toHaveLength(1);
    ops.setNote(0, "B2", "", "");
    expect(ops.notes(0)).toHaveLength(0);
  });
  it("keep a picture with its bytes, tell when they change, and survive a save", () => {
    const m = new Model("b", "en", "UTC", "en");
    const ops = makeExtraOps(() => m);
    expect(ops.addPicture(0, place, png)).toBe(0);
    const [info] = ops.pictures(0);
    expect(info.size).toBe(12);
    expect(info.fromCol).toBe(1);
    expect(Array.from(ops.pictureData(0, 0))).toEqual(Array.from(png));
    ops.setPicturePlace(0, 0, { ...place, fromCol: 5, toCol: 8, description: "alt" });
    expect(ops.pictures(0)[0].key).toBe(info.key);
    expect(ops.pictures(0)[0].description).toBe("alt");
    ops.addPicture(0, place, Uint8Array.from([137, 80, 78, 71, 9, 9]));
    expect(ops.pictures(0)[1].key).not.toBe(info.key);
    const back = Model.fromXlsx(m.toXlsx(), "b", "en", "UTC", "en");
    const backOps = makeExtraOps(() => back);
    expect(backOps.pictures(0)).toHaveLength(2);
    expect(Array.from(backOps.pictureData(0, 0))).toEqual(Array.from(png));
    expect(() => ops.addPicture(0, { ...place, format: "bmp" }, png)).toThrow();
  });
  it("move with their cells", () => {
    const m = new Model("b", "en", "UTC", "en");
    const ops = makeExtraOps(() => m);
    ops.setNote(0, "B2", "n", "");
    m.insertRows(0, 1, 3);
    expect(ops.notes(0)[0].cellRef).toBe("B5");
  });
});
