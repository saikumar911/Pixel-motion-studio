import type { DepthDisplacementConfig, PixelShaderSettings } from '../types/studio';
import { processPixelBuffer } from './pixelPipeline';

export interface PixelWorkerRequest {
  id: number;
  srcData: ArrayBuffer;
  width: number;
  height: number;
  shader: PixelShaderSettings;
  paletteColors: string[];
  timeSec: number;
  depthConfig?: DepthDisplacementConfig;
  depthData?: ArrayBuffer;
}

export interface PixelWorkerResponse {
  id: number;
  data: ArrayBuffer;
  width: number;
  height: number;
}

// Worker runtime handler when loaded as a Web Worker
if (typeof self !== 'undefined' && typeof window === 'undefined') {
  self.onmessage = (event: MessageEvent<PixelWorkerRequest>) => {
    const req = event.data;
    const src = new Uint8ClampedArray(req.srcData);
    const depth = req.depthData ? new Uint8ClampedArray(req.depthData) : undefined;
    const res = processPixelBuffer(
      src,
      req.width,
      req.height,
      req.shader,
      req.paletteColors,
      req.timeSec,
      req.depthConfig,
      depth
    );
    const copy = res.data.slice().buffer;
    (self as unknown as Worker).postMessage(
      { id: req.id, data: copy, width: res.width, height: res.height } satisfies PixelWorkerResponse,
      [copy]
    );
  };
}

class PixelWorkerPool {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, (res: { data: Uint8ClampedArray; width: number; height: number }) => void>();

  private ensureWorker(): Worker | null {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;
    try {
      this.worker = new Worker(new URL('./pixelWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev: MessageEvent<PixelWorkerResponse>) => {
        const cb = this.pending.get(ev.data.id);
        if (cb) {
          this.pending.delete(ev.data.id);
          cb({
            data: new Uint8ClampedArray(ev.data.data),
            width: ev.data.width,
            height: ev.data.height,
          });
        }
      };
      this.worker.onerror = () => {
        this.worker = null;
      };
      return this.worker;
    } catch {
      return null;
    }
  }

  async processAsync(
    srcData: Uint8ClampedArray,
    width: number,
    height: number,
    shader: PixelShaderSettings,
    paletteColors: string[],
    timeSec: number,
    depthConfig?: DepthDisplacementConfig,
    depthData?: Uint8ClampedArray
  ): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
    // Use synchronous fast path for small sprites (< 128x128) to avoid worker serialization overhead
    if (width * height <= 16384) {
      return processPixelBuffer(srcData, width, height, shader, paletteColors, timeSec, depthConfig, depthData);
    }

    const w = this.ensureWorker();
    if (!w) {
      return processPixelBuffer(srcData, width, height, shader, paletteColors, timeSec, depthConfig, depthData);
    }

    const id = this.nextId++;
    const srcCopy = srcData.slice().buffer;
    const depthCopy = depthData ? depthData.slice().buffer : undefined;

    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      const transfer: Transferable[] = [srcCopy];
      if (depthCopy) transfer.push(depthCopy);
      w.postMessage(
        {
          id,
          srcData: srcCopy,
          width,
          height,
          shader,
          paletteColors,
          timeSec,
          depthConfig,
          depthData: depthCopy,
        } satisfies PixelWorkerRequest,
        transfer
      );
    });
  }
}

export const pixelWorkerPool = new PixelWorkerPool();
