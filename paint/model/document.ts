import { simple, nstructjs, Vector4, type DataAPI, type DataStruct } from "path.ux";
import { Layer, RasterLayer, VectorLayer } from "./layer";
import { Shape, RectShape, EllipseShape, LineShape } from "./shape";
import type { ToolSettings } from "./toolsettings";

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
  /** Whether a tool has changed the document since it was made or opened. Not saved. */
  edited = false;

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

  /** A vector layer, not yet added. */
  makeVectorLayer(id = this.newId()) {
    this.reserveId(id);
    const layer = new VectorLayer();
    layer.id = id;
    return layer;
  }

  /** Every vector layer, bottom first. */
  get vectorLayers(): VectorLayer[] {
    return this.layers.filter((layer): layer is VectorLayer => layer instanceof VectorLayer);
  }

  /** The shape with `id` and the layer holding it. */
  findShape(id: number): { layer: VectorLayer; shape: Shape } | undefined {
    for (const layer of this.vectorLayers) {
      const shape = layer.getShape(id);
      if (shape) {
        return { layer, shape };
      }
    }
    return undefined;
  }

  getShape(id: number): Shape | undefined {
    return this.findShape(id)?.shape;
  }

  /** Every shape of every vector layer, bottom first. */
  get allShapes(): Shape[] {
    return this.vectorLayers.flatMap((layer) => layer.shapes);
  }

  /** The selected shapes that still exist, in the order their layer draws them. */
  get selectedShapes(): Shape[] {
    const selected = new Set(this.selection);
    return this.allShapes.filter((shape) => selected.has(shape.id));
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

  /** Every id in use: each layer's and each shape's, in the order the layers hold them. */
  private usedIds(): number[] {
    return this.layers.flatMap((layer) => [
      layer.id,
      ...(layer instanceof VectorLayer ? layer.shapes.map((shape) => shape.id) : []),
    ]);
  }

  /** The reason a loaded file's ids cannot be trusted, or undefined. One id used twice makes every lookup by id ambiguous. */
  checkIds(): string | undefined {
    const seen = new Set<number>();
    for (const id of this.usedIds()) {
      if (seen.has(id)) {
        return `the id ${id} is used twice`;
      }
      seen.add(id);
    }
    return undefined;
  }

  /**
   * Puts right what a loaded file can hold but the app never writes: no layers at all, an id
   * counter at or below an id in use, an active layer that is gone, and a selection naming
   * shapes that are not on the active layer. True when it had to add a layer.
   */
  repairLoaded(): boolean {
    this.idgen = Math.max(this.idgen, ...this.usedIds().map((id) => id + 1));

    const empty = this.layers.length === 0;
    if (empty) {
      const layer = this.makeRasterLayer();
      layer.name = "Background";
      this.layers.push(layer);
    }

    if (!this.getLayer(this.activeLayer)) {
      this.activeLayer = this.layers.length > 0 ? this.layers[this.layers.length - 1].id : -1;
    }

    const active = this.active;
    const selection = [...new Set(this.selection)].filter(
      (id) => active instanceof VectorLayer && active.getShape(id) !== undefined
    );
    this.setSelection(selection, selection.includes(this.activeShape) ? this.activeShape : -1);
    return empty;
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
    // a save would write something the file lacks: a tool changed the document, or the settings
    // differ from those the file was opened with. Pan, zoom and layout are left out on purpose,
    // though a save writes them (J70): looking at a picture is not work to save, as in Blender
    st.bool("", "unsaved", "Unsaved Changes")
      .customGet<PaintDocument>(function () {
        const tools = (this.ctx as { tools?: ToolSettings }).tools;
        return this.dataref.edited || (tools?.changedSinceOpened() ?? false);
      })
      .readOnly()
      .noUndo();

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
    layers.validStructs = [api.mapStruct(RasterLayer, true), api.mapStruct(VectorLayer, true)];

    // every shape of every vector layer, by id (doc.shapes[12].x1)
    const shapes = st.list<PaintDocument | undefined, number, Shape | undefined>("", "shapes", {
      getStruct(api: DataAPI, doc: PaintDocument | undefined, key: number) {
        const shape = doc?.getShape(key);
        return api.mapStruct((shape?.constructor ?? Shape) as typeof Shape, false);
      },
      get(_api: DataAPI, doc: PaintDocument, key: number) {
        return doc.getShape(key);
      },
      getKey(_api: DataAPI, _doc: PaintDocument, shape: Shape | undefined) {
        return shape?.id;
      },
      getActive(_api: DataAPI, doc: PaintDocument) {
        return doc.getShape(doc.activeShape);
      },
      getIter(_api: DataAPI, doc: PaintDocument) {
        return doc.allShapes;
      },
      getLength(_api: DataAPI, doc: PaintDocument) {
        return doc.allShapes.length;
      },
    });
    shapes.validStructs = [RectShape, EllipseShape, LineShape].map((cls) =>
      api.mapStruct(cls, true)
    );

    return st;
  }
}
simple.DataModel.register(PaintDocument);
