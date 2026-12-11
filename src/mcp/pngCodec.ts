import zlib from 'node:zlib';

export interface RgbaBuffer {
  width: number;
  height: number;
  data: Uint8Array;
}

export type PixelPrimitive =
  | { kind: 'pixel'; x: number; y: number; color: string }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; color: string; filled?: boolean }
  | { kind: 'circle'; cx: number; cy: number; r: number; color: string; filled?: boolean }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; color: string; filled?: boolean }
  | { kind: 'line'; x0: number; y0: number; x1: number; y1: number; color: string }
  | { kind: 'clear'; x: number; y: number; w: number; h: number };

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

export function parseHexRgba(hex: string): [number, number, number, number] {
  const raw = hex.trim().replace(/^#/, '');
  if (raw === 'transparent' || raw === 'none') return [0, 0, 0, 0];
  if (raw.length === 3 || raw.length === 4) {
    const r = parseInt(raw[0] + raw[0], 16);
    const g = parseInt(raw[1] + raw[1], 16);
    const b = parseInt(raw[2] + raw[2], 16);
    const a = raw.length === 4 ? parseInt(raw[3] + raw[3], 16) : 255;
    if ([r, g, b, a].some(Number.isNaN)) return [0, 0, 0, 255];
    return [r, g, b, a];
  }
  if (raw.length === 6 || raw.length === 8) {
    const r = parseInt(raw.slice(0, 2), 16);
    const g = parseInt(raw.slice(2, 4), 16);
    const b = parseInt(raw.slice(4, 6), 16);
    const a = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) : 255;
    if ([r, g, b, a].some(Number.isNaN)) return [0, 0, 0, 255];
    return [r, g, b, a];
  }
  return [0, 0, 0, 255];
}

export function createRgbaBuffer(width: number, height: number, fillHex?: string): RgbaBuffer {
  const w = Math.max(1, Math.min(8192, Math.floor(width)));
  const h = Math.max(1, Math.min(8192, Math.floor(height)));
  if (w * h > 33_554_432) {
    throw new Error(`Image dimensions ${w}x${h} exceed maximum pixel limit`);
  }
  const data = new Uint8Array(w * h * 4);
  if (fillHex) {
    const [r, g, b, a] = parseHexRgba(fillHex);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { width: w, height: h, data };
}

export function setPixelRgba(buf: RgbaBuffer, x: number, y: number, rgba: [number, number, number, number]): void {
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= buf.width || py >= buf.height) return;
  const idx = (py * buf.width + px) * 4;
  const srcA = rgba[3] / 255;
  if (srcA <= 0) return;
  if (srcA >= 1 || buf.data[idx + 3] === 0) {
    buf.data[idx] = rgba[0];
    buf.data[idx + 1] = rgba[1];
    buf.data[idx + 2] = rgba[2];
    buf.data[idx + 3] = rgba[3];
    return;
  }
  const dstA = buf.data[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  buf.data[idx] = Math.round((rgba[0] * srcA + buf.data[idx] * dstA * (1 - srcA)) / outA);
  buf.data[idx + 1] = Math.round((rgba[1] * srcA + buf.data[idx + 1] * dstA * (1 - srcA)) / outA);
  buf.data[idx + 2] = Math.round((rgba[2] * srcA + buf.data[idx + 2] * dstA * (1 - srcA)) / outA);
  buf.data[idx + 3] = Math.round(outA * 255);
}

export function applyPrimitives(buf: RgbaBuffer, primitives: PixelPrimitive[]): void {
  for (const prim of primitives) {
    if (prim.kind === 'clear') {
      const x0 = Math.max(0, Math.floor(prim.x));
      const y0 = Math.max(0, Math.floor(prim.y));
      const x1 = Math.min(buf.width, Math.floor(prim.x + prim.w));
      const y1 = Math.min(buf.height, Math.floor(prim.y + prim.h));
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const idx = (py * buf.width + px) * 4;
          buf.data[idx] = 0;
          buf.data[idx + 1] = 0;
          buf.data[idx + 2] = 0;
          buf.data[idx + 3] = 0;
        }
      }
      continue;
    }

    const rgba = parseHexRgba(prim.color);

    if (prim.kind === 'pixel') {
      setPixelRgba(buf, prim.x, prim.y, rgba);
    } else if (prim.kind === 'rect') {
      const x0 = Math.floor(prim.x);
      const y0 = Math.floor(prim.y);
      const w = Math.floor(prim.w);
      const h = Math.floor(prim.h);
      const filled = prim.filled !== false;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          if (filled || dx === 0 || dy === 0 || dx === w - 1 || dy === h - 1) {
            setPixelRgba(buf, x0 + dx, y0 + dy, rgba);
          }
        }
      }
    } else if (prim.kind === 'circle') {
      const r = Math.max(0, Math.round(prim.r));
      const filled = prim.filled !== false;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const d2 = dx * dx + dy * dy;
          if (filled ? d2 <= r * r + 0.5 : Math.abs(Math.sqrt(d2) - r) <= 0.65) {
            setPixelRgba(buf, prim.cx + dx, prim.cy + dy, rgba);
          }
        }
      }
    } else if (prim.kind === 'ellipse') {
      const rx = Math.max(1, Math.round(prim.rx));
      const ry = Math.max(1, Math.round(prim.ry));
      const filled = prim.filled !== false;
      for (let dy = -ry; dy <= ry; dy++) {
        for (let dx = -rx; dx <= rx; dx++) {
          const norm = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
          if (filled ? norm <= 1.05 : Math.abs(norm - 1) <= 0.25) {
            setPixelRgba(buf, prim.cx + dx, prim.cy + dy, rgba);
          }
        }
      }
    } else if (prim.kind === 'line') {
      let x0 = Math.round(prim.x0);
      let y0 = Math.round(prim.y0);
      const x1 = Math.round(prim.x1);
      const y1 = Math.round(prim.y1);
      const dx = Math.abs(x1 - x0);
      const dy = -Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      while (true) {
        setPixelRgba(buf, x0, y0, rgba);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) {
          err += dy;
          x0 += sx;
        }
        if (e2 <= dx) {
          err += dx;
          y0 += sy;
        }
      }
    }
  }
}

export function renderAsciiRowsToBuffer(
  rows: string[],
  palette: Record<string, string | null>
): RgbaBuffer {
  const height = Math.max(1, Math.min(512, rows.length));
  const width = Math.max(1, Math.min(512, rows.reduce((m, r) => Math.max(m, r.length), 1)));
  const buf = createRgbaBuffer(width, height);
  for (let y = 0; y < height; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? '.';
      const hex = palette[ch];
      if (!hex) continue;
      setPixelRgba(buf, x, y, parseHexRgba(hex));
    }
  }
  return buf;
}

export function encodeRgbaToPngBuffer(buf: RgbaBuffer): Buffer {
  const { width, height, data } = buf;
  const stride = width * 4 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), rowStart + 1);
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', new Uint8Array(0));

  return Buffer.concat([sig, ihdrChunk, idatChunk, iendChunk]);
}

export function encodeRgbaToPngDataUrl(buf: RgbaBuffer): string {
  return `data:image/png;base64,${encodeRgbaToPngBuffer(buf).toString('base64')}`;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePngDataUrlToRgba(dataUrl: string): RgbaBuffer | null {
  const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const buf = Buffer.from(match[1], 'base64');
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idatParts: Buffer[] = [];

  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const payload = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR' && payload.length >= 13) {
      width = payload.readUInt32BE(0);
      height = payload.readUInt32BE(4);
      bitDepth = payload[8];
      colorType = payload[9];
    } else if (type === 'IDAT') {
      idatParts.push(payload);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  if (!width || !height || width > 2048 || height > 2048 || bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    return null;
  }

  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const scanLen = width * bpp + 1;
  if (raw.length < scanLen * height) return null;

  const pixels = new Uint8Array(width * height * 4);
  const recon = new Uint8Array(width * height * bpp);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * scanLen];
    for (let x = 0; x < width * bpp; x++) {
      const byte = raw[y * scanLen + 1 + x];
      const a = x >= bpp ? recon[y * width * bpp + x - bpp] : 0;
      const b = y > 0 ? recon[(y - 1) * width * bpp + x] : 0;
      const c = y > 0 && x >= bpp ? recon[(y - 1) * width * bpp + x - bpp] : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + Math.floor((a + b) / 2)) & 0xff;
      else if (filter === 4) val = (byte + paethPredictor(a, b, c)) & 0xff;
      recon[y * width * bpp + x] = val;
    }
    for (let px = 0; px < width; px++) {
      const dstIdx = (y * width + px) * 4;
      const srcIdx = (y * width + px) * bpp;
      pixels[dstIdx] = recon[srcIdx];
      pixels[dstIdx + 1] = recon[srcIdx + 1];
      pixels[dstIdx + 2] = recon[srcIdx + 2];
      pixels[dstIdx + 3] = bpp === 4 ? recon[srcIdx + 3] : 255;
    }
  }

  return { width, height, data: pixels };
}
