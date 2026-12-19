import { simple, ToolStack, UndoFlags, type DataAPI, type DataStruct } from "path.ux";

import { PaintDocument } from "../model/document";
import { VectorLayer } from "../model/layer";
import { EllipseShape, LineShape, RectShape, Shape } from "../model/shape";
import { ToolSettings } from "../model/toolsettings";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { LayersEditor } from "../editors/layers/layers_editor";
import { PhoneMainBar } from "../editors/phone/main_bar";
import { MAX_RADIUS, MIN_RADIUS } from "../ops/brush_ops";
import { steppedOrder } from "../ops/shape_ops";
import type { PaintAppState } from "./appstate";
import { PaintToolStack } from "./toolstack";
import { UserSettings } from "./settings";

/**
 * Facts about the active layer that no other datapath gives, which the UX model's preconditions
 * read (paint/uxmodel). With no active layer the layer's flags are false, `shapes` is empty and
 * both selection flags are true.
 */
export class ActiveLayerFacts {
  constructor(private readonly doc: PaintDocument) {}

  private get index() {
    return this.doc.layers.findIndex((layer) => layer.id === this.doc.activeLayer);
  }

  get isVector() {
    return this.doc.active instanceof VectorLayer;
  }

  get visible() {
    return this.doc.active?.visible ?? false;
  }

  get locked() {
    return this.doc.active?.locked ?? false;
  }

  /** True when the active layer is a raster layer with every pixel clear, or a vector layer with no shape. */
  get isEmpty() {
    return this.doc.active?.isEmpty ?? false;
  }

  /** True when the active layer is the top one, which is the last of the list. */
  get isTop() {
    const i = this.index;
    return i >= 0 && i === this.doc.layers.length - 1;
  }

  get isBottom() {
    return this.index === 0;
  }

  /** The shapes of the active layer, bottom first, when it is a vector layer. */
  get shapes(): Shape[] {
    const layer = this.doc.active;
    return layer instanceof VectorLayer ? layer.shapes : [];
  }

  /** True when no selected shape of the active layer can move up a place, as `shape.order` finds; so true with nothing selected. */
  get selectionAtTop() {
    return this.cannotOrder(1);
  }

  /** True when no selected shape of the active layer can move down a place; so true with nothing selected. */
  get selectionAtBottom() {
    return this.cannotOrder(-1);
  }

  private cannotOrder(dir: number) {
    const ids = this.shapes.map((shape) => shape.id);
    return steppedOrder(ids, new Set(this.doc.selection), dir) === undefined;
  }
}

/** The touch shell's own state, for the datapaths that read it. */
export class PhoneFacts {
  constructor(private readonly state: PaintAppState) {}

  /** The open sheet, "properties" or "layers", or "" with none open or no touch shell. */
  get sheet(): string {
    return editorsOf(this.state, PhoneMainBar)[0]?.openSheet ?? "";
  }
}

/**
 * The app's context class. The simple framework wraps it and adds `screen`, `api`,
 * `toolstack`, `state` and the message functions.
 */
export class PaintContext {
  declare readonly state: PaintAppState;

  /** The document being edited. */
  get doc(): PaintDocument {
    return this.state.doc;
  }

  /** The tool mode, the brushes and the shape tool. */
  get tools(): ToolSettings {
    return this.state.tools;
  }

  /** The user's own settings, kept between runs and in no file. */
  get settings(): UserSettings {
    return this.state.settings;
  }

  /**
   * The canvas in use while it is open and its area shows it (`PaintAppState.canvasInUse`), and
   * otherwise the canvas editor the library counts as current, if there is one.
   */
  get canvas(): CanvasEditor | undefined {
    const used = this.state.canvasInUse;
    return (
      this.canvases.find((canvas) => canvas === used && canvas.owning_sarea?.area === canvas) ??
      simple.Editor.findEditor(CanvasEditor)
    );
  }

  /** The reason the last refused command gave, as each canvas's status line shows it. */
  get lastRefusal(): string {
    return this.state.lastRefusal;
  }

  /** Every canvas editor on the screen that is not closed, in screen order. */
  get canvases(): CanvasEditor[] {
    return editorsOf(this.state, CanvasEditor);
  }

  /** Every Layers editor on the screen that is not closed, in screen order. */
  get layersEditors(): LayersEditor[] {
    return editorsOf(this.state, LayersEditor);
  }

  /** Facts about the active layer, read fresh each time. */
  get activeLayer(): ActiveLayerFacts {
    return new ActiveLayerFacts(this.doc);
  }

  /** True when the active brush is as large as `brush.step_radius` makes it; false with no brushes. */
  get brushAtLargest(): boolean {
    return this.tools.brushes.length > 0 && this.tools.brush.radius >= MAX_RADIUS;
  }

  /** True when the active brush is as small as `brush.step_radius` makes it; false with no brushes. */
  get brushAtSmallest(): boolean {
    return this.tools.brushes.length > 0 && this.tools.brush.radius <= MIN_RADIUS;
  }

  /** The touch shell's state: which sheet is open. */
  get phone(): PhoneFacts {
    return new PhoneFacts(this.state);
  }

  /** True while a save started earlier has not finished. */
  get saveRunning(): boolean {
    return this.state.saveRunning;
  }

  static defineAPI(api: DataAPI, st: DataStruct): DataStruct {
    st.struct("doc", "doc", "Document", api.mapStruct(PaintDocument, true));
    st.struct("tools", "tools", "Tools", api.mapStruct(ToolSettings, true));
    st.struct("settings", "settings", "Settings", UserSettings.defineAPI(api));
    st.struct("canvas", "canvas", "Canvas", api.mapStruct(CanvasEditor, true));

    st.string("lastRefusal", "lastRefusal", "Last Refusal").readOnly().noUndo();
    st.bool("brushAtLargest", "brushAtLargest", "Brush at Largest").readOnly().noUndo();
    st.bool("brushAtSmallest", "brushAtSmallest", "Brush at Smallest").readOnly().noUndo();
    st.bool("saveRunning", "saveRunning", "Saving").readOnly().noUndo();
    st.struct("activeLayer", "activeLayer", "Active Layer", activeLayerStruct(api));
    const phone = api.mapStruct(PhoneFacts, true);
    phone.string("sheet", "sheet", "Open Sheet").readOnly().noUndo();
    st.struct("phone", "phone", "Phone", phone);

    // cur is the index of the last step done, and -1 when there is none
    const toolstack = api.mapStruct(ToolStack, true);
    toolstack.int("cur", "cur", "Undo Position").readOnly().noUndo();
    toolstack.int("length", "length", "Undo Steps").readOnly().noUndo();
    // the steps the memory limit dropped, so a step taken past it still moves cur + dropped
    toolstack
      .int("", "dropped", "Undo Steps Dropped")
      .customGet<ToolStack>(function () {
        return this.dataref instanceof PaintToolStack ? this.dataref.dropped : 0;
      })
      .readOnly()
      .noUndo();
    toolstack
      .bool("", "canUndo", "Can Undo")
      .customGet<ToolStack>(function () {
        return canUndo(this.dataref);
      })
      .readOnly()
      .noUndo();
    toolstack
      .bool("", "canRedo", "Can Redo")
      .customGet<ToolStack>(function () {
        return canRedo(this.dataref);
      })
      .readOnly()
      .noUndo();
    st.struct("toolstack", "toolstack", "Undo History", toolstack);

    // each editor by its area id, which lasts as long as the editor does (canvases[3].zoom)
    editorList(st, "canvases", api.mapStruct(CanvasEditor, true), (ctx) => ctx.canvases, {
      active: (ctx) => ctx.canvas,
    });
    editorList(st, "layersEditors", api.mapStruct(LayersEditor, true), (ctx) => ctx.layersEditors);

    return st;
  }
}

// the library's canUndo and canRedo (scripts/simple/app_ops.ts) are not exported by the path.ux
// barrel, so these repeat them; tests/paint/visible_state.test.ts holds the two to agree

/** Whether `toolstack` has a step to undo, as the library's `canUndo` decides it. */
function canUndo(toolstack: ToolStack) {
  const head = toolstack.cur >= 0 ? toolstack[toolstack.cur] : undefined;
  return head !== undefined && !(head.undoflag & UndoFlags.IS_UNDO_ROOT);
}

/** Whether `toolstack` has a step to redo, as the library's `canRedo` decides it. */
function canRedo(toolstack: ToolStack) {
  return toolstack.cur + 1 < toolstack.length;
}

/** The read-only struct of `ActiveLayerFacts`, with its shapes as a list keyed by id. */
function activeLayerStruct(api: DataAPI): DataStruct {
  const st = api.mapStruct(ActiveLayerFacts, true);
  st.bool("isVector", "isVector", "Vector").readOnly().noUndo();
  st.bool("visible", "visible", "Visible").readOnly().noUndo();
  st.bool("locked", "locked", "Locked").readOnly().noUndo();
  st.bool("isEmpty", "isEmpty", "Empty").readOnly().noUndo();
  st.bool("isTop", "isTop", "Top").readOnly().noUndo();
  st.bool("isBottom", "isBottom", "Bottom").readOnly().noUndo();
  st.bool("selectionAtTop", "selectionAtTop", "Selection at Top").readOnly().noUndo();
  st.bool("selectionAtBottom", "selectionAtBottom", "Selection at Bottom").readOnly().noUndo();

  const shapes = st.list<ActiveLayerFacts, number, Shape | undefined>("", "shapes", {
    getStruct(api: DataAPI, facts: ActiveLayerFacts | undefined, key: number) {
      const shape = facts?.shapes.find((s) => s.id === key);
      return api.mapStruct((shape?.constructor ?? Shape) as typeof Shape, false);
    },
    get(_api: DataAPI, facts: ActiveLayerFacts, key: number) {
      return facts.shapes.find((s) => s.id === key);
    },
    getKey(_api: DataAPI, _facts: ActiveLayerFacts, shape: Shape | undefined) {
      return shape?.id;
    },
    getIter(_api: DataAPI, facts: ActiveLayerFacts) {
      return facts.shapes;
    },
    getLength(_api: DataAPI, facts: ActiveLayerFacts) {
      return facts.shapes.length;
    },
  });
  shapes.validStructs = [RectShape, EllipseShape, LineShape].map((cls) => api.mapStruct(cls, true));
  return st;
}

/** The editors of class `cls` in every screen area, skipping closed ones. */
function editorsOf<T extends simple.Editor>(state: PaintAppState, cls: abstract new () => T): T[] {
  const found: T[] = [];
  for (const sarea of state.screen?.sareas ?? []) {
    for (const editor of sarea.editors) {
      if (editor instanceof cls && !editor.closed && !editor.dead) {
        found.push(editor);
      }
    }
  }
  return found;
}

/** A read-only list on the context of every editor of one class, keyed by its area id. */
function editorList<T extends simple.Editor>(
  st: DataStruct,
  apiname: string,
  struct: DataStruct,
  all: (ctx: PaintContext) => T[],
  opts: { active?: (ctx: PaintContext) => T | undefined } = {}
) {
  st.list<PaintContext, number, T | undefined>("", apiname, {
    getStruct() {
      return struct;
    },
    get(_api: DataAPI, ctx: PaintContext, key: number) {
      return all(ctx).find((editor) => editor._area_id === key);
    },
    getKey(_api: DataAPI, _ctx: PaintContext, editor: T | undefined) {
      return editor?._area_id;
    },
    getActive(_api: DataAPI, ctx: PaintContext) {
      return opts.active?.(ctx);
    },
    getIter(_api: DataAPI, ctx: PaintContext) {
      return all(ctx);
    },
    getLength(_api: DataAPI, ctx: PaintContext) {
      return all(ctx).length;
    },
  });
}
