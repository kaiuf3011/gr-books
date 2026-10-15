// Print settings in an .xlsx file: print area, manual page breaks, paper, direction, grid lines, header and footer.
// The engine does not write these, so they are added to the finished file, and read back from a file that is opened.
import { BLANK, type Cond, type Criteria } from "./filter";
import { MARGIN_IN, type Margins, type ScaleMode, type Paper, type PrintOptions, DEFAULT_PRINT } from "./paging";
import type { Range } from "./refs";
import { bytesOf, readZip, textOf, writeZip } from "./zip";

export interface SheetPrint {
  name: string;
  area: Range | null;
  rows: number[];
  cols: number[];
  /** What the sheet itself sets of paper, direction, grid lines, header and footer. */
  page?: Partial<PrintLook>;
}

/** A filter of a sheet (its buttons and conditions): the heading row down to the last row, and what each column allows. */
export interface SheetFilter {
  sheet: number;
  range: Range;
  columns: [number, Criteria][];
}

export type PrintLook = Pick<PrintOptions, "orientation" | "paper" | "gridlines" | "headerL" | "headerC" | "headerR" | "footer" | "footerL" | "footerC" | "footerR"> &
  Partial<Pick<PrintOptions, "margins" | "scaleMode" | "percent" | "headings" | "centre" | "titleRow">>;

export interface PrintInfo {
  sheets: SheetPrint[];
  options: PrintLook;
  /** The colour of each sheet's tab ("#RRGGBB"), by position; the engine does not write it. */
  tabColors?: (string | undefined)[];
  filters?: SheetFilter[];
}

/** What a file said about printing, for the sheets that said something. `options` holds only what the file set. */
export interface ReadPrint {
  sheets: SheetPrint[];
  options: Partial<PrintLook>;
  tabColors?: (string | undefined)[];
  filters?: SheetFilter[];
}

const PAPER_CODE: Record<Paper, number> = { letter: 1, legal: 5, a3: 8, a4: 9 };
const CODE_PAPER = new Map<number, Paper>(Object.entries(PAPER_CODE).map(([k, v]) => [v, k as Paper]));

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? unesc(m[1]) : null;
};

function colLetters(c: number): string {
  let s = "";
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const colNumber = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

const refOf = (name: string, r: Range) => `'${name.replace(/'/g, "''")}'!$${colLetters(r.c0)}$${r.r0 + 1}:$${colLetters(r.c1)}$${r.r1 + 1}`;

/** The first area of a print-area reference such as 'Sheet 1'!$A$1:$B$3. */
export function parseArea(ref: string): Range | null {
  const m = /!\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?/.exec(ref);
  if (!m) return null;
  const r0 = Number(m[2]) - 1;
  const c0 = colNumber(m[1]);
  return { r0, c0, r1: m[4] ? Number(m[4]) - 1 : r0, c1: m[3] ? colNumber(m[3]) : c0 };
}

/** Our header and footer text (with &[Page] and so on) as Excel writes it (&P, &N, &D, &F, &A). */
export function toExcelText(t: string): string {
  return t
    .replace(/&(?!\[)/g, "&&")
    .replace(/&\[Pages\]/g, "&N")
    .replace(/&\[Page\]/g, "&P")
    .replace(/&\[Date\]/g, "&D")
    .replace(/&\[File\]/g, "&F")
    .replace(/&\[Sheet\]/g, "&A");
}

function fromExcelText(t: string): string {
  return t
    .replace(/&"[^"]*"/g, "")
    .replace(/&K[0-9A-Fa-f]{6}/g, "")
    .replace(/&[BIUSXYGEOZ]/g, "")
    .replace(/&\d+/g, "")
    .replace(/&&/g, "\u0000")
    .replace(/&N/g, "&[Pages]")
    .replace(/&P/g, "&[Page]")
    .replace(/&[DT]/g, "&[Date]")
    .replace(/&F/g, "&[File]")
    .replace(/&A/g, "&[Sheet]")
    .replace(/\u0000/g, "&");
}

/** Splits "&Lleft&Cmiddle&Rright" into its three parts. */
export function splitHeader(s: string): [string, string, string] {
  const parts: [string, string, string] = ["", "", ""];
  let cur = 1;
  let i = 0;
  let buf = "";
  const flush = () => {
    if (cur >= 0) parts[cur] += buf;
    buf = "";
  };
  while (i < s.length) {
    if (s[i] === "&" && "LCR".includes(s[i + 1] ?? "-")) {
      flush();
      cur = "LCR".indexOf(s[i + 1]);
      i += 2;
    } else if (s[i] === "&" && s[i + 1] === "&") {
      buf += "&&";
      i += 2;
    } else {
      buf += s[i++];
    }
  }
  flush();
  return [fromExcelText(parts[0]), fromExcelText(parts[1]), fromExcelText(parts[2])];
}

const joinHeader = (l: string, c: string, r: string) => `${l ? `&L${toExcelText(l)}` : ""}${c ? `&C${toExcelText(c)}` : ""}${r ? `&R${toExcelText(r)}` : ""}`;

const strip = (xml: string, tag: string) => xml.replace(new RegExp(`<${tag}(\\s[^>]*)?(/>|>[\\s\\S]*?</${tag}>)`, "g"), "");

function sheetPieces(sheet: SheetPrint | undefined, base: PrintInfo["options"]): { before: string; after: string; margins: string; fit: string } {
  const d = DEFAULT_PRINT;
  const o = { ...base, ...(sheet?.page ?? {}) };
  const p = sheet?.page ?? {};
  let before = "";
  let after = "";
  let margins = "";
  let fit = "";
  if (o.gridlines || p.headings || p.centre) before += `<printOptions${p.centre ? ' horizontalCentered="1"' : ""}${p.headings ? ' headings="1"' : ""}${o.gridlines ? ' gridLines="1"' : ""}/>`;
  if (p.margins) {
    const m = MARGIN_IN[p.margins];
    margins = `<pageMargins left="${m.lr}" right="${m.lr}" top="${m.tb}" bottom="${m.tb}" header="0.3" footer="0.3"/>`;
  }
  let scale = "";
  if (p.scaleMode === "percent") scale = ` scale="${Math.round(p.percent ?? 100)}"`;
  else if (p.scaleMode === "width" || p.scaleMode === "page") {
    scale = ` fitToWidth="1" fitToHeight="${p.scaleMode === "width" ? 0 : 1}"`;
    fit = '<pageSetUpPr fitToPage="1"/>';
  }
  if (o.orientation !== "portrait" || o.paper !== "a4" || scale) after += `<pageSetup paperSize="${PAPER_CODE[o.paper]}"${scale} orientation="${o.orientation}"/>`;
  const head = joinHeader(o.headerL, o.headerC, o.headerR);
  const footer = o.footer ? joinHeader(o.footerL, o.footerC, o.footerR) : "";
  const customFooter = o.footer && (o.footerL !== d.footerL || o.footerC !== d.footerC || o.footerR !== d.footerR);
  if (head || customFooter) after += `<headerFooter>${head ? `<oddHeader>${esc(head)}</oddHeader>` : ""}${customFooter ? `<oddFooter>${esc(footer)}</oddFooter>` : ""}</headerFooter>`;
  if (sheet?.rows.length) after += `<rowBreaks count="${sheet.rows.length}" manualBreakCount="${sheet.rows.length}">${sheet.rows.map((r) => `<brk id="${r}" max="16383" man="1"/>`).join("")}</rowBreaks>`;
  if (sheet?.cols.length) after += `<colBreaks count="${sheet.cols.length}" manualBreakCount="${sheet.cols.length}">${sheet.cols.map((c) => `<brk id="${c}" max="1048575" man="1"/>`).join("")}</colBreaks>`;
  return { before, after, margins, fit };
}

const OPERATOR: Record<string, string> = { ne: "notEqual", gt: "greaterThan", ge: "greaterThanOrEqual", lt: "lessThan", le: "lessThanOrEqual" };
const OPERATOR_BACK: Record<string, "ne" | "gt" | "ge" | "lt" | "le"> = { notEqual: "ne", greaterThan: "gt", greaterThanOrEqual: "ge", lessThan: "lt", lessThanOrEqual: "le" };

const custom = (op: string | null, val: string) => `<customFilter${op ? ` operator="${op}"` : ""} val="${esc(val)}"/>`;

function condXml(c: Cond): string {
  switch (c.op) {
    case "blank":
      return '<filters blank="1"/>';
    case "nonblank":
      return `<customFilters>${custom("notEqual", " ")}</customFilters>`;
    case "contains":
      return `<customFilters>${custom(null, `*${c.a}*`)}</customFilters>`;
    case "notContains":
      return `<customFilters>${custom("notEqual", `*${c.a}*`)}</customFilters>`;
    case "begins":
      return `<customFilters>${custom(null, `${c.a}*`)}</customFilters>`;
    case "ends":
      return `<customFilters>${custom(null, `*${c.a}`)}</customFilters>`;
    case "between":
      return `<customFilters and="1">${custom("greaterThanOrEqual", c.a)}${custom("lessThanOrEqual", c.b ?? "")}</customFilters>`;
    case "eq":
      return `<customFilters>${custom(null, c.a)}</customFilters>`;
    default:
      return `<customFilters>${custom(OPERATOR[c.op], c.a)}</customFilters>`;
  }
}

/** The autoFilter element of a sheet. A column with both values and a condition keeps only the condition (Excel has room for one). */
export function autoFilterXml(f: SheetFilter): string {
  const cols = f.columns
    .filter(([c]) => c >= f.range.c0 && c <= f.range.c1)
    .map(([c, k]) => {
      let inner = "";
      if (k.cond) inner = condXml(k.cond);
      else if (k.values) {
        const blank = k.values.includes(BLANK);
        inner = `<filters${blank ? ' blank="1"' : ""}>${k.values.filter((v) => v !== BLANK).map((v) => `<filter val="${esc(v)}"/>`).join("")}</filters>`;
      }
      if (!inner && k.raw) inner = k.raw;
      return inner ? `<filterColumn colId="${c - f.range.c0}">${inner}</filterColumn>` : "";
    })
    .join("");
  return `<autoFilter ref="${colLetters(f.range.c0)}${f.range.r0 + 1}:${colLetters(f.range.c1)}${f.range.r1 + 1}">${cols}</autoFilter>`;
}

/** What an autoFilter element says: the range, and what each column allows (as much as can be understood). */
export function parseAutoFilter(xml: string, sheet: number): SheetFilter | null {
  const m = /<autoFilter\b([^>]*?)(?:\/>|>([\s\S]*?)<\/autoFilter>)/.exec(xml);
  if (!m) return null;
  const ref = attr(m[1], "ref");
  const a = ref ? /^\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref) : null;
  if (!a) return null;
  const range: Range = { r0: Number(a[2]) - 1, c0: colNumber(a[1]), r1: Number(a[4]) - 1, c1: colNumber(a[3]) };
  const columns: [number, Criteria][] = [];
  for (const fc of (m[2] ?? "").matchAll(/<filterColumn\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filterColumn>)/g)) {
    const id = Number(attr(fc[1], "colId"));
    if (!Number.isInteger(id)) continue;
    const body = fc[2] ?? "";
    const crit = parseColumn(body);
    if (crit) columns.push([range.c0 + id, crit]);
  }
  return { sheet, range, columns };
}

function parseColumn(body: string): Criteria | null {
  const fl = /<filters\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filters>)/.exec(body);
  if (fl) {
    const vals = [...(fl[2] ?? "").matchAll(/<filter\b[^>]*>/g)].map((x) => attr(x[0], "val") ?? "");
    const blank = attr(fl[1], "blank") === "1" || attr(fl[1], "blank") === "true";
    if (!vals.length && blank) return { cond: { op: "blank", a: "" } };
    if (vals.length || blank) return { values: blank ? [...vals, BLANK] : vals };
    return body.trim() ? { raw: body } : null;
  }
  const cf = /<customFilters\b([^>]*?)>([\s\S]*?)<\/customFilters>/.exec(body);
  if (!cf) return body.trim() ? { raw: body } : null;
  const list = [...cf[2].matchAll(/<customFilter\b[^>]*>/g)].map((x) => ({ op: attr(x[0], "operator") ?? "equal", val: attr(x[0], "val") ?? "" }));
  const one = (f: { op: string; val: string }): Cond | null => {
    const wild = /^(\*)?(.*?)(\*)?$/.exec(f.val)!;
    const [, pre, core, post] = wild;
    if (f.op === "equal") return pre && post ? { op: "contains", a: core } : post ? { op: "begins", a: core } : pre ? { op: "ends", a: core } : { op: "eq", a: f.val };
    if (f.op === "notEqual") return f.val === " " ? { op: "nonblank", a: "" } : pre && post ? { op: "notContains", a: core } : { op: "ne", a: f.val };
    const op = OPERATOR_BACK[f.op];
    return op ? { op, a: f.val } : null;
  };
  const keep = (): Criteria => ({ raw: body });
  if (list.length === 2 && (attr(cf[1], "and") === "1" || attr(cf[1], "and") === "true") && list[0].op === "greaterThanOrEqual" && list[1].op === "lessThanOrEqual") return { cond: { op: "between", a: list[0].val, b: list[1].val } };
  if (list.length === 1) {
    const c = one(list[0]);
    return c ? { cond: c } : keep();
  }
  return keep();
}

/** The worksheet parts of the book, in order: its name and the path of its file. */
function sheetFiles(workbook: string, rels: string): { name: string; path: string }[] {
  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], "Id");
    const t = attr(m[0], "Target");
    if (id && t) targets.set(id, t.startsWith("/") ? t.slice(1) : `xl/${t}`);
  }
  const out: { name: string; path: string }[] = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], "name");
    const id = attr(m[0], "r:id");
    const path = id ? targets.get(id) : undefined;
    if (name && path) out.push({ name, path });
  }
  return out;
}

/** Adds the print settings to the finished .xlsx. Returns the file unchanged when there is nothing to add. */
export async function writePrint(xlsx: Uint8Array, info: PrintInfo): Promise<Uint8Array> {
  // most files have nothing to add: then the (possibly large) file is not even opened
  const general = sheetPieces(undefined, info.options);
  if (!general.before && !general.after && !info.sheets.some((x) => x.area || x.rows.length || x.cols.length || (x.page && Object.keys(x.page).length)) && !info.tabColors?.some(Boolean) && !info.filters?.length) return xlsx;
  const z = await readZip(xlsx);
  const wbBytes = z.files.get("xl/workbook.xml");
  const relBytes = z.files.get("xl/_rels/workbook.xml.rels");
  if (!wbBytes || !relBytes) return xlsx;
  let workbook = textOf(wbBytes);
  const sheets = sheetFiles(workbook, textOf(relBytes));
  let changed = false;
  const names: string[] = [];
  sheets.forEach((s, index) => {
    const mine = info.sheets.find((x) => x.name === s.name);
    const file = z.files.get(s.path);
    if (!file) return;
    const { before, after, margins: marginsXml, fit } = sheetPieces(mine, info.options);
    const tab = /^#[0-9a-fA-F]{6}$/.test(info.tabColors?.[index] ?? "") ? `<tabColor rgb="FF${info.tabColors![index]!.slice(1).toUpperCase()}"/>` : "";
    if (tab || fit) {
      let xml = textOf(file);
      xml = xml.replace(/<sheetPr\b[^>]*\/>/, (m) => `${m.slice(0, -2)}></sheetPr>`);
      if (!/<sheetPr\b/.test(xml)) xml = xml.replace(/(<worksheet\b[^>]*>)/, `$1<sheetPr></sheetPr>`);
      xml = xml.replace(/<tabColor\b[^>]*\/>/, "").replace(/<pageSetUpPr\b[^>]*\/>/, "");
      // the order inside sheetPr is: tabColor, outlinePr, pageSetUpPr
      xml = xml.replace(/(<sheetPr\b[^>]*>)/, `$1${tab}`).replace("</sheetPr>", `${fit}</sheetPr>`);
      z.files.set(s.path, bytesOf(xml));
      changed = true;
    }
    const flt = info.filters?.find((f) => f.sheet === index);
    if (flt) {
      let xml = strip(textOf(z.files.get(s.path) ?? file), "autoFilter");
      xml = xml.replace("</sheetData>", `</sheetData>${autoFilterXml(flt)}`);
      z.files.set(s.path, bytesOf(xml));
      changed = true;
    }
    if (before || after || marginsXml) {
      let xml = textOf(z.files.get(s.path) ?? file);
      for (const t of ["printOptions", "pageSetup", "headerFooter", "rowBreaks", "colBreaks"]) xml = strip(xml, t);
      const margins = /<pageMargins\b[^>]*\/>/.exec(xml);
      if (margins) {
        xml = xml.replace(margins[0], `${before}${marginsXml || margins[0]}${after}`);
      } else {
        const spot = /<(drawing|legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b|<\/worksheet>/.exec(xml);
        if (spot) xml = xml.slice(0, spot.index) + before + (after || marginsXml ? marginsXml || '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' : "") + after + xml.slice(spot.index);
      }
      z.files.set(s.path, bytesOf(xml));
      changed = true;
    }
    if (mine?.page?.titleRow) names.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${index}">${esc(`'${s.name.replace(/'/g, "''")}'!$1:$1`)}</definedName>`);
    if (mine?.area) names.push(`<definedName name="_xlnm.Print_Area" localSheetId="${index}">${esc(refOf(s.name, mine.area))}</definedName>`);
  });
  if (names.length) {
    workbook = workbook.replace(/<definedName\b[^>]*name="_xlnm\.Print_(Area|Titles)"[^>]*>[\s\S]*?<\/definedName>/g, "");
    if (/<definedNames>/.test(workbook)) workbook = workbook.replace("<definedNames>", `<definedNames>${names.join("")}`);
    else if (/<definedNames\s*\/>/.test(workbook)) workbook = workbook.replace(/<definedNames\s*\/>/, `<definedNames>${names.join("")}</definedNames>`);
    else workbook = workbook.replace("</sheets>", `</sheets><definedNames>${names.join("")}</definedNames>`);
    z.files.set("xl/workbook.xml", bytesOf(workbook));
    changed = true;
  }
  return changed ? writeZip(z) : xlsx;
}

/** What an .xlsx file says about printing. */
export async function readPrint(xlsx: Uint8Array): Promise<ReadPrint> {
  const out: ReadPrint = { sheets: [], options: {} };
  const tabs: (string | undefined)[] = [];
  try {
    const z = await readZip(xlsx);
    const wbBytes = z.files.get("xl/workbook.xml");
    const relBytes = z.files.get("xl/_rels/workbook.xml.rels");
    if (!wbBytes || !relBytes) return out;
    const workbook = textOf(wbBytes);
    const sheets = sheetFiles(workbook, textOf(relBytes));
    const areas = new Map<number, Range>();
    const titles = new Map<number, boolean>();
    for (const m of workbook.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)) {
      if (attr(m[1], "name") === "_xlnm.Print_Titles") {
        const tid = Number(attr(m[1], "localSheetId"));
        // only "the first row repeats" can be shown here; other title rows are left out
        if (Number.isInteger(tid)) titles.set(tid, /!\$?1:\$?1(?:,|$)/.test(unesc(m[2])));
        continue;
      }
      if (attr(m[1], "name") !== "_xlnm.Print_Area") continue;
      const id = Number(attr(m[1], "localSheetId"));
      const a = parseArea(unesc(m[2]));
      if (a && Number.isInteger(id) && !areas.has(id)) areas.set(id, a);
    }
    sheets.forEach((s, index) => {
      const file = z.files.get(s.path);
      if (!file) return;
      const xml = textOf(file);
      const tc = /<tabColor\b[^>]*\srgb="([0-9A-Fa-f]{8})"/.exec(xml);
      const af = parseAutoFilter(xml, index);
      if (af) (out.filters ??= []).push(af);
      tabs[index] = tc ? `#${tc[1].slice(2).toUpperCase()}` : undefined;
      const ids = (tag: string) => {
        const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml);
        return m ? [...m[1].matchAll(/<brk\b[^>]*>/g)].map((b) => Number(attr(b[0], "id"))).filter((n) => Number.isInteger(n) && n > 0) : [];
      };
      const sp: SheetPrint = { name: s.name, area: areas.get(index) ?? null, rows: ids("rowBreaks"), cols: ids("colBreaks") };
      const page: Partial<PrintLook> = {};
      const setup = /<pageSetup\b[^>]*>/.exec(xml)?.[0];
      if (setup) {
        const orient = attr(setup, "orientation");
        if (orient === "landscape" || orient === "portrait") page.orientation = orient;
        const paper = CODE_PAPER.get(Number(attr(setup, "paperSize")));
        if (paper) page.paper = paper;
      }
      const po = /<printOptions\b[^>]*>/.exec(xml)?.[0] ?? "";
      if (/gridLines="(1|true)"/.test(po)) page.gridlines = true;
      if (/headings="(1|true)"/.test(po)) page.headings = true;
      if (/horizontalCentered="(1|true)"/.test(po)) page.centre = true;
      if (titles.has(index)) page.titleRow = titles.get(index);
      const pm = /<pageMargins\b[^>]*>/.exec(xml)?.[0];
      if (pm) {
        const lr = Number(attr(pm, "left"));
        const tb = Number(attr(pm, "top"));
        let best: Margins | null = null;
        let dist = Infinity;
        for (const [k, v] of Object.entries(MARGIN_IN) as [Margins, { lr: number; tb: number }][]) {
          const dd = Math.abs(v.lr - lr) + Math.abs(v.tb - tb);
          if (dd < dist) [best, dist] = [k, dd];
        }
        // Excel's usual margins are the default here; narrow or wide ones (or close to them) are taken over, others keep the default
        if (best && best !== "normal" && dist < 0.15) page.margins = best;
      }
      if (setup) {
        const sc = Number(attr(setup, "scale"));
        const fitPage = /<pageSetUpPr\b[^>]*fitToPage="(1|true)"/.test(xml);
        let mode: ScaleMode | null = null;
        if (fitPage) mode = Number(attr(setup, "fitToHeight") ?? "1") === 0 ? "width" : "page";
        else if (sc && sc !== 100) mode = "percent";
        if (mode) page.scaleMode = mode;
        if (mode === "percent") page.percent = Math.min(400, Math.max(10, sc));
      }
      const hf = /<headerFooter\b[^>]*>([\s\S]*?)<\/headerFooter>/.exec(xml)?.[1];
      if (hf) {
        const h = /<oddHeader>([\s\S]*?)<\/oddHeader>/.exec(hf)?.[1];
        const f = /<oddFooter>([\s\S]*?)<\/oddFooter>/.exec(hf)?.[1];
        if (h !== undefined) [page.headerL, page.headerC, page.headerR] = splitHeader(unesc(h));
        if (f !== undefined) {
          [page.footerL, page.footerC, page.footerR] = splitHeader(unesc(f));
          page.footer = true;
        } else page.footer = false;
      }
      if (Object.keys(page).length) sp.page = page;
      if (sp.area || sp.rows.length || sp.cols.length || sp.page) out.sheets.push(sp);
    });
  } catch {
    /* a file whose print settings cannot be read is opened without them */
  }
  if (tabs.some(Boolean)) out.tabColors = tabs;
  return out;
}
