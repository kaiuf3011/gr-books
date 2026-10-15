// The filter buttons' panel, and turning a filter on and off.
import { BLANK, COND_LABELS, type Cond, type CondOp, type Criteria, describeCond } from "./filter";
import { form } from "./dialog";
import type { Engine } from "./engine";
import type { SheetFilter } from "./printxlsx";
import { type Range, colName } from "./refs";

export interface FilterState {
  /** The heading row (r0) down to the last row of the data (r1), and the columns. */
  range: Range;
  columns: Map<number, Criteria>;
}

export interface FilterContext {
  engine: Engine;
  sheet(): number;
  run(f: () => Promise<unknown>, done?: string): Promise<void>;
  say(message: string, error?: boolean): void;
  /** The cells to filter: the selection, or the block of data around the active cell. */
  dataBlock(): Promise<Range>;
  /** Puts the buttons on the screen. */
  show(state: FilterState | null): void;
  focus(): void;
}

export function createFilterUi(ctx: FilterContext) {
  const { engine } = ctx;
  const states = new Map<number, FilterState>();
  let panel: HTMLElement | null = null;

  const current = () => states.get(ctx.sheet());
  const closePanel = () => {
    panel?.remove();
    panel = null;
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", onKey, true);
  };
  const outside = (e: Event) => {
    if (panel && !panel.contains(e.target as Node)) closePanel();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closePanel();
      ctx.focus();
    }
  };

  /** Shows or hides the buttons for the sheet that is open (call after switching sheets). */
  const refresh = () => {
    const st = current();
    ctx.show(st ? { range: st.range, columns: st.columns } : null);
  };

  async function apply(st: FilterState): Promise<void> {
    let result = { shown: 0, total: 0 };
    await ctx.run(async () => {
      result = await engine.applyFilter(ctx.sheet(), st.range.r0, st.range.r1, [...st.columns.entries()]);
    });
    refresh();
    const foreign = [...st.columns.entries()].filter(([, c]) => c.raw && !c.values && !c.cond).map(([c]) => colName(c));
    if (foreign.length) ctx.say(`${result.shown.toLocaleString()} of ${result.total.toLocaleString()} rows shown. Column ${foreign.join(", ")} has a rule from Excel (such as top 10 or by colour) that is kept in the file but cannot be applied here.`);
    else if (st.columns.size === 0) ctx.say(`Showing all ${result.total.toLocaleString()} rows.`);
    else ctx.say(`${result.shown.toLocaleString()} of ${result.total.toLocaleString()} rows shown.`);
  }

  async function toggle(): Promise<void> {
    const st = current();
    if (st) {
      await clear(true);
      return;
    }
    let block: Range;
    try {
      block = await ctx.dataBlock();
      if (block.r1 <= block.r0) throw new Error("A filter needs a row of headings and at least one row of data below it.");
    } catch (e) {
      ctx.say(e instanceof Error ? e.message : String(e), true);
      return;
    }
    states.set(ctx.sheet(), { range: block, columns: new Map() });
    refresh();
    ctx.say("Filter on. Use the arrows in the heading row to choose what to show.");
  }

  /** Shows all the rows again; with `off` the buttons go too. */
  async function clear(off: boolean): Promise<void> {
    const st = current();
    if (!st) {
      ctx.say("There is no filter on this sheet.", true);
      return;
    }
    st.columns.clear();
    await apply(st);
    if (off) {
      states.delete(ctx.sheet());
      refresh();
      ctx.say("Filter off. All rows are shown.");
    }
  }

  async function reapply(): Promise<void> {
    const st = current();
    if (!st) {
      ctx.say("There is no filter on this sheet.", true);
      return;
    }
    await apply(st);
  }

  async function condition(st: FilterState, col: number, existing: Cond | undefined): Promise<Cond | undefined> {
    const v = await form(`Filter column ${colName(col)}`, ["Show rows where the cell"], [
      { key: "op", label: "Condition", type: "select", value: existing?.op ?? "eq", options: COND_LABELS },
      { key: "a", label: "Value", type: "text", value: existing?.a ?? "" },
      { key: "b", label: "And (for “is between”)", type: "text", value: existing?.b ?? "" },
    ], "OK");
    void st;
    if (!v) return undefined;
    const op = String(v.op) as CondOp;
    const a = String(v.a);
    const b = String(v.b);
    if (op !== "blank" && op !== "nonblank" && a.trim() === "") {
      ctx.say("Type a value for the condition.", true);
      return undefined;
    }
    if (op === "between" && b.trim() === "") {
      ctx.say("Type both values for “is between”.", true);
      return undefined;
    }
    return { op, a, b: op === "between" ? b : undefined };
  }

  async function open(col: number, x: number, y: number): Promise<void> {
    const st = current();
    if (!st) return;
    closePanel();
    let list: { v: string; n: number }[];
    let truncated = false;
    try {
      const r = await engine.filterValues(ctx.sheet(), col, st.range.r0 + 1, st.range.r1);
      list = r.values;
      truncated = r.truncated;
    } catch (e) {
      ctx.say(e instanceof Error ? e.message : String(e), true);
      return;
    }
    const crit = st.columns.get(col) ?? {};
    const chosen = new Set(crit.values ?? list.map((i) => i.v));
    let cond = crit.cond;

    const el = document.createElement("div");
    el.className = "filter-pop";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", `Filter column ${colName(col)}`);
    const button = (label: string, run: () => void, disabled = false) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pop-item";
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener("click", run);
      return b;
    };
    const sortBy = async (ascending: boolean) => {
      closePanel();
      await ctx.run(() => engine.sort(ctx.sheet(), st.range, col, ascending, true), `Sorted by column ${colName(col)}, ${ascending ? "A to Z" : "Z to A"}.`);
      await apply(st);
    };
    el.append(button("Sort A to Z", () => void sortBy(true)), button("Sort Z to A", () => void sortBy(false)));
    el.append(document.createElement("hr"));
    el.append(
      button(cond ? `Condition: ${describeCond(cond)}…` : "Text or number condition…", () => {
        void condition(st, col, cond).then((c) => {
          if (c === undefined) return;
          cond = c;
          closePanel();
          commit();
        });
      }),
    );
    const clearBtn = button("Clear the filter from this column", () => {
      closePanel();
      st.columns.delete(col);
      void apply(st);
    }, !st.columns.has(col));
    el.append(clearBtn, document.createElement("hr"));

    const search = document.createElement("input");
    search.type = "text";
    search.placeholder = "Search";
    search.setAttribute("aria-label", "Search the values");
    search.className = "pop-search";
    el.append(search);
    const all = button("Select all shown", () => {
      for (const i of visible()) chosen.add(i.v);
      draw();
    });
    const none = button("Clear all shown", () => {
      for (const i of visible()) chosen.delete(i.v);
      draw();
    });
    const both = document.createElement("div");
    both.className = "pop-row";
    both.append(all, none);
    el.append(both);
    const box = document.createElement("div");
    box.className = "pop-list";
    el.append(box);
    if (truncated) {
      const note = document.createElement("p");
      note.className = "muted";
      note.textContent = "Only the first values are listed. Use a condition for the rest.";
      el.append(note);
    }
    const visible = () => list.filter((i) => i.v.toLowerCase().includes(search.value.trim().toLowerCase()));
    const draw = () => {
      box.replaceChildren();
      for (const i of visible()) {
        const label = document.createElement("label");
        label.className = "pop-check";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = chosen.has(i.v);
        cb.addEventListener("change", () => (cb.checked ? chosen.add(i.v) : chosen.delete(i.v)));
        const t = document.createElement("span");
        t.textContent = `${i.v === BLANK ? "(Blanks)" : i.v}`;
        const n = document.createElement("span");
        n.className = "muted";
        n.textContent = String(i.n);
        label.append(cb, t, n);
        box.append(label);
      }
      if (!box.children.length) {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = "Nothing matches.";
        box.append(p);
      }
    };
    search.addEventListener("input", draw);
    const commit = () => {
      const next: Criteria = {};
      if (chosen.size < list.length || truncated) {
        if (truncated && chosen.size === list.length) {
          /* every listed value is ticked: the values that are not listed must stay allowed, so no list is kept */
        } else next.values = [...chosen];
      }
      if (cond) next.cond = cond;
      if (next.values === undefined && next.cond === undefined) st.columns.delete(col);
      else st.columns.set(col, next);
      void apply(st);
    };
    const row = document.createElement("div");
    row.className = "ask-buttons";
    const cancel = button("Cancel", closePanel);
    const ok = button("OK", () => {
      closePanel();
      commit();
    });
    ok.classList.add("primary");
    row.append(cancel, ok);
    el.append(row);
    draw();
    document.body.append(el);
    el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - el.offsetWidth - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - el.offsetHeight - 4))}px`;
    panel = el;
    window.setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
    document.addEventListener("keydown", onKey, true);
    search.focus();
  }

  /** The filters of all sheets, for writing into a file. */
  const snapshot = (): SheetFilter[] => [...states.entries()].map(([sheet, st]) => ({ sheet, range: st.range, columns: [...st.columns.entries()] }));
  /** Takes over the filters that an opened file had (its rows are already hidden or shown as it saved them). */
  const load = (list: SheetFilter[]) => {
    for (const f of list) states.set(f.sheet, { range: f.range, columns: new Map(f.columns) });
    refresh();
  };
  return { toggle, clear, reapply, open, refresh, active: () => current() !== undefined, reset: () => states.clear(), snapshot, load };
}
