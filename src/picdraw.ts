// Drawing a picture the way a sheet places it: with the sides cut off (crop) and turned (rotation), both as Excel stores them.
export interface PictureLook {
  /** Thousandths of a percent cut off each side (100000 = all of it). */
  cropLeft?: number;
  cropTop?: number;
  cropRight?: number;
  cropBottom?: number;
  /** Sixty-thousandths of a degree, clockwise. */
  rotation?: number;
  /** Mirrored (before it is turned). */
  flipH?: boolean;
  flipV?: boolean;
}

export const hasLook = (p: PictureLook): boolean => !!(p.cropLeft || p.cropTop || p.cropRight || p.cropBottom || p.rotation || p.flipH || p.flipV);

/** The part of the image that shows, in image pixels. */
export function sourceRect(p: PictureLook, iw: number, ih: number): { sx: number; sy: number; sw: number; sh: number } {
  const l = Math.min(0.99, Math.max(0, (p.cropLeft ?? 0) / 100000));
  const t = Math.min(0.99, Math.max(0, (p.cropTop ?? 0) / 100000));
  const r = Math.min(0.99 - l, Math.max(0, (p.cropRight ?? 0) / 100000));
  const b = Math.min(0.99 - t, Math.max(0, (p.cropBottom ?? 0) / 100000));
  return { sx: l * iw, sy: t * ih, sw: iw * (1 - l - r), sh: ih * (1 - t - b) };
}

/** The angle in radians. */
export const radians = (p: PictureLook): number => (((p.rotation ?? 0) / 60000) * Math.PI) / 180;

/** Draws the picture into the box x, y, w, h (the box of the picture before it is turned; it turns about its middle). */
export function drawPicture(ctx: CanvasRenderingContext2D, img: ImageBitmap | HTMLCanvasElement, look: PictureLook, x: number, y: number, w: number, h: number): void {
  const s = sourceRect(look, img.width, img.height);
  const a = radians(look);
  if (!a && !look.flipH && !look.flipV) {
    ctx.drawImage(img, s.sx, s.sy, s.sw, s.sh, x, y, w, h);
    return;
  }
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(a);
  ctx.scale(look.flipH ? -1 : 1, look.flipV ? -1 : 1);
  ctx.drawImage(img, s.sx, s.sy, s.sw, s.sh, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/** A point (or a movement) turned by `a` radians about the origin. */
export const turnPoint = (x: number, y: number, a: number): { x: number; y: number } => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) });

/** The size of the smallest upright box that holds a w × h box turned by the picture's rotation. */
export function turnedSize(look: PictureLook, w: number, h: number): { w: number; h: number } {
  const a = radians(look);
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return { w: w * c + h * s, h: w * s + h * c };
}
