import type { PixelRect } from "../model/layer";
import { dabRect, type PixelBuffer } from "./draw";
import { falloffAt } from "./falloff";

/** The strength and falloff of a blur dab. */
export interface BlurDabSettings {
  radius: number;
  strength: number;
  falloff: Float32Array;
}

/** The box filter's radius for a brush of `radius`: a quarter of it, and at least 1. */
export function blurRadius(radius: number): number {
  return Math.max(1, Math.round(radius / 4));
}

/** Scratch arrays kept between dabs, so a stroke does not allocate per dab. */
const scratch = {
  source: new Float32Array(0),
  rows  : new Float32Array(0),
};

function scratchArray(name: keyof typeof scratch, length: number): Float32Array {
  if (scratch[name].length < length) {
    scratch[name] = new Float32Array(length);
  }
  return scratch[name];
}

/**
 * Blurs the pixels under the dab. The dab's rectangle and a margin of the filter's radius
 * are copied into a scratch buffer in premultiplied alpha and blurred with a separable box
 * filter; each pixel then becomes `mix(original, blurred, strength × weight)`. Returns the
 * rectangle it may have changed.
 */
export function blurDab(
  buf: PixelBuffer,
  x: number,
  y: number,
  s: BlurDabSettings
): PixelRect | undefined {
  const radius = Math.max(s.radius, 0.5);
  const rect = dabRect(buf, x, y, radius);
  if (!rect) {
    return undefined;
  }

  const br = blurRadius(radius);
  const { pixels, width } = buf;

  // the source: the dab's rectangle with a margin of br, clipped to the buffer
  const sx1 = Math.max(0, rect.x1 - br);
  const sy1 = Math.max(0, rect.y1 - br);
  const sx2 = Math.min(buf.width, rect.x2 + br);
  const sy2 = Math.min(buf.height, rect.y2 + br);
  const sw = sx2 - sx1;
  const sh = sy2 - sy1;

  const source = scratchArray("source", sw * sh * 4);
  for (let py = sy1; py < sy2; py++) {
    let o = (py - sy1) * sw * 4;
    let i = (py * width + sx1) * 4;
    for (let px = sx1; px < sx2; px++, i += 4, o += 4) {
      const a = pixels[i + 3] / 255;
      source[o] = pixels[i] * a;
      source[o + 1] = pixels[i + 1] * a;
      source[o + 2] = pixels[i + 2] * a;
      source[o + 3] = pixels[i + 3];
    }
  }

  // horizontal pass: every source row, for the dab's columns only
  const rw = rect.x2 - rect.x1;
  const rows = scratchArray("rows", rw * sh * 4);
  for (let row = 0; row < sh; row++) {
    const base = row * sw * 4;
    for (let c = 0; c < 4; c++) {
      let lo = Math.max(0, rect.x1 - br - sx1);
      let hi = Math.min(sw - 1, rect.x1 + br - sx1);
      let sum = 0;
      for (let k = lo; k <= hi; k++) {
        sum += source[base + k * 4 + c];
      }

      for (let px = rect.x1; px < rect.x2; px++) {
        rows[(row * rw + (px - rect.x1)) * 4 + c] = sum / (hi - lo + 1);

        // slide the window one pixel to the right
        const nextLo = Math.max(0, px + 1 - br - sx1);
        const nextHi = Math.min(sw - 1, px + 1 + br - sx1);
        if (nextHi > hi) {
          sum += source[base + nextHi * 4 + c];
        }
        if (nextLo > lo) {
          sum -= source[base + lo * 4 + c];
        }
        lo = nextLo;
        hi = nextHi;
      }
    }
  }

  // vertical pass down each of the dab's columns, mixed into the layer as it goes
  const strength = s.strength;
  for (let col = 0; col < rw; col++) {
    const px = rect.x1 + col;
    const sums = [0, 0, 0, 0];
    let lo = Math.max(0, rect.y1 - br - sy1);
    let hi = Math.min(sh - 1, rect.y1 + br - sy1);
    for (let k = lo; k <= hi; k++) {
      const j = (k * rw + col) * 4;
      sums[0] += rows[j];
      sums[1] += rows[j + 1];
      sums[2] += rows[j + 2];
      sums[3] += rows[j + 3];
    }

    for (let py = rect.y1; py < rect.y2; py++) {
      const d = Math.hypot(px + 0.5 - x, py + 0.5 - y) / radius;
      const w = d > 1 ? 0 : strength * falloffAt(s.falloff, d);

      if (w > 0) {
        const n = hi - lo + 1;
        const o = ((py - sy1) * sw + (px - sx1)) * 4;
        const outA = mix(source[o + 3], sums[3] / n, w);

        const i = (py * width + px) * 4;
        if (outA <= 0) {
          pixels[i] = pixels[i + 1] = pixels[i + 2] = pixels[i + 3] = 0;
        } else {
          // back from premultiplied: colour × 255 / alpha
          const unmul = 255 / outA;
          pixels[i] = mix(source[o], sums[0] / n, w) * unmul;
          pixels[i + 1] = mix(source[o + 1], sums[1] / n, w) * unmul;
          pixels[i + 2] = mix(source[o + 2], sums[2] / n, w) * unmul;
          pixels[i + 3] = outA;
        }
      }

      // slide the window one row down
      const nextLo = Math.max(0, py + 1 - br - sy1);
      const nextHi = Math.min(sh - 1, py + 1 + br - sy1);
      if (nextHi > hi) {
        const j = (nextHi * rw + col) * 4;
        sums[0] += rows[j];
        sums[1] += rows[j + 1];
        sums[2] += rows[j + 2];
        sums[3] += rows[j + 3];
      }
      if (nextLo > lo) {
        const j = (lo * rw + col) * 4;
        sums[0] -= rows[j];
        sums[1] -= rows[j + 1];
        sums[2] -= rows[j + 2];
        sums[3] -= rows[j + 3];
      }
      lo = nextLo;
      hi = nextHi;
    }
  }

  return rect;
}

function mix(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
