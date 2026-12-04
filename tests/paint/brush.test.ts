import { describe, expect, test } from "vitest";
import { Curve1D } from "path.ux";

import { FALLOFF_SIZE, falloffAt, sampleFalloff } from "../../paint/brush/falloff";
import { DabSpacer, dabStep } from "../../paint/brush/spacing";
import { drawDab, type PixelBuffer } from "../../paint/brush/draw";
import { TILE_SIZE, TileStore } from "../../paint/brush/tiles";
import { setDefaultFalloff } from "../../paint/model/brush";

// The brush engine: falloff table, dab spacing, the draw dab and the undo tiles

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
