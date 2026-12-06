import { describe, expect, test } from "vitest";

import { RasterLayer, rasterPixelHash } from "../../paint/model/layer";

describe("rasterPixelHash", () => {
  test("equal bytes hash equally, and one changed byte changes the hash", () => {
    const a = new RasterLayer(64, 32);
    const b = new RasterLayer(64, 32);
    for (let i = 0; i < a.pixels.length; i++) {
      a.pixels[i] = b.pixels[i] = (i * 31) & 255;
    }
    expect(rasterPixelHash(a)).toBe(rasterPixelHash(b));
    expect(a.pixelHash()).toBe(rasterPixelHash(a));

    // the alpha byte sits in the high bits of a word, where a weak mix would lose it
    const before = rasterPixelHash(a);
    a.pixels[a.pixels.length - 1] ^= 0x80;
    expect(rasterPixelHash(a)).not.toBe(before);

    a.pixels[a.pixels.length - 1] ^= 0x80;
    expect(rasterPixelHash(a)).toBe(before);
  });

  test("blank layers of different byte lengths hash differently", () => {
    expect(rasterPixelHash(new RasterLayer(4, 4))).not.toBe(rasterPixelHash(new RasterLayer(2, 4)));
  });

  test("bytes that differ only by trailing zeros hash differently, through the length", () => {
    // a zero tail byte mixes in as nothing, so only the length tells these two apart
    expect(hashOf([1, 2, 3, 4])).not.toBe(hashOf([1, 2, 3, 4, 0]));
    expect(hashOf([1, 2, 3, 4, 0])).not.toBe(hashOf([1, 2, 3, 4, 0, 0]));
  });

  test("matches MurmurHash3 x86_32 with seed 0, tail bytes included", () => {
    const bytes = (text: string) => Array.from(new TextEncoder().encode(text));

    expect(hashOf(bytes("hello"))).toBe(0x248bfa47);
    expect(hashOf([])).toBe(0);
    for (const text of ["a", "ab", "abc", "abcd", "hello, world", "The quick brown fox"]) {
      expect(hashOf(bytes(text))).toBe(referenceMurmur3(bytes(text)));
    }
  });

  test("an unaligned view hashes as its aligned copy does", () => {
    const layer = new RasterLayer(8, 8);
    for (let i = 0; i < layer.pixels.length; i++) {
      layer.pixels[i] = i & 255;
    }
    const expected = rasterPixelHash(layer);

    const backing = new Uint8ClampedArray(layer.pixels.length + 1);
    backing.set(layer.pixels, 1);
    layer.pixels = backing.subarray(1);
    expect(rasterPixelHash(layer)).toBe(expected);
  });
});

function hashOf(bytes: number[]) {
  const layer = new RasterLayer();
  layer.pixels = new Uint8ClampedArray(bytes);
  return rasterPixelHash(layer);
}

/** MurmurHash3 x86_32, seed 0, one byte at a time as the reference describes it. */
function referenceMurmur3(bytes: number[]) {
  const c1 = 0xcc9e2d51;
  const c2 = 0x1b873593;
  const rotl = (x: number, r: number) => (x << r) | (x >>> (32 - r));
  const blocks = Math.floor(bytes.length / 4);
  let h = 0;

  for (let b = 0; b < blocks; b++) {
    const i = b * 4;
    let k = bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
    k = Math.imul(rotl(Math.imul(k, c1), 15), c2);
    h = rotl(h ^ k, 13);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }

  const rest = bytes.length & 3;
  if (rest > 0) {
    const i = blocks * 4;
    let k = 0;
    if (rest === 3) k ^= bytes[i + 2] << 16;
    if (rest >= 2) k ^= bytes[i + 1] << 8;
    k ^= bytes[i];
    h ^= Math.imul(rotl(Math.imul(k, c1), 15), c2);
  }

  h ^= bytes.length;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
