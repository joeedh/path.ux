import type { PixelRect } from "../model/layer";
import type { PixelBuffer } from "./draw";

/** The side of an undo tile, in pixels. */
export const TILE_SIZE = 64;

interface Tile {
  tx: number;
  ty: number;
  before: Uint8ClampedArray;
  after: Uint8ClampedArray | undefined;
}

/**
 * The undo record of one raster change. A tile is copied before the change first writes into
 * it, and copied again in its new state when the change ends. Undo writes the first copies
 * back and redo the second, so a redo never runs the brush again.
 */
export class TileStore {
  private _tiles = new Map<number, Tile>();

  constructor(
    readonly width: number,
    readonly height: number
  ) {}

  get size() {
    return this._tiles.size;
  }

  /** Copies every tile under `rect` that has not been copied yet. Call before writing. */
  touch(buf: PixelBuffer, rect: PixelRect) {
    const tx1 = Math.floor(rect.x1 / TILE_SIZE);
    const ty1 = Math.floor(rect.y1 / TILE_SIZE);
    const tx2 = Math.floor((rect.x2 - 1) / TILE_SIZE);
    const ty2 = Math.floor((rect.y2 - 1) / TILE_SIZE);
    const cols = Math.ceil(this.width / TILE_SIZE);

    for (let ty = ty1; ty <= ty2; ty++) {
      for (let tx = tx1; tx <= tx2; tx++) {
        const key = ty * cols + tx;
        if (!this._tiles.has(key)) {
          this._tiles.set(key, { tx, ty, before: this._read(buf, tx, ty), after: undefined });
        }
      }
    }
  }

  /** Copies every tile again in its present state. Call once the change is complete. */
  finish(buf: PixelBuffer) {
    for (const tile of this._tiles.values()) {
      tile.after = this._read(buf, tile.tx, tile.ty);
    }
  }

  /** Writes the first copies back. Returns the rectangle restored. */
  restoreBefore(buf: PixelBuffer): PixelRect | undefined {
    return this._restore(buf, (tile) => tile.before);
  }

  /** Writes the second copies back. Returns the rectangle restored. */
  restoreAfter(buf: PixelBuffer): PixelRect | undefined {
    return this._restore(buf, (tile) => tile.after);
  }

  /** The bytes both copies of every tile take. */
  memSize() {
    return this._tiles.size * TILE_SIZE * TILE_SIZE * 4 * 2;
  }

  private _bounds(tx: number, ty: number): PixelRect {
    return {
      x1: tx * TILE_SIZE,
      y1: ty * TILE_SIZE,
      x2: Math.min((tx + 1) * TILE_SIZE, this.width),
      y2: Math.min((ty + 1) * TILE_SIZE, this.height),
    };
  }

  private _read(buf: PixelBuffer, tx: number, ty: number) {
    const r = this._bounds(tx, ty);
    const rowBytes = (r.x2 - r.x1) * 4;
    const out = new Uint8ClampedArray(rowBytes * (r.y2 - r.y1));

    for (let y = r.y1; y < r.y2; y++) {
      const start = (y * buf.width + r.x1) * 4;
      out.set(buf.pixels.subarray(start, start + rowBytes), (y - r.y1) * rowBytes);
    }

    return out;
  }

  private _restore(
    buf: PixelBuffer,
    pick: (tile: Tile) => Uint8ClampedArray | undefined
  ): PixelRect | undefined {
    let out: PixelRect | undefined;

    for (const tile of this._tiles.values()) {
      const data = pick(tile);
      if (!data) {
        continue;
      }

      const r = this._bounds(tile.tx, tile.ty);
      const rowBytes = (r.x2 - r.x1) * 4;

      for (let y = r.y1; y < r.y2; y++) {
        const start = (y - r.y1) * rowBytes;
        buf.pixels.set(data.subarray(start, start + rowBytes), (y * buf.width + r.x1) * 4);
      }

      out = out
        ? {
            x1: Math.min(out.x1, r.x1),
            y1: Math.min(out.y1, r.y1),
            x2: Math.max(out.x2, r.x2),
            y2: Math.max(out.y2, r.y2),
          }
        : r;
    }

    return out;
  }
}
