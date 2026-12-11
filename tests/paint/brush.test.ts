import { describe, expect, test } from "vitest";
import { Curve1D, Vector4, type BSplineCurve, type ContextLike } from "path.ux";

import { FALLOFF_SIZE, falloffAt, sampleFalloff } from "../../paint/brush/falloff";
import { DabSpacer, dabStep } from "../../paint/brush/spacing";
import { drawDab, type PixelBuffer } from "../../paint/brush/draw";
import { blurDab, blurRadius } from "../../paint/brush/blur";
import { TILE_SIZE, TileStore } from "../../paint/brush/tiles";
import { Brush, setDefaultFalloff } from "../../paint/model/brush";
import { PaintAppState } from "../../paint/core/appstate";

// The brush engine: falloff table, dab spacing, the draw and blur dabs, and the undo tiles

function buffer(width: number, height: number): PixelBuffer {
  return { pixels: new Uint8ClampedArray(width * height * 4), width, height };
}

function pixel(buf: PixelBuffer, x: number, y: number) {
  const i = (y * buf.width + x) * 4;
  return Array.from(buf.pixels.subarray(i, i + 4));
}

const FLAT = new Float32Array(FALLOFF_SIZE).fill(1);

describe("falloff", () => {
  test("the default curve falls from 1 at the centre to 0 at the edge", () => {
    const curve = new Curve1D();
    setDefaultFalloff(curve);
    const table = sampleFalloff(curve);

    expect(table.length).toBe(FALLOFF_SIZE);
    expect(falloffAt(table, 0)).toBeCloseTo(1, 2);
    expect(falloffAt(table, 1)).toBeCloseTo(0, 2);
    for (let i = 1; i < FALLOFF_SIZE; i++) {
      expect(table[i]).toBeLessThanOrEqual(table[i - 1] + 1e-6);
    }
  });

  test("a table is clamped to 0..1 and reads 0 past the edge", () => {
    const table = sampleFalloff({ evaluate: (t: number) => 2 - 4 * t });

    expect(Math.max(...table)).toBe(1);
    expect(Math.min(...table)).toBe(0);
    expect(falloffAt(FLAT, 1.01)).toBe(0);
    expect(falloffAt(FLAT, 0.5)).toBe(1);
  });
});

describe("spacing", () => {
  test("the step is spacing times the diameter", () => {
    expect(dabStep(10, 0.15)).toBeCloseTo(3);
  });

  test("the first dab is at the press", () => {
    expect(new DabSpacer(5).add(3, 4)).toEqual([3, 4]);
  });

  test("dabs fall every step, and the remainder carries into the next segment", () => {
    const spacer = new DabSpacer(4);
    spacer.add(0, 0);

    expect(spacer.add(10, 0)).toEqual([4, 0, 8, 0]);
    // 2 pixels were left over, so the next dab is 2 pixels into this segment
    expect(spacer.add(13, 0)).toEqual([12, 0]);
    expect(spacer.add(13, 0)).toEqual([]);
    expect(spacer.add(13, 3)).toEqual([13, 3]);
  });
});

describe("draw dab", () => {
  test("an opaque dab writes the colour, and nothing outside the radius", () => {
    const buf = buffer(16, 16);
    const rect = drawDab(buf, 8, 8, { radius: 3, strength: 1, color: [1, 0, 0, 1], falloff: FLAT });

    expect(pixel(buf, 8, 8)).toEqual([255, 0, 0, 255]);
    expect(pixel(buf, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(buf, 8, 12)).toEqual([0, 0, 0, 0]);
    expect(rect).toEqual({ x1: 5, y1: 5, x2: 12, y2: 12 });
  });

  test("half strength over an opaque pixel mixes the colours in straight alpha", () => {
    const buf = buffer(4, 4);
    buf.pixels.fill(255);
    drawDab(buf, 2, 2, { radius: 1, strength: 0.5, color: [0, 0, 0, 1], falloff: FLAT });

    const [r, g, b, a] = pixel(buf, 1, 1);
    expect([r, g, b]).toEqual([128, 128, 128]);
    expect(a).toBe(255);
  });

  test("half strength over a transparent pixel keeps the colour and halves the alpha", () => {
    const buf = buffer(4, 4);
    drawDab(buf, 2, 2, { radius: 1, strength: 0.5, color: [0, 0, 1, 1], falloff: FLAT });

    expect(pixel(buf, 1, 1)).toEqual([0, 0, 255, 128]);
  });

  test("a dab off the buffer changes nothing and returns no rectangle", () => {
    const buf = buffer(4, 4);
    expect(
      drawDab(buf, -20, -20, { radius: 2, strength: 1, color: [1, 1, 1, 1], falloff: FLAT })
    ).toBeUndefined();
    expect(buf.pixels.every((v) => v === 0)).toBe(true);
  });
});

/** Fills `buf` from `colour(x, y)`, an RGBA quadruple from 0 to 255. */
function paint(buf: PixelBuffer, colour: (x: number, y: number) => number[]) {
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      buf.pixels.set(colour(x, y), (y * buf.width + x) * 4);
    }
  }
}

/**
 * The blur dab worked out directly: each pixel's premultiplied average over its window,
 * clipped to the buffer, mixed by strength and the flat falloff, and unpremultiplied.
 */
function referenceBlur(buf: PixelBuffer, x: number, y: number, radius: number, strength: number) {
  const out = buf.pixels.slice();
  const br = blurRadius(radius);
  const at = (px: number, py: number, c: number) => buf.pixels[(py * buf.width + px) * 4 + c];

  for (let py = 0; py < buf.height; py++) {
    for (let px = 0; px < buf.width; px++) {
      if (Math.hypot(px + 0.5 - x, py + 0.5 - y) / radius > 1) {
        continue;
      }

      const sum = [0, 0, 0, 0];
      let n = 0;
      for (let wy = Math.max(0, py - br); wy <= Math.min(buf.height - 1, py + br); wy++) {
        for (let wx = Math.max(0, px - br); wx <= Math.min(buf.width - 1, px + br); wx++) {
          const a = at(wx, wy, 3) / 255;
          sum[0] += at(wx, wy, 0) * a;
          sum[1] += at(wx, wy, 1) * a;
          sum[2] += at(wx, wy, 2) * a;
          sum[3] += at(wx, wy, 3);
          n++;
        }
      }

      const a0 = at(px, py, 3) / 255;
      const own = [at(px, py, 0) * a0, at(px, py, 1) * a0, at(px, py, 2) * a0, at(px, py, 3)];
      const mixed = own.map((v, c) => v + (sum[c] / n - v) * strength);
      const i = (py * buf.width + px) * 4;
      const outA = mixed[3];
      out[i + 3] = outA;
      for (let c = 0; c < 3; c++) {
        out[i + c] = outA > 0 ? (mixed[c] * 255) / outA : 0;
      }
    }
  }
  return out;
}

describe("blur dab", () => {
  test("the filter's radius is a quarter of the brush's, and at least 1", () => {
    expect(blurRadius(100)).toBe(25);
    expect(blurRadius(2)).toBe(1);
  });

  test("matches the blur worked out directly, on pixels of every colour and alpha", () => {
    const buf = buffer(40, 32);
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 256;
    paint(buf, () => [next(), next(), next(), next()]);
    const expected = referenceBlur(buf, 18.3, 14.6, 11, 0.7);

    blurDab(buf, 18.3, 14.6, { radius: 11, strength: 0.7, falloff: FLAT });

    const worst = buf.pixels.reduce((m, v, i) => Math.max(m, Math.abs(v - expected[i])), 0);
    expect(worst).toBeLessThanOrEqual(1);
  });

  test("lowers the contrast of a hard edge", () => {
    const buf = buffer(32, 32);
    paint(buf, (x) => (x < 16 ? [0, 0, 0, 255] : [255, 255, 255, 255]));

    blurDab(buf, 16, 16, { radius: 8, strength: 1, falloff: FLAT });

    const left = pixel(buf, 15, 16)[0];
    const right = pixel(buf, 16, 16)[0];
    expect(left).toBeGreaterThan(0);
    expect(right).toBeLessThan(255);
    expect(right - left).toBeLessThan(255 / 4);
  });

  test("leaves a flat area unchanged", () => {
    const buf = buffer(32, 32);
    paint(buf, () => [100, 150, 200, 128]);
    const before = buf.pixels.slice();

    blurDab(buf, 16, 16, { radius: 8, strength: 1, falloff: FLAT });

    expect(buf.pixels.every((v, i) => v === before[i])).toBe(true);
  });

  test("keeps a transparent area transparent, and spreads colour into it without darkening", () => {
    const buf = buffer(32, 32);
    paint(buf, (x) => (x < 16 ? [0, 0, 0, 0] : [255, 0, 0, 255]));

    blurDab(buf, 16, 16, { radius: 12, strength: 1, falloff: FLAT });

    // farther from the edge than the filter's radius, nothing reaches
    expect(pixel(buf, 8, 16)).toEqual([0, 0, 0, 0]);
    // near the edge the red gains alpha, and keeps its full colour
    const [r, g, b, a] = pixel(buf, 14, 16);
    expect(a).toBeGreaterThan(0);
    expect([r, g, b]).toEqual([255, 0, 0]);
  });

  test("a dab off the buffer changes nothing and returns no rectangle", () => {
    const buf = buffer(4, 4);
    expect(blurDab(buf, -20, -20, { radius: 2, strength: 1, falloff: FLAT })).toBeUndefined();
    expect(buf.pixels.every((v) => v === 0)).toBe(true);
  });
});

describe("tile store", () => {
  test("restores the first copy on undo and the second on redo", () => {
    const buf = buffer(100, 70);
    buf.pixels.fill(10);
    const original = buf.pixels.slice();
    const tiles = new TileStore(buf.width, buf.height);

    const rect = { x1: 60, y1: 60, x2: 70, y2: 70 };
    tiles.touch(buf, rect);
    buf.pixels.fill(200, (65 * 100 + 65) * 4, (65 * 100 + 66) * 4);
    tiles.finish(buf);
    const after = buf.pixels.slice();

    // the rectangle crosses four tiles, the right and bottom ones cut short by the edge
    expect(tiles.size).toBe(4);
    expect(tiles.memSize()).toBe(4 * TILE_SIZE * TILE_SIZE * 4 * 2);

    tiles.restoreBefore(buf);
    expect(buf.pixels).toEqual(original);

    tiles.restoreAfter(buf);
    expect(buf.pixels).toEqual(after);
  });

  test("a tile is copied once, before its first change", () => {
    const buf = buffer(64, 64);
    const tiles = new TileStore(64, 64);

    tiles.touch(buf, { x1: 0, y1: 0, x2: 4, y2: 4 });
    buf.pixels[0] = 99;
    tiles.touch(buf, { x1: 0, y1: 0, x2: 4, y2: 4 });
    buf.pixels[0] = 150;
    tiles.finish(buf);

    tiles.restoreBefore(buf);
    expect(buf.pixels[0]).toBe(0);
  });
});

describe("a brush's colour and falloff are its own (F19)", () => {
  /** A falloff unlike the default: a straight fall from 1 to 0. */
  function linear() {
    const curve = new Curve1D();
    setDefaultFalloff(curve);
    const spline = curve.generators.active as unknown as BSplineCurve;
    spline.points[1].co.loadXY(1 / 3, 2 / 3);
    spline.points[2].co.loadXY(2 / 3, 1 / 3);
    spline.updateKnots();
    spline.update();
    return curve;
  }

  test("an assigned colour is copied in, and a later change of the source does not reach it", () => {
    const brush = new Brush();
    const own = brush.color;
    const source = new Vector4([1, 0.5, 0.25, 1]);

    brush.color = source;
    expect(brush.color).toBe(own);
    expect(Array.from(brush.color)).toEqual([1, 0.5, 0.25, 1]);

    source[0] = 0;
    expect(brush.color[0]).toBe(1);
  });

  test("an assigned falloff is copied in, and a later change of the source does not reach it", () => {
    const brush = new Brush();
    const own = brush.falloff;
    const source = linear();

    brush.falloff = source;
    expect(brush.falloff).toBe(own);
    expect(brush.falloff.equals(source)).toBe(true);

    const spline = source.generators.active as unknown as BSplineCurve;
    spline.points[1].co.loadXY(0.5, 0.1);
    expect(brush.falloff.equals(source)).toBe(false);
  });

  test("a write through the data API copies, and the text terms follow the value", () => {
    const state = new PaintAppState();
    const ctx = state.ctx as unknown as ContextLike;
    const brush = state.tools.brush;
    const path = `tools.brushes[${brush.id}]`;
    const colorText = state.api.getValue(ctx, `${path}.colorText`);
    const falloffText = state.api.getValue(ctx, `${path}.falloffText`);

    const color = new Vector4([0, 1, 0, 1]);
    state.api.setValue(ctx, `${path}.color`, color);
    color[0] = 1;
    expect(Array.from(brush.color)).toEqual([0, 1, 0, 1]);
    expect(state.api.getValue(ctx, "tools.brush.colorText")).toBe("0,1,0,1");
    expect(state.api.getValue(ctx, "tools.brush.colorText")).not.toBe(colorText);

    state.api.setValue(ctx, `${path}.falloff`, linear());
    expect(state.api.getValue(ctx, `${path}.falloffText`)).not.toBe(falloffText);
    expect(brush.falloff.equals(linear())).toBe(true);
  });
});
