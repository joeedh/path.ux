import type { PixelRect } from "../model/layer";
import { falloffAt } from "./falloff";

/** The pixels a dab may write: RGBA with straight alpha, `width × height × 4` bytes. */
export interface PixelBuffer {
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
}

/** The colour and opacity of a draw dab. `color` is RGBA from 0 to 1. */
export interface DrawDabSettings {
  radius: number;
  strength: number;
  color: Iterable<number>;
  falloff: Float32Array;
}

/**
 * The pixels a circle of `radius` at (x, y) can touch, clipped to the buffer, or undefined
 * when it misses the buffer.
 */
export function dabRect(buf: PixelBuffer, x: number, y: number, radius: number) {
  const rect: PixelRect = {
    x1: Math.max(0, Math.floor(x - radius)),
    y1: Math.max(0, Math.floor(y - radius)),
    x2: Math.min(buf.width, Math.ceil(x + radius) + 1),
    y2: Math.min(buf.height, Math.ceil(y + radius) + 1),
  };

  return rect.x1 < rect.x2 && rect.y1 < rect.y2 ? rect : undefined;
}

/**
 * Composites the brush colour over each pixel under the dab, in straight alpha, with alpha
 * `strength × weight × colour alpha`. Returns the rectangle it may have changed.
 */
export function drawDab(
  buf: PixelBuffer,
  x: number,
  y: number,
  s: DrawDabSettings
): PixelRect | undefined {
  const radius = Math.max(s.radius, 0.5);
  const rect = dabRect(buf, x, y, radius);
  if (!rect) {
    return undefined;
  }

  const { pixels, width } = buf;
  const [r, gr, b, ca] = s.color;
  const cr = r * 255;
  const cg = gr * 255;
  const cb = b * 255;
  const alpha = s.strength * ca;

  for (let py = rect.y1; py < rect.y2; py++) {
    for (let px = rect.x1; px < rect.x2; px++) {
      // pixel centres sit at half pixels
      const d = Math.hypot(px + 0.5 - x, py + 0.5 - y) / radius;
      if (d > 1) {
        continue;
      }

      const a = alpha * falloffAt(s.falloff, d);
      if (a <= 0) {
        continue;
      }

      const i = (py * width + px) * 4;
      const da = pixels[i + 3] / 255;
      const outA = a + da * (1 - a);
      const keep = (da * (1 - a)) / outA;
      const add = a / outA;

      pixels[i] = cr * add + pixels[i] * keep;
      pixels[i + 1] = cg * add + pixels[i + 1] * keep;
      pixels[i + 2] = cb * add + pixels[i + 2] * keep;
      pixels[i + 3] = outA * 255;
    }
  }

  return rect;
}
