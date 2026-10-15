// Printing: the pages are built as ordinary HTML (so the browser prints them, or saves them as a PDF), and shown first in a preview.
import { type ChartColors, drawChart } from "./chartdraw";
import type { Block, Engine, Kind, Look, SheetInfo } from "./engine";
import { GLYPHS } from "./grid";
import { ROW_SCALE } from "./layoutops";
import {
  type Geometry,
  type Margins,
  type PageSpec,
  type PrintOptions,
  type Paper,
  type ScaleMode,
  DEFAULT_PRINT,
  PAPER_NAMES,
  breakIndexes,
  chooseScale,
  fillTokens,
  floatBox,
  geometry,
  makeColStart,
  makeRowTop,
  paginate,
  placeOnPage,
  totalOf,
} from "./paging";
import { type PictureLook, drawPicture, hasLook, turnedSize } from "./picdraw";
import { type Range, colName, rangeName } from "./refs";
import { changeSetup, setPage, setupOf } from "./printsetup";
import type { PrintInfo, ReadPrint } from "./printxlsx";

const ROW_PX = 22;
const HEAD_W = 40;
const HEAD_H = 20;
const MAX_CELLS = 250_000;
const KEY = "gr-sheet-print";

export interface PrintContext {
  engine: Engine;
  sheets(): SheetInfo[];
  active(): number;
  selection(): Range;
  docName(): string;
  say(message: string, error?: boolean): void;
}

/** What one sheet (or part of it) prints. */
interface Job {
  sheet: number;
  name: string;
  r0: number;
  c0: number;
  block: Block;
  /** The rows and columns that show (hidden ones left out), as numbers of the sheet. */
  rows: number[];
  cols: number[];
  rowH: number[];
  colW: number[];
  merges: Range[];
  tables: Range[];
  /** Charts and pictures, in pixels from the top left of the sheet, charts first (pictures lie over them). */
  floats: { x: number; y: number; w: number; h: number; src: string; alt: string }[];
  colStart: (c: number) => number;
  rowTop: (r: number) => number;
  /** Indexes (into rows and cols) where a manual page break starts a new page. */
  breakRows: Set<number>;
  breakCols: Set<number>;
}

const PRINT_COLORS: ChartColors = { bg: "#ffffff", text: "#222222", grid: "#d9d9d9", accent: "#4472c4" };
const MIN_CHART_PX = 80;
const MIN_PICTURE_PX = 8;

/** A cropped or turned picture as a PNG that is big enough to hold it turned, with its place (the middle stays where it was). */
async function turnedPicture(bytes: Uint8Array, look: PictureLook, box: { x: number; y: number; w: number; h: number }): Promise<{ x: number; y: number; w: number; h: number; src: string } | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
    const big = turnedSize(look, box.w, box.h);
    const k = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(big.w * k));
    canvas.height = Math.max(1, Math.round(big.h * k));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(k, k);
    drawPicture(ctx, bmp, look, (big.w - box.w) / 2, (big.h - box.h) / 2, box.w, box.h);
    bmp.close();
    return { x: box.x - (big.w - box.w) / 2, y: box.y - (big.h - box.h) / 2, w: big.w, h: big.h, src: canvas.toDataURL("image/png") };
  } catch {
    return null;
  }
}

/** A chart as a picture, drawn the same way as on the screen (twice as sharp, for paper). */
function chartImage(def: Parameters<typeof drawChart>[1], data: Parameters<typeof drawChart>[2], w: number, h: number): string {
  const canvas = document.createElement("canvas");
  const k = 2;
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.scale(k, k);
  drawChart(ctx, def, data, 0, 0, w, h, PRINT_COLORS);
  return canvas.toDataURL("image/png");
}

function dataUrl(bytes: Uint8Array, type: string): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(new Blob([bytes as BlobPart], { type }));
  });
}

/** What each sheet sets for itself (see printsetup): these are not kept in the dialog's own saved settings. */
const LOOK_KEYS = ["orientation", "paper", "gridlines", "headerL", "headerC", "headerR", "footer", "footerL", "footerC", "footerR", "margins", "scaleMode", "percent", "headings", "centre", "titleRow"] as const;

const loadOptions = (): PrintOptions => {
  try {
    const raw = { ...(JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<PrintOptions> | null) };
    for (const k of LOOK_KEYS) delete raw[k];
    return { ...DEFAULT_PRINT, ...raw, scope: "sheet" };
  } catch {
    return { ...DEFAULT_PRINT };
  }
};

/** The options for one sheet: the dialog's, with what the sheet sets for itself on top. */
const effective = (o: PrintOptions, sheet: string): PrintOptions => ({ ...o, ...setupOf(sheet).page });

/** The print settings of every sheet, for writing into an .xlsx file. */
export function printInfoFor(names: string[]): PrintInfo {
  return {
    sheets: names.map((name) => ({ name, ...setupOf(name) })).map((s) => ({ name: s.name, area: s.area, rows: s.rows, cols: s.cols, page: s.page })),
    // only what a sheet sets itself is written: the defaults, and what was last used in the dialog, stay out of the file
    options: { orientation: DEFAULT_PRINT.orientation, paper: DEFAULT_PRINT.paper, gridlines: DEFAULT_PRINT.gridlines, headerL: "", headerC: "", headerR: "", footer: DEFAULT_PRINT.footer, footerL: DEFAULT_PRINT.footerL, footerC: DEFAULT_PRINT.footerC, footerR: DEFAULT_PRINT.footerR },
  };
}

/** Takes over what an opened file says about printing: print areas and page breaks, and the print dialog's settings. */
export function adoptPrint(read: ReadPrint): void {
  for (const s of read.sheets) changeSetup(s.name, (x) => ({ area: s.area, rows: s.rows, cols: s.cols, page: s.page ?? x.page }));
}

const saveOptions = (o: PrintOptions) => {
  try {
    const rest: Partial<PrintOptions> = { ...o };
    for (const k of LOOK_KEYS) delete rest[k];
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch {
    /* the settings are only a convenience */
  }
};

async function loadJob(ctx: PrintContext, sheet: number, wanted: Range | null): Promise<Job | null> {
  const { engine } = ctx;
  const ext = await engine.extent(sheet);
  const [charts, pics] = await Promise.all([engine.charts(sheet), engine.pictures(sheet)]);
  // the printed part includes the charts and pictures that reach beyond the data (unless only a selection is printed)
  let rows = ext.rows;
  let cols = ext.cols;
  if (!wanted) {
    for (const f of [...charts.map((c) => c.def), ...pics]) {
      rows = Math.max(rows, f.toRow + (f.toRowOff > 0 ? 1 : 0));
      cols = Math.max(cols, f.toCol + (f.toColOff > 0 ? 1 : 0));
    }
  }
  if (rows === 0 || cols === 0) return null;
  const r: Range = wanted
    ? { r0: wanted.r0, c0: wanted.c0, r1: Math.min(wanted.r1, Math.max(ext.rows, rows) - 1), c1: Math.min(wanted.c1, Math.max(ext.cols, cols) - 1) }
    : { r0: 0, c0: 0, r1: rows - 1, c1: cols - 1 };
  if (r.r1 < r.r0 || r.c1 < r.c0) return null;
  if ((r.r1 - r.r0 + 1) * (r.c1 - r.c0 + 1) > MAX_CELLS) throw new Error(`There is too much to print at once on “${ctx.sheets()[sheet]?.name}” (more than ${MAX_CELLS.toLocaleString()} cells). Select the cells to print and choose “Selection”.`);
  const [block, lay, tables] = await Promise.all([engine.window(sheet, r.r0, r.c0, r.r1, r.c1), engine.layout(sheet, r.c1 + 1), engine.tables(sheet)]);
  const over = new Map(lay.heights);
  const rowsShown: number[] = [];
  const rowH: number[] = [];
  const scaled = new Map<number, number>();
  for (const [row, h] of lay.heights) scaled.set(row, h === 0 ? 0 : Math.max(2, Math.round(h * ROW_SCALE)));
  for (let i = r.r0; i <= r.r1; i++) {
    const h = over.get(i);
    if (h === 0) continue;
    rowsShown.push(i);
    rowH.push(h === undefined ? ROW_PX : Math.max(2, Math.round(h * ROW_SCALE)));
  }
  const colsShown: number[] = [];
  const colW: number[] = [];
  for (let c = r.c0; c <= r.c1; c++) {
    const w = lay.widths[c] ?? 90;
    if (w === 0) continue;
    colsShown.push(c);
    colW.push(w);
  }
  const tableRects = tables.flatMap((t) => {
    const m = /([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(t.reference);
    if (!m) return [];
    const col = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    return [{ r0: Number(m[2]) - 1, c0: col(m[1]), r1: Number(m[4]) - 1, c1: col(m[3]) }];
  });
  const colStart = makeColStart(lay.widths);
  const rowTop = makeRowTop(scaled);
  const floats: Job["floats"] = [];
  for (const c of charts) {
    const box = floatBox(c.def, colStart, rowTop, MIN_CHART_PX);
    floats.push({ ...box, src: chartImage(c.def, c.data, box.w, box.h), alt: c.def.title || "Chart" });
  }
  for (let i = 0; i < pics.length; i++) {
    const info = pics[i];
    const box = floatBox(info, colStart, rowTop, MIN_PICTURE_PX);
    const bytes = await engine.pictureData(sheet, i);
    if (hasLook(info)) {
      // cropped or turned: drawn here, so that the printed picture shows what the screen shows
      const turned = await turnedPicture(bytes, info, box);
      if (turned) {
        floats.push({ ...turned, alt: info.description || info.name });
        continue;
      }
    }
    floats.push({ ...box, src: await dataUrl(bytes, `image/${info.format}`), alt: info.description || info.name });
  }
  return { sheet, name: ctx.sheets()[sheet]?.name ?? "", r0: r.r0, c0: r.c0, block, rows: rowsShown, cols: colsShown, rowH, colW, merges: lay.merges, tables: tableRects, floats, colStart, rowTop, breakRows: breakIndexes(setupOf(ctx.sheets()[sheet]?.name ?? "").rows, rowsShown), breakCols: breakIndexes(setupOf(ctx.sheets()[sheet]?.name ?? "").cols, colsShown) };
}

const EDGE_PX: Record<string, string> = { thin: "1px", hair: "1px", medium: "2px", thick: "3px", double: "3px" };

function edgeCss(e: { s: string; c: string }): string {
  if (!e.s) return "";
  const kind = /dash/i.test(e.s) ? "dashed" : /dot/i.test(e.s) ? "dotted" : e.s === "double" ? "double" : "solid";
  const w = Object.entries(EDGE_PX).find(([k]) => e.s.includes(k))?.[1] ?? "1px";
  return `${w} ${kind} ${e.c || "#000000"}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One cell as HTML. */
function cellHtml(job: Job, o: PrintOptions, r: number, c: number, span: { rs: number; cs: number } | null): string {
  const b = job.block;
  const i = (r - b.r0) * (b.c1 - b.c0 + 1) + (c - b.c0);
  const look: Look | undefined = b.looks[b.styles[i]];
  const kind: Kind = b.kinds[i];
  const deco = b.deco.find((d) => d.i === i);
  const t = job.tables.find((x) => r >= x.r0 && r <= x.r1 && c >= x.c0 && c <= x.c1);
  const css: string[] = [];
  let fill = look?.fill || "";
  let color = look?.color || "";
  let weight = look?.b ? "bold" : "";
  if (!fill && t) {
    fill = r === t.r0 ? "#4472c4" : (r - t.r0) % 2 === 1 ? "#dde5f3" : "#f4f7fb";
    if (r === t.r0) {
      if (!color) color = "#ffffff";
      weight = "bold";
    }
  }
  if (deco?.fill) fill = deco.fill;
  if (deco?.bar && deco.bar.value !== deco.bar.axis) {
    const bar = deco.bar;
    const a = Math.min(bar.axis, bar.value) * 100;
    const z = Math.max(bar.axis, bar.value) * 100;
    const col = bar.value >= bar.axis ? bar.positive : bar.negative;
    css.push(`background-image:linear-gradient(to right,transparent ${a}%,${col} ${a}%,${col} ${z}%,transparent ${z}%)`);
  }
  if (fill) css.push(`background-color:${fill}`);
  if (color) css.push(`color:${color}`);
  if (weight) css.push(`font-weight:${weight}`);
  if (look?.i) css.push("font-style:italic");
  const deco2 = [look?.u ? "underline" : "", look?.strike ? "line-through" : ""].filter(Boolean).join(" ");
  if (deco2) css.push(`text-decoration:${deco2}`);
  if (look?.sz && look.sz !== 12) css.push(`font-size:${look.sz}px`);
  const side = look?.h === "left" || look?.h === "right" || look?.h === "center" ? look.h : kind === 1 ? "right" : kind === 3 || kind === 4 ? "center" : "left";
  css.push(`text-align:${side}`);
  if (look) {
    for (const [k, e] of [["top", look.bt], ["bottom", look.bb], ["left", look.bl], ["right", look.br]] as const) {
      const v = edgeCss(e);
      if (v) css.push(`border-${k}:${v}`);
    }
  }
  let text = b.texts[i];
  if (deco?.bar && !deco.bar.show) text = "";
  if (deco?.icon) {
    const g = `<span style="color:${deco.icon.color}">${esc(GLYPHS[deco.icon.icon] ?? "●")}</span> `;
    text = deco.icon.show ? g + esc(text) : g;
  } else if (deco?.rating) {
    text = Array.from({ length: deco.rating.max }, (_, k) => `<span style="color:${k < deco.rating!.count ? deco.rating!.color : "#bbb"}">${esc(GLYPHS[deco.rating!.icon] ?? "★")}</span>`).join("");
  } else text = esc(text);
  const attrs = span ? `${span.rs > 1 ? ` rowspan="${span.rs}"` : ""}${span.cs > 1 ? ` colspan="${span.cs}"` : ""}` : "";
  void o;
  return `<td${attrs} style="${css.join(";")}">${text}</td>`;
}

/** The HTML of one page. */
function pageHtml(job: Job, o: PrintOptions, g: Geometry, scale: number, spec: PageSpec, no: number, total: number, docName: string): HTMLElement {
  const rows = job.rows.slice(spec.rows[0], spec.rows[1] + 1);
  const cols = job.cols.slice(spec.cols[0], spec.cols[1] + 1);
  const rowH = job.rowH.slice(spec.rows[0], spec.rows[1] + 1);
  const colW = job.colW.slice(spec.cols[0], spec.cols[1] + 1);
  const title = spec.repeatTitle ? { r: job.rows[0], h: job.rowH[0] } : null;
  const allRows = title ? [title.r, ...rows] : rows;
  const allH = title ? [title.h, ...rowH] : rowH;
  const colSet = new Set(cols);
  const rowSet = new Set(allRows);
  // merged ranges that lie wholly on this page are joined; the cells of the others are drawn one by one
  const joined = new Map<string, { rs: number; cs: number }>();
  const covered = new Set<string>();
  for (const m of job.merges) {
    const mr = allRows.filter((r) => r >= m.r0 && r <= m.r1);
    const mc = cols.filter((c) => c >= m.c0 && c <= m.c1);
    if (!mr.length || !mc.length) continue;
    const whole = job.rows.filter((r) => r >= m.r0 && r <= m.r1).length === mr.length && job.cols.filter((c) => c >= m.c0 && c <= m.c1).length === mc.length;
    if (!whole || !rowSet.has(mr[0]) || !colSet.has(mc[0])) continue;
    joined.set(`${mr[0]},${mc[0]}`, { rs: mr.length, cs: mc.length });
    for (const r of mr) for (const c of mc) if (r !== mr[0] || c !== mc[0]) covered.add(`${r},${c}`);
  }
  const grid = o.gridlines ? "1px solid #c8c8c8" : "none";
  const head = o.headings;
  let html = `<table class="pp-table" style="width:${totalOf(colW) + (head ? HEAD_W : 0)}px"><colgroup>${head ? `<col style="width:${HEAD_W}px">` : ""}${colW.map((w) => `<col style="width:${w}px">`).join("")}</colgroup>`;
  if (head) html += `<tr style="height:${HEAD_H}px"><td class="pp-head"></td>${cols.map((c) => `<td class="pp-head">${colName(c)}</td>`).join("")}</tr>`;
  allRows.forEach((r, k) => {
    html += `<tr style="height:${allH[k]}px">`;
    if (head) html += `<td class="pp-head">${r + 1}</td>`;
    for (const c of cols) {
      if (covered.has(`${r},${c}`)) continue;
      html += cellHtml(job, o, r, c, joined.get(`${r},${c}`) ?? null);
    }
    html += "</tr>";
  });
  html += "</table>";
  const bodyW = totalOf(colW) + (head ? HEAD_W : 0);
  const bodyH = totalOf(allH) + (head ? HEAD_H : 0);
  // charts and pictures that fall on this page
  if (job.floats.length && rows.length && cols.length) {
    const region = { x0: job.colStart(cols[0]), y0: job.rowTop(rows[0]), width: bodyW, height: bodyH, headW: head ? HEAD_W : 0, headH: head ? HEAD_H : 0, titleH: title ? title.h : 0 };
    for (const f of job.floats) {
      const at = placeOnPage(f, region);
      if (at && f.src) html += `<img class="pp-float" alt="${esc(f.alt)}" src="${f.src}" style="left:${at.left}px;top:${at.top}px;width:${f.w}px;height:${f.h}px">`;
    }
  }
  const section = document.createElement("section");
  section.className = "print-page";
  section.style.width = `${g.pageW}px`;
  section.style.height = `${g.pageH - 1}px`;
  section.style.setProperty("--pp-grid", grid);
  const dx = o.centre ? Math.max(0, (g.contentW - bodyW * scale) / 2) : 0;
  section.innerHTML = `<div class="pp-clip" style="left:${g.left + dx}px;top:${g.top}px;width:${g.contentW - dx}px;height:${g.contentH}px"><div class="pp-body" style="transform:scale(${scale});width:${bodyW}px;height:${bodyH}px">${html}</div></div>`;
  const vars = { page: no, pages: total, date: new Date().toLocaleDateString(), file: docName, sheet: job.name };
  const line = (cls: string, parts: string[]) => {
    const el = document.createElement("div");
    el.className = `pp-foot ${cls}`;
    el.style.left = `${g.left}px`;
    el.style.width = `${g.contentW}px`;
    el.innerHTML = parts.map((t) => `<span>${esc(fillTokens(t, vars))}</span>`).join("");
    return el;
  };
  if (o.headerL || o.headerC || o.headerR) {
    const head = line("pp-header", [o.headerL, o.headerC, o.headerR]);
    head.style.top = `${Math.max(8, g.top / 2 - 6)}px`;
    section.append(head);
  }
  if (o.footer) {
    const foot = line("pp-footer", [o.footerL, o.footerC, o.footerR]);
    foot.style.bottom = `${Math.max(8, g.top / 2 - 6)}px`;
    section.append(foot);
  }
  return section;
}

/** All the pages of the jobs, and how many there are. */
export function buildPages(jobs: Job[], base: PrintOptions, docName: string): HTMLElement[] {
  const specs: { job: Job; o: PrintOptions; g: Geometry; scale: number; spec: PageSpec }[] = [];
  for (const job of jobs) {
    const o = effective(base, job.name);
    const g = geometry(o);
    const head = o.headings;
    const totalW = totalOf(job.colW) + (head ? HEAD_W : 0);
    const totalH = totalOf(job.rowH) + (head ? HEAD_H : 0);
    const scale = chooseScale(o, g, totalW, totalH);
    const titleH = o.titleRow && job.rowH.length > 1 ? job.rowH[0] : 0;
    for (const spec of paginate(job.colW, job.rowH, g.contentW / scale, g.contentH / scale, head ? HEAD_W : 0, head ? HEAD_H : 0, titleH, job.breakRows, job.breakCols)) specs.push({ job, o, g, scale, spec });
  }
  return specs.map((s, i) => {
    const el = pageHtml(s.job, s.o, s.g, s.scale, s.spec, i + 1, specs.length, docName);
    el.dataset.mm = s.g.pageMm.join("x");
    el.dataset.px = `${s.g.pageW}x${s.g.pageH}`;
    return el;
  });
}

// ----- the dialog -----

function field(label: string, control: HTMLElement): HTMLElement {
  const l = document.createElement("label");
  l.className = "form-row";
  const s = document.createElement("span");
  s.textContent = label;
  l.append(s, control);
  return l;
}

function select<T extends string>(options: [T, string][], value: T, on: (v: T) => void): HTMLSelectElement {
  const s = document.createElement("select");
  for (const [v, t] of options) s.append(new Option(t, v));
  s.value = value;
  s.addEventListener("change", () => on(s.value as T));
  return s;
}

function check(label: string, value: boolean, on: (v: boolean) => void): HTMLElement {
  const l = document.createElement("label");
  l.className = "form-row check";
  const c = document.createElement("input");
  c.type = "checkbox";
  c.checked = value;
  c.addEventListener("change", () => on(c.checked));
  const s = document.createElement("span");
  s.textContent = label;
  l.append(c, s);
  return l;
}

/** Six text boxes for the header and the footer: left, middle and right. */
function sideNote(sheet: string): HTMLElement {
  const p = document.createElement("p");
  p.className = "muted";
  p.textContent = `These settings (everything below except “Print” and “Use the print area”) are kept for the sheet “${sheet}” and saved with it in an .xlsx file.`;
  return p;
}

function headerFooterFields(look: () => PrintOptions, set: (patch: Partial<PrintOptions>) => void): HTMLElement {
  const d = document.createElement("details");
  const s = document.createElement("summary");
  s.textContent = "Text of the header and footer";
  d.append(s);
  const hint = document.createElement("p");
  hint.className = "muted";
  hint.textContent = "Write &[Page], &[Pages], &[Date], &[File] or &[Sheet] to have them filled in.";
  d.append(hint);
  const keys: [keyof PrintOptions, string][] = [["headerL", "Header, left"], ["headerC", "Header, middle"], ["headerR", "Header, right"], ["footerL", "Footer, left"], ["footerC", "Footer, middle"], ["footerR", "Footer, right"]];
  for (const [k, label] of keys) {
    const i = document.createElement("input");
    i.type = "text";
    i.value = String(look()[k]);
    i.setAttribute("aria-label", label);
    i.addEventListener("input", () => {
      set({ [k]: i.value });
    });
    d.append(field(label, i));
  }
  return d;
}

export function openPrint(ctx: PrintContext): void {
  const o = loadOptions();
  const jobsCache = new Map<string, Job[]>();
  const dlg = document.createElement("dialog");
  dlg.className = "print-dialog";
  const h = document.createElement("h2");
  h.textContent = "Print";
  const body = document.createElement("div");
  body.className = "print-body";
  const controls = document.createElement("div");
  controls.className = "print-controls";
  const preview = document.createElement("div");
  preview.className = "print-preview";
  preview.setAttribute("aria-label", "Preview of the pages");
  const info = document.createElement("p");
  info.className = "muted";
  info.setAttribute("role", "status");
  const percent = document.createElement("input");
  percent.type = "number";
  percent.min = "10";
  percent.max = "400";
  percent.addEventListener("input", () => setLook({ percent: Math.max(10, Math.min(400, Number(percent.value) || 100)) }));
  // paper, direction, grid lines, header and footer belong to the sheet that is open; the rest to the dialog
  const me = ctx.sheets()[ctx.active()]?.name ?? "";
  const look = () => effective(o, me);
  const setLook = (patch: Partial<PrintOptions>) => {
    setPage(me, patch);
    void redraw();
  };
  percent.value = String(look().percent);
  const percentRow = field("Percent", percent);
  const showPercent = () => (percentRow.hidden = look().scaleMode !== "percent");

  controls.append(
    field("Print", select([["sheet", "This sheet"], ["selection", `The selection (${rangeName(ctx.selection())})`], ["book", "The whole workbook"]], o.scope, (v) => ((o.scope = v), redraw()))),
    field("Paper", select(PAPER_NAMES as [Paper, string][], look().paper, (v) => setLook({ paper: v }))),
    field("Direction", select([["portrait", "Portrait (upright)"], ["landscape", "Landscape (sideways)"]], look().orientation, (v) => setLook({ orientation: v }))),
    field("Margins", select<Margins>([["normal", "Normal"], ["narrow", "Narrow"], ["wide", "Wide"]], look().margins, (v) => setLook({ margins: v }))),
    field("Size", select<ScaleMode>([["width", "Fit all columns on a page"], ["page", "Fit the sheet on one page"], ["percent", "A percentage"]], look().scaleMode, (v) => (setLook({ scaleMode: v }), showPercent()))),
    percentRow,
    check("Print the grid lines", look().gridlines, (v) => setLook({ gridlines: v })),
    check("Print row numbers and column letters", look().headings, (v) => setLook({ headings: v })),
    check("Repeat the first row on every page", look().titleRow, (v) => setLook({ titleRow: v })),
    check("Use the print area of the sheet (View ▸ Set print area)", o.useArea, (v) => ((o.useArea = v), redraw())),
    check("Footer", look().footer, (v) => setLook({ footer: v })),
    headerFooterFields(look, setLook),
    check("Centre across the page", look().centre, (v) => setLook({ centre: v })),
    sideNote(me),
    info,
  );
  showPercent();
  body.append(controls, preview);
  const buttons = document.createElement("div");
  buttons.className = "ask-buttons";
  const close = document.createElement("button");
  close.textContent = "Close";
  const go = document.createElement("button");
  go.textContent = "Print…";
  go.className = "primary";
  buttons.append(close, go);
  const hint = document.createElement("p");
  hint.className = "muted";
  hint.textContent = "The print window of your browser opens next: there you can choose a printer, or “Save as PDF”.";
  dlg.append(h, body, hint, buttons);
  close.addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => {
    saveOptions(o);
    dlg.remove();
  });

  let seq = 0;
  async function jobsFor(): Promise<Job[]> {
    const key = o.scope === "selection" ? `sel:${rangeName(ctx.selection())}` : `${o.scope}:${o.useArea}`;
    const hit = jobsCache.get(key);
    if (hit) return hit;
    const list: Job[] = [];
    if (o.scope === "book") {
      const sheets = ctx.sheets();
      for (let s = 0; s < sheets.length; s++) {
        if (sheets[s].hidden) continue;
        const j = await loadJob(ctx, s, o.useArea ? setupOf(sheets[s].name).area : null);
        if (j) list.push(j);
      }
    } else {
      const area = o.scope === "sheet" && o.useArea ? setupOf(ctx.sheets()[ctx.active()]?.name ?? "").area : null;
      const j = await loadJob(ctx, ctx.active(), o.scope === "selection" ? ctx.selection() : area);
      if (j) list.push(j);
    }
    jobsCache.set(key, list);
    return list;
  }

  let pages: HTMLElement[] = [];
  async function redraw(): Promise<void> {
    const mine = ++seq;
    saveOptions(o);
    try {
      const jobs = await jobsFor();
      if (mine !== seq) return;
      pages = jobs.length ? buildPages(jobs, o, ctx.docName()) : [];
      preview.replaceChildren();
      if (!pages.length) {
        info.textContent = "There is nothing to print here.";
        go.disabled = true;
        return;
      }
      go.disabled = false;
      info.textContent = `${pages.length} page${pages.length === 1 ? "" : "s"}.`;
      for (const p of pages.slice(0, 60)) {
        const [pw, ph] = (p.dataset.px ?? "794x1123").split("x").map(Number);
        const k = Math.min(1, 300 / pw);
        const wrap = document.createElement("div");
        wrap.className = "pv-wrap";
        wrap.style.width = `${pw * k}px`;
        wrap.style.height = `${ph * k}px`;
        p.style.transform = `scale(${k})`;
        wrap.append(p);
        preview.append(wrap);
      }
      if (pages.length > 60) {
        const more = document.createElement("p");
        more.className = "muted";
        more.textContent = `…and ${pages.length - 60} more pages (all of them are printed).`;
        preview.append(more);
      }
    } catch (e) {
      info.textContent = e instanceof Error ? e.message : String(e);
      go.disabled = true;
      preview.replaceChildren();
    }
  }

  go.addEventListener("click", () => {
    void (async () => {
      const jobs = await jobsFor();
      const fresh = buildPages(jobs, o, ctx.docName());
      dlg.close();
      printPages(fresh);
    })().catch((e) => ctx.say(e instanceof Error ? e.message : String(e), true));
  });
  document.body.append(dlg);
  dlg.showModal();
  void redraw();
}

/** Hands the pages to the browser's print window. */
function printPages(pages: HTMLElement[]): void {
  // sheets may differ in paper or direction: each size is a named page of its own
  const sizes = [...new Set(pages.map((p) => p.dataset.mm ?? "210x297"))];
  const root = document.createElement("div");
  root.id = "print-root";
  root.append(...pages);
  const style = document.createElement("style");
  style.textContent = sizes.length === 1 ? `@page { size: ${sizes[0].split("x").join("mm ")}mm; margin: 0 }` : `@page { margin: 0 }\n${sizes.map((s, i) => `@page size${i} { size: ${s.split("x").join("mm ")}mm; margin: 0 }`).join("\n")}`;
  if (sizes.length > 1) for (const p of pages) p.style.setProperty("page", `size${sizes.indexOf(p.dataset.mm ?? "")}`);
  document.head.append(style);
  document.body.append(root);
  document.body.classList.add("printing");
  const done = () => {
    window.removeEventListener("afterprint", done);
    document.body.classList.remove("printing");
    root.remove();
    style.remove();
  };
  window.addEventListener("afterprint", done);
  window.print();
}
