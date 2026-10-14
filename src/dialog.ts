// Small modal questions built on the browser's <dialog> element, and a pop-up menu.

export interface Choice {
  label: string;
  value: string;
  primary?: boolean;
}

function make(title: string, lines: string[]): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "ask";
  const h = document.createElement("h2");
  h.textContent = title;
  d.append(h);
  for (const l of lines) {
    const p = document.createElement("p");
    p.textContent = l;
    d.append(p);
  }
  return d;
}

/** Asks a question and resolves with the value of the button pressed (Escape picks the last button). */
export function ask(title: string, lines: string[], choices: Choice[]): Promise<string> {
  return new Promise((resolve) => {
    const d = make(title, lines);
    const row = document.createElement("div");
    row.className = "ask-buttons";
    for (const c of choices) {
      const b = document.createElement("button");
      b.textContent = c.label;
      if (c.primary) b.className = "primary";
      b.addEventListener("click", () => d.close(c.value));
      row.append(b);
    }
    d.append(row);
    d.addEventListener("close", () => {
      d.remove();
      resolve(d.returnValue || choices[choices.length - 1].value);
    });
    document.body.append(d);
    d.showModal();
  });
}

/** Asks for a line of text. Resolves with the text, or null if cancelled. */
export function askText(title: string, lines: string[], initial: string, okLabel = "OK"): Promise<string | null> {
  return new Promise((resolve) => {
    const d = make(title, lines);
    const input = document.createElement("input");
    input.type = "text";
    input.value = initial;
    input.spellcheck = false;
    input.className = "ask-input";
    input.setAttribute("aria-label", title);
    d.append(input);
    const row = document.createElement("div");
    row.className = "ask-buttons";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => d.close("cancel"));
    const ok = document.createElement("button");
    ok.textContent = okLabel;
    ok.className = "primary";
    ok.addEventListener("click", () => d.close("ok"));
    row.append(cancel, ok);
    d.append(row);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        d.close("ok");
      }
    });
    d.addEventListener("close", () => {
      const r = d.returnValue === "ok" ? input.value : null;
      d.remove();
      resolve(r);
    });
    document.body.append(d);
    d.showModal();
    input.select();
  });
}

/** Shows a window with a title and some content (the shortcut list). */
export function info(title: string, content: HTMLElement): void {
  const d = make(title, []);
  d.classList.add("info");
  d.append(content);
  const row = document.createElement("div");
  row.className = "ask-buttons";
  const b = document.createElement("button");
  b.textContent = "Close";
  b.className = "primary";
  b.addEventListener("click", () => d.close());
  row.append(b);
  d.append(row);
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
}

export interface MenuItem {
  label?: string;
  hint?: string;
  run?: () => void;
  disabled?: boolean;
  separator?: boolean;
}

let current: (() => void) | null = null;

export function showMenu(x: number, y: number, items: MenuItem[], label = "Menu"): void {
  current?.();
  const before = document.activeElement as HTMLElement | null;
  const menu = document.createElement("div");
  menu.className = "menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", label);
  const buttons: HTMLButtonElement[] = [];
  for (const item of items) {
    if (item.separator) {
      const hr = document.createElement("hr");
      menu.append(hr);
      continue;
    }
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.disabled = !!item.disabled;
    const l = document.createElement("span");
    l.textContent = item.label ?? "";
    b.append(l);
    if (item.hint) {
      const k = document.createElement("kbd");
      k.textContent = item.hint;
      b.append(k);
    }
    b.addEventListener("click", () => {
      close();
      item.run?.();
    });
    menu.append(b);
    if (!item.disabled) buttons.push(b);
  }
  const close = () => {
    if (current !== close) return;
    current = null;
    menu.remove();
    document.removeEventListener("pointerdown", outside, true);
    before?.focus?.({ preventScroll: true });
  };
  const outside = (e: Event) => {
    if (!menu.contains(e.target as Node)) close();
  };
  menu.addEventListener("keydown", (e) => {
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      buttons[(i + 1) % buttons.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
    }
  });
  current = close;
  document.body.append(menu);
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
  document.addEventListener("pointerdown", outside, true);
  buttons[0]?.focus();
}

export type Field =
  | { key: string; label: string; type: "text"; value: string }
  | { key: string; label: string; type: "area"; value: string }
  | { key: string; label: string; type: "select"; value: string; options: [string, string][] }
  | { key: string; label: string; type: "check"; value: boolean };

export type FormValues = Record<string, string | boolean>;

/** A small form. Resolves with the values (text, chosen option, checked or not) or null if cancelled. */
export function form(title: string, lines: string[], fields: Field[], okLabel = "OK"): Promise<FormValues | null> {
  return new Promise((resolve) => {
    const d = make(title, lines);
    d.classList.add("form");
    const inputs = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
    for (const f of fields) {
      const label = document.createElement("label");
      label.className = f.type === "check" ? "form-row check" : "form-row";
      const span = document.createElement("span");
      span.textContent = f.label;
      let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      if (f.type === "area") {
        input = document.createElement("textarea");
        input.rows = 6;
        input.value = f.value;
        label.classList.add("area");
      } else if (f.type === "select") {
        input = document.createElement("select");
        for (const [value, text] of f.options) input.append(new Option(text, value));
        input.value = f.value;
      } else {
        input = document.createElement("input");
        input.type = f.type === "check" ? "checkbox" : "text";
        input.spellcheck = false;
        if (f.type === "check") input.checked = f.value;
        else input.value = f.value;
      }
      if (f.type === "check") label.append(input, span);
      else label.append(span, input);
      inputs.set(f.key, input);
      d.append(label);
    }
    const row = document.createElement("div");
    row.className = "ask-buttons";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => d.close("cancel"));
    const ok = document.createElement("button");
    ok.textContent = okLabel;
    ok.className = "primary";
    ok.addEventListener("click", () => d.close("ok"));
    row.append(cancel, ok);
    d.append(row);
    d.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && (e.target as HTMLInputElement).type === "text") {
        e.preventDefault();
        d.close("ok");
      }
    });
    d.addEventListener("close", () => {
      let out: FormValues | null = null;
      if (d.returnValue === "ok") {
        out = {};
        for (const f of fields) {
          const i = inputs.get(f.key)!;
          out[f.key] = f.type === "check" ? (i as HTMLInputElement).checked : i.value;
        }
      }
      d.remove();
      resolve(out);
    });
    document.body.append(d);
    d.showModal();
    inputs.values().next().value?.focus();
  });
}
