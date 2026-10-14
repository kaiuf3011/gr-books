// Cell names such as B3 and ranges such as A1:C5 (0-based rows and columns inside the program).
export interface Cell {
  row: number;
  col: number;
}
export interface Range {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

export function colName(col: number): string {
  let n = col + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export const cellName = (row: number, col: number): string => `${colName(col)}${row + 1}`;

export function parseCell(text: string): Cell | undefined {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(text.trim());
  if (!m) return undefined;
  let col = 0;
  for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[2]) - 1, col: col - 1 };
}

export function parseRange(text: string): Range | undefined {
  const [a, b = a] = text.split(":");
  const p = parseCell(a);
  const q = parseCell(b);
  if (!p || !q) return undefined;
  return { r0: Math.min(p.row, q.row), c0: Math.min(p.col, q.col), r1: Math.max(p.row, q.row), c1: Math.max(p.col, q.col) };
}

export function rangeName(r: Range): string {
  return r.r0 === r.r1 && r.c0 === r.c1 ? cellName(r.r0, r.c0) : `${cellName(r.r0, r.c0)}:${cellName(r.r1, r.c1)}`;
}

export function normalize(a: Cell, b: Cell): Range {
  return { r0: Math.min(a.row, b.row), c0: Math.min(a.col, b.col), r1: Math.max(a.row, b.row), c1: Math.max(a.col, b.col) };
}

export const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;
