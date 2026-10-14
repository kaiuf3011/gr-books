// The dialogs and menus for conditional formatting and data validation.
import { type Field, form, info, showMenu } from "./dialog";
import type { Engine } from "./engine";
import { type Range, rangeName } from "./refs";
import {
  type CfRuleInput,
  type CfView,
  type Validation,
  COLOR_SCALES,
  DATA_BARS,
  HIGHLIGHTS,
  ICON_SETS,
  VALIDATION_KINDS,
  VALIDATION_OPERATORS,
  bare,
  colorScale,
  dataBar,
  describeRule,
  highlightFormat,
  iconSet,
} from "./rules";

export interface RulesContext {
  engine: Engine;
  sheet(): number;
  selection(): Range;
  /** Runs a change of the workbook (updates the screen, the unsaved mark and shows the message). */
  run(f: () => Promise<unknown>, done?: string): Promise<void>;
  refresh(): Promise<void>;
}

const CONDITIONS: [string, string][] = [
  ["GreaterThan", "Cell value is greater than"],
  ["GreaterThanOrEqual", "Cell value is greater than or equal to"],
  ["LessThan", "Cell value is less than"],
  ["LessThanOrEqual", "Cell value is less than or equal to"],
  ["Equal", "Cell value is equal to"],
  ["NotEqual", "Cell value is not equal to"],
  ["Between", "Cell value is between (first and second)"],
  ["NotBetween", "Cell value is not between (first and second)"],
  ["Contains", "Text contains"],
  ["DoesNotContain", "Text does not contain"],
  ["BeginsWith", "Text begins with"],
  ["EndsWith", "Text ends with"],
  ["DuplicateValues", "Duplicate values"],
  ["UniqueValues", "Unique values"],
  ["Top10", "Top N values (first = N)"],
  ["Bottom10", "Bottom N values (first = N)"],
  ["AboveAverage", "Above average"],
  ["BelowAverage", "Below average"],
  ["Blanks", "Blank cells"],
  ["NotBlanks", "Cells that are not blank"],
  ["Errors", "Cells with errors"],
  ["Formula", "A formula is true (first = the formula, for the top left cell)"],
];

const VALUE_OPS = new Set(["GreaterThan", "GreaterThanOrEqual", "LessThan", "LessThanOrEqual", "Equal", "NotEqual", "Between", "NotBetween"]);
const TEXT_OPS = new Set(["Contains", "DoesNotContain", "BeginsWith", "EndsWith"]);
const NEEDS_FIRST = new Set([...VALUE_OPS, ...TEXT_OPS, "Top10", "Bottom10", "Formula"]);

/** Builds a rule from the answers of the highlight dialog, or throws a sentence the user can act on. */
export function highlightRule(kind: string, a: string, b: string, format: string, percent: boolean): CfRuleInput {
  const fmt = highlightFormat(format);
  if (NEEDS_FIRST.has(kind) && a.trim() === "") throw new Error("Type a value for the rule.");
  if ((kind === "Between" || kind === "NotBetween") && b.trim() === "") throw new Error("Type both values for “between”.");
  if (VALUE_OPS.has(kind)) return { type: "CellIs", operator: kind as never, formula: bare(a), formula2: kind.includes("Between") ? bare(b) : null, format: fmt, stop_if_true: false };
  if (TEXT_OPS.has(kind)) return { type: "Text", operator: kind as never, value: a, format: fmt, stop_if_true: false };
  if (kind === "Formula") return { type: "Formula", formula: bare(a), format: fmt, stop_if_true: false };
  if (kind === "Top10" || kind === "Bottom10") {
    const n = Math.floor(Number(a));
    if (!(n >= 1 && n <= (percent ? 100 : 1000))) throw new Error(percent ? "Type a percentage from 1 to 100." : "Type how many values (1 or more).");
    return { type: kind, rank: n, percent, format: fmt, stop_if_true: false };
  }
  return { type: kind as "Blanks", format: fmt, stop_if_true: false };
}

const SERIAL_EPOCH = 25569;
const DAY = 86_400_000;

/** A date or time typed by the user, as the number a file keeps. */
export function toSerial(kind: string, text: string): string {
  const t = bare(text);
  if (kind === "date") {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    if (m) return String(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY + SERIAL_EPOCH);
  }
  if (kind === "time") {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
    if (m) return String((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0)) / 86400);
  }
  return t;
}

export function fromSerial(kind: string, text: string): string {
  const n = Number(text);
  if (text === "" || Number.isNaN(n)) return text;
  const p = (x: number) => String(x).padStart(2, "0");
  if (kind === "date") {
    const d = new Date(Math.round((n - SERIAL_EPOCH) * DAY));
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  }
  if (kind === "time") {
    const s = Math.round(n * 86400);
    return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}`;
  }
  return text;
}

/** What the user typed in the box for the first limit, as the engine keeps it. */
export function limitText(kind: string, text: string): string {
  if (kind === "list") {
    const t = text.trim();
    return t.startsWith("=") ? t.slice(1) : `"${t.replace(/"/g, '""')}"`;
  }
  return toSerial(kind, text);
}

/** The reverse: what to show in the box for a stored limit. */
export function showLimit(kind: string, formula: string): string {
  if (kind === "list") return /^".*"$/s.test(formula) ? formula.slice(1, -1).replace(/""/g, '"') : formula ? `=${formula}` : "";
  return fromSerial(kind, formula);
}

export function createRulesUi(ctx: RulesContext) {
  const { engine } = ctx;

  async function addRule(rule: CfRuleInput, done: string): Promise<void> {
    const range = rangeName(ctx.selection());
    await ctx.run(() => engine.cfAdd(ctx.sheet(), range, rule), `${done} Applied to ${range}.`);
    await ctx.refresh();
  }

  async function highlightDialog(): Promise<void> {
    const v = await form("Highlight cells", [`Applies to ${rangeName(ctx.selection())}. Numbers, text or a cell such as $B$1 can be typed in the boxes.`], [
      { key: "kind", label: "When", type: "select", value: "GreaterThan", options: CONDITIONS },
      { key: "a", label: "Value", type: "text", value: "" },
      { key: "b", label: "Second value", type: "text", value: "" },
      { key: "percent", label: "Top / bottom: N is a percentage", type: "check", value: false },
      { key: "format", label: "Show them with", type: "select", value: HIGHLIGHTS[0][0], options: HIGHLIGHTS.map(([k, l]) => [k, l] as [string, string]) },
    ], "Apply");
    if (!v) return;
    try {
      const rule = highlightRule(String(v.kind), String(v.a), String(v.b), String(v.format), v.percent === true);
      await addRule(rule, "Rule added.");
    } catch (e) {
      await ctx.run(async () => {
        throw e;
      });
    }
  }

  async function manage(): Promise<void> {
    const box = document.createElement("div");
    box.className = "rules";
    const sheet = ctx.sheet();
    const draw = async () => {
      const list = (await engine.cfList(sheet)) as CfView[];
      box.replaceChildren();
      if (!list.length) {
        const p = document.createElement("p");
        p.textContent = "This sheet has no conditional formatting rules.";
        box.append(p);
        return;
      }
      const sub = document.createElement("p");
      sub.className = "muted";
      sub.textContent = "The rule at the top is applied first. Use the arrows to change the order.";
      box.append(sub);
      for (const r of list) {
        const row = document.createElement("div");
        row.className = "rule-row";
        const text = document.createElement("span");
        text.textContent = `${describeRule(r)} — ${r.range}`;
        row.append(text);
        const btn = (label: string, title: string, f: () => Promise<unknown>) => {
          const b = document.createElement("button");
          b.textContent = label;
          b.title = title;
          b.addEventListener("click", () => void f().then(draw));
          row.append(b);
        };
        btn("▲", "Apply earlier", () => ctx.run(() => engine.cfMove(sheet, r.index, true)));
        btn("▼", "Apply later", () => ctx.run(() => engine.cfMove(sheet, r.index, false)));
        btn("Delete", "Delete this rule", () => ctx.run(() => engine.cfDelete(sheet, r.index), "Rule deleted. Undo brings it back."));
        box.append(row);
      }
    };
    await draw();
    info("Conditional formatting rules", box);
  }

  function menu(x: number, y: number): void {
    const sub = (items: { label: string; run: () => void }[], label: string) => () => showMenu(x + 20, y + 20, items, label);
    showMenu(x, y, [
      { label: "Highlight cells…", run: () => void highlightDialog() },
      { separator: true },
      { label: "Data bars ▸", run: sub(DATA_BARS.map(([name, color]) => ({ label: name, run: () => void addRule(dataBar(color), "Data bars added.") })), "Data bars") },
      { label: "Colour scales ▸", run: sub(COLOR_SCALES.map(([, name, colors]) => ({ label: name, run: () => void addRule(colorScale(colors), "Colour scale added.") })), "Colour scales") },
      { label: "Icon sets ▸", run: sub(ICON_SETS.map(([, name, icons]) => ({ label: name, run: () => void addRule(iconSet(icons), "Icon set added.") })), "Icon sets") },
      { separator: true },
      { label: "Manage rules…", run: () => void manage() },
      { label: "Clear all rules from this sheet", run: () => void ctx.run(() => engine.cfClear(ctx.sheet()), "All conditional formatting rules removed from this sheet. Undo brings them back.").then(ctx.refresh) },
    ], "Conditional formatting");
  }

  async function validationDialog(existing: Validation | undefined): Promise<void> {
    const range = ctx.selection();
    const e = existing;
    const kind = e?.kind ?? "any";
    const fields: Field[] = [
      { key: "kind", label: "Allow", type: "select", value: kind, options: VALIDATION_KINDS },
      { key: "operator", label: "Data", type: "select", value: e?.operator ?? "between", options: VALIDATION_OPERATORS },
      { key: "a", label: "Minimum / value / list", type: "text", value: e ? showLimit(e.kind, e.formula1) : "" },
      { key: "b", label: "Maximum", type: "text", value: e ? showLimit(e.kind, e.formula2) : "" },
      { key: "blank", label: "Ignore blank cells", type: "check", value: e?.allowBlank ?? true },
      { key: "arrow", label: "Show an arrow with the list in the cell", type: "check", value: e?.showDropdown ?? true },
      { key: "promptTitle", label: "Message when selected: title", type: "text", value: e?.promptTitle ?? "" },
      { key: "prompt", label: "Message when selected", type: "text", value: e?.prompt ?? "" },
      { key: "alert", label: "When an entry is not allowed", type: "select", value: e?.alert ?? "stop", options: [["stop", "Stop (refuse it)"], ["warning", "Warn (can keep it)"], ["information", "Tell me (can keep it)"]] },
      { key: "errorTitle", label: "Error title", type: "text", value: e?.errorTitle ?? "" },
      { key: "error", label: "Error message", type: "text", value: e?.error ?? "" },
    ];
    const v = await form("Data validation", [`Applies to ${rangeName(range)}. For a list type the items separated by commas, or a range such as =$A$1:$A$5. Dates as 2025-01-31, times as 14:30. Choose “Any value” to take validation off.`], fields, "OK");
    if (!v) return;
    const k = String(v.kind);
    const target = rangeName(range);
    if (k === "any") {
      await ctx.run(() => engine.setValidation(ctx.sheet(), target, null), `Data validation removed from ${target}.`);
      await ctx.refresh();
      return;
    }
    const a = String(v.a);
    const b = String(v.b);
    if (a.trim() === "") {
      await ctx.run(async () => {
        throw new Error(k === "list" ? "Type the items of the list, separated by commas." : k === "custom" ? "Type the formula." : "Type a value.");
      });
      return;
    }
    const two = k !== "list" && k !== "custom" && (v.operator === "between" || v.operator === "notBetween");
    if (two && b.trim() === "") {
      await ctx.run(async () => {
        throw new Error("Type both a minimum and a maximum.");
      });
      return;
    }
    const rule: Validation = {
      range: target,
      kind: k as Validation["kind"],
      operator: v.operator as Validation["operator"],
      formula1: limitText(k, a),
      formula2: two ? limitText(k, b) : "",
      allowBlank: v.blank === true,
      showDropdown: v.arrow === true,
      showInputMessage: String(v.prompt) !== "" || String(v.promptTitle) !== "",
      promptTitle: String(v.promptTitle),
      prompt: String(v.prompt),
      showErrorMessage: true,
      alert: v.alert as Validation["alert"],
      errorTitle: String(v.errorTitle),
      error: String(v.error),
    };
    await ctx.run(() => engine.setValidation(ctx.sheet(), target, rule), `Data validation set on ${target}. It checks what is typed in, not what is pasted.`);
    await ctx.refresh();
  }

  return { menu, highlightDialog, manage, validationDialog };
}
