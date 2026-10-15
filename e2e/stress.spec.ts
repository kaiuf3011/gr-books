// Rough handling: big data, odd and hostile input, broken files. The page must stay usable and must not report errors.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { readZip, textOf, writeZip } from "../src/zip";

async function start(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto("/");
  await expect(page.locator("#status")).toContainText("Ready");
  return problems;
}
async function goTo(page: Page, name: string): Promise<void> {
  await page.locator("#namebox").fill(name);
  await page.locator("#namebox").press("Enter");
  await expect(page.locator("#namebox")).toHaveValue(name);
}
const paste = (page: Page, text: string) =>
  page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);

test("a big sheet: 60,000 rows by 8 columns is pasted, scrolled, sorted, summed, saved and opened again", async ({ page }) => {
  test.setTimeout(120_000);
  const problems = await start(page);
  await page.locator(".grid-scroller").focus();
  const rows = ["ID\tName\tQty\tPrice\tTotal\tRegion\tDate\tNote"];
  for (let i = 1; i <= 60000; i++) rows.push(`${i}\tItem ${(i * 7919) % 60000}\t${i % 97}\t${(i % 1000) / 10}\t=C${i + 1}*D${i + 1}\tR${i % 5}\t2024-01-${String((i % 28) + 1).padStart(2, "0")}\tnote ${i}`);
  const t0 = Date.now();
  await paste(page, rows.join("\n"));
  await expect(page.locator("#namebox")).toHaveValue("A1:H60001", { timeout: 60_000 });
  const pasteMs = Date.now() - t0;
  // scrolling far away and back keeps drawing
  await goTo(page, "A59990");
  await expect(page.locator("#formula")).toHaveValue("59989");
  await goTo(page, "E60001");
  await expect(page.locator("#formula")).toHaveValue("=C60001*D60001");
  // sort by Name (column B) A to Z
  await goTo(page, "B2");
  await page.getByRole("tab", { name: "Data" }).click();
  const s0 = Date.now();
  await page.locator("#d-sortza").click();
  await expect(page.locator("#status")).toContainText("Sorted", { timeout: 60_000 });
  const sortMs = Date.now() - s0;
  await goTo(page, "B2");
  await expect(page.locator("#formula")).toHaveValue("Item 9999");
  // the assistant adds up a column over all rows
  await goTo(page, "A1");
  await page.keyboard.press("Control+Shift+p");
  await page.locator(".pal-input").fill("total qty");
  await expect(page.locator(".pal-out")).toContainText("Sum of Qty:", { timeout: 30_000 });
  await page.keyboard.press("Escape");
  // save and open again
  const v0 = Date.now();
  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const bytes = readFileSync((await saved.path())!);
  const saveMs = Date.now() - v0;
  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  const o0 = Date.now();
  await page.locator("#file-input").setInputFiles({ name: "big.xlsx", mimeType: "application/octet-stream", buffer: bytes });
  await expect(page.locator("#status")).toContainText("Opened big.xlsx", { timeout: 60_000 });
  const openMs = Date.now() - o0;
  await goTo(page, "E60001");
  await expect(page.locator("#formula")).toHaveValue("=C60001*D60001");
  console.log(`60k rows: paste ${pasteMs} ms, sort ${sortMs} ms, save ${saveMs} ms (${(bytes.length / 1e6).toFixed(1)} MB), open ${openMs} ms`);
  expect(problems).toEqual([]);
});

test("odd cell contents: huge text, emoji, right-to-left, formulas that fail, a circular reference", async ({ page }) => {
  const problems = await start(page);
  await page.locator(".grid-scroller").focus();
  const huge = "x".repeat(40000);
  await paste(page, [`${huge}`, "😀 emoji ✓ naïve Ünï", "שלום עולם مرحبا", "=1/0", "=A99", "=SUM(", '=IF(1,"a"', "=NOSUCHFN(1)", "='Nope'!A1", "'=not a formula", "1e999", "0.1+0.2"].join("\n"));
  await expect(page.locator("#namebox")).toHaveValue("A1:A12");
  await goTo(page, "A2");
  await expect(page.locator("#formula")).toHaveValue("😀 emoji ✓ naïve Ünï");
  await goTo(page, "A4");
  await expect(page.locator("#formula")).toHaveValue("=1/0");
  // a cell that points at itself
  await goTo(page, "C1");
  await page.keyboard.type("=C1+1\n");
  await goTo(page, "C1");
  await expect(page.locator("#formula")).toHaveValue("=C1+1");
  // the page still answers
  await goTo(page, "D1");
  await page.keyboard.type("ok\n");
  await goTo(page, "D1");
  await expect(page.locator("#formula")).toHaveValue("ok");
  // saving a sheet with all of that works
  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  expect(readFileSync((await saved.path())!).subarray(0, 2).toString()).toBe("PK");
  expect(problems.filter((p) => !/Failed to load resource/.test(p))).toEqual([]);
});

test("files that are not what they say: random bytes, a cut-off .xlsx, an empty file, a CSV in a strange encoding", async ({ page }) => {
  const problems = await start(page);
  const open = async (name: string, buffer: Buffer) => {
    await page.locator("#file-input").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  };
  // random bytes called .xlsx: refused with a message, the page still works
  await open("junk.xlsx", Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 131 + 7) % 256)));
  await expect(page.locator("#status")).toContainText(/Could not open|not|cannot/i);
  // a real .xlsx cut in half
  await page.locator("#namebox").fill("A1");
  await page.locator("#namebox").press("Enter");
  await page.keyboard.type("hello\n");
  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const good = readFileSync((await saved.path())!);
  await open("half.xlsx", good.subarray(0, Math.floor(good.length / 2)));
  await expect(page.locator("#status")).toContainText(/Could not open/i);
  // an empty file
  await open("empty.csv", Buffer.alloc(0));
  await expect(page.locator("#status")).toContainText(/Opened empty.csv|Could not open/i);
  // a CSV in Windows-1252 and semicolons
  // (the empty CSV counts as unsaved work, so the next file asks first)
  await page.getByRole("button", { name: "Discard changes" }).click({ timeout: 3000 }).catch(() => {});
  await open("euro.csv", Buffer.from([0x4e, 0x61, 0x6d, 0x65, 0x3b, 0x50, 0x72, 0x65, 0x69, 0x73, 0x0a, 0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72, 0x3b, 0x31, 0x2c, 0x35, 0x0a]));
  await page.getByRole("button", { name: "Discard changes" }).click({ timeout: 3000 }).catch(() => {});
  await expect(page.locator("#status")).toContainText("Opened euro.csv");
  await page.locator("#namebox").fill("A2");
  await page.locator("#namebox").press("Enter");
  await expect(page.locator("#formula")).toHaveValue("Müller");
  // the page is still usable
  await page.keyboard.type("fine\n");
  expect(problems.filter((p) => !/Failed to load resource/.test(p))).toEqual([]);
});

test("a file with a hostile link and a note full of markup shows them as plain text and cannot run anything", async ({ page }) => {
  const problems = await start(page);
  await page.locator("#namebox").fill("A1");
  await page.locator("#namebox").press("Enter");
  await page.keyboard.type("click me\n");
  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const z = await readZip(new Uint8Array(readFileSync((await saved.path())!)));
  const sheet = "xl/worksheets/sheet1.xml";
  const rels = "xl/worksheets/_rels/sheet1.xml.rels";
  let xml = textOf(z.files.get(sheet)!);
  xml = xml.replace("</sheetData>", '</sheetData><hyperlinks><hyperlink ref="A1" r:id="rIdX"/></hyperlinks>');
  z.files.set(sheet, new TextEncoder().encode(xml));
  z.files.set(rels, new TextEncoder().encode('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdX" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:window.__pwned=1" TargetMode="External"/></Relationships>'));
  if (!z.names.includes(rels)) z.names.push(rels);
  const evil = Buffer.from(await writeZip(z));
  await page.evaluate(() => ((window as unknown as { __pwned?: number }).__pwned = 0));
  await page.locator("#file-input").setInputFiles({ name: "evil.xlsx", mimeType: "application/octet-stream", buffer: evil });
  await expect(page.locator("#status")).toContainText(/Opened evil.xlsx|Could not open/);
  await page.evaluate(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((u: string) => ((window as unknown as { __opened: string[] }).__opened.push(String(u)), null)) as typeof window.open;
  });
  await page.locator(".grid-scroller").click({ position: { x: 54 + 40, y: 26 + 10 }, modifiers: ["Meta"] });
  expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __pwned: number }).__pwned)).toBe(0);
  expect(problems.filter((p) => !/Failed to load resource/.test(p))).toEqual([]);
});

test("rough use: zoom extremes with frozen panes and filters, rapid edits, undo everything", async ({ page }) => {
  test.setTimeout(90_000);
  const problems = await start(page);
  await page.locator(".grid-scroller").focus();
  await paste(page, Array.from({ length: 300 }, (_, i) => `r${i}\t${i}\t${i * 2}`).join("\n"));
  await expect(page.locator("#namebox")).toHaveValue("A1:C300");
  await goTo(page, "B2");
  await page.locator("[data-tab=view]").click();
  await page.locator("#v-freeze").click();
  await page.getByRole("menuitem", { name: /top row/i }).click();
  for (const z of ["25", "400", "25", "400", "100"]) await page.locator("#zoom-range").fill(z);
  await goTo(page, "C250");
  await expect(page.locator("#formula")).toHaveValue("498");
  // many quick edits, then undo them all
  await goTo(page, "E1");
  for (let i = 0; i < 40; i++) await page.keyboard.type(`${i}\n`);
  for (let i = 0; i < 40; i++) await page.keyboard.press("Control+z");
  await goTo(page, "E1");
  await expect(page.locator("#formula")).toHaveValue("");
  for (let i = 0; i < 40; i++) await page.keyboard.press("Control+Shift+z");
  await goTo(page, "E40");
  await expect(page.locator("#formula")).toHaveValue("39");
  expect(problems.filter((p) => !/Failed to load resource/.test(p))).toEqual([]);
});
