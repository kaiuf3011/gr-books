// The keyboard shortcuts, written once: the list shown to the user, and the helpers that read key presses.
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** ⌘ on a Mac, Ctrl elsewhere (and either works on both, as most people expect). */
export const mod = (e: KeyboardEvent): boolean => e.metaKey || e.ctrlKey;

export const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  {
    group: "File",
    items: [
      ["New workbook", "⌘N"],
      ["Open a file", "⌘O"],
      ["Save", "⌘S"],
      ["Save as…", "⇧⌘S"],
      ["Print, or save as a PDF", "⌘P"],
      ["Keyboard shortcuts", "⌘/"],
    ],
  },
  {
    group: "Edit",
    items: [
      ["Undo", "⌘Z"],
      ["Redo", "⇧⌘Z  or  ⌘Y"],
      ["Cut, copy, paste", "⌘X  ⌘C  ⌘V"],
      ["Paste special (values, formats…)", "⌃⌘V"],
      ["Select all", "⌘A"],
      ["Fill down / right", "⌘D  /  ⌘R"],
      ["Clear the cells", "Delete"],
      ["Filter on / off", "⇧⌘L"],
      ["Link to a web page or place", "⌘K"],
      ["Add or edit a note", "⇧F2"],
      ["Find", "⌘F"],
      ["Find and replace", "⌃H  or  ⇧⌘H"],
      ["Find next / previous", "⌘G  /  ⇧⌘G"],
      ["Today's date / time now", "⌘;  /  ⇧⌘;"],
      ["AutoSum", "⌥="],
    ],
  },
  {
    group: "Format",
    items: [
      ["Bold, italic, underline", "⌘B  ⌘I  ⌘U"],
      ["Zoom in, out, 100%", "⌘+  ⌘−  ⌘0"],
      ["Assistant and command search", "⇧⌘P"],
      ["Strikethrough", "⌘5"],
      ["Align left / centre", "⌘L  /  ⌘E"],
      ["Number format: general", "⌃⇧~"],
      ["Number format: number, time, date", "⌃⇧1  ⌃⇧2  ⌃⇧3"],
      ["Number format: currency, percent", "⌃⇧4  ⌃⇧5"],
      ["Number format: scientific", "⌃⇧6"],
    ],
  },
  {
    group: "Move and select",
    items: [
      ["Move", "← ↑ → ↓"],
      ["Extend the selection", "⇧ + arrow"],
      ["Jump to the edge of the data", "⌘ + arrow"],
      ["Select to the edge of the data", "⇧⌘ + arrow"],
      ["Start / first cell / last cell", "Home  /  ⌘Home  /  ⌘End"],
      ["Page up / down", "PgUp  /  PgDn"],
      ["Next cell right / left", "Tab  /  ⇧Tab"],
      ["Next cell down / up", "Enter  /  ⇧Enter"],
      ["Select the row / column", "⇧Space  /  ⌃Space"],
      ["Hide rows / columns", "⌃9  /  ⌃0"],
      ["Show hidden rows / columns", "⇧⌃9  /  ⇧⌃0"],
      ["Go to a cell", "click the name box"],
    ],
  },
  {
    group: "Editing a cell",
    items: [
      ["Edit the cell", "F2  or  Enter"],
      ["Confirm and move down / right", "Enter  /  Tab"],
      ["Cancel", "Esc"],
      ["Line break in the cell", "⌥Enter"],
    ],
  },
  {
    group: "Rows and columns",
    items: [
      ["Insert row / column", "⌃⇧=   (whole columns selected: columns)"],
      ["Delete row / column", "⌃-    (whole columns selected: columns)"],
    ],
  },
];

/** The shortcut list as a page of text, for the shortcuts window. */
export function shortcutList(): HTMLElement {
  const root = document.createElement("div");
  root.className = "keys";
  for (const g of SHORTCUTS) {
    const h = document.createElement("h3");
    h.textContent = g.group;
    root.append(h);
    for (const [what, keys] of g.items) {
      const row = document.createElement("div");
      const a = document.createElement("span");
      a.textContent = what;
      const k = document.createElement("kbd");
      k.textContent = isMac ? keys : keys.replace(/⌘/g, "Ctrl+").replace(/⌃/g, "Ctrl+").replace(/⇧/g, "Shift+").replace(/⌥/g, "Alt+");
      row.append(a, k);
      root.append(row);
    }
  }
  return root;
}

/** The number format that goes with ⌃⇧1 to ⌃⇧6 and ⌃⇧~ (by physical key). */
export const FORMAT_KEYS: Record<string, string> = {
  Backquote: "General",
  Digit1: "#,##0.00",
  Digit2: "h:mm AM/PM",
  Digit3: "d-mmm-yy",
  Digit4: "$#,##0.00",
  Digit5: "0%",
  Digit6: "0.00E+00",
};
