// What the engine keeps for conditional formatting and data validation, and helpers that build and describe them.
import { type Range, colName } from "./refs";

export type Color = string;
export type Cfvo = "Min" | "Max" | { Number: number } | { Percent: number } | { Percentile: number } | { Formula: string };

export interface Dxf {
  font?: { b?: boolean; i?: boolean; color?: Color } | null;
  fill?: { color: Color } | null;
}

export type ValueOperator = "Equal" | "GreaterThan" | "GreaterThanOrEqual" | "LessThan" | "LessThanOrEqual" | "NotEqual" | "Between" | "NotBetween";
export type TextOperator = "Contains" | "DoesNotContain" | "BeginsWith" | "EndsWith" | "Equals";

export interface IconThreshold {
  icon: string;
  cfvo: Cfvo;
  color: Color;
  is_strict: boolean;
}

/** A rule as the engine takes it (`format` instead of a stored format number). */
export type CfRuleInput =
  | { type: "ColorScale"; thresholds: { cfvo: Cfvo; color: Color }[] }
  | { type: "CellIs"; operator: ValueOperator; formula: string; formula2: string | null; format: Dxf; stop_if_true: boolean }
  | { type: "Text"; operator: TextOperator; value: string; format: Dxf; stop_if_true: boolean }
  | { type: "Formula"; formula: string; format: Dxf; stop_if_true: boolean }
  | { type: "DuplicateValues" | "UniqueValues" | "Blanks" | "NotBlanks" | "Errors" | "NoErrors" | "AboveAverage" | "BelowAverage"; format: Dxf; stop_if_true: boolean }
  | { type: "Top10" | "Bottom10"; rank: number; percent: boolean; format: Dxf; stop_if_true: boolean }
  | { type: "DataBar"; min: Cfvo | null; max: Cfvo | null; positive_color: Color; negative_color: Color; is_gradient: boolean; show_value: boolean }
  | { type: "IconSet"; thresholds: IconThreshold[]; show_value: boolean };

/** A rule as the engine lists it. */
export interface CfView {
  index: number;
  range: string;
  priority: number;
  cf_rule: { type: string; operator?: string; formula?: string; formula2?: string | null; value?: string; rank?: number; percent?: boolean; thresholds?: unknown[]; [k: string]: unknown };
}

export type ValidationKind = "whole" | "decimal" | "list" | "date" | "time" | "textLength" | "custom";
export type ValidationOperator = "between" | "notBetween" | "equal" | "notEqual" | "lessThan" | "lessThanOrEqual" | "greaterThan" | "greaterThanOrEqual";

export interface Validation {
  range: string;
  kind: ValidationKind;
  operator: ValidationOperator;
  formula1: string;
  formula2: string;
  allowBlank: boolean;
  showDropdown: boolean;
  showInputMessage: boolean;
  promptTitle: string;
  prompt: string;
  showErrorMessage: boolean;
  alert: "stop" | "warning" | "information";
  errorTitle: string;
  error: string;
}

export interface ValidationResult {
  valid: boolean;
  alert: string;
  title: string;
  message: string;
}

// ----- formats offered for highlighting -----

export const HIGHLIGHTS: [string, string, Dxf][] = [
  ["red-light", "Light red fill with dark red text", { font: { color: "#9c0006" }, fill: { color: "#ffc7ce" } }],
  ["yellow", "Yellow fill with dark yellow text", { font: { color: "#9c5700" }, fill: { color: "#ffeb9c" } }],
  ["green", "Green fill with dark green text", { font: { color: "#006100" }, fill: { color: "#c6efce" } }],
  ["red-fill", "Light red fill", { fill: { color: "#ffc7ce" } }],
  ["red-text", "Dark red text", { font: { color: "#9c0006" } }],
  ["bold", "Bold text", { font: { b: true } }],
];

export const highlightFormat = (key: string): Dxf => HIGHLIGHTS.find((h) => h[0] === key)?.[2] ?? HIGHLIGHTS[0][2];

/** A number or a formula typed by the user, as the engine wants it (no leading =). */
export const bare = (text: string): string => text.trim().replace(/^=/, "");

export const COLOR_SCALES: [string, string, string[]][] = [
  ["gyr", "Green – yellow – red", ["#63be7b", "#ffeb84", "#f8696b"]],
  ["ryg", "Red – yellow – green", ["#f8696b", "#ffeb84", "#63be7b"]],
  ["wr", "White – red", ["#ffffff", "#f8696b"]],
  ["wg", "White – green", ["#ffffff", "#63be7b"]],
  ["bwr", "Blue – white – red", ["#5a8ac6", "#fcfcff", "#f8696b"]],
];

export function colorScale(colors: string[]): CfRuleInput {
  const cfvo: Cfvo[] = colors.length === 2 ? ["Min", "Max"] : ["Min", { Percentile: 50 }, "Max"];
  return { type: "ColorScale", thresholds: colors.map((color, i) => ({ cfvo: cfvo[i], color })) };
}

export const DATA_BARS: [string, string][] = [
  ["Blue", "#638ec6"],
  ["Green", "#63c384"],
  ["Red", "#ff555a"],
  ["Orange", "#ffb628"],
];

export const dataBar = (color: string): CfRuleInput => ({ type: "DataBar", min: null, max: null, positive_color: color, negative_color: "#ff0000", is_gradient: true, show_value: true });

/** Icon sets: from the lowest value up (the engine's order). */
export const ICON_SETS: [string, string, { icon: string; color: string }[]][] = [
  ["arrows3", "3 arrows", [{ icon: "ArrowDown", color: "#f8696b" }, { icon: "ArrowRight", color: "#ffeb84" }, { icon: "ArrowUp", color: "#63be7b" }]],
  ["lights3", "3 traffic lights", [{ icon: "Circle", color: "#f8696b" }, { icon: "Circle", color: "#ffeb84" }, { icon: "Circle", color: "#63be7b" }]],
  ["marks3", "3 symbols", [{ icon: "Cross", color: "#f8696b" }, { icon: "Exclamation", color: "#e6b800" }, { icon: "Check", color: "#63be7b" }]],
  ["arrows5", "5 arrows", [{ icon: "ArrowDown", color: "#f8696b" }, { icon: "ArrowAngleDown", color: "#f4a460" }, { icon: "ArrowRight", color: "#ffeb84" }, { icon: "ArrowAngleUp", color: "#a9d08e" }, { icon: "ArrowUp", color: "#63be7b" }]],
  ["stars3", "3 stars", [{ icon: "Star", color: "#bbbbbb" }, { icon: "Star", color: "#e6b800" }, { icon: "Star", color: "#f4a000" }]],
];

export function iconSet(icons: { icon: string; color: string }[]): CfRuleInput {
  const n = icons.length;
  return { type: "IconSet", show_value: true, thresholds: icons.map((x, i) => ({ icon: x.icon, color: x.color, cfvo: { Percent: (100 * i) / n }, is_strict: true })) };
}

const OPERATORS: Record<string, string> = {
  Equal: "equal to",
  NotEqual: "not equal to",
  GreaterThan: "greater than",
  GreaterThanOrEqual: "greater than or equal to",
  LessThan: "less than",
  LessThanOrEqual: "less than or equal to",
  Between: "between",
  NotBetween: "not between",
  Contains: "contains",
  DoesNotContain: "does not contain",
  BeginsWith: "begins with",
  EndsWith: "ends with",
  Equals: "equals",
};

/** A sentence for a rule, for the list of rules. */
export function describeRule(v: CfView): string {
  const r = v.cf_rule;
  switch (r.type) {
    case "CellIs":
      return `Cell value ${OPERATORS[r.operator ?? ""] ?? r.operator} ${r.formula}${r.formula2 ? ` and ${r.formula2}` : ""}`;
    case "Text":
      return `Text ${OPERATORS[r.operator ?? ""] ?? r.operator} “${r.value}”`;
    case "Formula":
      return `Formula: ${r.formula}`;
    case "DuplicateValues":
      return "Duplicate values";
    case "UniqueValues":
      return "Unique values";
    case "Blanks":
      return "Blank cells";
    case "NotBlanks":
      return "Cells that are not blank";
    case "Errors":
      return "Cells with errors";
    case "NoErrors":
      return "Cells without errors";
    case "AboveAverage":
      return "Above average";
    case "BelowAverage":
      return "Below average";
    case "Top10":
      return `Top ${r.rank}${r.percent ? "%" : ""}`;
    case "Bottom10":
      return `Bottom ${r.rank}${r.percent ? "%" : ""}`;
    case "ColorScale":
      return `${r.thresholds?.length ?? 0}-colour scale`;
    case "DataBar":
      return "Data bars";
    case "IconSet":
      return `Icon set (${r.thresholds?.length ?? 0} icons)`;
    case "IconRating":
      return "Icon rating";
    case "TimePeriod":
      return `Dates: ${String(r.time_period ?? "")}`;
    default:
      return r.type;
  }
}

export const rangeText = (r: Range): string => `${colName(r.c0)}${r.r0 + 1}:${colName(r.c1)}${r.r1 + 1}`;

export const VALIDATION_KINDS: [string, string][] = [
  ["any", "Any value"],
  ["whole", "Whole number"],
  ["decimal", "Decimal number"],
  ["list", "List"],
  ["date", "Date"],
  ["time", "Time"],
  ["textLength", "Text length"],
  ["custom", "Custom formula"],
];

export const VALIDATION_OPERATORS: [string, string][] = [
  ["between", "between"],
  ["notBetween", "not between"],
  ["equal", "equal to"],
  ["notEqual", "not equal to"],
  ["greaterThan", "greater than"],
  ["greaterThanOrEqual", "greater than or equal to"],
  ["lessThan", "less than"],
  ["lessThanOrEqual", "less than or equal to"],
];

/** The rectangles of a range text such as "A1:B5 D1" (0-based). */
export function rects(text: string): Range[] {
  const out: Range[] = [];
  for (const part of text.split(/\s+/)) {
    const m = /^\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(part);
    if (!m) continue;
    const col = (s: string) => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const [c0, r0, c1, r1] = [col(m[1]), Number(m[2]) - 1, col(m[3] ?? m[1]), Number(m[4] ?? m[2]) - 1];
    out.push({ r0: Math.min(r0, r1), c0: Math.min(c0, c1), r1: Math.max(r0, r1), c1: Math.max(c0, c1) });
  }
  return out;
}
