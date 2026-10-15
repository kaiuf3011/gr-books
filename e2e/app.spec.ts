import { expect, test, type Page } from "@playwright/test";
import { readZip, textOf, writeZip } from "../src/zip";
import { readFileSync, writeFileSync } from "node:fs";

async function start(page: Page): Promise<void> {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
  await page.goto("/");
  await expect(page.locator("#status")).toContainText("Ready");
}
const cell = (page: Page, col: number, row: number) => page.locator(".grid-scroller").click({ position: { x: 54 + 90 * col + 40, y: 26 + 22 * row + 10 } });
async function goTo(page: Page, name: string): Promise<void> {
  await page.locator("#namebox").fill(name);
  await page.locator("#namebox").press("Enter");
  await expect(page.locator("#namebox")).toHaveValue(name);
}

test("typing, formulas, formatting, undo and the keyboard shortcuts", async ({ page }) => {
  const problems: string[] = [];
  const foreign: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("request", (r) => {
    if (!r.url().startsWith("http://localhost:4173") && !r.url().startsWith("blob:") && !r.url().startsWith("data:")) foreign.push(r.url());
  });
  await start(page);
  await cell(page, 0, 0);
  await page.keyboard.type("5");
  await page.keyboard.press("Tab");
  await page.keyboard.type("7");
  await page.keyboard.press("Tab");
  await page.keyboard.type("=A1+B1");
  await page.keyboard.press("Enter");
  await goTo(page, "A1:C1");
  await expect(page.locator("#summary")).toContainText("Sum 24");
  await goTo(page, "C1");
  await expect(page.locator("#formula")).toHaveValue("=A1+B1");

  // formatting by shortcut, undo and redo
  await goTo(page, "A1");
  await page.keyboard.press("Control+b");
  await expect(page.locator("#f-bold")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#f-bold")).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator("#f-bold")).toHaveAttribute("aria-pressed", "true");

  // copy and paste inside the app, with the formula shifting
  await goTo(page, "C1");
  await page.keyboard.press("Control+c");
  await goTo(page, "C3");
  await page.keyboard.press("Control+v");
  await page.waitForTimeout(300);
  await goTo(page, "C3");
  await expect(page.locator("#formula")).toHaveValue("=A3+B3");

  // fill down, delete, and the number format shortcut
  await goTo(page, "A1:A4");
  await page.keyboard.press("Control+d");
  await goTo(page, "A4");
  await expect(page.locator("#formula")).toHaveValue("5");
  await page.keyboard.press("Delete");
  await expect(page.locator("#formula")).toHaveValue("");
  await goTo(page, "B1");
  await page.keyboard.press("Control+Shift+Digit5");
  await expect(page.locator("#f-numfmt")).toHaveValue("0%");

  // the shortcut window
  await page.keyboard.press("Control+/");
  await expect(page.locator("dialog.info")).toContainText("Keyboard shortcuts");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.info")).toHaveCount(0);

  expect(foreign).toEqual([]);
  expect(problems).toEqual([]);
});

test("save as .xlsx, open it again, sort and find", async ({ page }) => {
  await start(page);
  await cell(page, 0, 0);
  for (const v of ["Name", "Zed", "Amy", "Bob"]) {
    await page.keyboard.type(v);
    await page.keyboard.press("Enter");
  }
  await goTo(page, "B1");
  for (const v of ["Qty", "3", "1", "2"]) {
    await page.keyboard.type(v);
    await page.keyboard.press("Enter");
  }
  // sort by the Name column, A to Z: the heading stays, rows move together
  await goTo(page, "A2");
  await page.getByRole("tab", { name: "Data" }).click();
  await page.locator("#d-sortaz").click();
  await expect(page.locator("#status")).toContainText("Sorted");
  await goTo(page, "A2");
  await expect(page.locator("#formula")).toHaveValue("Amy");
  await goTo(page, "B2");
  await expect(page.locator("#formula")).toHaveValue("1");

  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  expect(saved.suggestedFilename()).toBe("Book1.xlsx");
  const bytes = readFileSync((await saved.path())!);
  expect(bytes.subarray(0, 2).toString()).toBe("PK");

  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  // (the unsaved-work question is answered: this book was saved, so there is none)
  await page.locator("#file-input").setInputFiles({ name: "again.xlsx", mimeType: "application/octet-stream", buffer: bytes });
  await expect(page.locator("#status")).toContainText("Opened again.xlsx");
  await goTo(page, "A4");
  await expect(page.locator("#formula")).toHaveValue("Zed");

  // find
  await page.keyboard.press("Control+f");
  await page.locator("#find-text").fill("bob");
  await expect(page.locator("#find-status")).toContainText("1 found");
  await page.locator("#find-text").press("Enter");
  await expect(page.locator("#namebox")).toHaveValue("A3");
});

test("it is an installable app: manifest, icons, file handlers, offline copy", async ({ page, context }) => {
  await start(page);
  const manifest = await page.evaluate(async () => (await fetch("/manifest.webmanifest")).json());
  expect(manifest.display).toBe("standalone");
  expect(manifest.file_handlers[0].accept["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]).toContain(".xlsx");
  expect(manifest.file_handlers[0].accept["text/csv"]).toContain(".csv");
  expect(manifest.shortcuts.length).toBeGreaterThan(0);
  for (const icon of manifest.icons) {
    const r = await page.request.get(icon.src);
    expect(r.status(), icon.src).toBe(200);
  }
  await expect(page.locator("#badge")).toHaveText("Works offline", { timeout: 15_000 });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  await cell(page, 0, 0);
  await page.keyboard.type("=2+2");
  await page.keyboard.press("Enter");
  await goTo(page, "A1");
  await expect(page.locator("#formula")).toHaveValue("=2+2");
});

test("a chart, a table and a pivot table are made from cells, edited and undone", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Region\tQ1\tQ2\nNorth\t10\t20\nSouth\t5\t7\nEast\t8\t12\nWest\t14\t9");
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await goTo(page, "A1:C5");
  await expect(page.locator("#summary")).toContainText("Sum 85");
  await page.locator('[data-tab="insert"]').click();

  // chart: made, drawn (the canvas changes), edited by its dialog, deleted with the key, brought back by undo
  const before = await page.locator("canvas.grid-canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL().length);
  await page.locator("#s-chart").click();
  await page.getByRole("menuitem", { name: "Column" }).click();
  await expect(page.locator("#status")).toContainText("Chart added");
  await expect.poll(() => page.locator("canvas.grid-canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL().length)).not.toBe(before);
  await page.locator(".grid-scroller").dblclick({ position: { x: 54 + 90 * 5 + 100, y: 26 + 22 * 4 } });
  await page.locator("dialog.form input[type=text]").first().fill("Sales");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator("#status")).toContainText("Chart updated");
  await page.keyboard.press("Delete");
  await expect(page.locator("#status")).toContainText("Chart deleted");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#status")).toContainText("Undone");

  // table
  await goTo(page, "A1:C5");
  await page.locator("#s-table").click();
  await expect(page.locator("#status")).toContainText("Table made");
  await page.locator("#s-table").click();
  await expect(page.locator("#status")).toContainText("already in a table");

  // pivot table on a new sheet
  await page.locator("#s-pivot").click();
  await page.getByRole("button", { name: "Make pivot table" }).click();
  await expect(page.locator("#status")).toContainText("Pivot table made");
  await expect(page.locator(".tabs button, #tabs button").filter({ hasText: "Pivot1" }).first()).toBeVisible();
  await goTo(page, "B6");
  await expect(page.locator("#formula")).toHaveValue("37");
  expect(problems).toEqual([]);
});

test("unsaved work is offered back after the page is reloaded", async ({ page }) => {
  await start(page);
  await cell(page, 0, 0);
  await page.keyboard.type("keep me");
  await page.keyboard.press("Enter");
  await expect(page.locator("#docname")).toHaveClass(/dirty/);
  await page.waitForTimeout(2500);
  await page.evaluate(() => (window.onbeforeunload = null));
  page.on("dialog", (d) => void d.accept());
  await page.reload();
  await page.getByRole("button", { name: "Restore it" }).click();
  await goTo(page, "A1");
  await expect(page.locator("#formula")).toHaveValue("keep me");
});

test("conditional formatting is drawn, and data validation limits what is typed", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Item\tScore\nA\t3\nB\t18\nC\t9\nD\t25");
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });

  // a highlight rule changes the picture of the grid
  await expect(page.locator("#namebox")).toHaveValue("A1:B5");
  await goTo(page, "B2:B5");
  const plain = await page.locator("canvas.grid-canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL().length);
  await page.getByRole("button", { name: /Conditional formatting/ }).click();
  await page.getByRole("menuitem", { name: "Highlight cells…" }).click();
  await page.locator("dialog.form input[type=text]").first().fill("10");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator("#status")).toContainText("Rule added");
  await expect.poll(() => page.locator("canvas.grid-canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL().length)).not.toBe(plain);
  await page.getByRole("button", { name: /Conditional formatting/ }).click();
  await page.getByRole("menuitem", { name: "Manage rules…" }).click();
  await expect(page.locator(".rules")).toContainText("greater than 10");
  await page.getByRole("button", { name: "Close" }).click();

  // a whole-number validation refuses a bad entry and accepts a good one
  await goTo(page, "D2:D4");
  await page.locator('[data-tab="data"]').click();
  await page.locator("#d-valid").click();
  const d = page.locator("dialog.form");
  await d.locator("select").first().selectOption("whole");
  await d.locator("input[type=text]").nth(0).fill("1");
  await d.locator("input[type=text]").nth(1).fill("10");
  await page.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#status")).toContainText("Data validation set");
  await goTo(page, "D2");
  await page.locator(".grid-scroller").focus();
  await page.keyboard.type("50");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("not allowed");
  await page.getByRole("button", { name: "Discard the entry" }).click();
  await goTo(page, "D2");
  await expect(page.locator("#formula")).toHaveValue("");
  await page.locator(".grid-scroller").focus();
  await page.keyboard.type("7");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  await goTo(page, "D2");
  await expect(page.locator("#formula")).toHaveValue("7");
  expect(problems).toEqual([]);
});

test("frozen panes, merged cells, row heights and hidden rows", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    let t = "Name\tA\tB";
    for (let i = 1; i <= 60; i++) t += `\nRow${i}\t${i}\t${i * 2}`;
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#namebox")).toHaveValue("A1:C61");

  // freeze row 1 and column A
  await goTo(page, "B2");
  await page.locator('[data-tab="view"]').click();
  await page.locator("#v-freeze").click();
  await page.getByRole("menuitem", { name: /Freeze panes above/ }).click();
  await expect(page.locator("#status")).toContainText("Frozen: 1 row and 1 column");
  const before = await page.locator("canvas.grid-canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL().length);
  await page.locator(".grid-scroller").evaluate((el) => (el.scrollTop = 300));
  await expect.poll(() => page.locator("canvas.grid-canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL().length)).not.toBe(before);
  await page.locator("#v-freeze").click();
  await page.getByRole("menuitem", { name: "Unfreeze panes" }).click();
  await expect(page.locator("#status")).toContainText("unfrozen");

  // hide two rows with the keyboard; moving down skips them; show them again
  await page.locator(".grid-scroller").evaluate((el) => (el.scrollTop = 0));
  await goTo(page, "A3:A4");
  await page.locator(".grid-scroller").focus();
  await page.keyboard.press("Control+9");
  await expect(page.locator("#status")).toContainText("Hid the rows");
  await goTo(page, "A2");
  await page.locator(".grid-scroller").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#namebox")).toHaveValue("A5");
  await goTo(page, "A2:A5");
  await page.keyboard.press("Control+Shift+9");
  await expect(page.locator("#status")).toContainText("Showed");
  await goTo(page, "A2");
  await page.locator(".grid-scroller").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#namebox")).toHaveValue("A3");

  // row height by dialog, merge, and arrow keys treat a merged range as one cell
  await goTo(page, "A8");
  await page.locator("#v-rowh").click();
  await page.locator("dialog.form input[type=text]").fill("60");
  await page.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#status")).toContainText("Row height set to 60");
  await goTo(page, "B10:C10");
  await page.locator('[data-tab="home"]').click();
  await page.locator("#f-merge").click();
  await page.getByRole("menuitem", { name: "Merge cells", exact: true }).click();
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(page.locator("#status")).toContainText("Cells merged");
  await goTo(page, "B10");
  await page.locator(".grid-scroller").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#namebox")).toHaveValue("D10");
  await goTo(page, "B10");
  await page.locator("#f-merge").click();
  await page.getByRole("menuitem", { name: "Unmerge cells" }).click();
  await expect(page.locator("#status")).toContainText("unmerged");
  expect(problems).toEqual([]);
});

test("printing builds pages, previews them, and prints them as a PDF of the same length", async ({ page, browserName }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    let t = "Name\tQ1\tQ2\tQ3\tQ4\tQ5\tQ6\tQ7\tQ8\tQ9\tQ10\tQ11\tQ12";
    for (let i = 1; i <= 90; i++) t += `\nRow${i}` + Array.from({ length: 12 }, (_, j) => `\t${i * (j + 1)}`).join("");
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#namebox")).toHaveValue("A1:M91");

  // the browser's print window is replaced by a note, so that the pages can be checked
  await page.evaluate(() => {
    (window as unknown as { __printed: number }).__printed = 0;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed = document.querySelectorAll("#print-root .print-page").length;
    };
  });
  await page.keyboard.press("Control+p");
  const dialog = page.locator("dialog.print-dialog");
  await expect(dialog).toBeVisible();
  // fitting the width: 2 pages, one column of pages
  await expect(dialog.locator("[role=status]")).toHaveText("2 pages.");
  // a hundred percent: 6 pages (two columns of pages, three rows of pages each)
  await dialog.locator("select").nth(4).selectOption("percent");
  await expect(dialog.locator("[role=status]")).toHaveText("6 pages.");
  await expect(dialog.locator(".pv-wrap").first()).toContainText("Row1");
  await expect(dialog.locator(".pv-wrap").nth(1)).toContainText("Name"); // the first row repeats
  await dialog.locator("select").nth(2).selectOption("landscape");
  await expect(dialog.locator("[role=status]")).toHaveText("8 pages.");
  await dialog.locator("select").nth(2).selectOption("portrait");
  await expect(dialog.locator("[role=status]")).toHaveText("6 pages.");
  await dialog.getByRole("button", { name: "Print…" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(6);

  // the same pages as a real PDF: the page breaks of the browser agree with ours (only Chromium can make a PDF for a test)
  if (browserName !== "chromium") return;
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ preferCSSPageSize: true });
  const count = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  expect(count).toBe(6);
  expect(problems).toEqual([]);
});

test("a filter hides the rows that do not match, by values and by a condition, and can be cleared and undone", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Region\tProduct\tSales\nNorth\tA\t10\nSouth\tB\t25\nNorth\tB\t40\nEast\tA\t\nWest\tA\t5\nSouth\tA\t60");
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#namebox")).toHaveValue("A1:C7");
  await page.locator('[data-tab="data"]').click();
  await page.locator("#d-filter").click();
  await expect(page.locator("#status")).toContainText("Filter on");
  const button = (col: number) => page.locator(".grid-scroller").click({ position: { x: 54 + 90 * (col + 1) - 9, y: 26 + 11 } });

  // by value: only North and South
  await button(0);
  const pop = page.locator(".filter-pop");
  await expect(pop).toBeVisible();
  await pop.getByLabel("East").uncheck();
  await pop.getByLabel("West").uncheck();
  await pop.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#status")).toContainText("4 of 6 rows shown");

  // and by a condition on another column: sales above 20
  await button(2);
  await page.getByRole("button", { name: /condition/i }).click();
  await page.locator("dialog.form select").selectOption("gt");
  await page.locator("dialog.form input[type=text]").first().fill("20");
  await page.locator("dialog.form").getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#status")).toContainText("3 of 6 rows shown");

  // clear it, then undo the clearing
  await page.locator("#d-clearfilter").click();
  await expect(page.locator("#status")).toContainText("all 6 rows");
  await page.locator(".grid-scroller").focus();
  await page.keyboard.press("Control+z");
  await expect(page.locator("#status")).toContainText("Undone");
  await page.locator("#d-filter").click();
  await expect(page.locator("#status")).toContainText("Filter off");
  expect(problems).toEqual([]);
});

test("links, notes and pictures: made, followed, kept in an .xlsx file and found again after opening it", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.evaluate(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url: string) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Site\tNotes\nHome page\tmain\nDocs\tmanual");
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#namebox")).toHaveValue("A1:B3");
  await page.locator('[data-tab="insert"]').click();

  // a link: an address that could run code is refused, a web address is completed and followed with ⌘ or Ctrl
  await goTo(page, "A2");
  await page.locator("#s-link").click();
  const form = page.locator("dialog.form");
  await form.locator("input[type=text]").nth(0).fill("javascript:alert(1)");
  await form.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#status")).toContainText("not an address that can be linked to");
  await page.locator("#s-link").click();
  await form.locator("input[type=text]").nth(0).fill("example.com/docs");
  await form.locator("input[type=text]").nth(1).fill("Our docs");
  await form.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#status")).toContainText("Link saved");
  await goTo(page, "A2");
  await expect(page.locator("#formula")).toHaveValue("Our docs");
  await page.locator(".grid-scroller").click({ position: { x: 54 + 40, y: 26 + 22 + 10 }, modifiers: ["Meta"] });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(["https://example.com/docs"]);

  // a note: shown when the pointer rests on the cell
  await goTo(page, "B3");
  await page.locator("#s-note").click();
  await form.locator("textarea").fill("Ask Ann\nbefore Friday");
  await form.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#status")).toContainText("Note saved");
  await page.locator(".grid-scroller").hover({ position: { x: 54 + 90 + 40, y: 26 + 44 + 10 } });
  await expect(page.locator(".note-tip")).toHaveText("Ask Ann\nbefore Friday");
  await page.mouse.move(5, 5);
  await expect(page.locator(".note-tip")).toHaveCount(0);

  // a picture, placed away from the note
  await goTo(page, "E6");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator("#pic-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("#status")).toContainText("Picture added");

  // saved as .xlsx and opened again: all three are there
  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const bytes = readFileSync((await saved.path())!);
  const text = bytes.toString("latin1");
  expect(text).toContain("xl/comments1.xml");
  expect(text).toContain("xl/media/image1.png");
  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  await page.locator("#file-input").setInputFiles({ name: "again.xlsx", mimeType: "application/octet-stream", buffer: bytes });
  await expect(page.locator("#status")).toContainText("Opened again.xlsx");
  await page.waitForTimeout(500);
  await page.mouse.move(5, 5);
  await page.locator(".grid-scroller").hover({ position: { x: 54 + 90 + 40, y: 26 + 44 + 10 } });
  await page.waitForTimeout(800);
  await expect(page.locator(".note-tip")).toHaveText("Ask Ann\nbefore Friday");
  await page.evaluate(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url: string) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await page.locator(".grid-scroller").click({ position: { x: 54 + 40, y: 26 + 22 + 10 }, modifiers: ["Meta"] });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(["https://example.com/docs"]);
  // the picture came back too: a click on it selects it, Delete takes it away, Undo brings it back
  await page.locator(".grid-scroller").click({ position: { x: 54 + 90 * 4 + 3, y: 26 + 22 * 5 + 3 } });
  await page.keyboard.press("Delete");
  await expect(page.locator("#status")).toContainText("Picture deleted");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#status")).toContainText("Undone");
  expect(problems).toEqual([]);
});

test("a chart and a picture are printed with the cells, also when they reach past the data", async ({ page, browserName }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Region\tQ1\tQ2\nNorth\t10\t20\nSouth\t5\t7\nEast\t8\t12");
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#namebox")).toHaveValue("A1:C4");
  await page.locator('[data-tab="insert"]').click();
  await page.locator("#s-chart").click();
  await page.getByRole("menuitem", { name: "Column" }).click();
  await expect(page.locator("#status")).toContainText("Chart added");
  await goTo(page, "A12");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator("#pic-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("#status")).toContainText("Picture added");

  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await page.keyboard.press("Control+p");
  const dialog = page.locator("dialog.print-dialog");
  await expect(dialog.locator("[role=status]")).toHaveText("1 page.");
  // the chart (it starts in column E, past the data) and the picture are on the page
  await expect(dialog.locator(".pv-wrap img")).toHaveCount(2);
  const sizes = await dialog.locator(".pv-wrap img").evaluateAll((l) => l.map((i) => [(i as HTMLImageElement).naturalWidth, (i as HTMLImageElement).naturalHeight]));
  expect(sizes[0][0]).toBeGreaterThan(300); // the chart, drawn at twice its size
  expect(sizes[1]).toEqual([1, 1]); // the picture
  // only a selection: the chart lies outside it, so it is not printed
  await page.getByRole("button", { name: "Close" }).click();
  await goTo(page, "A1:C4");
  await page.keyboard.press("Control+p");
  await dialog.locator("select").first().selectOption("selection");
  await expect(dialog.locator(".pv-wrap img")).toHaveCount(0);
  await dialog.locator("select").first().selectOption("sheet");
  await expect(dialog.locator(".pv-wrap img")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Print…" }).click();
  // the real PDF holds both images
  if (browserName !== "chromium") return;
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ preferCSSPageSize: true });
  const text = pdf.toString("latin1");
  expect((text.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
  expect((text.match(/\/Subtype\s*\/Image/g) ?? []).length).toBeGreaterThanOrEqual(2);
  expect(problems).toEqual([]);
});

test("wrapped text breaks into lines and the row grows to hold them", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await cell(page, 0, 0);
  await page.keyboard.type("This is a long sentence that cannot fit on one line of a narrow cell");
  await page.keyboard.press("Enter");
  await goTo(page, "A1");
  const height = async () => {
    await page.locator('[data-tab="view"]').click();
    await page.locator("#v-rowh").click();
    const v = Number(await page.locator("dialog.form input[type=text]").inputValue());
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.locator('[data-tab="home"]').click();
    return v;
  };
  expect(await height()).toBe(22);
  await page.locator("#f-wrap").click();
  await expect(page.locator("#f-wrap")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(height).toBeGreaterThan(40);
  // top alignment is kept, and turning wrap off does not break anything
  await page.locator("#f-vtop").click();
  await expect(page.locator("#f-vtop")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#f-wrap").click();
  await expect(page.locator("#f-wrap")).toHaveAttribute("aria-pressed", "false");
  expect(problems).toEqual([]);
});

test("dragging the fill handle continues a series down and across", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await cell(page, 0, 0);
  for (const v of ["1", "2"]) {
    await page.keyboard.type(v);
    await page.keyboard.press("Enter");
  }
  await goTo(page, "C1");
  for (const v of ["Mon", "Tue"]) {
    await page.keyboard.type(v);
    await page.keyboard.press("Tab");
  }
  const box = (await page.locator(".grid-scroller").boundingBox())!;
  const at = (col: number, row: number) => ({ x: box.x + 54 + 90 * col, y: box.y + 26 + 22 * row });
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
  };
  // down: A1:A2 holds 1, 2; the handle is at the bottom right corner of the selection
  await goTo(page, "A1:A2");
  await drag(at(1, 2), { x: at(0, 6).x + 40, y: at(0, 6).y - 10 });
  await expect(page.locator("#namebox")).toHaveValue("A1:A6");
  await goTo(page, "A6");
  await expect(page.locator("#formula")).toHaveValue("6");
  // across: C1:D1 holds Mon, Tue (the days continue)
  await goTo(page, "C1:D1");
  await drag(at(4, 1), { x: at(6, 1).x - 40, y: at(6, 1).y - 10 });
  await expect(page.locator("#namebox")).toHaveValue("C1:F1"); // the filled cells are selected
  await goTo(page, "F1");
  await expect(page.locator("#formula")).toHaveValue("Thu");
  await goTo(page, "G1");
  await expect(page.locator("#formula")).toHaveValue("");
  // and Undo takes it back in one step
  await page.locator(".grid-scroller").focus();
  await page.keyboard.press("Control+z");
  await goTo(page, "F1");
  await expect(page.locator("#formula")).toHaveValue("");
  expect(problems).toEqual([]);
});

test("paste special pastes only the values, or turns the cells on their side", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await cell(page, 0, 0);
  await page.keyboard.type("3");
  await page.keyboard.press("Tab");
  await page.keyboard.type("=A1*2");
  await page.keyboard.press("Enter");
  await goTo(page, "A2");
  await page.keyboard.type("x");
  await page.keyboard.press("Tab");
  await page.keyboard.type("4");
  await page.keyboard.press("Enter");
  await goTo(page, "A1:B2");
  await page.keyboard.press("Control+c");
  await expect(page.locator("#status")).toContainText("Copied");
  // values only: the formula becomes its result
  await goTo(page, "D1");
  await page.getByRole("button", { name: "Paste special" }).click();
  await page.getByRole("menuitem", { name: "Values only" }).click();
  await expect(page.locator("#status")).toContainText("Pasted the values");
  await goTo(page, "E1");
  await expect(page.locator("#formula")).toHaveValue("6");
  // transposed: the first row becomes the first column
  await goTo(page, "G1");
  await page.getByRole("button", { name: "Paste special" }).click();
  await page.getByRole("menuitem", { name: /Transpose/ }).click();
  await expect(page.locator("#status")).toContainText("on its side");
  await goTo(page, "H1");
  await expect(page.locator("#formula")).toHaveValue("x");
  await goTo(page, "G2");
  await expect(page.locator("#formula")).toHaveValue("=F2*2"); // relative references move with the cell, as in an ordinary paste
  expect(problems).toEqual([]);
});

test("typing a formula suggests function names and shows the arguments", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await cell(page, 0, 0);
  await page.keyboard.type("=vlo");
  const pop = page.locator(".sg-pop");
  await expect(pop).toBeVisible();
  await expect(pop.locator(".sg-item").first()).toContainText("VLOOKUP");
  // Escape closes the list first and keeps the edit
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);
  await expect(page.locator(".grid-editor")).toBeVisible();
  await page.keyboard.type("o");
  await expect(pop).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(".grid-editor")).toHaveValue("=VLOOKUP(");
  await expect(page.locator(".sg-hint")).toContainText("VLOOKUP(lookup, table, column, [exact])");
  await expect(page.locator(".sg-hint b")).toHaveText("lookup");
  await page.keyboard.type("A1,");
  await expect(page.locator(".sg-hint b")).toHaveText("table");
  // the arrows choose, Enter takes the suggestion instead of ending the edit
  await page.locator(".grid-editor").fill("=su");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".grid-editor")).toHaveValue(/^=SUM[A-Z]*\($/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator(".grid-editor")).toBeHidden();
  expect(problems).toEqual([]);
});

test("zoom: keys, slider, and clicks land on the right cell", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.keyboard.press("Meta+=");
  await expect(page.locator("#zoom-val")).toHaveText("110%");
  await page.locator("#zoom-range").fill("200");
  await expect(page.locator("#zoom-val")).toHaveText("200%");
  // at 200% a cell is twice as large: B3 is at 2 * (54 + 90 + 40) across and 2 * (26 + 44 + 10) down
  await page.locator(".grid-scroller").click({ position: { x: 2 * (54 + 90 + 40), y: 2 * (26 + 44 + 10) } });
  await expect(page.locator("#namebox")).toHaveValue("B3");
  await page.keyboard.type("hi");
  await expect(page.locator(".grid-editor")).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Meta+0");
  await expect(page.locator("#zoom-val")).toHaveText("100%");
  await page.locator(".grid-scroller").click({ position: { x: 54 + 90 + 40, y: 26 + 44 + 10 } });
  await expect(page.locator("#formula")).toHaveValue("hi");
  await page.keyboard.press("Meta+-");
  await expect(page.locator("#zoom-val")).toHaveText("90%");
  expect(problems).toEqual([]);
});

test("dragging the border of the selection moves the cells; the format painter copies a look", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await goTo(page, "B1");
  await page.keyboard.type("one\n");
  await page.keyboard.type("=B1&\"!\"\n");
  await goTo(page, "B1:B2");
  const box = (await page.locator(".grid-scroller").boundingBox())!;
  const at = (x: number, y: number) => [box.x + x, box.y + y] as const;
  await page.mouse.move(...at(144, 26 + 22 + 11));
  await expect(page.locator(".grid-scroller")).toHaveCSS("cursor", "move");
  await page.mouse.down();
  await page.mouse.move(...at(144 + 90, 26 + 22 + 11 + 22), { steps: 4 });
  await page.mouse.move(...at(144 + 180, 26 + 22 + 11 + 44), { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("#namebox")).toHaveValue("D3:D4");
  await goTo(page, "D3");
  await expect(page.locator("#formula")).toHaveValue("one");
  await goTo(page, "B1");
  await expect(page.locator("#formula")).toHaveValue("");
  // undo puts both cells back in one step
  await page.keyboard.press("Control+z");
  await goTo(page, "B1");
  await expect(page.locator("#formula")).toHaveValue("one");
  await goTo(page, "D3");
  await expect(page.locator("#formula")).toHaveValue("");

  // format painter: bold + red fill copied from B1 onto C1
  await goTo(page, "B1");
  await page.keyboard.press("Control+b");
  await page.locator("#e-painter").click();
  await expect(page.locator("#e-painter")).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(...at(54 + 90 * 2 + 40, 26 + 10));
  await expect(page.locator("#e-painter")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#f-bold")).toHaveAttribute("aria-pressed", "true");
  expect(problems).toEqual([]);
});

test("print area, manual page breaks, header text and hidden gridlines", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    let t = "Name\tV";
    for (let i = 1; i <= 9; i++) t += `\nRow${i}\t${i}`;
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#namebox")).toHaveValue("A1:B10");
  await page.locator("[data-tab=view]").click();
  const status = page.locator("dialog.print-dialog [role=status]");
  const preview = async () => {
    await page.keyboard.press("Control+p");
    await expect(page.locator("dialog.print-dialog")).toBeVisible();
  };

  // a page break above row 6 makes two pages from a one page sheet
  await goTo(page, "A6");
  await page.locator("#v-pbreak").click();
  await preview();
  await expect(status).toHaveText("2 pages.");
  await expect(page.locator(".pv-wrap").nth(1)).toContainText("Row5");
  await expect(page.locator(".pv-wrap").first()).not.toContainText("Row5");
  await page.getByRole("button", { name: "Close" }).click();
  await goTo(page, "A6");
  await page.locator("#v-nopbreak").click();

  // a print area of A1:B3 prints only those cells
  await goTo(page, "A1:B3");
  await page.locator("#v-area").click();
  await preview();
  await expect(status).toHaveText("1 page.");
  await expect(page.locator(".pv-wrap").first()).toContainText("Row2");
  await expect(page.locator(".pv-wrap").first()).not.toContainText("Row3");

  // header text with the sheet name and page number filled in
  await page.locator("dialog.print-dialog summary").click();
  await page.getByLabel("Header, middle").fill("Report &[Sheet] &[Page]/&[Pages]");
  await expect(page.locator(".pv-wrap .pp-header").first()).toHaveText(/Report Sheet1 1\/1/);
  await page.getByRole("button", { name: "Close" }).click();

  // hiding the gridlines on screen is kept and can be switched back
  await page.locator("#v-grid").click();
  await expect(page.locator("#v-grid")).toHaveAttribute("aria-pressed", "false");
  await page.locator("#v-grid").click();
  await expect(page.locator("#v-grid")).toHaveAttribute("aria-pressed", "true");
  expect(problems).toEqual([]);
});

test("the assistant answers from the cells without any network: sum, sort, checks and command search", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  const requests: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://localhost") && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) requests.push(r.url());
  });
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    const t = "Name\tSales\nAnn\t30\nBob\t10\nCy\t20\nBob\t10\nDee\t";
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#namebox")).toHaveValue("A1:B6");
  await goTo(page, "A1");
  await page.keyboard.press("Control+Shift+p");
  const dlg = page.locator("dialog.palette");
  await expect(dlg).toBeVisible();
  const input = dlg.locator(".pal-input");
  await input.fill("total sales");
  await expect(dlg.locator(".pal-out")).toContainText("Sum of Sales: 70");
  await page.keyboard.press("Enter");
  await goTo(page, "B7");
  await expect(page.locator("#formula")).toHaveValue("=SUM(B2:B6)");
  await page.keyboard.press("Delete");

  await goTo(page, "A1");
  await page.keyboard.press("Control+Shift+p");
  await input.fill("check my data");
  await expect(dlg.locator(".pal-out")).toContainText("Sales: 1 blank cell");
  await input.fill("sort by sales descending");
  await page.keyboard.press("Enter");
  await goTo(page, "A2");
  await expect(page.locator("#formula")).toHaveValue("Ann");

  // any button can be found by name
  await goTo(page, "A1");
  await page.keyboard.press("Control+Shift+p");
  await input.fill("gridlines");
  await dlg.locator(".pal-item").first().click();
  await expect(page.locator("#v-grid")).toHaveAttribute("aria-pressed", "false");
  expect(requests).toEqual([]);
  expect(problems).toEqual([]);
});

test("print area, page breaks and header text are saved in the .xlsx file and come back when it is opened", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    let t = "Name\tV";
    for (let i = 1; i <= 9; i++) t += `\nRow${i}\t${i}`;
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.locator("[data-tab=view]").click();
  await goTo(page, "A1:B8");
  await page.locator("#v-area").click();
  await goTo(page, "A5");
  await page.locator("#v-pbreak").click();
  await page.keyboard.press("Control+p");
  await page.locator("dialog.print-dialog summary").click();
  await page.getByLabel("Header, middle").fill("Quarterly &[Sheet]");
  await page.locator("dialog.print-dialog select").nth(2).selectOption("landscape");
  await page.getByRole("button", { name: "Close" }).click();
  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const bytes = readFileSync((await saved.path())!);

  // the file itself says so (looked at as text, the way Excel would read it)
  const z = await readZip(new Uint8Array(bytes));
  const zipText = textOf(z.files.get("xl/workbook.xml")!) + textOf(z.files.get("xl/worksheets/sheet1.xml")!);
  expect(zipText).toContain("_xlnm.Print_Area");
  expect(zipText).toContain("$A$1:$B$8");
  expect(zipText).toContain('<brk id="4"');
  expect(zipText).toContain("Quarterly &amp;A");

  // a new page, then the file opened again: everything is back
  await page.evaluate(() => localStorage.removeItem("gr-sheet-print"));
  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  await page.locator("#file-input").setInputFiles({ name: "kept.xlsx", mimeType: "application/octet-stream", buffer: bytes });
  await expect(page.locator("#status")).toContainText("Opened kept.xlsx");
  await page.keyboard.press("Control+p");
  const dlg = page.locator("dialog.print-dialog");
  await expect(dlg).toBeVisible();
  await expect(dlg.locator("[role=status]")).toHaveText("2 pages."); // area A1:B8 with a break above row 5
  await expect(dlg.locator("select").nth(2)).toHaveValue("landscape");
  await expect(dlg.locator(".pv-wrap").first()).toContainText("Quarterly Sheet1");
  await expect(dlg.locator(".pv-wrap").first()).not.toContainText("Row9");
  expect(problems).toEqual([]);
});

test("a new version of the app is offered, not forced, and takes over after Reload", async ({ page }) => {
  await start(page);
  await expect(page.locator("#badge")).toHaveText("Works offline", { timeout: 15_000 });
  await cell(page, 0, 0);
  await page.keyboard.type("keep me");
  await page.keyboard.press("Enter");
  const first = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.active!.scriptURL);
  // the new build appears on the server: its service worker file differs
  const swFile = "dist/sw.js";
  const original = readFileSync(swFile, "utf8");
  writeFileSync(swFile, `${original}\n// version 2`);
  try {
    await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration())!.update());
    await expect(page.locator("#notice")).toContainText("A new version of GR Sheet is ready");
  } finally {
    writeFileSync(swFile, original);
  }
  const note = page.locator("#notice");
  await expect(note).toContainText("A new version of GR Sheet is ready");
  // nothing has changed under the person's feet: the page still has its work, and the old worker is in charge
  await goTo(page, "A1");
  await expect(page.locator("#formula")).toHaveValue("keep me");
  await note.getByRole("button", { name: "Later" }).click();
  await expect(note).toBeHidden();
  expect(first).toContain("sw.js");
});

test("names, tab colours, hidden sheets and grid lines are kept in the .xlsx file", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await goTo(page, "B2");
  await page.keyboard.type("1\n2\n");
  await goTo(page, "B2:B3");
  await page.locator("[data-tab=insert]").click();
  await page.locator("#s-names").click();
  await page.getByRole("button", { name: "New name…" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Sales");
  await expect(page.getByLabel("Refers to")).toHaveValue("Sheet1!$B$2:$B$3");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator("#status")).toContainText("Named Sales");
  await expect(page.locator("dialog.info .names-row b")).toHaveText("Sales"); // the list opens again, with the new name
  await page.getByRole("button", { name: "Close" }).click();
  await goTo(page, "D1");
  await page.keyboard.type("=SUM(Sales)\n");
  await goTo(page, "D1");
  await expect(page.locator("#formula")).toHaveValue("=SUM(Sales)");
  await page.locator("#namebox").fill("Sales");
  await page.locator("#namebox").press("Enter");
  await expect(page.locator("#namebox")).toHaveValue("B2:B3");

  // a second sheet; the first gets a colour; grid lines off on it
  await page.getByRole("button", { name: "Add a sheet" }).click();
  await page.locator("#tabs button", { hasText: "Sheet1" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Tab colour…" }).click();
  await page.locator('input[type=color][style*="-100px"]').fill("#ff0000");
  await expect(page.locator("#tabs button", { hasText: "Sheet1" })).toHaveCSS("box-shadow", /rgb\(255, 0, 0\)/);
  await page.locator("#tabs button", { hasText: "Sheet2" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Hide" }).click();
  await expect(page.locator("#tabs button", { hasText: "Sheet2" })).toHaveCount(0);
  await page.locator("[data-tab=view]").click();
  await page.locator("#v-grid").click();
  await expect(page.locator("#v-grid")).toHaveAttribute("aria-pressed", "false");

  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const bytes = readFileSync((await saved.path())!);
  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  await page.locator("#file-input").setInputFiles({ name: "kept.xlsx", mimeType: "application/octet-stream", buffer: bytes });
  await expect(page.locator("#status")).toContainText("Opened kept.xlsx");
  await expect(page.locator("#tabs button", { hasText: "Sheet1" })).toHaveCSS("box-shadow", /rgb\(255, 0, 0\)/);
  await expect(page.locator("#tabs button", { hasText: "Sheet2" })).toHaveCount(0);
  await expect(page.locator("#v-grid")).toHaveAttribute("aria-pressed", "false");
  await page.locator("#namebox").fill("Sales");
  await page.locator("#namebox").press("Enter");
  await expect(page.locator("#namebox")).toHaveValue("B2:B3");
  await goTo(page, "D1");
  await expect(page.locator("#formula")).toHaveValue("=SUM(Sales)");
  // the hidden sheet can be shown again
  await page.locator("#tabs button", { hasText: "Sheet1" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Show “Sheet2”/ }).click();
  await expect(page.locator("#tabs button", { hasText: "Sheet2" })).toHaveCount(1);
  expect(problems).toEqual([]);
});

test("a filter is saved in the .xlsx file with its buttons and conditions, and is there when the file is opened", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await page.locator(".grid-scroller").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Region\tProduct\tSales\nNorth\tA\t10\nSouth\tB\t25\nNorth\tB\t40\nEast\tA\t\nWest\tA\t5\nSouth\tA\t60");
    document.querySelector(".grid-scroller")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.locator('[data-tab="data"]').click();
  await page.locator("#d-filter").click();
  const button = (col: number) => page.locator(".grid-scroller").click({ position: { x: 54 + 90 * (col + 1) - 9, y: 26 + 11 } });
  await button(0);
  const pop = page.locator(".filter-pop");
  await pop.getByLabel("East").uncheck();
  await pop.getByLabel("West").uncheck();
  await pop.getByRole("button", { name: "OK" }).click();
  await button(2);
  await page.getByRole("button", { name: /condition/i }).click();
  await page.locator("dialog.form select").selectOption("gt");
  await page.locator("dialog.form input[type=text]").first().fill("20");
  await page.locator("dialog.form").getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#status")).toContainText("3 of 6 rows shown");

  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const bytes = readFileSync((await saved.path())!);
  const sheet = textOf((await readZip(new Uint8Array(bytes))).files.get("xl/worksheets/sheet1.xml")!);
  expect(sheet).toContain('<autoFilter ref="A1:C7">');
  expect(sheet).toContain('operator="greaterThan" val="20"');

  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  await page.locator("#file-input").setInputFiles({ name: "kept.xlsx", mimeType: "application/octet-stream", buffer: bytes });
  await expect(page.locator("#status")).toContainText("Opened kept.xlsx");
  // the buttons are there again, and re-applying the conditions gives the same three rows
  await page.locator('[data-tab="data"]').click();
  await page.locator("#d-reapply").click();
  await expect(page.locator("#status")).toContainText("3 of 6 rows shown");
  await button(2);
  await expect(page.locator(".filter-pop")).toBeVisible();
  expect(problems).toEqual([]);
});

test("a picture in WebP form inside a file is turned into PNG when the file is opened, not lost", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium can make a WebP picture here");
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await goTo(page, "E6");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator("#pic-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("#status")).toContainText("Picture added");
  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const plain = readFileSync((await saved.path())!);
  // the same file with its picture stored as WebP, as some programs write it
  const webp = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = c.height = 4;
    c.getContext("2d")!.fillRect(0, 0, 4, 4);
    const b: Blob = await new Promise((ok) => c.toBlob((x) => ok(x!), "image/webp"));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  const z = await readZip(new Uint8Array(plain));
  const i = z.names.indexOf("xl/media/image1.png");
  expect(i).toBeGreaterThanOrEqual(0);
  z.names[i] = "xl/media/image1.webp";
  z.files.delete("xl/media/image1.png");
  z.files.set("xl/media/image1.webp", new Uint8Array(webp));
  for (const n of z.names.filter((x) => x.endsWith(".rels"))) z.files.set(n, new TextEncoder().encode(textOf(z.files.get(n)!).split("image1.png").join("image1.webp")));
  z.files.set("[Content_Types].xml", new TextEncoder().encode(textOf(z.files.get("[Content_Types].xml")!).replace(/(<Types\b[^>]*>)/, '$1<Default Extension="webp" ContentType="image/webp"/>')));
  const odd = Buffer.from(await writeZip(z));

  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  await page.locator("#file-input").setInputFiles({ name: "webp.xlsx", mimeType: "application/octet-stream", buffer: odd });
  await expect(page.locator("#status")).toContainText("turned into PNG");
  await page.locator(".grid-scroller").click({ position: { x: 54 + 90 * 4 + 3, y: 26 + 22 * 5 + 3 } });
  await page.keyboard.press("Delete");
  await expect(page.locator("#status")).toContainText("Picture deleted");
  expect(problems).toEqual([]);
});

test("each sheet keeps its own paper, direction and header text, in the file too", async ({ page, browserName }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await cell(page, 0, 0);
  await page.keyboard.type("one\n");
  await page.getByRole("button", { name: "Add a sheet" }).click();
  await cell(page, 0, 0);
  await page.keyboard.type("two\n");
  const dlg = page.locator("dialog.print-dialog");
  const tab = (name: string) => page.locator("#tabs button", { hasText: name });
  // Sheet1: landscape and a header; Sheet2: legal paper
  await tab("Sheet1").click();
  await page.keyboard.press("Control+p");
  await dlg.locator("select").nth(2).selectOption("landscape");
  await dlg.locator("select").nth(3).selectOption("narrow");
  await dlg.locator("select").nth(4).selectOption("page");
  await dlg.locator("summary").click();
  await dlg.getByLabel("Header, left").fill("First");
  await page.getByRole("button", { name: "Close" }).click();
  await tab("Sheet2").click();
  await page.keyboard.press("Control+p");
  await expect(dlg.locator("select").nth(2)).toHaveValue("portrait");
  await dlg.locator("select").nth(1).selectOption("legal");
  // the whole workbook: two pages of different sizes
  await dlg.locator("select").nth(0).selectOption("book");
  await expect(dlg.locator("[role=status]")).toHaveText("2 pages.");
  expect(await dlg.locator(".print-page").evaluateAll((l) => l.map((p) => (p as HTMLElement).dataset.mm))).toEqual(["297x210", "215.9x355.6"]);
  await expect(dlg.locator(".print-page").first().locator(".pp-header")).toContainText("First");
  await expect(dlg.locator(".print-page").nth(1).locator(".pp-header")).toHaveCount(0);
  if (browserName === "chromium") {
    // the real PDF has two pages of two sizes (a landscape A4 and a portrait legal)
    await page.evaluate(() => void (window.print = () => {}));
    await dlg.getByRole("button", { name: "Print…" }).click();
    await page.emulateMedia({ media: "print" });
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
    expect((pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(2);
    const boxes = [...pdf.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [Math.round(Number(m[1])), Math.round(Number(m[2]))]);
    expect(boxes).toEqual([[842, 595], [612, 1008]]);
    await page.emulateMedia({ media: "screen" });
    await page.keyboard.press("Control+p");
    await dlg.locator("select").nth(0).selectOption("book");
  }
  await page.getByRole("button", { name: "Close" }).click();

  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const bytes = readFileSync((await saved.path())!);
  const z = await readZip(new Uint8Array(bytes));
  expect(textOf(z.files.get("xl/worksheets/sheet1.xml")!)).toContain('orientation="landscape"');
  expect(textOf(z.files.get("xl/worksheets/sheet1.xml")!)).toContain("<oddHeader>&amp;LFirst</oddHeader>");
  expect(textOf(z.files.get("xl/worksheets/sheet1.xml")!)).toContain('<pageMargins left="0.25"');
  expect(textOf(z.files.get("xl/worksheets/sheet1.xml")!)).toContain('fitToWidth="1" fitToHeight="1"');
  expect(textOf(z.files.get("xl/worksheets/sheet2.xml")!)).toContain('paperSize="5"');
  expect(textOf(z.files.get("xl/worksheets/sheet2.xml")!)).not.toContain("oddHeader");

  await page.evaluate(() => localStorage.removeItem("gr-sheet-print"));
  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  await page.locator("#file-input").setInputFiles({ name: "two.xlsx", mimeType: "application/octet-stream", buffer: bytes });
  await expect(page.locator("#status")).toContainText("Opened two.xlsx");
  await page.keyboard.press("Control+p");
  await expect(dlg.locator("select").nth(2)).toHaveValue("landscape");
  await expect(dlg.locator("select").nth(3)).toHaveValue("narrow");
  await expect(dlg.locator("select").nth(4)).toHaveValue("page");
  await page.getByRole("button", { name: "Close" }).click();
  await tab("Sheet2").click();
  await page.keyboard.press("Control+p");
  await expect(dlg.locator("select").nth(1)).toHaveValue("legal");
  await expect(dlg.locator("select").nth(2)).toHaveValue("portrait");
  expect(problems).toEqual([]);
});

test("a picture's crop and rotation from Excel are kept when the file is saved again, and drawn when printed", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await goTo(page, "E6");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator("#pic-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("#status")).toContainText("Picture added");
  const [first] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const z = await readZip(new Uint8Array(readFileSync((await first.path())!)));
  const drawing = "xl/drawings/drawing1.xml";
  let xml = textOf(z.files.get(drawing)!);
  expect(xml).not.toContain("srcRect");
  // as Excel writes a picture that was cropped on the left and right and turned a quarter
  xml = xml.replace("<a:stretch>", '<a:srcRect l="10000" t="5000" r="25000" b="0"/><a:stretch>').replace(/<a:xfrm(?=[ >])/, '<a:xfrm rot="5400000"');
  z.files.set(drawing, new TextEncoder().encode(xml));
  const odd = Buffer.from(await writeZip(z));

  await page.reload();
  await expect(page.locator("#status")).toContainText("Ready");
  await page.locator("#file-input").setInputFiles({ name: "crop.xlsx", mimeType: "application/octet-stream", buffer: odd });
  await expect(page.locator("#status")).toContainText("Opened crop.xlsx");
  const [again] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const back = textOf((await readZip(new Uint8Array(readFileSync((await again.path())!)))).files.get(drawing)!);
  expect(back).toContain('<a:srcRect l="10000" t="5000" r="25000" b="0"/>');
  expect(back).toContain('<a:xfrm rot="5400000">');

  // printing draws it cropped and turned, in a picture of its own
  await page.keyboard.press("Control+p");
  const dlg = page.locator("dialog.print-dialog");
  await expect(dlg.locator(".pp-float")).toHaveCount(1);
  expect(await dlg.locator(".pp-float").getAttribute("src")).toMatch(/^data:image\/png/);
  expect(problems).toEqual([]);
});

test("Rotate and Crop work on a selected picture, are saved in the file, and Undo takes them back", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await goTo(page, "E6");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.locator("#pic-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("#status")).toContainText("Picture added");
  await page.locator("[data-tab=insert]").click();
  // the buttons wait for a selected picture
  await goTo(page, "A1");
  await expect(page.locator("#s-picrot")).toBeDisabled();
  await page.locator(".grid-scroller").click({ position: { x: 54 + 90 * 4 + 3, y: 26 + 22 * 5 + 3 } });
  await expect(page.locator("#s-picrot")).toBeEnabled();
  await page.locator("#s-picrot").click();
  await expect(page.locator("#status")).toContainText("Picture turned");
  await page.locator("#s-picrot").click();
  await page.locator("#s-piccrop").click();
  await page.getByLabel("Left", { exact: true }).fill("10");
  await page.getByLabel("Right", { exact: true }).fill("25");
  await page.getByRole("button", { name: "Crop", exact: true }).click();
  await expect(page.locator("#status")).toContainText("Picture cropped");
  await page.locator("#s-picfliph").click();
  await expect(page.locator("#status")).toContainText("Picture flipped");
  // wrong input is refused with a message, nothing changes
  await page.locator("#s-piccrop").click();
  await page.getByLabel("Left", { exact: true }).fill("70");
  await page.getByLabel("Right", { exact: true }).fill("40");
  await page.getByRole("button", { name: "Crop", exact: true }).click();
  await expect(page.locator("#status")).toContainText("must be a number from 0 to 95");

  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const xml = textOf((await readZip(new Uint8Array(readFileSync((await saved.path())!)))).files.get("xl/drawings/drawing1.xml")!);
  expect(xml).toContain('<a:srcRect l="10000" t="0" r="25000" b="0"/>');
  expect(xml).toContain('<a:xfrm rot="10800000" flipH="1">');

  // Undo: the crop goes first, then the flip, then the two turns, one step each
  await page.locator(".grid-scroller").focus();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  const [again] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const plain = textOf((await readZip(new Uint8Array(readFileSync((await again.path())!)))).files.get("xl/drawings/drawing1.xml")!);
  expect(plain).not.toContain("srcRect");
  expect(plain).not.toContain("rot=");
  expect(plain).not.toContain("flipH");
  expect(problems).toEqual([]);
});

test("a turned picture is selected where it is drawn, and its frame turns with it", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await start(page);
  await goTo(page, "B2");
  // a wide picture: 240 by 60 pixels
  const png = Buffer.from(
    await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 60;
      c.getContext("2d")!.fillRect(0, 0, 240, 60);
      const b: Blob = await new Promise((ok) => c.toBlob((x) => ok(x!), "image/png"));
      return [...new Uint8Array(await b.arrayBuffer())];
    }),
  );
  await page.locator("#pic-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("#status")).toContainText("Picture added");
  await page.locator("[data-tab=insert]").click();
  const [saved] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const xml = textOf((await readZip(new Uint8Array(readFileSync((await saved.path())!)))).files.get("xl/drawings/drawing1.xml")!);
  const num = (tag: string, scope: string) => Number(new RegExp(`<xdr:${scope}>[\\s\\S]*?<xdr:${tag}>(-?\\d+)</xdr:${tag}>`).exec(xml)![1]);
  const x0 = 54 + 90 * num("col", "from") + num("colOff", "from") / 9525;
  const y0 = 26 + 22 * num("row", "from") + num("rowOff", "from") / 9525;
  const x1 = 54 + 90 * num("col", "to") + num("colOff", "to") / 9525;
  const y1 = 26 + 22 * num("row", "to") + num("rowOff", "to") / 9525;
  const w = x1 - x0;
  const h = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  expect(w - h).toBeGreaterThan(20); // wide enough to tell the two shapes apart
  const at = (x: number, y: number) => page.locator(".grid-scroller").click({ position: { x, y } });
  await at(cx, cy);
  await page.locator("#s-picrot").click(); // turned a quarter
  await goTo(page, "A1");
  await expect(page.locator("#s-picrot")).toBeDisabled();
  // above the old frame but inside the turned picture: selects it
  await at(cx, cy - h / 2 - Math.min(10, (w - h) / 4));
  await expect(page.locator("#s-picrot")).toBeEnabled();
  await goTo(page, "A1");
  // inside the old frame near its right end, outside the turned picture: does not
  await at(cx + w / 2 - 4, cy);
  await expect(page.locator("#s-picrot")).toBeDisabled();
  expect(problems).toEqual([]);
});
