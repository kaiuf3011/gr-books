// CSV reading and writing (RFC 4180 with the usual tolerance: quotes, doubled quotes, line breaks inside quotes).

/** Picks the separator that makes the first lines look most like a table. */
export function guessSeparator(text: string): string {
  const head = text.split(/\r?\n/).slice(0, 10);
  let best = ",";
  let bestScore = -1;
  for (const sep of [",", ";", "\t", "|"]) {
    const counts = head.map((l) => parse(l, sep)[0]?.length ?? 0).filter((n) => n > 0);
    if (!counts.length) continue;
    const same = counts.filter((n) => n === counts[0]).length;
    const score = counts[0] > 1 ? same * 1000 + counts[0] : 0;
    if (score > bestScore) {
      bestScore = score;
      best = sep;
    }
  }
  return best;
}

export function parse(text: string, sep = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let started = false;
  const endField = () => {
    row.push(field);
    field = "";
    started = false;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && !started) {
      quoted = true;
      started = true;
    } else if (ch === sep) endField();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endField();
      rows.push(row);
      row = [];
    } else {
      field += ch;
      started = true;
    }
  }
  if (field !== "" || row.length || started) {
    endField();
    rows.push(row);
  }
  return rows;
}

export function stringify(rows: string[][], sep = ","): string {
  const q = (v: string) => (v.includes(sep) || v.includes('"') || v.includes("\n") || v.includes("\r") ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(q).join(sep)).join("\r\n") + "\r\n";
}

/** Decodes bytes as UTF-8 (dropping a byte order mark), or as Windows-1252 when they are not valid UTF-8. */
export function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
