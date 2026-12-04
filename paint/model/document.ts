import { simple, nstructjs, Vector4, type DataAPI, type DataStruct } from "path.ux";
import { Layer, RasterLayer } from "./layer";

export const DEFAULT_WIDTH = 1024;
export const DEFAULT_HEIGHT = 768;

/** One entry of the shape selection as the data API shows it: the selected shape's id. */
export class SelectedShape {
  constructor(readonly id: number) {}
}

/**
 * The picture: its size, its background and its layers, bottom first. Ids are unique in
 * the document and never reused. `activeLayer` and the shape selection are written only
 * by `setActiveLayer` and `setSelection`.
 */
export class PaintDocument extends simple.DataModel {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.PaintDocument {
  width       : int;
  height      : int;
  background  : vec4;
  layers      : array(abstract(paint.Layer));
  activeLayer : int;
  selection   : array(int);
  activeShape : int;
  idgen       : int;
}
`
  );

  width: number;
  height: number;
  background = new Vector4([1, 1, 1, 1]);
  layers: Layer[] = [];
  activeLayer = -1;
  selection: number[] = [];
  activeShape = -1;
  idgen = 1;

  constructor(width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT) {
    super();
    this.width = width;
    this.height = height;
  }

  /** A new document with one empty raster layer, active. */
  static create(width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT) {
    const doc = new PaintDocument(width, height);
    const layer = doc.makeRasterLayer();
    layer.name = "Background";
    doc.layers.push(layer);
    doc.setActiveLayer(layer.id);
    return doc;
  }

  /** The next unused id. */
  newId() {
    return this.idgen++;
  }

  /** Makes sure `newId` never hands out `id`, for an op that makes the same id again on redo. */
  reserveId(id: number) {
    this.idgen = Math.max(this.idgen, id + 1);
  }

  /** A raster layer of this document's size, not yet added. */
  makeRasterLayer(id = this.newId()) {
    this.reserveId(id);
    const layer = new RasterLayer(this.width, this.height);
    layer.id = id;
    return layer;
  }

  getLayer(id: number): Layer | undefined {
    return this.layers.find((layer) => layer.id === id);
  }

  get active(): Layer | undefined {
    return this.getLayer(this.activeLayer);
  }

  /** The one writer of `activeLayer`. Clears the shape selection, which holds shapes of the active layer only. */
  setActiveLayer(id: number) {
    if (id !== this.activeLayer) {
      this.setSelection([], -1);
    }
    this.activeLayer = id;
  }

  /** The one writer of the shape selection. */
  setSelection(ids: Iterable<number>, active = -1) {
    this.selection = Array.from(ids);
    this.activeShape = active;
  }

  /** The reason a raster layer's pixels do not fit this document, or undefined when every one fits. */
  checkPixels(): string | undefined {
    const size = this.width * this.height * 4;
    for (const layer of this.layers) {
      if (layer instanceof RasterLayer && layer.pixels.length !== size) {
        return `layer "${layer.name}" holds ${layer.pixels.length} bytes where ${size} were expected`;
      }
    }
    return undefined;
  }

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
    this.selection = Array.from(this.selection);
  }

  static defineAPI(api: DataAPI, st: DataStruct) {
    st.int("width", "width", "Width").readOnly();
    st.int("height", "height", "Height").readOnly();
    st.color4("background", "background", "Background");
    st.int("activeLayer", "activeLayer", "Active Layer").readOnly();
    st.int("activeShape", "activeShape", "Active Shape").readOnly();

    // the shape selection: its size, and one entry a selected id (doc.selection[7].id)
    st.int("", "selectionCount", "Selected Shapes")
      .customGet<PaintDocument>(function () {
        return this.dataref.selection.length;
      })
      .readOnly();

    const selected = api.mapStruct(SelectedShape, true);
    selected.int("id", "id", "Shape").readOnly();
    st.list<PaintDocument | undefined, number, SelectedShape | undefined>("", "selection", {
      getStruct() {
        return selected;
      },
      get(_api: DataAPI, doc: PaintDocument, key: number) {
        return doc.selection.includes(key) ? new SelectedShape(key) : undefined;
      },
      getKey(_api: DataAPI, _doc: PaintDocument, entry: SelectedShape | undefined) {
        return entry?.id;
      },
      getActive(_api: DataAPI, doc: PaintDocument) {
        return doc.activeShape >= 0 ? new SelectedShape(doc.activeShape) : undefined;
      },
      getIter(_api: DataAPI, doc: PaintDocument) {
        return doc.selection.map((id) => new SelectedShape(id));
      },
      getLength(_api: DataAPI, doc: PaintDocument) {
        return doc.selection.length;
      },
    });

    const layers = st.list<PaintDocument | undefined, number, Layer | undefined>("", "layers", {
      getStruct(api: DataAPI, doc: PaintDocument | undefined, key: number) {
        const layer = doc?.getLayer(key);
        return api.mapStruct((layer?.constructor ?? Layer) as typeof Layer, false);
      },
      get(_api: DataAPI, doc: PaintDocument, key: number) {
        return doc.getLayer(key);
      },
      getKey(_api: DataAPI, _doc: PaintDocument, layer: Layer | undefined) {
        return layer?.id;
      },
      getActive(_api: DataAPI, doc: PaintDocument) {
        return doc.active;
      },
      getIter(_api: DataAPI, doc: PaintDocument) {
        return doc.layers;
      },
      getLength(_api: DataAPI, doc: PaintDocument) {
        return doc.layers.length;
      },
    });
    // each layer class, so the datapath catalogue lists every class's fields
    layers.validStructs = [api.mapStruct(RasterLayer, true)];

    return st;
  }
}
simple.DataModel.register(PaintDocument);
