// The built-in assistant. It is not a language model: it reads a short request with fixed rules (words like "sum", "sort",
// "chart" and the names of your columns), and works out its answers from the cells. Nothing is downloaded or sent anywhere.
import type { ChartKind } from "./chartdraw";
import type { FunctionDoc } from "./functions";
import { signature } from "./functions";

export type StatFn = "sum" | "average" | "min" | "max" | "count";

export type Intent =
  | { kind: "stat"; fn: StatFn; col: number }
  | { kind: "sort"; col: number; desc: boolean }
  | { kind: "chart"; chart: ChartKind }
  | { kind: "profile" }
  | { kind: "problems" }
  | { kind: "explain" }
  | { kind: "goto"; col: number };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const stem = (w: string) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
const words = (s: string) => norm(s).split(" ").filter(Boolean).map(stem);

/** The column a request talks about: a heading named in it (the longest one wins), or “column C”. -1 when none. */
export function findColumn(text: string, headers: string[], firstCol = 0): number {
  const q = ` ${words(text).join(" ")} `;
  let best = -1;
  let bestLen = 0;
  headers.forEach((h, i) => {
    const w = words(h).join(" ");
    if (w && q.includes(` ${w} `) && w.length > bestLen) {
      best = i;
      bestLen = w.length;
    }
  });
  if (best >= 0) return best;
  const m = /\bcolumn ([a-z]{1,2})\b/i.exec(text);
  if (m) {
    const n = [...m[1].toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 - firstCol;
    if (n >= 0 && n < headers.length) return n;
  }
  return -1;
}

const STAT_WORDS: [StatFn, RegExp][] = [
  ["average", /\b(average|avg|mean)\b/],
  ["sum", /\b(sum|total|add up)\b/],
  ["min", /\b(min|minimum|smallest|lowest|least)\b/],
  ["max", /\b(max|maximum|largest|biggest|highest|most)\b/],
  ["count", /\b(count|how many|number of)\b/],
];

const CHART_WORDS: [ChartKind, RegExp][] = [
  ["doughnut", /\bdoughnut|donut\b/],
  ["pie", /\bpie\b/],
  ["line", /\bline|trend\b/],
  ["area", /\barea\b/],
  ["scatter", /\bscatter\b/],
  ["bar", /\bbar chart|horizontal\b/],
  ["column", /\bcolumn chart|bar|column\b/],
];

/** What a request asks for, or null when the rules do not know it. `headers` are the headings of the data. */
export function parse(text: string, headers: string[], firstCol = 0): Intent | null {
  const q = norm(text);
  if (!q) return null;
  // a word like "total" or "count" that starts a request is the kind of answer wanted, not the column called Total
  let col = -1;
  for (const [, re] of STAT_WORDS) {
    const m = re.exec(q);
    if (m && col < 0) {
      const rest = findColumn((q.slice(0, m.index) + " " + q.slice(m.index + m[0].length)).trim(), headers, firstCol);
      if (rest >= 0) col = rest;
    }
  }
  if (col < 0) col = findColumn(text, headers, firstCol);
  if (/\b(explain|what does|what is this formula|describe this formula)\b/.test(q) && /\b(formula|cell|this)\b/.test(q)) return { kind: "explain" };
  if (/\b(problem|problems|issue|issues|clean|check|duplicate|duplicates|blank|blanks|empty|missing|errors?)\b/.test(q)) return { kind: "problems" };
  if (/\b(summar\w+|describe|overview|insights?|profile|analy[sz]e|about my data|understand)\b/.test(q)) return { kind: "profile" };
  if (/\b(chart|graph|plot|visuali[sz]e)\b/.test(q)) {
    const c = CHART_WORDS.find(([, re]) => re.test(q));
    return { kind: "chart", chart: c ? c[0] : "column" };
  }
  if (/\b(sort|order|rank)\b/.test(q) && col >= 0) {
    const desc = /\b(desc|descending|biggest|largest|highest|high to low|z to a|reverse|top)\b/.test(q);
    return { kind: "sort", col, desc };
  }
  for (const [fn, re] of STAT_WORDS) if (re.test(q) && col >= 0) return { kind: "stat", fn, col };
  if (/\b(go to|goto|show|select|jump to)\b/.test(q) && col >= 0) return { kind: "goto", col };
  return null;
}

export interface ColumnProfile {
  name: string;
  filled: number;
  blanks: number;
  numbers: number;
  texts: number;
  errors: number;
  distinct: number;
  /** The most common value and how often it occurs (only when it occurs more than once). */
  top: [string, number] | null;
  /** Text cells that look like numbers (a sign of numbers pasted as text). */
  numericText: number;
  /** Values with spaces at the start or end. */
  untrimmed: number;
}

/** Kinds: 0 empty, 1 number, 2 text, 3 logical, 4 error (as in the grid). */
export function profileColumn(name: string, texts: string[], kinds: number[]): ColumnProfile {
  const counts = new Map<string, number>();
  let filled = 0;
  let numbers = 0;
  let textCount = 0;
  let errors = 0;
  let numericText = 0;
  let untrimmed = 0;
  texts.forEach((t, i) => {
    const k = kinds[i];
    if (k === 0 || t === "") return;
    filled++;
    if (k === 1) numbers++;
    else if (k === 2) {
      textCount++;
      if (/^\s*[-+]?[$€£]?\s*\d[\d,]*(\.\d+)?%?\s*$/.test(t)) numericText++;
      if (t !== t.trim()) untrimmed++;
    } else if (k === 4) errors++;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  });
  let top: [string, number] | null = null;
  for (const [v, n] of counts) if (n > 1 && (!top || n > top[1])) top = [v, n];
  return { name, filled, blanks: texts.length - filled, numbers, texts: textCount, errors, distinct: counts.size, top, numericText, untrimmed };
}

/** How many rows repeat an earlier row exactly. */
export function duplicateRows(rows: string[][]): number {
  const seen = new Set<string>();
  let n = 0;
  for (const r of rows) {
    if (r.every((c) => c === "")) continue;
    const k = r.join("\u0001");
    if (seen.has(k)) n++;
    else seen.add(k);
  }
  return n;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function describeColumn(p: ColumnProfile, rows: number, stats?: { min: number; max: number; sum: number; nums: number }): string {
  const kind = p.numbers >= p.texts && p.numbers > 0 ? "numbers" : p.texts > 0 ? "text" : "empty";
  const bits: string[] = [kind === "empty" ? "nothing in it" : `${plural(p.distinct, "different value")}`];
  if (stats && stats.nums > 0) bits.push(`from ${fmt(stats.min)} to ${fmt(stats.max)}, average ${fmt(stats.sum / stats.nums)}`);
  if (p.top && kind === "text") bits.push(`most common “${p.top[0]}” (${p.top[1]}×)`);
  if (p.blanks > 0) bits.push(`${plural(p.blanks, "blank")} of ${rows}`);
  return `${p.name || "(no heading)"} — ${kind}: ${bits.join("; ")}`;
}

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : (Math.round(n * 1000) / 1000).toLocaleString());

/** Things that are likely mistakes in the data, in plain words. */
export function problemsIn(profiles: ColumnProfile[], rows: string[][]): string[] {
  const out: string[] = [];
  const dup = duplicateRows(rows);
  if (dup) out.push(`${plural(dup, "row")} repeat an earlier row exactly.`);
  for (const p of profiles) {
    const name = p.name || "(no heading)";
    if (p.blanks > 0 && p.filled > 0) out.push(`${name}: ${plural(p.blanks, "blank cell")}.`);
    if (p.errors > 0) out.push(`${name}: ${plural(p.errors, "cell")} show an error.`);
    if (p.numericText > 0) out.push(`${name}: ${plural(p.numericText, "number")} stored as text, so formulas will skip them.`);
    if (p.numbers > 0 && p.texts > 0 && p.numericText === 0) out.push(`${name}: a mix of ${plural(p.numbers, "number")} and ${plural(p.texts, "text cell")}.`);
    if (p.untrimmed > 0) out.push(`${name}: ${plural(p.untrimmed, "value")} with spaces at the start or end.`);
  }
  return out;
}

/** What a formula does, in plain words: the functions in it (with what they do) and the cells it reads. */
export function explainFormula(formula: string, docs: FunctionDoc[]): string[] {
  if (!formula.startsWith("=")) return ["This cell holds a value, not a formula."];
  const out: string[] = [];
  const names = [...new Set([...formula.matchAll(/([A-Za-z][A-Za-z0-9.]*)\(/g)].map((m) => m[1].toUpperCase()))];
  for (const n of names) {
    const d = docs.find((x) => x.name === n);
    out.push(d ? `${signature(d)}: ${d.about}` : `${n}(…): a function this list does not describe.`);
  }
  const noStrings = formula.replace(/"[^"]*"/g, "");
  const refs = [...new Set([...noStrings.matchAll(/(?:'[^']+'|[A-Za-z0-9_]+)?!?\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?/g)].map((m) => m[0]).filter((r) => /\d/.test(r)))];
  if (refs.length) out.push(`It reads: ${refs.join(", ")}.`);
  if (/\$[A-Z]|[A-Z]\$\d/.test(noStrings)) out.push("A $ in a reference keeps it fixed when the formula is copied.");
  if (!names.length && !refs.length) out.push("It is a calculation on fixed numbers.");
  return out;
}
