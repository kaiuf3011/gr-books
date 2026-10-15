// The assistant and command palette: one box where you type what you want ("sum Sales", "sort by Date newest first",
// "check my data", "chart", or the name of any button) and see the answer or choose what to run.
import { type Intent, type StatFn, describeColumn, explainFormula, parse, problemsIn, profileColumn } from "./assist";
import type { ChartKind } from "./chartdraw";
import type { Engine } from "./engine";
import { FUNCTION_DOCS } from "./functions";
import { type Range, colName, rangeName } from "./refs";

export interface PaletteContext {
  engine: Engine;
  active(): number;
  anchor(): { row: number; col: number };
  selection(): Range;
  /** Runs a change to the workbook the way the app does (busy state, redraw, one Undo step). */
  run(change: () => Promise<void>, message?: string): Promise<void>;
  select(r: Range): void;
  say(message: string, error?: boolean): void;
}

interface Table {
  region: Range;
  headers: string[];
  /** The cells below the headings, row by row. */
  rows: string[][];
  kinds: number[][];
  /** Whether the rows were cut short (only the first ones are read). */
  cut: boolean;
}

const MAX_ROWS = 5000;
const FN_NAME: Record<StatFn, [string, string]> = {
  sum: ["SUM", "Sum"],
  average: ["AVERAGE", "Average"],
  min: ["MIN", "Smallest"],
  max: ["MAX", "Largest"],
  count: ["COUNT", "Number of values"],
};
const CHART_LABEL: Record<ChartKind, string> = { column: "column", bar: "bar", line: "line", area: "area", pie: "pie", doughnut: "doughnut", scatter: "scatter" };

async function loadTable(ctx: PaletteContext): Promise<Table | null> {
  const sel = ctx.selection();
  const one = sel.r0 === sel.r1 && sel.c0 === sel.c1;
  const a = ctx.anchor();
  const region = one ? await ctx.engine.region(ctx.active(), a.row, a.col) : sel;
  if (!region || region.r1 <= region.r0) return null;
  const last = Math.min(region.r1, region.r0 + MAX_ROWS);
  const b = await ctx.engine.window(ctx.active(), region.r0, region.c0, last, region.c1);
  const w = region.c1 - region.c0 + 1;
  const headers = Array.from({ length: w }, (_, i) => b.texts[i]);
  const rows: string[][] = [];
  const kinds: number[][] = [];
  for (let r = 1; r <= last - region.r0; r++) {
    rows.push(b.texts.slice(r * w, (r + 1) * w));
    kinds.push(b.kinds.slice(r * w, (r + 1) * w));
  }
  return { region, headers, rows, kinds, cut: last < region.r1 };
}

interface Item {
  label: string;
  hint?: string;
  run: () => void | Promise<void>;
}

/** Every button of the toolbar tabs, as a command (what it says, and which tab it is on). */
function toolbarCommands(): Item[] {
  const items: Item[] = [];
  for (const panel of document.querySelectorAll<HTMLElement>(".ribbon-panel")) {
    const tab = panel.getAttribute("aria-label") ?? "";
    for (const b of panel.querySelectorAll<HTMLButtonElement>("button[id]")) {
      if (b.disabled) continue;
      const label = (b.title || b.textContent || "").replace(/\s*\(.*?\)\s*$/, "").replace(/[▾…]/g, "").trim();
      const short = (b.textContent ?? "").replace(/[▾…]/g, "").trim();
      if (!label) continue;
      items.push({ label: short && short.length < 28 && !label.toLowerCase().startsWith(short.toLowerCase().replace(/^\W+/, "")) ? `${short} — ${label}` : label, hint: tab, run: () => b.click() });
    }
  }
  return items;
}

const scoreOf = (label: string, words: string[]) => {
  const l = label.toLowerCase();
  if (!words.every((w) => l.includes(w))) return -1;
  return words.reduce((s, w) => s + (l.startsWith(w) ? 3 : l.includes(` ${w}`) ? 2 : 1), 0);
};

export function openPalette(ctx: PaletteContext): void {
  const dlg = document.createElement("dialog");
  dlg.className = "palette";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "pal-input";
  input.placeholder = "Ask or search: “sum Sales”, “sort by Date newest first”, “check my data”, “chart”, “bold”…";
  input.setAttribute("aria-label", "Ask the assistant or search commands");
  input.autocomplete = "off";
  input.spellcheck = false;
  const out = document.createElement("div");
  out.className = "pal-out";
  out.setAttribute("role", "status");
  const list = document.createElement("div");
  list.className = "pal-list";
  list.setAttribute("role", "listbox");
  const foot = document.createElement("p");
  foot.className = "muted pal-foot";
  foot.textContent = "This is not an AI model: it follows fixed rules and works out answers from your cells, on this computer. ↑ ↓ choose, Enter runs, Esc closes.";
  dlg.append(input, out, list, foot);
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });

  const commands = toolbarCommands();
  let table: Table | null = null;
  const tableReady: Promise<void> = loadTable(ctx).then(
    (t) => void (table = t),
    (e) => {
      console.error(e);
      table = null;
    },
  );
  let items: Item[] = [];
  let at = 0;
  let seq = 0;

  const show = (lines: string[]) => {
    out.replaceChildren(...lines.map((t) => Object.assign(document.createElement("p"), { textContent: t })));
  };
  const paint = () => {
    list.replaceChildren(
      ...items.map((it, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `pal-item${i === at ? " on" : ""}`;
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(i === at));
        const l = document.createElement("span");
        l.textContent = it.label;
        b.append(l);
        if (it.hint) {
          const h = document.createElement("small");
          h.textContent = it.hint;
          b.append(h);
        }
        b.addEventListener("click", () => void choose(it));
        return b;
      }),
    );
  };
  const choose = async (it: Item) => {
    dlg.close();
    try {
      await it.run();
    } catch (e) {
      ctx.say(e instanceof Error ? e.message : String(e), true);
    }
  };

  const abs = (col: number) => (table ? table.region.c0 + col : col);
  const colRange = (col: number): Range => ({ r0: table!.region.r0 + 1, r1: table!.region.r1, c0: abs(col), c1: abs(col) });

  /** The answer and the action for a request that the rules understand. */
  async function answer(intent: Intent): Promise<{ lines: string[]; item?: Item }> {
    const t = table;
    if (intent.kind === "explain") {
      const a = ctx.anchor();
      const f = await ctx.engine.content(ctx.active(), a.row, a.col);
      return { lines: [`${colName(a.col)}${a.row + 1}: ${f || "(empty)"}`, ...explainFormula(f, FUNCTION_DOCS)] };
    }
    if (!t) return { lines: ["I need a table to look at: select a cell inside your data (with headings in its first row), or select the cells."] };
    const where = `${rangeName(t.region)}${t.cut ? `, first ${MAX_ROWS.toLocaleString()} rows read` : ""}`;
    if (intent.kind === "profile" || intent.kind === "problems") {
      const profiles = t.headers.map((h, c) =>
        profileColumn(
          h,
          t.rows.map((r) => r[c]),
          t.kinds.map((r) => r[c]),
        ),
      );
      if (intent.kind === "problems") {
        const found = problemsIn(profiles, t.rows);
        return { lines: [`Checked ${where}.`, ...(found.length ? found : ["I found no blanks, repeated rows, errors, or numbers stored as text."])] };
      }
      const lines: string[] = [`${t.rows.length.toLocaleString()} rows and ${t.headers.length} columns in ${where}.`];
      for (let c = 0; c < t.headers.length && c < 40; c++) {
        const numeric = profiles[c].numbers > 0;
        const st = numeric ? await ctx.engine.stats(ctx.active(), colRange(c)) : undefined;
        lines.push(describeColumn(profiles[c], t.rows.length, st));
      }
      return { lines };
    }
    if (intent.kind === "goto") {
      const r = { r0: t.region.r0, r1: t.region.r1, c0: abs(intent.col), c1: abs(intent.col) };
      return { lines: [`Select ${t.headers[intent.col]} (${rangeName(r)}).`], item: { label: `Select ${t.headers[intent.col]}`, run: () => ctx.select(r) } };
    }
    if (intent.kind === "sort") {
      const name = t.headers[intent.col];
      const label = `Sort by ${name}, ${intent.desc ? "largest first (Z to A)" : "smallest first (A to Z)"}`;
      return {
        lines: [`${label}. The rows of ${where} move together; Undo takes it back.`],
        item: { label, run: () => ctx.run(() => ctx.engine.sort(ctx.active(), t.region, abs(intent.col), !intent.desc, true), `Sorted by ${name}.`) },
      };
    }
    if (intent.kind === "chart") {
      const label = `Make a ${CHART_LABEL[intent.chart]} chart of ${where}`;
      return {
        lines: [`${label}. The first row is used for the names.`],
        item: { label, run: () => ctx.run(async () => void (await ctx.engine.makeChart(ctx.active(), t.region, intent.chart)), "Chart made. Undo takes it back.") },
      };
    }
    // statistics: the exact value comes from the engine, over the whole column
    const [fnName, word] = FN_NAME[intent.fn];
    const name = t.headers[intent.col];
    const range = colRange(intent.col);
    const s = await ctx.engine.stats(ctx.active(), range);
    if (intent.fn !== "count" && s.nums === 0) return { lines: [`${name} has no numbers, so there is nothing to ${intent.fn === "average" ? "average" : intent.fn}.`] };
    const value = intent.fn === "sum" ? s.sum : intent.fn === "average" ? s.sum / s.nums : intent.fn === "min" ? s.min : intent.fn === "max" ? s.max : s.nums;
    const ref = `${colName(range.c0)}${range.r0 + 1}:${colName(range.c0)}${range.r1 + 1}`;
    const formula = `=${fnName}(${ref})`;
    const target = { row: range.r1 + 1, col: range.c0 };
    return {
      lines: [`${word} of ${name}: ${(Math.round(value * 1e6) / 1e6).toLocaleString()}`, `Enter writes ${formula} in ${colName(target.col)}${target.row + 1}, under the column.`],
      item: { label: `Write ${formula} in ${colName(target.col)}${target.row + 1}`, run: () => ctx.run(() => ctx.engine.set(ctx.active(), target.row, target.col, formula), `Wrote ${formula}.`) },
    };
  }

  async function update(): Promise<void> {
    const mine = ++seq;
    const text = input.value.trim();
    await tableReady;
    if (mine !== seq) return;
    items = [];
    at = 0;
    if (!text) {
      show(["Ask about your data, or type the name of a command. Examples: “sum Sales”, “average Price”, “sort by Date newest first”, “check my data”, “summarize”, “chart”, “explain this formula”."]);
      items = commands.slice(0, 8);
      paint();
      return;
    }
    const intent = parse(text, table?.headers ?? [], table?.region.c0 ?? 0);
    let lines: string[] = [];
    if (intent) {
      try {
        const a = await answer(intent);
        if (mine !== seq) return;
        lines = a.lines;
        if (a.item) items.push(a.item);
      } catch (e) {
        lines = [e instanceof Error ? e.message : String(e)];
      }
    }
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const found = commands
      .map((c) => ({ c, s: scoreOf(c.label, words) }))
      .filter((x) => x.s >= 0)
      .sort((x, y) => y.s - x.s)
      .slice(0, 8)
      .map((x) => x.c);
    items.push(...found);
    show(lines.length ? lines : found.length ? [] : ["I do not know that one. Try “sum”, “average”, “sort by”, “chart”, “summarize”, “check my data”, or the name of a button."]);
    paint();
  }

  input.addEventListener("input", () => void update());
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) at = (at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      paint();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (items[at]) void choose(items[at]);
    }
  });
  dlg.showModal();
  input.focus();
  void tableReady.then(() => update());
}
