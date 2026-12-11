declare module 'gifenc' {
  export function GIFEncoder(): {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options?: {
        palette?: number[][];
        delay?: number;
        repeat?: number;
        transparent?: boolean;
        transparentIndex?: number;
        dispose?: number;
      }
    ): void;
    finish(): void;
    bytes(): Uint8Array;
  };
  export function quantize(
    rgba: Uint8ClampedArray | Uint8Array,
    maxColors: number,
    options?: {
      format?: 'rgb565' | 'rgb444' | 'rgba4444';
      oneBitAlpha?: boolean;
      clearAlpha?: boolean;
      clearAlphaThreshold?: number;
    }
  ): number[][];
  export function applyPalette(
    rgba: Uint8ClampedArray | Uint8Array,
    palette: number[][],
    format?: 'rgb565' | 'rgb444' | 'rgba4444'
  ): Uint8Array;
}

declare module 'gifuct-js' {
  export interface ParsedGifFrame {
    dims: { width: number; height: number; left: number; top: number };
    delay: number;
    disposalType: number;
    transparentIndex?: number;
    patch: Uint8ClampedArray;
  }
  export function parseGIF(arrayBuffer: ArrayBuffer): unknown;
  export function decompressFrames(gif: unknown, buildImagePatches: boolean): ParsedGifFrame[];
}
