// Named ranges: a name for a cell or range ("Sales" for Sheet1!$B$2:$B$40) that formulas and the name box can use.
import { form, info } from "./dialog";
import type { Engine, SheetInfo } from "./engine";
import { type Range, colName } from "./refs";

export interface NamesContext {
  engine: Engine;
  sheets(): SheetInfo[];
  active(): number;
  selection(): Range;
  changed(): Promise<void>;
  say(message: string, error?: boolean): void;
}

const quote = (s: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`);

/** The selection as an absolute reference on its sheet: Sheet1!$B$2:$B$40. */
export function absolute(sheet: string, r: Range): string {
  const one = r.r0 === r.r1 && r.c0 === r.c1;
  const a = `$${colName(r.c0)}$${r.r0 + 1}`;
  return `${quote(sheet)}!${one ? a : `${a}:$${colName(r.c1)}$${r.r1 + 1}`}`;
}

export async function addName(ctx: NamesContext): Promise<boolean> {
  const sheets = ctx.sheets();
  const name = sheets[ctx.active()]?.name ?? "";
  const v = await form(
    "New name",
    ["Give the selected cells a name, so that a formula can say =SUM(Sales) instead of =SUM(B2:B40). A name starts with a letter or _, has no spaces, and is not a cell address."],
    [
      { key: "name", label: "Name", type: "text", value: "" },
      { key: "refers", label: "Refers to", type: "text", value: absolute(name, ctx.selection()) },
      { key: "scope", label: "Works in", type: "select", value: "book", options: [["book", "The whole workbook"], ["sheet", `Only “${name}”`]] },
    ],
    "Add",
  );
  if (!v) return false;
  try {
    await ctx.engine.addName(String(v.name).trim(), v.scope === "sheet" ? ctx.active() : null, String(v.refers).trim().replace(/^=/, ""));
    await ctx.changed();
    ctx.say(`Named ${String(v.name).trim()}.`);
    return true;
  } catch (e) {
    ctx.say(e instanceof Error ? e.message : String(e), true);
    return false;
  }
}

export async function showNames(ctx: NamesContext): Promise<void> {
  const names = await ctx.engine.names();
  const box = document.createElement("div");
  box.className = "names";
  const sheets = ctx.sheets();
  if (!names.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "There are no names yet.";
    box.append(p);
  }
  for (const n of names) {
    const row = document.createElement("div");
    row.className = "names-row";
    const a = document.createElement("b");
    a.textContent = n.name;
    const f = document.createElement("span");
    f.textContent = `${n.formula}${n.scope !== null ? `  (only on ${sheets[n.scope]?.name ?? "one sheet"})` : ""}`;
    const del = document.createElement("button");
    del.textContent = "Delete";
    del.addEventListener("click", () => {
      void (async () => {
        try {
          await ctx.engine.deleteName(n.name, n.scope);
          await ctx.changed();
          row.remove();
          ctx.say(`Deleted the name ${n.name}. Formulas that used it now show an error.`);
        } catch (e) {
          ctx.say(e instanceof Error ? e.message : String(e), true);
        }
      })();
    });
    row.append(a, f, del);
    box.append(row);
  }
  const add = document.createElement("button");
  add.textContent = "New name…";
  add.className = "primary";
  add.addEventListener("click", () => {
    box.closest("dialog")?.close();
    void addName(ctx).then(() => showNames(ctx));
  });
  box.append(add);
  info("Names", box);
}

/** What a typed name stands for, as a sheet and a range, when it names a single block of cells. */
export async function resolveName(engine: Engine, sheets: SheetInfo[], active: number, text: string): Promise<{ sheet: number; r: Range } | null> {
  const want = text.trim().toLowerCase();
  const list = await engine.names();
  const hit = list.find((n) => n.name.toLowerCase() === want && n.scope === active) ?? list.find((n) => n.name.toLowerCase() === want && n.scope === null);
  if (!hit) return null;
  const m = /^(?:'((?:[^']|'')+)'|([^!']+))!\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/.exec(hit.formula.replace(/^=/, ""));
  if (!m) return null;
  const sheetName = (m[1] ?? m[2]).replace(/''/g, "'");
  const sheet = sheets.findIndex((s) => s.name === sheetName);
  if (sheet < 0) return null;
  const col = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const r0 = Number(m[4]) - 1;
  const c0 = col(m[3]);
  return { sheet, r: { r0, c0, r1: m[6] ? Number(m[6]) - 1 : r0, c1: m[5] ? col(m[5]) : c0 } };
}
