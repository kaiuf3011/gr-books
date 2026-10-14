// Wrapping text into the width of a cell, and the height a row needs for it (no screen here: the caller measures).
export type Measure = (text: string) => number;

/** Breaks text into lines no wider than `width`: at spaces and line breaks, and inside a word that is wider than the cell. */
export function wrapLines(text: string, width: number, measure: Measure): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/ +/);
    let line = "";
    const push = () => {
      out.push(line);
      line = "";
    };
    for (const word of words) {
      const trial = line === "" ? word : `${line} ${word}`;
      if (measure(trial) <= width || trial === "") {
        line = trial;
        continue;
      }
      if (line !== "") push();
      // a word wider than the cell is broken where it no longer fits
      let rest = word;
      while (measure(rest) > width && rest.length > 1) {
        let n = rest.length - 1;
        while (n > 1 && measure(rest.slice(0, n)) > width) n--;
        out.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    push();
  }
  return out;
}

export const lineHeight = (size: number): number => Math.round(Math.max(6, size) * 1.25);

/** The height a cell's text needs: its lines, and a little room above and below. */
export function textHeight(lines: number, size: number): number {
  return lines * lineHeight(size) + 6;
}
