// Filters: the conditions a column can have, and the check of one cell against them (no screen or engine here).
export type CondOp = "contains" | "notContains" | "begins" | "ends" | "eq" | "ne" | "gt" | "ge" | "lt" | "le" | "between" | "blank" | "nonblank";

export interface Cond {
  op: CondOp;
  a: string;
  b?: string;
}

/** What a column of a filter allows: only some values (by their text), and/or a condition. */
export interface Criteria {
  values?: string[];
  cond?: Cond;
  /** A rule of another kind from an Excel file (top 10, by colour, by date…): kept and written back as it was, but not applied here. */
  raw?: string;
}

export const COND_LABELS: [CondOp, string][] = [
  ["eq", "equals"],
  ["ne", "does not equal"],
  ["gt", "is greater than"],
  ["ge", "is greater than or equal to"],
  ["lt", "is less than"],
  ["le", "is less than or equal to"],
  ["between", "is between"],
  ["contains", "contains"],
  ["notContains", "does not contain"],
  ["begins", "begins with"],
  ["ends", "ends with"],
  ["blank", "is empty"],
  ["nonblank", "is not empty"],
];

export const BLANK = "(Blanks)";

const toNumber = (s: string): number | null => {
  const t = s.trim().replace(/,/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isNaN(n) ? null : n;
};

export function describeCond(c: Cond): string {
  const label = COND_LABELS.find((x) => x[0] === c.op)?.[1] ?? c.op;
  return c.op === "blank" || c.op === "nonblank" ? label : c.op === "between" ? `${label} ${c.a} and ${c.b ?? ""}` : `${label} ${c.a}`;
}

/** Turns criteria into a test of a cell: its shown text, and its number (null when it is not one). */
export function compile(c: Criteria): (text: string, num: number | null) => boolean {
  const allowed = c.values ? new Set(c.values) : null;
  const cond = c.cond;
  const a = cond ? cond.a.trim().toLowerCase() : "";
  const an = cond ? toNumber(cond.a) : null;
  const bn = cond?.b !== undefined ? toNumber(cond.b) : null;
  return (text, num) => {
    if (allowed && !allowed.has(text === "" ? BLANK : text)) return false;
    if (!cond) return true;
    const t = text.toLowerCase();
    switch (cond.op) {
      case "blank":
        return text === "";
      case "nonblank":
        return text !== "";
      case "contains":
        return t.includes(a);
      case "notContains":
        return !t.includes(a);
      case "begins":
        return t.startsWith(a);
      case "ends":
        return t.endsWith(a);
      case "eq":
        return an !== null && num !== null ? num === an : t === a;
      case "ne":
        return an !== null && num !== null ? num !== an : t !== a;
      case "gt":
        return num !== null && an !== null && num > an;
      case "ge":
        return num !== null && an !== null && num >= an;
      case "lt":
        return num !== null && an !== null && num < an;
      case "le":
        return num !== null && an !== null && num <= an;
      case "between":
        return num !== null && an !== null && bn !== null && num >= Math.min(an, bn) && num <= Math.max(an, bn);
    }
  };
}

/** Orders the values of a column for the list: numbers by size, then text. */
export function sortValues(values: string[]): string[] {
  const nums = values.filter((v) => v !== BLANK && toNumber(v) !== null);
  const rest = values.filter((v) => v === BLANK || toNumber(v) === null);
  nums.sort((x, y) => (toNumber(x) ?? 0) - (toNumber(y) ?? 0));
  const blank = rest.filter((v) => v === BLANK);
  const text = rest.filter((v) => v !== BLANK).sort((x, y) => x.localeCompare(y, undefined, { sensitivity: "base" }));
  return [...nums, ...text, ...blank];
}
