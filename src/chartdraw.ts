// Draws a chart on a canvas from its definition and the numbers it points at.

export type ChartKind = "column" | "bar" | "line" | "area" | "pie" | "doughnut" | "scatter";

export interface ChartSeries {
  name: string;
  nameRef: string;
  categories: string;
  values: string;
  color: string;
}

/** The chart as the engine keeps it (and as a file stores it). */
export interface ChartDef {
  kind: ChartKind;
  grouping: "standard" | "stacked" | "percent";
  title: string;
  xTitle: string;
  yTitle: string;
  legend: "none" | "right" | "left" | "top" | "bottom";
  dataLabels: boolean;
  series: ChartSeries[];
  fromCol: number;
  fromRow: number;
  fromColOff: number;
  fromRowOff: number;
  toCol: number;
  toRow: number;
  toColOff: number;
  toRowOff: number;
}

/** What a series holds once its references are read. */
export interface SeriesData {
  name: string;
  labels: string[];
  values: number[];
}

export interface ChartColors {
  bg: string;
  text: string;
  grid: string;
  accent: string;
}

export const PALETTE = ["#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#5b9bd5", "#70ad47", "#264478", "#9e480e", "#636363", "#997300"];

export const seriesColor = (s: ChartSeries, i: number) => (/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : PALETTE[i % PALETTE.length]);

/** A rounded axis: the step and limits that cover [lo, hi] with about `ticks` lines. */
export function niceAxis(lo: number, hi: number, ticks = 5): { min: number; max: number; step: number } {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1, step: 0.2 };
  if (lo === hi) {
    if (lo === 0) return { min: 0, max: 1, step: 0.2 };
    hi = lo > 0 ? lo * 1.1 : lo * 0.9;
    [lo, hi] = lo > hi ? [hi, lo] : [lo, hi];
  }
  const raw = (hi - lo) / ticks;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
  return { min: Math.floor(lo / step) * step, max: Math.ceil(hi / step) * step, step };
}

export function formatTick(v: number, step: number): string {
  const digits = step >= 1 ? 0 : Math.min(6, Math.ceil(-Math.log10(step)));
  const s = Math.abs(v) >= 10000 ? v.toLocaleString("en", { maximumFractionDigits: digits }) : v.toFixed(digits);
  return s === "-0" ? "0" : s;
}

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > width) t = t.slice(0, -1);
  return t + "…";
}

/** The value limits of a bar, line or area chart, taking stacking into account. */
export function valueRange(def: ChartDef, data: SeriesData[]): { lo: number; hi: number } {
  const n = Math.max(0, ...data.map((d) => d.values.length));
  if (def.grouping === "percent") return { lo: 0, hi: 1 };
  if (def.grouping === "stacked") {
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < n; i++) {
      let pos = 0;
      let neg = 0;
      for (const d of data) {
        const v = d.values[i] ?? 0;
        if (v >= 0) pos += v;
        else neg += v;
      }
      hi = Math.max(hi, pos);
      lo = Math.min(lo, neg);
    }
    return { lo, hi };
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const d of data) for (const v of d.values) if (Number.isFinite(v)) (lo = Math.min(lo, v), (hi = Math.max(hi, v)));
  if (lo === Infinity) return { lo: 0, hi: 1 };
  if (def.kind !== "line" && def.kind !== "scatter") return { lo: Math.min(0, lo), hi: Math.max(0, hi) };
  return { lo, hi };
}

export function drawChart(ctx: CanvasRenderingContext2D, def: ChartDef, data: SeriesData[], x: number, y: number, w: number, h: number, col: ChartColors): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = col.bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = col.grid;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.textBaseline = "middle";
  let top = y + 8;
  let left = x + 8;
  let right = x + w - 8;
  let bottom = y + h - 8;
  if (def.title) {
    ctx.font = `600 14px ${FONT}`;
    ctx.fillStyle = col.text;
    ctx.textAlign = "center";
    ctx.fillText(fit(ctx, def.title, w - 24), x + w / 2, top + 9);
    top += 24;
  }
  const pie = def.kind === "pie" || def.kind === "doughnut";
  const names = pie ? (data[0]?.labels ?? []) : data.map((d) => d.name);
  const colors = pie ? names.map((_, i) => PALETTE[i % PALETTE.length]) : data.map((_, i) => seriesColor(def.series[i] ?? ({ color: "" } as ChartSeries), i));
  // legend
  if (def.legend !== "none" && names.length > (pie ? 0 : 1)) {
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = "left";
    const entry = (i: number) => 18 + ctx.measureText(names[i] || `Series ${i + 1}`).width;
    if (def.legend === "top" || def.legend === "bottom") {
      let total = 0;
      for (let i = 0; i < names.length; i++) total += entry(i) + 12;
      let lx = x + Math.max(8, (w - total) / 2);
      const ly = def.legend === "top" ? top + 8 : bottom - 8;
      for (let i = 0; i < names.length; i++) {
        ctx.fillStyle = colors[i];
        ctx.fillRect(lx, ly - 5, 10, 10);
        ctx.fillStyle = col.text;
        ctx.fillText(names[i] || `Series ${i + 1}`, lx + 15, ly);
        lx += entry(i) + 12;
      }
      if (def.legend === "top") top += 20;
      else bottom -= 20;
    } else {
      let widest = 0;
      for (let i = 0; i < names.length; i++) widest = Math.max(widest, entry(i));
      const lw = Math.min(widest + 8, w / 3);
      const lx = def.legend === "left" ? left : right - lw;
      let ly = top + 10;
      for (let i = 0; i < names.length && ly < bottom; i++, ly += 18) {
        ctx.fillStyle = colors[i];
        ctx.fillRect(lx, ly - 5, 10, 10);
        ctx.fillStyle = col.text;
        ctx.fillText(fit(ctx, names[i] || `Series ${i + 1}`, lw - 16), lx + 15, ly);
      }
      if (def.legend === "left") left += lw + 8;
      else right -= lw + 8;
    }
  }
  const empty = data.every((d) => d.values.length === 0);
  if (empty) {
    ctx.fillStyle = col.text;
    ctx.globalAlpha = 0.6;
    ctx.font = `12px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("No numbers to draw", (left + right) / 2, (top + bottom) / 2);
    ctx.restore();
    return;
  }
  if (pie) drawPie(ctx, def, data[0], left, top, right, bottom, col);
  else if (def.kind === "scatter") drawScatter(ctx, def, data, left, top, right, bottom, col, colors);
  else drawAxes(ctx, def, data, left, top, right, bottom, col, colors);
  ctx.restore();
}

function drawPie(ctx: CanvasRenderingContext2D, def: ChartDef, d: SeriesData, left: number, top: number, right: number, bottom: number, col: ChartColors): void {
  const vals = d.values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = vals.reduce((a, b) => a + b, 0);
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const r = Math.max(10, Math.min(right - left, bottom - top) / 2 - (def.dataLabels ? 14 : 4));
  if (total <= 0) return;
  let a = -Math.PI / 2;
  vals.forEach((v, i) => {
    const da = (v / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, a, a + da);
    ctx.closePath();
    ctx.fillStyle = PALETTE[i % PALETTE.length];
    ctx.fill();
    ctx.strokeStyle = col.bg;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (def.dataLabels && v > 0) {
      const m = a + da / 2;
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = col.text;
      ctx.textAlign = "center";
      ctx.fillText(`${Math.round((v / total) * 100)}%`, cx + Math.cos(m) * (r + 11), cy + Math.sin(m) * (r + 11));
    }
    a += da;
  });
  if (def.kind === "doughnut") {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = col.bg;
    ctx.fill();
  }
}

function axisTitles(ctx: CanvasRenderingContext2D, def: ChartDef, box: { l: number; t: number; r: number; b: number }, col: ChartColors, horizontalBars: boolean): void {
  ctx.font = `11px ${FONT}`;
  ctx.fillStyle = col.text;
  ctx.textAlign = "center";
  const [bottomTitle, sideTitle] = horizontalBars ? [def.yTitle, def.xTitle] : [def.xTitle, def.yTitle];
  if (bottomTitle) ctx.fillText(bottomTitle, (box.l + box.r) / 2, box.b + 32);
  if (sideTitle) {
    ctx.save();
    ctx.translate(box.l - 46, (box.t + box.b) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(sideTitle, 0, 0);
    ctx.restore();
  }
}

function drawAxes(ctx: CanvasRenderingContext2D, def: ChartDef, data: SeriesData[], left: number, top: number, right: number, bottom: number, col: ChartColors, colors: string[]): void {
  const horizontal = def.kind === "bar";
  const { lo, hi } = valueRange(def, data);
  const axis = niceAxis(lo, hi);
  const n = Math.max(...data.map((d) => d.values.length));
  const labels = Array.from({ length: n }, (_, i) => data.find((d) => d.labels[i])?.labels[i] ?? String(i + 1));
  ctx.font = `11px ${FONT}`;
  const tickText = (v: number) => (def.grouping === "percent" ? `${Math.round(v * 100)}%` : formatTick(v, axis.step));
  let widest = 0;
  for (let v = axis.min; v <= axis.max + axis.step / 2; v += axis.step) widest = Math.max(widest, ctx.measureText(tickText(v)).width);
  const labelW = horizontal ? Math.min(90, Math.max(...labels.map((l) => ctx.measureText(l).width), 20)) : widest;
  const hasSide = horizontal ? def.xTitle : def.yTitle;
  const hasBottom = horizontal ? def.yTitle : def.xTitle;
  const box = { l: left + labelW + 10 + (hasSide ? 16 : 0), t: top + 6, r: right - 6, b: bottom - (horizontal ? 18 : 22) - (hasBottom ? 16 : 0) };
  if (box.r - box.l < 20 || box.b - box.t < 20) return;
  const span = axis.max - axis.min || 1;
  const along = (v: number) => (horizontal ? box.l + ((v - axis.min) / span) * (box.r - box.l) : box.b - ((v - axis.min) / span) * (box.b - box.t));
  // grid and value ticks
  ctx.strokeStyle = col.grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = col.text;
  for (let v = axis.min; v <= axis.max + axis.step / 2; v += axis.step) {
    const p = Math.round(along(v)) + 0.5;
    ctx.beginPath();
    if (horizontal) (ctx.moveTo(p, box.t), ctx.lineTo(p, box.b));
    else (ctx.moveTo(box.l, p), ctx.lineTo(box.r, p));
    ctx.stroke();
    if (horizontal) {
      ctx.textAlign = "center";
      ctx.fillText(tickText(v), p, box.b + 11);
    } else {
      ctx.textAlign = "right";
      ctx.fillText(tickText(v), box.l - 6, p);
    }
  }
  const zero = Math.round(along(Math.max(axis.min, Math.min(axis.max, 0)))) + 0.5;
  ctx.strokeStyle = col.text;
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  if (horizontal) (ctx.moveTo(zero, box.t), ctx.lineTo(zero, box.b));
  else (ctx.moveTo(box.l, zero), ctx.lineTo(box.r, zero));
  ctx.stroke();
  ctx.globalAlpha = 1;
  // categories
  const band = (horizontal ? box.b - box.t : box.r - box.l) / n;
  const centre = (i: number) => (horizontal ? box.t + band * (i + 0.5) : box.l + band * (i + 0.5));
  ctx.fillStyle = col.text;
  const every = Math.max(1, Math.ceil((horizontal ? 16 : Math.max(...labels.map((l) => ctx.measureText(l).width), 10) + 6) / band));
  labels.forEach((l, i) => {
    if (i % every) return;
    if (horizontal) {
      ctx.textAlign = "right";
      ctx.fillText(fit(ctx, l, labelW), box.l - 6, centre(i));
    } else {
      ctx.textAlign = "center";
      ctx.fillText(fit(ctx, l, band * every - 4), centre(i), box.b + 11);
    }
  });
  axisTitles(ctx, def, box, col, horizontal);
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.l, box.t - 2, box.r - box.l, box.b - box.t + 4);
  ctx.clip();
  const stacked = def.grouping !== "standard";
  const totals = Array.from({ length: n }, (_, i) => data.reduce((s, d) => s + Math.abs(d.values[i] ?? 0), 0));
  const scale = (i: number, v: number) => (def.grouping === "percent" ? (totals[i] ? v / totals[i] : 0) : v);
  const pos = Array(n).fill(0);
  const neg = Array(n).fill(0);
  if (def.kind === "column" || def.kind === "bar") {
    const group = stacked ? 1 : data.length;
    const bw = Math.max(1, (band * 0.7) / group);
    data.forEach((d, s) => {
      ctx.fillStyle = colors[s];
      for (let i = 0; i < n; i++) {
        const raw = d.values[i];
        if (raw === undefined || !Number.isFinite(raw)) continue;
        const v = scale(i, raw);
        let from = 0;
        let to = v;
        if (stacked) {
          if (v >= 0) (from = pos[i], (pos[i] += v), (to = pos[i]));
          else (from = neg[i], (neg[i] += v), (to = neg[i]));
        }
        const off = stacked ? -bw / 2 : -(bw * group) / 2 + bw * s;
        const a = along(from);
        const b = along(to);
        if (horizontal) ctx.fillRect(Math.min(a, b), centre(i) + off, Math.abs(b - a), bw - (stacked ? 0 : 1));
        else ctx.fillRect(centre(i) + off, Math.min(a, b), bw - (stacked ? 0 : 1), Math.abs(b - a));
        if (def.dataLabels) {
          ctx.fillStyle = col.text;
          ctx.font = `10px ${FONT}`;
          ctx.textAlign = "center";
          const t = def.grouping === "percent" ? `${Math.round(v * 100)}%` : formatTick(raw, axis.step);
          if (horizontal) ctx.fillText(t, Math.max(a, b) + 14, centre(i) + off + bw / 2);
          else ctx.fillText(t, centre(i) + off + bw / 2, Math.min(a, b) - 7);
          ctx.fillStyle = colors[s];
        }
      }
    });
  } else {
    // line and area
    const below: number[] = Array(n).fill(0);
    data.forEach((d, s) => {
      const pts: [number, number, number][] = [];
      for (let i = 0; i < n; i++) {
        const raw = d.values[i];
        if (raw === undefined || !Number.isFinite(raw)) continue;
        const v = scale(i, raw);
        const top = stacked ? below[i] + v : v;
        pts.push([centre(i), along(top), along(stacked ? below[i] : 0)]);
        if (stacked) below[i] += v;
      }
      if (!pts.length) return;
      if (def.kind === "area") {
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][2]);
        ctx.closePath();
        ctx.fillStyle = colors[s];
        ctx.globalAlpha = 0.65;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.strokeStyle = colors[s];
      ctx.lineWidth = 2;
      ctx.stroke();
      if (def.kind === "line") {
        ctx.fillStyle = colors[s];
        for (const [px, py] of pts) (ctx.beginPath(), ctx.arc(px, py, 3, 0, Math.PI * 2), ctx.fill());
      }
      if (def.dataLabels) {
        ctx.fillStyle = col.text;
        ctx.font = `10px ${FONT}`;
        ctx.textAlign = "center";
        pts.forEach(([px, py], i) => ctx.fillText(formatTick(d.values[i] ?? 0, axis.step), px, py - 8));
      }
    });
  }
  ctx.restore();
}

function drawScatter(ctx: CanvasRenderingContext2D, def: ChartDef, data: SeriesData[], left: number, top: number, right: number, bottom: number, col: ChartColors, colors: string[]): void {
  const xs = data.map((d) => d.labels.map((l) => Number(l)));
  const all = xs.flat().filter((v) => Number.isFinite(v));
  const useIndex = all.length === 0;
  const px = (s: number, i: number) => (useIndex ? i + 1 : xs[s][i]);
  const xa = niceAxis(useIndex ? 1 : Math.min(...all), useIndex ? Math.max(2, ...data.map((d) => d.values.length)) : Math.max(...all));
  const ys = data.flatMap((d) => d.values).filter((v) => Number.isFinite(v));
  const ya = niceAxis(Math.min(...ys), Math.max(...ys));
  ctx.font = `11px ${FONT}`;
  let widest = 0;
  for (let v = ya.min; v <= ya.max + ya.step / 2; v += ya.step) widest = Math.max(widest, ctx.measureText(formatTick(v, ya.step)).width);
  const box = { l: left + widest + 10 + (def.yTitle ? 16 : 0), t: top + 6, r: right - 10, b: bottom - 22 - (def.xTitle ? 16 : 0) };
  if (box.r - box.l < 20 || box.b - box.t < 20) return;
  const mx = (v: number) => box.l + ((v - xa.min) / (xa.max - xa.min || 1)) * (box.r - box.l);
  const my = (v: number) => box.b - ((v - ya.min) / (ya.max - ya.min || 1)) * (box.b - box.t);
  ctx.strokeStyle = col.grid;
  ctx.fillStyle = col.text;
  ctx.lineWidth = 1;
  for (let v = ya.min; v <= ya.max + ya.step / 2; v += ya.step) {
    const y = Math.round(my(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(box.l, y);
    ctx.lineTo(box.r, y);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.fillText(formatTick(v, ya.step), box.l - 6, y);
  }
  for (let v = xa.min; v <= xa.max + xa.step / 2; v += xa.step) {
    const x = Math.round(mx(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, box.t);
    ctx.lineTo(x, box.b);
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillText(formatTick(v, xa.step), x, box.b + 11);
  }
  axisTitles(ctx, def, box, col, false);
  data.forEach((d, s) => {
    ctx.fillStyle = colors[s];
    d.values.forEach((v, i) => {
      const x = px(s, i);
      if (!Number.isFinite(v) || !Number.isFinite(x)) return;
      ctx.beginPath();
      ctx.arc(mx(x), my(v), 4, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}
