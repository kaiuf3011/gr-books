import type { PictureLook } from "./picdraw";
// Notes, links and pictures: what the engine keeps, and the checks of what a link may point at (no screen, no engine here).
export interface Note {
  cellRef: string;
  text: string;
  authorName: string;
}

export interface Link {
  cellRef: string;
  /** An address (web page, mail, phone) or nothing for a link inside the workbook. */
  target: string;
  /** A place in the workbook, like "Sheet2!A1". */
  location: string;
  display: string;
  tooltip: string;
}

/** The corners of something floating over the sheet, as the engine and the files keep them (0-based cells, EMU offsets). */
export interface Anchor {
  fromCol: number;
  fromRow: number;
  fromColOff: number;
  fromRowOff: number;
  toCol: number;
  toRow: number;
  toColOff: number;
  toRowOff: number;
}

export interface PictureInfo extends Anchor, PictureLook {
  name: string;
  description: string;
  format: "png" | "jpeg" | "gif";
  size: number;
  /** A fingerprint of the bytes: it changes when the picture does. */
  key: number;
}

/** Schemes that a link may use. Anything else (javascript:, data:, file: …) is refused: a link in a file you open must not run code. */
const SAFE = new Set(["http:", "https:", "mailto:", "tel:", "ftp:"]);

/**
 * What the user typed as an address, made into an address that can be opened: "example.com" becomes https://example.com,
 * "a@b.com" becomes mailto:a@b.com. Returns null when it is not something that may be linked to.
 */
export function cleanAddress(text: string): string | null {
  const t = text.trim();
  if (!t || /[\s<>"]/.test(t)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(t);
  if (scheme) {
    if (!SAFE.has(scheme[0].toLowerCase())) return null;
    try {
      new URL(t);
    } catch {
      return null;
    }
    return t;
  }
  if (/^[^@/]+@[^@/]+\.[^@/]+$/.test(t)) return `mailto:${t}`;
  if (/^[^./]+(\.[^./]+)+(\/\S*)?$/.test(t)) return `https://${t}`;
  return null;
}

/** Whether typed text is, by itself, an address (then it becomes a link as it is typed, like in Excel). */
export function looksLikeLink(text: string): string | null {
  const t = text.trim();
  if (!/^(https?:\/\/|www\.|mailto:)\S+$/i.test(t)) return null;
  return cleanAddress(t);
}

/** A place in the workbook as typed ("Sheet2!B3", "'My sheet'!A1:B2" or "B3"), or null when it is not one. */
export function cleanLocation(text: string): string | null {
  const t = text.trim().replace(/^#/, "");
  return /^(('([^']|'')+'|[^!'\s][^!']*)!)?\$?[A-Za-z]{1,3}\$?\d+(:\$?[A-Za-z]{1,3}\$?\d+)?$/.test(t) ? t : null;
}

/** Where a link's place in the workbook leads: the sheet name (null = this sheet) and the first cell. */
export function splitLocation(loc: string): { sheet: string | null; cell: string } {
  const i = loc.lastIndexOf("!");
  if (i < 0) return { sheet: null, cell: loc.replace(/\$/g, "") };
  let name = loc.slice(0, i);
  if (name.startsWith("'") && name.endsWith("'")) name = name.slice(1, -1).replace(/''/g, "'");
  return { sheet: name, cell: loc.slice(i + 1).replace(/\$/g, "").split(":")[0] };
}
