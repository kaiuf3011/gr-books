// A small reader and writer for zip files (what an .xlsx file is), using the browser's own deflate.
const enc = new TextEncoder();
const dec = new TextDecoder();

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function through(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export interface ZipEntries {
  /** The files in the order they were found. */
  names: string[];
  files: Map<string, Uint8Array>;
}

/** `want` picks the files whose contents are read (the others are only listed in `names`). */
export async function readZip(bytes: Uint8Array, want: (name: string) => boolean = () => true): Promise<ZipEntries> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("This is not a zip file.");
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const names: string[] = [];
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("The zip file is damaged.");
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true);
    const xlen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + csize);
    if (name.endsWith("/")) continue;
    names.push(name);
    if (want(name)) files.set(name, method === 0 ? raw.slice() : await through(raw, new DecompressionStream("deflate-raw")));
  }
  return { names, files };
}

export async function writeZip(z: ZipEntries): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const name of z.names) {
    const data = z.files.get(name);
    if (!data) continue;
    const packed = await through(data, new CompressionStream("deflate-raw"));
    const nb = enc.encode(name);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true);
    head.setUint16(8, 8, true);
    head.setUint16(12, 0x21, true);
    head.setUint32(14, crc32(data), true);
    head.setUint32(18, packed.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, nb.length, true);
    parts.push(new Uint8Array(head.buffer), nb, packed);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 8, true);
    c.setUint16(14, 0x21, true);
    c.setUint32(16, crc32(data), true);
    c.setUint32(20, packed.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, nb.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), nb);
    offset += 30 + nb.length + packed.length;
  }
  const size = central.reduce((n, a) => n + a.length, 0);
  const endRec = new DataView(new ArrayBuffer(22));
  endRec.setUint32(0, 0x06054b50, true);
  endRec.setUint16(8, central.length / 2, true);
  endRec.setUint16(10, central.length / 2, true);
  endRec.setUint32(12, size, true);
  endRec.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(endRec.buffer)];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of all) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

export const textOf = (b: Uint8Array): string => dec.decode(b);
export const bytesOf = (s: string): Uint8Array => enc.encode(s);
