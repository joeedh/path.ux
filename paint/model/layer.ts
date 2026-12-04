import { simple, nstructjs, type DataAPI, type DataStruct } from "path.ux";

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

  /** Marks the whole layer changed. */
  markAllDirty(width: number, height: number) {
    this.markDirty({ x1: 0, y1: 0, x2: width, y2: height });
  }

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
    // the reader gives a Uint8Array, often a view into the file's buffer
    this.pixels = new Uint8ClampedArray(this.pixels);
  }
}
simple.DataModel.register(RasterLayer);
