// Pictures in formats the engine cannot read (WebP, BMP) are turned into PNG before a file is opened, so they are not lost.
import { bytesOf, readZip, textOf, writeZip } from "./zip";

const CONVERT = /^xl\/media\/(.+)\.(webp|bmp)$/i;

export interface MediaFix {
  bytes: Uint8Array;
  /** How many pictures were turned into PNG. */
  converted: number;
}

async function toPng(data: Uint8Array, type: string): Promise<Uint8Array | null> {
  try {
    const bmp = await createImageBitmap(new Blob([data as BlobPart], { type }));
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
  } catch {
    return null;
  }
}

export async function fixMedia(xlsx: Uint8Array): Promise<MediaFix> {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return { bytes: xlsx, converted: 0 };
  try {
    const listed = await readZip(xlsx, () => false);
    if (!listed.names.some((n) => CONVERT.test(n))) return { bytes: xlsx, converted: 0 };
    const z = await readZip(xlsx);
    let converted = 0;
    const renamed = new Map<string, string>();
    for (const name of [...z.names]) {
      const m = CONVERT.exec(name);
      if (!m) continue;
      const png = await toPng(z.files.get(name)!, `image/${m[2].toLowerCase() === "bmp" ? "bmp" : "webp"}`);
      if (!png) continue;
      const fresh = `xl/media/${m[1]}-converted.png`;
      z.files.delete(name);
      z.names[z.names.indexOf(name)] = fresh;
      z.files.set(fresh, png);
      renamed.set(`${m[1]}.${m[2]}`, `${m[1]}-converted.png`);
      converted++;
    }
    if (!converted) return { bytes: xlsx, converted: 0 };
    for (const name of z.names) {
      if (!name.endsWith(".rels")) continue;
      let t = textOf(z.files.get(name)!);
      for (const [from, to] of renamed) t = t.split(`/media/${from}`).join(`/media/${to}`);
      z.files.set(name, bytesOf(t));
    }
    const ct = z.files.get("[Content_Types].xml");
    if (ct && !/Extension="png"/i.test(textOf(ct))) z.files.set("[Content_Types].xml", bytesOf(textOf(ct).replace(/(<Types\b[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>')));
    return { bytes: await writeZip(z), converted };
  } catch {
    return { bytes: xlsx, converted: 0 };
  }
}
