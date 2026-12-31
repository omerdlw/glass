const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const BLOCK = 0xffff;

let table: Uint32Array | null = null;

function crcTable() {
  if (table) return table;
  table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

function crc32(bytes: Uint8Array, from: number, to: number) {
  const t = crcTable();
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = t[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function encodePng(
  width: number,
  height: number,
  rgba: ArrayLike<number>,
): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    for (let i = 0; i < stride; i++) raw[row + 1 + i] = rgba[y * stride + i]!;
  }
  const blocks = Math.max(1, Math.ceil(raw.length / BLOCK));
  const zlib = new Uint8Array(2 + blocks * 5 + raw.length + 4);
  let at = 0;
  zlib[at++] = 0x78;
  zlib[at++] = 0x01;
  for (let block = 0; block < blocks; block++) {
    const start = block * BLOCK;
    const length = Math.min(BLOCK, raw.length - start);
    zlib[at++] = block === blocks - 1 ? 1 : 0;
    zlib[at++] = length & 0xff;
    zlib[at++] = length >>> 8;
    zlib[at++] = ~length & 0xff;
    zlib[at++] = (~length >>> 8) & 0xff;
    zlib.set(raw.subarray(start, start + length), at);
    at += length;
  }
  const check = adler32(raw);
  zlib[at++] = check >>> 24;
  zlib[at++] = (check >>> 16) & 0xff;
  zlib[at++] = (check >>> 8) & 0xff;
  zlib[at++] = check & 0xff;

  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = 6;
  const chunks: [string, Uint8Array][] = [
    ["IHDR", header],
    ["IDAT", zlib],
    ["IEND", new Uint8Array(0)],
  ];
  const size =
    SIGNATURE.length +
    chunks.reduce((sum, [, data]) => sum + 12 + data.length, 0);
  const out = new Uint8Array(size);
  const write = new DataView(out.buffer);
  out.set(SIGNATURE, 0);
  let offset = SIGNATURE.length;
  for (const [type, data] of chunks) {
    write.setUint32(offset, data.length);
    for (let i = 0; i < 4; i++) out[offset + 4 + i] = type.charCodeAt(i);
    out.set(data, offset + 8);
    const end = offset + 8 + data.length;
    write.setUint32(end, crc32(out, offset + 4, end));
    offset = end + 4;
  }
  return out;
}

export function pngDataUrl(
  width: number,
  height: number,
  rgba: ArrayLike<number>,
): string {
  return toDataUrl(encodePng(width, height, rgba));
}

const BASE64 = "data:image/png;base64,";

function bytesOf(url: string) {
  const binary = atob(url.slice(BASE64.length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toDataUrl(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `${BASE64}${btoa(binary)}`;
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

export async function compactPng(url: string): Promise<string> {
  if (!url.startsWith(BASE64) || typeof CompressionStream === "undefined") {
    return url;
  }
  const png = bytesOf(url);
  const view = new DataView(png.buffer);
  const header = png.subarray(16, 29);
  let at = 33;
  const length = view.getUint32(at);
  const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
  if (type !== "IDAT") return url;
  const zlib = png.subarray(at + 8, at + 8 + length);
  if (zlib[1] !== 0x01) return url;
  const parts: Uint8Array[] = [];
  at = 2;
  for (;;) {
    const last = zlib[at]! & 1;
    const size = zlib[at + 1]! | (zlib[at + 2]! << 8);
    parts.push(zlib.subarray(at + 5, at + 5 + size));
    at += 5 + size;
    if (last) break;
  }
  const stream = new Blob(parts as BlobPart[])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  const deflated = new Uint8Array(await new Response(stream).arrayBuffer());
  const pieces = [
    png.subarray(0, 8),
    chunk("IHDR", header),
    chunk("IDAT", deflated),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(pieces.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const piece of pieces) {
    out.set(piece, offset);
    offset += piece.length;
  }
  return toDataUrl(out);
}

const ADLER_RUN = 3800;

const reverse = (code: number, bits: number) => {
  let out = 0;
  for (let i = 0; i < bits; i++) out |= ((code >> i) & 1) << (bits - 1 - i);
  return out;
};

type Symbol = { code: number; bits: number };
let literals: Symbol[] | null = null;

// The fixed Huffman codes of deflate, bits already in the order they are sent.
const fixedCodes = () =>
  (literals ??= Array.from({ length: 288 }, (_, value) => {
    if (value < 144) return { bits: 8, code: reverse(0x30 + value, 8) };
    if (value < 256) return { bits: 9, code: reverse(0x190 + value - 144, 9) };
    if (value < 280) return { bits: 7, code: reverse(value - 256, 7) };
    return { bits: 8, code: reverse(0xc0 + value - 280, 8) };
  }));

const LONGEST = 258;
const SHORTEST = 3;

function lengthOf(length: number) {
  if (length === LONGEST) return { extra: 0, rest: 0, symbol: 285 };
  const value = length - SHORTEST;
  if (value < 8) return { extra: 0, rest: 0, symbol: 257 + value };
  const extra = 29 - Math.clz32(value);
  return {
    extra,
    rest: value & ((1 << extra) - 1),
    symbol: 257 + extra * 4 + (value >> extra),
  };
}

function distanceOf(distance: number) {
  const value = distance - 1;
  if (value < 4) return { extra: 0, rest: 0, symbol: value };
  const extra = 30 - Math.clz32(value);
  return {
    extra,
    rest: value & ((1 << extra) - 1),
    symbol: extra * 2 + (value >> extra),
  };
}

const FARTHEST = 32768;

// Only looks for a pixel like the one before it or the one above it. A map is
// flat almost everywhere, so that is nearly all there is to find, and it takes
// a fraction of the time a real search does.
function deflateRows(rows: Uint8Array, stride: number, out: Uint8Array) {
  const codes = fixedCodes();
  let at = 0;
  let held = 0;
  let count = 0;
  const put = (value: number, bits: number) => {
    held |= value << count;
    count += bits;
    while (count >= 8) {
      out[at++] = held & 0xff;
      held >>>= 8;
      count -= 8;
    }
  };
  const run = (from: number, distance: number) => {
    if (from < distance || distance > FARTHEST) return 0;
    let to = from;
    while (to < rows.length && rows[to] === rows[to - distance]) to++;
    return to - from;
  };
  put(0b011, 3);
  for (let i = 0; i < rows.length; ) {
    let distance = stride;
    let length = run(i, stride);
    if (length < stride) {
      const beside = run(i, 3);
      if (beside > length) {
        length = beside;
        distance = 3;
      }
    }
    if (length < SHORTEST) {
      const { bits, code } = codes[rows[i++]!]!;
      put(code, bits);
      continue;
    }
    const back = distanceOf(distance);
    const backCode = reverse(back.symbol, 5);
    while (length >= SHORTEST) {
      const take = Math.min(length, LONGEST);
      const { extra, rest, symbol } = lengthOf(take);
      const { bits, code } = codes[symbol]!;
      put(code, bits);
      put(rest, extra);
      put(backCode, 5);
      put(back.rest, back.extra);
      length -= take;
      i += take;
    }
  }
  const { bits, code } = codes[256]!;
  put(code, bits);
  if (count) out[at++] = held & 0xff;
  return at;
}

/** `rows` are finished scanlines: a zero filter byte, then 8-bit RGB. */
export function rgbPngDataUrl(width: number, height: number, rows: Uint8Array) {
  const out = new Uint8Array(80 + Math.ceil((rows.length * 9) / 8));
  const view = new DataView(out.buffer);
  out.set(SIGNATURE, 0);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, width);
  view.setUint32(20, height);
  out[24] = 8;
  out[25] = 2;
  view.setUint32(29, crc32(out, 12, 29));
  view.setUint32(37, 0x49444154);
  out[41] = 0x78;
  out[42] = 0x01;
  let at = 43 + deflateRows(rows, width * 3 + 1, out.subarray(43));
  let a = 1;
  let b = 0;
  for (let i = 0; i < rows.length; ) {
    const end = Math.min(i + ADLER_RUN, rows.length);
    for (; i < end; i++) {
      a += rows[i]!;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  view.setUint32(at, ((b << 16) | a) >>> 0);
  at += 4;
  view.setUint32(33, at - 41);
  view.setUint32(at, crc32(out, 37, at));
  at += 4;
  view.setUint32(at, 0);
  view.setUint32(at + 4, 0x49454e44);
  view.setUint32(at + 8, crc32(out, at + 4, at + 8));
  return toDataUrl(out.subarray(0, at + 12));
}
