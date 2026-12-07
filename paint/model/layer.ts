import { simple, nstructjs, type DataAPI, type DataStruct } from "path.ux";

import type { Shape, ShapeOwner } from "./shape";

/** The kinds of layer, as the `layer.add` command and the Layers editor name them. */
export const LayerTypes = {
  RASTER: 0,
  VECTOR: 1,
} as const;

/** A rectangle in document pixels. `x1` and `y1` are inside it; `x2` and `y2` are the first column and row past it. */
export interface PixelRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** The base of every layer. Not used on its own: a document holds its subclasses. */
export class Layer extends simple.DataModel {
  static STRUCT = `
paint.Layer {
  id      : int;
  name    : string;
  visible : bool;
  locked  : bool;
  opacity : double;
}
`;

  id = -1;
  name = "Layer";
  visible = true;
  locked = false;
  opacity = 1.0;

  /** Raised by every change, so a reader can tell the layer changed without comparing it. */
  revision = 0;

  get layerType(): number {
    throw new Error("Layer is a base class");
  }

  /** True when the layer holds nothing to show: each kind of layer says what that means. */
  get isEmpty(): boolean {
    return false;
  }

  /** A copy with the same contents and the given id. */
  copy(id: number): Layer {
    const ret = new (this.constructor as new () => Layer)();
    this.copyTo(ret);
    ret.id = id;
    return ret;
  }

  copyTo(b: Layer) {
    b.name = this.name;
    b.visible = this.visible;
    b.locked = this.locked;
    b.opacity = this.opacity;
  }

  /** Subclasses inherit this, so each layer class's struct carries these fields. */
  static defineAPI(_api: DataAPI, st: DataStruct) {
    st.int("id", "id", "Id").readOnly();
    st.string("name", "name", "Name");
    st.bool("visible", "visible", "Visible");
    st.bool("locked", "locked", "Locked");
    st.float("opacity", "opacity", "Opacity").range(0, 1).step(0.05).decimalPlaces(2).noUnits();
    st.int("revision", "revision", "Revision").readOnly();
    st.int("layerType", "layerType", "Type").readOnly();
    return st;
  }
}
simple.DataModel.register(Layer);

/** A layer of pixels the size of its document: RGBA bytes with straight alpha. */
export class RasterLayer extends Layer {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.RasterLayer {
  pixels : arraybuffer(byte);
}
`
  );

  pixels: Uint8ClampedArray;

  /** The part of the layer changed since the render layer last read it, or undefined. */
  dirty: PixelRect | undefined;

  // isEmpty's last answer, good while the pixels and the revision are the same
  private _emptyAt: { pixels: Uint8ClampedArray; revision: number; empty: boolean } | undefined;

  constructor(width = 0, height = 0) {
    super();
    this.name = "Raster";
    this.pixels = new Uint8ClampedArray(width * height * 4);
  }

  get layerType() {
    return LayerTypes.RASTER;
  }

  copyTo(b: Layer) {
    super.copyTo(b);
    if (b instanceof RasterLayer) {
      b.pixels = new Uint8ClampedArray(this.pixels);
    }
  }

  /** Grows the dirty rectangle and raises the revision. */
  markDirty(rect: PixelRect) {
    const d = this.dirty;
    if (d) {
      d.x1 = Math.min(d.x1, rect.x1);
      d.y1 = Math.min(d.y1, rect.y1);
      d.x2 = Math.max(d.x2, rect.x2);
      d.y2 = Math.max(d.y2, rect.y2);
    } else {
      this.dirty = { ...rect };
    }
    this.revision++;
  }

  /**
   * True when every pixel is clear (alpha 0). Every pixel write marks the layer dirty, which raises
   * the revision, and a load replaces the array, so the answer is scanned again only after either.
   */
  get isEmpty(): boolean {
    const at = this._emptyAt;
    if (at?.pixels === this.pixels && at.revision === this.revision) {
      return at.empty;
    }
    let empty = true;
    for (let i = 3; i < this.pixels.length; i += 4) {
      if (this.pixels[i] !== 0) {
        empty = false;
        break;
      }
    }
    this._emptyAt = { pixels: this.pixels, revision: this.revision, empty };
    return empty;
  }

  /** Marks the whole layer changed. */
  markAllDirty(width: number, height: number) {
    this.markDirty({ x1: 0, y1: 0, x2: width, y2: height });
  }

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
    // the reader gives a Uint8Array, often a view into the file's buffer
    this.pixels = new Uint8ClampedArray(this.pixels);
  }

  /** A hash of this layer's pixels. See `rasterPixelHash`. */
  pixelHash(): number {
    return rasterPixelHash(this);
  }
}
simple.DataModel.register(RasterLayer);

/**
 * A 32-bit hash of a raster layer's pixel bytes: MurmurHash3 over the RGBA words, with the
 * byte length mixed in. Two layers with equal bytes hash equally; it reads every byte, so a
 * cancel that restores the pixels gives the hash back while `revision` keeps rising.
 */
export function rasterPixelHash(layer: RasterLayer): number {
  const bytes = layer.pixels;
  const count = bytes.length >>> 2;
  // a view needs a 4-byte aligned offset; a layer's own array always has one
  const words =
    bytes.byteOffset % 4 === 0
      ? new Uint32Array(bytes.buffer, bytes.byteOffset, count)
      : new Uint32Array(bytes.slice(0, count * 4).buffer);

  let h = 0;
  const mix = (k: number) => {
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    h ^= Math.imul(k, 0x1b873593);
  };

  for (let i = 0; i < count; i++) {
    mix(words[i]);
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }

  let tail = 0;
  for (let i = bytes.length - 1; i >= count * 4; i--) {
    tail = (tail << 8) | bytes[i];
  }
  if (bytes.length % 4 !== 0) {
    mix(tail);
  }

  h ^= bytes.length;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A layer of shapes, drawn bottom first. Every shape it holds names it as its owner. */
export class VectorLayer extends Layer implements ShapeOwner {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.VectorLayer {
  shapes : array(abstract(paint.Shape));
}
`
  );

  shapes: Shape[] = [];

  constructor() {
    super();
    this.name = "Vector";
  }

  /** True when the layer holds no shape. */
  get isEmpty(): boolean {
    return this.shapes.length === 0;
  }

  get layerType() {
    return LayerTypes.VECTOR;
  }

  shapeChanged() {
    this.revision++;
  }

  getShape(id: number): Shape | undefined {
    return this.shapes.find((shape) => shape.id === id);
  }

  indexOfShape(id: number) {
    return this.shapes.findIndex((shape) => shape.id === id);
  }

  /** Puts `shape` at `index`, or on top. */
  insertShape(shape: Shape, index = this.shapes.length) {
    shape.owner = this;
    this.shapes.splice(Math.min(Math.max(index, 0), this.shapes.length), 0, shape);
    this.revision++;
  }

  /** Takes a shape out, and returns it with the place it held. */
  removeShape(id: number): { shape: Shape; index: number } | undefined {
    const index = this.indexOfShape(id);
    if (index < 0) {
      return undefined;
    }
    const [shape] = this.shapes.splice(index, 1);
    shape.owner = undefined;
    this.revision++;
    return { shape, index };
  }

  /** Puts the shapes in the order of `ids`. A shape the list leaves out keeps its place at the end. */
  setOrder(ids: number[]) {
    const byId = new Map(this.shapes.map((shape) => [shape.id, shape]));
    const ordered = ids.flatMap((id) => byId.get(id) ?? []);
    const rest = this.shapes.filter((shape) => !ids.includes(shape.id));
    this.shapes = [...ordered, ...rest];
    this.revision++;
  }

  /** The top shape that (x, y) touches, allowing `tolerance` document pixels. */
  hitTest(x: number, y: number, tolerance: number): Shape | undefined {
    for (let i = this.shapes.length - 1; i >= 0; i--) {
      if (this.shapes[i].hitTest(x, y, tolerance)) {
        return this.shapes[i];
      }
    }
    return undefined;
  }

  /** Copies the layer. The copies of its shapes keep their ids, so callers give them new ones. */
  copyTo(b: Layer) {
    super.copyTo(b);
    if (b instanceof VectorLayer) {
      b.shapes = [];
      for (const shape of this.shapes) {
        b.insertShape(shape.copy(shape.id));
      }
    }
  }

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
    for (const shape of this.shapes) {
      shape.owner = this;
    }
  }
}
simple.DataModel.register(VectorLayer);
