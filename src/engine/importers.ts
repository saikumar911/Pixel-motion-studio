import { decompressFrames, parseGIF } from 'gifuct-js';
import type { AnimatedFrameData } from '../types/studio';

export interface DecodedImageAsset {
  name: string;
  width: number;
  height: number;
  dataUrl: string;
}

export interface DecodedGifAsset {
  name: string;
  width: number;
  height: number;
  frames: AnimatedFrameData[];
}

export interface ParsedAsepriteInfo {
  name: string;
  width: number;
  height: number;
  frameCount: number;
  layers: Array<{ name: string; visible: boolean; opacity: number }>;
  tags: Array<{ name: string; from: number; to: number }>;
  frames: AnimatedFrameData[];
  supportedNote?: string;
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export async function importStaticImageFile(file: File): Promise<DecodedImageAsset> {
  const isSvg = file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml';
  const rawUrl = await fileToDataUrl(file);
  const img = await loadImageElement(rawUrl);

  const width = Math.max(1, img.naturalWidth || img.width || 128);
  const height = Math.max(1, img.naturalHeight || img.height || 128);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = isSvg;
  ctx.drawImage(img, 0, 0, width, height);

  return {
    name: file.name.replace(/\.[^.]+$/, ''),
    width,
    height,
    dataUrl: canvas.toDataURL('image/png'),
  };
}

export async function importGifFile(file: File): Promise<DecodedGifAsset> {
  const buffer = await file.arrayBuffer();
  const gif = parseGIF(buffer);
  const rawFrames = decompressFrames(gif, true);
  if (!rawFrames || rawFrames.length === 0) {
    const fallback = await importStaticImageFile(file);
    return {
      name: fallback.name,
      width: fallback.width,
      height: fallback.height,
      frames: [{ id: 'f_0', dataUrl: fallback.dataUrl, durationMs: 100 }],
    };
  }

  let width = 1;
  let height = 1;
  for (const rf of rawFrames) {
    width = Math.max(width, rf.dims.left + rf.dims.width);
    height = Math.max(height, rf.dims.top + rf.dims.height);
  }

  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const compCtx = compCanvas.getContext('2d')!;

  const patchCanvas = document.createElement('canvas');
  const patchCtx = patchCanvas.getContext('2d')!;

  const frames: AnimatedFrameData[] = [];
  let prevImageData: ImageData | null = null;

  for (let i = 0; i < rawFrames.length; i++) {
    const rf = rawFrames[i];
    if (rf.disposalType === 3) {
      prevImageData = compCtx.getImageData(0, 0, width, height);
    }

    patchCanvas.width = rf.dims.width;
    patchCanvas.height = rf.dims.height;
    const patchImg = patchCtx.createImageData(rf.dims.width, rf.dims.height);
    patchImg.data.set(rf.patch);
    patchCtx.putImageData(patchImg, 0, 0);

    compCtx.drawImage(patchCanvas, rf.dims.left, rf.dims.top);

    frames.push({
      id: `gif_frame_${i}`,
      dataUrl: compCanvas.toDataURL('image/png'),
      durationMs: Math.max(20, (rf.delay || 10) * 10),
    });

    if (rf.disposalType === 2) {
      compCtx.clearRect(rf.dims.left, rf.dims.top, rf.dims.width, rf.dims.height);
    } else if (rf.disposalType === 3 && prevImageData) {
      compCtx.putImageData(prevImageData, 0, 0);
    }
  }

  return {
    name: file.name.replace(/\.[^.]+$/, ''),
    width,
    height,
    frames,
  };
}

export async function sliceSpritesheet(
  imageDataUrl: string,
  opts: {
    frameWidth: number;
    frameHeight: number;
    cols: number;
    rows: number;
    margin: number;
    padding: number;
    order: 'row-major' | 'col-major';
  }
): Promise<AnimatedFrameData[]> {
  const img = await loadImageElement(imageDataUrl);
  const frames: AnimatedFrameData[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, opts.frameWidth);
  canvas.height = Math.max(1, opts.frameHeight);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const pushFrame = (r: number, c: number, idx: number) => {
    const sx = opts.margin + c * (opts.frameWidth + opts.padding);
    const sy = opts.margin + r * (opts.frameHeight + opts.padding);
    if (sx + opts.frameWidth > img.width || sy + opts.frameHeight > img.height) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, opts.frameWidth, opts.frameHeight, 0, 0, opts.frameWidth, opts.frameHeight);
    // Check if frame is completely empty
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let hasOpaque = false;
    for (let i = 3; i < px.length; i += 4) {
      if (px[i] > 0) {
        hasOpaque = true;
        break;
      }
    }
    if (hasOpaque || frames.length === 0) {
      frames.push({
        id: `sheet_${idx}`,
        dataUrl: canvas.toDataURL('image/png'),
        durationMs: 100,
      });
    }
  };

  let idx = 0;
  if (opts.order === 'row-major') {
    for (let r = 0; r < opts.rows; r++) {
      for (let c = 0; c < opts.cols; c++) {
        pushFrame(r, c, idx++);
      }
    }
  } else {
    for (let c = 0; c < opts.cols; c++) {
      for (let r = 0; r < opts.rows; r++) {
        pushFrame(r, c, idx++);
      }
    }
  }

  return frames;
}

/**
 * Auto-detect spritesheet grid dimensions by scanning transparent gutters
 */
export async function detectSpritesheetGrid(imageDataUrl: string): Promise<{ cols: number; rows: number; frameWidth: number; frameHeight: number }> {
  const img = await loadImageElement(imageDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, img.width, img.height);

  // Check common sprite divisors first
  const findSegments = (len: number, isBlank: (pos: number) => boolean) => {
    let segments = 0;
    let inContent = false;
    for (let i = 0; i < len; i++) {
      const blank = isBlank(i);
      if (!blank && !inContent) {
        segments++;
        inContent = true;
      } else if (blank && inContent) {
        inContent = false;
      }
    }
    return Math.max(1, segments);
  };

  const cols = findSegments(img.width, (x) => {
    for (let y = 0; y < img.height; y++) {
      if (data[(y * img.width + x) * 4 + 3] > 10) return false;
    }
    return true;
  });

  const rows = findSegments(img.height, (y) => {
    for (let x = 0; x < img.width; x++) {
      if (data[(y * img.width + x) * 4 + 3] > 10) return false;
    }
    return true;
  });

  return {
    cols,
    rows,
    frameWidth: Math.max(1, Math.floor(img.width / cols)),
    frameHeight: Math.max(1, Math.floor(img.height / rows)),
  };
}

/**
 * Lightweight Aseprite (.ase / .aseprite) binary parser:
 * Parses header, frames, layer chunks (0x2004), tag chunks (0x2018), palette chunks (0x2019),
 * and raw uncompressed cel pixel buffers (0x2005). Compressed zlib cels use DecompressionStream('deflate') when supported.
 */
export async function parseAsepriteFile(file: File): Promise<ParsedAsepriteInfo> {
  const buf = await file.arrayBuffer();
  const view = new DataView(buf);
  const magic = view.getUint16(4, true);
  if (magic !== 0xa5e0) {
    throw new Error('Invalid Aseprite file signature (expected 0xA5E0).');
  }

  const frameCount = view.getUint16(6, true);
  const width = view.getUint16(8, true);
  const height = view.getUint16(10, true);
  const colorDepth = view.getUint16(12, true); // 32 RGBA, 16 Grayscale, 8 Indexed

  const layers: Array<{ name: string; visible: boolean; opacity: number }> = [];
  const tags: Array<{ name: string; from: number; to: number }> = [];
  const palette: Array<[number, number, number, number]> = Array.from({ length: 256 }, () => [0, 0, 0, 255]);
  const frames: AnimatedFrameData[] = [];

  const decoder = new TextDecoder('utf-8');
  let offset = 128;

  for (let f = 0; f < frameCount && offset + 16 <= buf.byteLength; f++) {
    const frameBytes = view.getUint32(offset, true);
    const frameMagic = view.getUint16(offset + 4, true);
    if (frameMagic !== 0xf1fa) break;
    const oldChunks = view.getUint16(offset + 6, true);
    const duration = view.getUint16(offset + 8, true) || 100;
    const newChunks = view.getUint32(offset + 12, true);
    const numChunks = newChunks > 0 ? newChunks : oldChunks;

    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = width;
    frameCanvas.height = height;
    const frameCtx = frameCanvas.getContext('2d')!;

    let chunkOffset = offset + 16;
    for (let c = 0; c < numChunks && chunkOffset + 6 <= offset + frameBytes; c++) {
      const chunkSize = view.getUint32(chunkOffset, true);
      const chunkType = view.getUint16(chunkOffset + 4, true);
      const dataStart = chunkOffset + 6;

      if (chunkType === 0x2004 && dataStart + 18 <= buf.byteLength) {
        const flags = view.getUint16(dataStart, true);
        const opacity = view.getUint8(dataStart + 12);
        const nameLen = view.getUint16(dataStart + 16, true);
        const name = decoder.decode(new Uint8Array(buf, dataStart + 18, Math.min(nameLen, chunkSize - 24)));
        layers.push({ name: name || `Layer ${layers.length + 1}`, visible: (flags & 1) !== 0, opacity: opacity / 255 });
      } else if (chunkType === 0x2018 && dataStart + 10 <= buf.byteLength) {
        const numTags = view.getUint16(dataStart, true);
        let tOff = dataStart + 10;
        for (let t = 0; t < numTags && tOff + 19 <= buf.byteLength; t++) {
          const from = view.getUint16(tOff, true);
          const to = view.getUint16(tOff + 2, true);
          const nameLen = view.getUint16(tOff + 17, true);
          const name = decoder.decode(new Uint8Array(buf, tOff + 19, Math.min(nameLen, buf.byteLength - tOff - 19)));
          tags.push({ name, from, to });
          tOff += 19 + nameLen;
        }
      } else if (chunkType === 0x2019 && dataStart + 20 <= buf.byteLength) {
        const firstIdx = view.getUint32(dataStart + 4, true);
        const lastIdx = view.getUint32(dataStart + 8, true);
        let pOff = dataStart + 20;
        for (let pi = firstIdx; pi <= lastIdx && pOff + 6 <= buf.byteLength; pi++) {
          const hasName = view.getUint16(pOff, true);
          const r = view.getUint8(pOff + 2);
          const g = view.getUint8(pOff + 3);
          const b = view.getUint8(pOff + 4);
          const a = view.getUint8(pOff + 5);
          if (pi < palette.length) palette[pi] = [r, g, b, a];
          pOff += 6;
          if (hasName & 1 && pOff + 2 <= buf.byteLength) {
            const nl = view.getUint16(pOff, true);
            pOff += 2 + nl;
          }
        }
      } else if (chunkType === 0x2005 && dataStart + 16 <= buf.byteLength) {
        const cx = view.getInt16(dataStart + 2, true);
        const cy = view.getInt16(dataStart + 4, true);
        const celType = view.getUint16(dataStart + 7, true);
        if ((celType === 0 || celType === 2) && dataStart + 20 <= buf.byteLength) {
          const cw = view.getUint16(dataStart + 16, true);
          const ch = view.getUint16(dataStart + 18, true);
          const payload = new Uint8Array(buf, dataStart + 20, Math.max(0, chunkSize - 26));
          let rawPixels = payload;
          if (celType === 2 && typeof DecompressionStream !== 'undefined') {
            try {
              const ds = new DecompressionStream('deflate');
              const writer = ds.writable.getWriter();
              writer.write(payload);
              writer.close();
              const decompressed = await new Response(ds.readable).arrayBuffer();
              rawPixels = new Uint8Array(decompressed);
            } catch {
              rawPixels = new Uint8Array(0);
            }
          }
          if (cw > 0 && ch > 0 && rawPixels.length > 0) {
            const celCanvas = document.createElement('canvas');
            celCanvas.width = cw;
            celCanvas.height = ch;
            const celCtx = celCanvas.getContext('2d')!;
            const imgData = celCtx.createImageData(cw, ch);
            for (let p = 0; p < cw * ch; p++) {
              const o = p * 4;
              if (colorDepth === 32 && o + 3 < rawPixels.length) {
                imgData.data[o] = rawPixels[o];
                imgData.data[o + 1] = rawPixels[o + 1];
                imgData.data[o + 2] = rawPixels[o + 2];
                imgData.data[o + 3] = rawPixels[o + 3];
              } else if (colorDepth === 8 && p < rawPixels.length) {
                const pal = palette[rawPixels[p]] || [0, 0, 0, 0];
                imgData.data[o] = pal[0];
                imgData.data[o + 1] = pal[1];
                imgData.data[o + 2] = pal[2];
                imgData.data[o + 3] = rawPixels[p] === 0 ? 0 : pal[3];
              }
            }
            celCtx.putImageData(imgData, 0, 0);
            frameCtx.drawImage(celCanvas, cx, cy);
          }
        }
      }

      chunkOffset += Math.max(6, chunkSize);
    }

    frames.push({
      id: `ase_frame_${f}`,
      dataUrl: frameCanvas.toDataURL('image/png'),
      durationMs: duration,
    });
    offset += Math.max(16, frameBytes);
  }

  return {
    name: file.name.replace(/\.[^.]+$/, ''),
    width,
    height,
    frameCount,
    layers,
    tags,
    frames,
    supportedNote: frames.length > 0 ? undefined : 'Parsed metadata; cel pixel decoding requires RGBA or Indexed uncompressed/deflate cels.',
  };
}
