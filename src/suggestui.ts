// The pop-up that suggests function names while a formula is typed, and the line that shows the function's arguments.
import type { FunctionDoc } from "./functions";
import { argSpan, callAt, nameAt, suggestions } from "./suggest";

export function attachSuggest(input: HTMLInputElement, docs: () => FunctionDoc[]): void {
  let list: FunctionDoc[] = [];
  let at = 0;
  let from = 0;
  let pop: HTMLElement | null = null;
  let hint: HTMLElement | null = null;

  const place = (el: HTMLElement, gap: number) => {
    const r = input.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - el.offsetWidth - 4))}px`;
    el.style.top = `${r.bottom + gap}px`;
  };
  const closePop = () => {
    pop?.remove();
    pop = null;
    list = [];
  };
  const closeHint = () => {
    hint?.remove();
    hint = null;
  };

  const accept = (doc: FunctionDoc) => {
    const text = input.value;
    const cursor = input.selectionStart ?? text.length;
    const insert = `${doc.name}(`;
    input.value = text.slice(0, from) + insert + text.slice(cursor);
    const pos = from + insert.length;
    input.setSelectionRange(pos, pos);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    update();
  };

  const drawPop = () => {
    if (!list.length) return closePop();
    if (!pop) {
      pop = document.createElement("div");
      pop.className = "sg-pop";
      pop.setAttribute("role", "listbox");
      pop.addEventListener("pointerdown", (e) => e.preventDefault());
      document.body.append(pop);
    }
    pop.replaceChildren();
    list.forEach((d, i) => {
      const row = document.createElement("div");
      row.className = `sg-item${i === at ? " on" : ""}`;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(i === at));
      const name = document.createElement("b");
      name.textContent = d.name;
      const about = document.createElement("span");
      about.textContent = d.about;
      row.append(name, about);
      row.addEventListener("click", () => accept(d));
      pop!.append(row);
    });
    place(pop, 2);
  };

  const drawHint = (text: string, cursor: number) => {
    const call = callAt(text, cursor);
    const doc = call ? docs().find((d) => d.name === call.name) : undefined;
    if (!call || !doc) return closeHint();
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "sg-hint";
      hint.setAttribute("role", "status");
      document.body.append(hint);
    }
    const span = argSpan(doc.args, call.arg);
    hint.replaceChildren();
    const add = (t: string, bold = false) => {
      if (!t) return;
      const n = bold ? document.createElement("b") : document.createElement("span");
      n.textContent = t;
      hint!.append(n);
    };
    add(`${doc.name}(`);
    if (span) {
      add(doc.args.slice(0, span[0]));
      add(doc.args.slice(span[0], span[1]), true);
      add(doc.args.slice(span[1]));
    } else add(doc.args);
    add(")");
    const small = document.createElement("small");
    small.textContent = doc.about;
    hint.append(small);
    // under the list when there is one
    place(hint, pop ? (pop.offsetHeight || 0) + 6 : 2);
  };

  const update = () => {
    const text = input.value;
    const cursor = input.selectionStart ?? text.length;
    const n = nameAt(text, cursor);
    const found = n ? suggestions(n.typed, docs()) : [];
    // a name that is already complete and has no longer names after it needs no list
    const exact = n && found.length === 1 && found[0].name.toLowerCase() === n.typed.toLowerCase();
    list = exact ? [] : found;
    from = n?.start ?? 0;
    if (at >= list.length) at = 0;
    drawPop();
    drawHint(text, cursor);
  };

  input.addEventListener("input", () => {
    at = 0;
    update();
  });
  input.addEventListener("keyup", (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) update();
  });
  input.addEventListener("click", update);
  input.addEventListener("blur", () => {
    closePop();
    closeHint();
  });
  input.addEventListener(
    "keydown",
    (e) => {
      if (!pop || !list.length) return;
      const stop = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (e.key === "ArrowDown") {
        stop();
        at = (at + 1) % list.length;
        drawPop();
      } else if (e.key === "ArrowUp") {
        stop();
        at = (at - 1 + list.length) % list.length;
        drawPop();
      } else if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey)) {
        stop();
        accept(list[at]);
      } else if (e.key === "Escape") {
        stop();
        closePop();
      }
    },
    true,
  );
}
