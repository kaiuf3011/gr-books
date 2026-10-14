// Suggestions while typing a formula: which name is being typed, and which function (and which of its arguments) the cursor is in.
import type { FunctionDoc } from "./functions";

/** Whether a position of a formula is inside a text in quotes. */
function inString(text: string, pos: number): boolean {
  let open = false;
  for (let i = 0; i < pos; i++) if (text[i] === '"') open = !open;
  return open;
}

/** The start of the function name being typed at the cursor, and what has been typed of it; null when none is. */
export function nameAt(text: string, cursor: number): { start: number; typed: string } | null {
  if (!text.startsWith("=") || inString(text, cursor)) return null;
  const before = text.slice(0, cursor);
  const m = /([A-Za-z_][A-Za-z0-9_.]*)$/.exec(before);
  if (!m) return null;
  const start = cursor - m[1].length;
  const prev = start > 0 ? text[start - 1] : "";
  // a name starts after =, an operator, a bracket, a comma, a semicolon or a space (not after a letter, a digit, ! or $)
  if (prev && !/[=+\-*/^&<>(,;:\s%]/.test(prev)) return null;
  return { start, typed: m[1] };
}

/** The functions whose names start with what was typed (shorter names first), at most `limit`. */
export function suggestions(typed: string, docs: FunctionDoc[], limit = 8): FunctionDoc[] {
  const t = typed.toLowerCase();
  if (!t) return [];
  const starts = docs.filter((d) => d.name.toLowerCase().startsWith(t));
  starts.sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name));
  return starts.slice(0, limit);
}

/** The function call that the cursor is inside, and which argument (0 for the first) it is in; null when it is in none. */
export function callAt(text: string, cursor: number): { name: string; arg: number } | null {
  if (!text.startsWith("=")) return null;
  const stack: { name: string; arg: number }[] = [];
  let quoted = false;
  for (let i = 1; i < cursor && i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    if (quoted) continue;
    if (ch === "(") {
      const m = /([A-Za-z_][A-Za-z0-9_.]*)$/.exec(text.slice(0, i));
      stack.push({ name: m ? m[1].toUpperCase() : "", arg: 0 });
    } else if (ch === ")") stack.pop();
    else if ((ch === "," || ch === ";") && stack.length) stack[stack.length - 1].arg++;
  }
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i].name) return stack[i];
  return null;
}

/** Which argument of a signature's text ("a, [b], …") is the `arg`-th one: its start and end in the text. */
export function argSpan(args: string, arg: number): [number, number] | null {
  if (!args) return null;
  const parts = args.split(",");
  let at = 0;
  for (let i = 0; i < parts.length; i++) {
    const start = at + (parts[i].length - parts[i].trimStart().length);
    const end = at + parts[i].length;
    if (i === arg || (i === parts.length - 1 && arg > i && /…/.test(parts[i]) || (i === parts.length - 1 && /…/.test(args) && arg >= i))) return [start, end];
    at = end + 1;
  }
  return null;
}
