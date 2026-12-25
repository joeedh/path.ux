import {
  AreaFlags,
  simple,
  KeyMap,
  PackFlags,
  PinchViewOp,
  UIBase,
  reportIfRefused,
  type PinchHost,
  type Container,
  type ContextLike,
  type DataAPI,
  type DataStruct,
  type IContextBase,
  type Label,
  type ToolOp,
  type ToolStack,
} from "path.ux";

import type { CanvasView, CanvasViewHost } from "./canvas_view";
import "./canvas_view";
import { CanvasTouches } from "./canvas_touches";
import { canvasKeymap, canvasKeys } from "./canvas_keys";
import { GestureRun, IGNORED_PRESS, refuseGesture, type GesturePress } from "../../core/gestures";
import { ToolPaths } from "../../core/toolpaths";
import { setHotkeyText } from "../button_text";
import type { PaintDocument } from "../../model/document";
import type { ToolSettings } from "../../model/toolsettings";
import type { ViewTransform } from "../../render/view_render";
import { questionOpenAt } from "../../ops/unsaved_ops";
import { ViewPanOp, ViewZoomOp, type ViewHost } from "../../ops/view_ops";
import type { StrokeHost } from "../../ops/stroke";
import {
  getToolMode,
  type GestureHandler,
  type GestureOp,
  type PickTarget,
  type ToolMode,
} from "../../toolmodes/toolmode";
import "../../toolmodes/paint_mode";
import "../../toolmodes/shape_mode";
import { ModeControls } from "../../toolmodes/mode_controls";
import { VectorLayer } from "../../model/layer";
import type { ShapePreview } from "../../render/shape_render";
import { cornerAt } from "./corner_pick";

/** Space kept between the document and the edge of the view when it is fitted, in CSS pixels. */
const FIT_MARGIN = 24;
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 32;
/** One step of the zoom commands, and of one notch of the wheel. */
const ZOOM_STEP = 1.25;

type PaintEditorCtx = IContextBase & {
  doc?: PaintDocument;
  tools?: ToolSettings;
  state?: { lastRefusal: string; useCanvas(canvas: object): void };
};

/**
 * The canvas editor: a header with undo, redo and the tool mode, the view, and a status
 * line. Each instance keeps its own pan and zoom, saved with the screen.
 */
export class CanvasEditor<CTX extends IContextBase = IContextBase>
  extends simple.Editor<CTX>
  implements CanvasViewHost, ViewHost, StrokeHost, PinchHost
{
  static STRUCT = `
paint.CanvasEditor {
  panX    : double;
  panY    : double;
  zoom    : double;
  viewSet : bool;
}
`;

  view: CanvasView<CTX> | undefined;
  status: { zoom: Label<CTX>; pos: Label<CTX>; refusal: Label<CTX> } | undefined;

  /** Where the document's top left corner sits in the view, in CSS pixels. */
  panX = 0;
  panY = 0;
  /** CSS pixels of view for each document pixel. */
  zoom = 1;
  /** False until the view has been placed once, so the first layout fits the document. */
  viewSet = false;

  /** The pointer's position in the view, in CSS pixels, while it is over the view. */
  hoverView: [number, number] | undefined;

  /** What a shape gesture in this editor shows before it commits. The gesture writes it. */
  shapePreview: ShapePreview | undefined;

  private _spaceDown = false;
  // a modal op swallows the key-ups the editor would get, so Space's release and a window
  // blur are heard from the window directly
  private _spaceWatch = {
    keyup: (e: KeyboardEvent) => {
      if (e.code === "Space") {
        this._setSpace(false);
      }
    },
    blur : () => this._setSpace(false),
    on   : false,
  };
  // the document the view was last placed for; a new document is fitted again
  private _placedDoc: PaintDocument | undefined;
  // the part of the header holding the mode's controls, and the mode it was built for
  // a mode's controls exist only in that mode; the rest of the header stays, so its height
  // does not jump while the new controls are laid out
  private readonly _modeControls = new ModeControls((con, mode) => mode.buildHeader(con));
  // each mode's keymap as this canvas's own, by the mode's keymap
  private readonly _modeKeys = new Map<KeyMap, KeyMap>();
  // the run of the gesture this canvas last started, which holds a press it drops while open
  private _run: GestureRun | undefined;
  private readonly _touches = new CanvasTouches();

  constructor() {
    super();

    // named, so that it reads as the same keymap where Layers returns it (F6)
    this.keymap = canvasKeymap(new KeyMap(canvasKeys(), "paint_canvas.keymap"), this);

    // a dropped press leaves the canvas in use as it was
    // raw-listener: marks the canvas in use, as any press in an area does for in_use.ts
    this.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.pressBlocked(e)) {
          this.markInUse();
        }
      },
      { capture: true }
    );
  }

  /**
   * Whether something else holds the app at the press `e`, so that it starts nothing: a gesture
   * on any canvas, the toolstack's lock held or queued, an Open's file being read or loaded, or
   * the question before New or Open. The gesture probe's `blockedNow` reads the same condition
   * its own way, and on purpose: a probe that called this could never disagree with it.
   */
  pressBlocked(e: PointerEvent): boolean {
    // the paint app's toolstack is always a ToolStack, and ContextLike's IToolStack lacks these fields
    const stack = (this.ctx as unknown as ContextLike | undefined)?.toolstack as
      ToolStack | undefined;
    const busy =
      stack !== undefined && (stack.modal_running || stack.locked || stack.lockQueueLength > 0);
    const loading = this.paintCtx?.state?.loadRunning === true;
    return busy || loading || questionOpenAt(e);
  }

  /** Makes this canvas the one commands act on, after a press, a wheel turn or a key over it. */
  markInUse() {
    this.paintCtx?.state?.useCanvas(this);
  }

  static define() {
    return {
      tagname    : "paint-canvas-editor-x",
      areaname   : "paint_canvas",
      uiname     : "Canvas",
      description: "The picture, where you paint and draw shapes",
      icon       : -1,
      style      : "paintcanvas",
    };
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    st.float("zoom", "zoom", "Zoom").readOnly().noUnits().noUndo();
    st.float("panX", "panX", "Pan X").readOnly().noUnits().noUndo();
    st.float("panY", "panY", "Pan Y").readOnly().noUnits().noUndo();
    st.int("_area_id", "areaId", "Area Id").readOnly().noUndo();
    st.bool("spaceDown", "spaceDown", "Space Held").readOnly().noUndo();
    return st;
  }

  get paintCtx() {
    return this.ctx as unknown as PaintEditorCtx | undefined;
  }

  get doc(): PaintDocument | undefined {
    return this.paintCtx?.doc;
  }

  /** The active tool mode. */
  get mode(): ToolMode | undefined {
    const tools = this.paintCtx?.tools;
    return tools ? getToolMode(tools.mode) : undefined;
  }

  /** Whether Space is held over this canvas, which turns a left press into a pan. */
  get spaceDown(): boolean {
    return this._spaceDown;
  }

  get viewTransform(): ViewTransform {
    return { panX: this.panX, panY: this.panY, zoom: this.zoom };
  }

  makeHeader(container: Container<CTX>, addNoteArea = true) {
    const row = super.makeHeader(container, addNoteArea);
    // a canvas with no header, as on a phone, leaves these to the shell's own bars
    if (this.flag & AreaFlags.NO_HEADER) {
      this._modeControls.detach();
      return row;
    }

    row.tool(ToolPaths.UNDO, PackFlags.USE_ICONS);
    setHotkeyText(row.tool(ToolPaths.REDO, PackFlags.USE_ICONS), "Ctrl+Shift+Z");
    row.prop("tools.mode", PackFlags.USE_ICONS);
    this._modeControls.attach(
      row.row() as unknown as Container<ContextLike>,
      this.paintCtx?.tools?.mode
    );

    return row;
  }

  init() {
    super.init();
    this._watchSpace(true);

    const container = this.container;
    container.style.height = "100%";
    container.style.display = "flex";
    container.style.flexDirection = "column";

    this.view = UIBase.constructElement<CanvasView<CTX>>("paint-canvas-view-x", this.ctx);
    this.view.host = this;
    container.add(this.view);

    const statusRow = container.row();
    statusRow.noMarginsOrPadding();
    statusRow.setCSSAfter(() => (statusRow.background = this.getDefault("StatusBG") as string));
    statusRow.style.padding = `${this.getDefault("StatusPadding") as number}px`;
    statusRow.style.gap = `${this.getDefault("StatusGap") as number}px`;
    this.status = {
      zoom   : statusRow.label(""),
      pos    : statusRow.label(""),
      refusal: statusRow.label(""),
    };
  }

  update() {
    super.update();

    if (this.ctx) {
      this._modeControls.update(this.paintCtx?.tools?.mode);
    }
    // not on the desktop, where a tooltip over the picture would be in the way
    if (this.view && (this.getDefault("CanvasHelp") as boolean)) {
      this.view.title = this.mode?.def().help ?? "";
    }

    const doc = this.doc;
    if (doc && doc !== this._placedDoc && this.view && this.view.width > 0) {
      this._placeView(doc);
    }

    if (this.status) {
      const hover = this.hoverView && this.pick(this.hoverView[0], this.hoverView[1]);
      setText(this.status.zoom, `${Math.round(this.zoom * 100)}%`);
      setText(
        this.status.pos,
        hover && hover.kind !== "none" ? `${Math.floor(hover.x)}, ${Math.floor(hover.y)}` : ""
      );
      setText(this.status.refusal, this.paintCtx?.state?.lastRefusal ?? "");
    }
  }

  getKeyMaps() {
    const maps: KeyMap[] = [];
    const mode = this.mode;
    if (mode) {
      maps.push(this._ownKeys(mode.keymap));
    }
    if (this.keymap) {
      maps.push(this.keymap);
    }
    return maps;
  }

  /** The mode's keymap as this canvas's own, so that its keys mark this canvas in use. */
  private _ownKeys(keymap: KeyMap): KeyMap {
    let own = this._modeKeys.get(keymap);
    if (own === undefined || own.length !== keymap.length) {
      own = canvasKeymap(keymap, this);
      this._modeKeys.set(keymap, own);
    }
    return own;
  }

  on_keydown(e: KeyboardEvent) {
    if (e.code === "Space") {
      e.preventDefault();
      this.markInUse();
      this._setSpace(true);
    }
  }

  on_keyup(e: KeyboardEvent) {
    if (e.code === "Space") {
      this._setSpace(false);
    }
  }

  /**
   * What lies under a point of the view, given in CSS pixels. Hover and press both use it. A
   * corner of the active shape is found first, over whatever covers it, since its square is drawn
   * over everything. A shape is found on the top visible, unlocked vector layer that has one there.
   */
  pick(x: number, y: number): PickTarget {
    const doc = this.doc;
    if (!doc) {
      return { kind: "none" };
    }

    const dx = (x - this.panX) / this.zoom;
    const dy = (y - this.panY) / this.zoom;
    const tolerance = (this.getDefault("PickTolerance") as number) / this.zoom;
    const under = this._pickShape(doc, dx, dy, tolerance);

    const active = doc.selection.includes(doc.activeShape)
      ? doc.findShape(doc.activeShape)
      : undefined;
    if (active?.layer.visible && !active.layer.locked) {
      const { id } = active.shape;
      const onShape = under.kind === "shape" && under.id === id;
      const corner = cornerAt(active.shape, dx, dy, onShape, {
        corner: (this.getDefault("CornerReach") as number) / this.zoom,
        middle: tolerance,
      });
      if (corner !== undefined) {
        const hit = under.kind === "shape" ? under.id : -1;
        return { kind: "corner", x: dx, y: dy, id, corner, under: hit };
      }
    }
    return under;
  }

  private _pickShape(doc: PaintDocument, dx: number, dy: number, tolerance: number): PickTarget {
    for (let i = doc.layers.length - 1; i >= 0; i--) {
      const layer = doc.layers[i];
      if (!(layer instanceof VectorLayer) || !layer.visible || layer.locked) {
        continue;
      }
      const shape = layer.hitTest(dx, dy, tolerance);
      if (shape) {
        return { kind: "shape", x: dx, y: dy, id: shape.id, layer: layer.id };
      }
    }
    return { kind: "canvas", x: dx, y: dy };
  }

  /** The point under a pointer event, in document pixels. */
  eventToDoc(e: PointerEvent): [number, number] {
    if (!this.view) {
      return [0, 0];
    }
    const [x, y] = this.view.eventToView(e);
    return [(x - this.panX) / this.zoom, (y - this.panY) / this.zoom];
  }

  /** Runs a tool started here, and shows the reason in the status line if it is refused. */
  runTool(op: ToolOp, e?: PointerEvent, press?: GesturePress, handler?: GestureHandler) {
    const ctx = this.ctx as unknown as ContextLike;

    ctx.toolstack.execTool(ctx, op, e, { handler }).catch((err: unknown) => {
      if (!reportIfRefused(err, ctx)) {
        console.error(err);
      } else if (press) {
        refuseGesture(press);
      }
    });
  }

  runGesture(op: GestureOp, e: PointerEvent, press: GesturePress): void;
  runGesture(op: ToolOp, e: PointerEvent, press: GesturePress, handler: GestureHandler): void;
  runGesture(op: ToolOp, e: PointerEvent, press: GesturePress, handler?: GestureHandler) {
    // until stage 4 of the tool handlers plan an op with `is_modal` takes the press itself
    (handler ?? (op as GestureOp)).press = press;
    this._run = press.run;
    this.runTool(op, e, press, handler);
  }

  onViewPointerDown(e: PointerEvent) {
    const mode = this.mode;
    if (!this.ctx || !this.view || !mode) {
      return;
    }

    // the press starts a run of the mode's machine on this canvas, whichever row it takes
    const [x, y] = this.view.eventToView(e);
    const target = this.pick(x, y);
    const blocked = this.pressBlocked(e);
    const facts = {
      "pointer.button" : e.button === 0 ? "left" : e.button === 1 ? "middle" : "other",
      "pointer.space"  : this._spaceDown,
      "pointer.target" : target.kind,
      "pointer.blocked": blocked,
    };

    if (blocked) {
      // the press is ignored (F24, F25), or held by a gesture still open on this canvas
      e.preventDefault();
      const open = this._run;
      if (open?.table === mode.gestures && open.state !== open.table.initial) {
        open.hold("press", () => facts, e);
      } else {
        new GestureRun(mode.gestures, this._area_id).take(IGNORED_PRESS.name, () => facts, e);
      }
      return;
    }
    // a second touch while the first is down and nothing runs pinches the view
    const first = this._touches.press(e);
    if (first !== undefined) {
      e.preventDefault();
      const ctx = this.ctx as unknown as ContextLike;
      PinchViewOp.start(ctx, this, [first, this._touches.get(e.pointerId)!]).catch(
        (err: unknown) => {
          if (!reportIfRefused(err, ctx)) {
            console.error(err);
          }
        }
      );
      return;
    }

    const run = new GestureRun(mode.gestures, this._area_id);

    if (e.button === 1 || (e.button === 0 && this._spaceDown)) {
      e.preventDefault();
      this.runGesture(ViewPanOp.fromEvent(this, e), e, {
        run,
        facts,
        cause: e,
        row  : "pan.press",
      });
      return;
    }

    if (!mode.onPointerDown(e, this, target, { run, facts, cause: e })) {
      run.take(IGNORED_PRESS.name, () => facts, e);
    }
  }

  onViewPointerMove(e: PointerEvent) {
    if (!this.view) {
      return;
    }

    this.hoverView = this.view.eventToView(e);
    const target = this.pick(this.hoverView[0], this.hoverView[1]);
    const mode = this.mode;

    if (e.buttons === 0) {
      mode?.onHover(this, target);
    }
    this.view.canvas.style.cursor = this._spaceDown
      ? "grab"
      : (mode?.cursor(this, target) ?? "default");
  }

  onViewPointerLeave() {
    this.hoverView = undefined;
  }

  onViewWheel(e: WheelEvent) {
    if (!this.view) {
      return;
    }
    e.preventDefault();
    this.markInUse();
    const [x, y] = this.view.eventToView(e);
    // this canvas's point, so the zoom is this canvas's, whichever one the context names
    this.runTool(ViewZoomOp.about(e.deltaY < 0 ? 1 : -1, x, y, this));
  }

  onViewResize(width: number, height: number) {
    const doc = this.doc;
    if (doc && width > 0 && height > 0 && doc !== this._placedDoc) {
      this._placeView(doc);
    }
  }

  overlayKey() {
    const tools = this.paintCtx?.tools;
    const doc = this.doc;
    const hover = this.hoverView;
    return [
      tools?.mode,
      tools?.brush.radius,
      hover ? hover.join() : "",
      this._spaceDown,
      doc?.selection.join(),
      doc?.activeShape,
      JSON.stringify(this.shapePreview ?? null),
      tools
        ? [...tools.fill, ...tools.stroke, tools.strokeWidth, tools.useFill, tools.useStroke].join()
        : "",
    ].join(" ");
  }

  drawOverlay(g: CanvasRenderingContext2D) {
    if (!this._spaceDown) {
      this.mode?.drawOverlay(g, this);
    }
  }

  getView() {
    return { panX: this.panX, panY: this.panY, zoom: this.zoom };
  }

  /** The canvas as the view a two-finger pinch moves. */
  pinchHost(): PinchHost {
    return this;
  }

  /** A client point in the view's CSS pixels. */
  clientToView(x: number, y: number): [number, number] {
    return this.view ? this.view.eventToView({ clientX: x, clientY: y }) : [x, y];
  }

  setView(panX: number, panY: number, zoom: number) {
    this.panX = panX;
    this.panY = panY;
    this.zoom = Math.min(Math.max(zoom, MIN_ZOOM), MAX_ZOOM);
    this.viewSet = true;
    this._notifyState();
  }

  /** Zooms by `factor` keeping the view point `center` over the same document point. */
  zoomAbout(factor: number, center: [number, number]) {
    const zoom = Math.min(Math.max(this.zoom * factor, MIN_ZOOM), MAX_ZOOM);
    const k = zoom / this.zoom;
    this.setView(
      center[0] - (center[0] - this.panX) * k,
      center[1] - (center[1] - this.panY) * k,
      zoom
    );
  }

  zoomStep(dir: number, center?: [number, number]) {
    this.zoomAbout(Math.pow(ZOOM_STEP, dir), center ?? this._viewCenter());
  }

  fitView() {
    const doc = this.doc;
    if (doc) {
      this._fit(doc, Infinity);
    }
  }

  actualSize() {
    this.zoomAbout(1 / this.zoom, this._viewCenter());
  }

  copy() {
    const editor = UIBase.createElement(CanvasEditor.define().tagname) as CanvasEditor<CTX>;
    editor.setView(this.panX, this.panY, this.zoom);
    editor.viewSet = this.viewSet;
    return editor;
  }

  private _viewCenter(): [number, number] {
    return [(this.view?.width ?? 0) / 2, (this.view?.height ?? 0) / 2];
  }

  private _placeView(doc: PaintDocument) {
    // a view loaded with the screen keeps its place for the first document it shows
    if (!this.viewSet || this._placedDoc !== undefined) {
      this._fit(doc, 1);
    }
    this._placedDoc = doc;
  }

  private _fit(doc: PaintDocument, maxZoom: number) {
    const width = this.view?.width ?? 0;
    const height = this.view?.height ?? 0;
    if (width <= 0 || height <= 0) {
      return;
    }

    const zoom = Math.min(
      maxZoom,
      (width - FIT_MARGIN * 2) / doc.width,
      (height - FIT_MARGIN * 2) / doc.height
    );
    this.setView((width - doc.width * zoom) / 2, (height - doc.height * zoom) / 2, zoom);
  }

  on_area_active() {
    super.on_area_active();
    this._watchSpace(true);
  }

  on_area_inactive() {
    super.on_area_inactive();
    this._watchSpace(false);
    this._setSpace(false);
  }

  // a canvas thrown away, as an open does to the whole screen, stops watching the window
  _ondestroy() {
    this._watchSpace(false);
    super._ondestroy();
  }

  private _watchSpace(on: boolean) {
    const watch = this._spaceWatch;
    if (watch.on === on) {
      return;
    }

    watch.on = on;
    this._touches.listen(on);
    if (on) {
      window.addEventListener("keyup", watch.keyup, { capture: true });
      window.addEventListener("blur", watch.blur);
    } else {
      window.removeEventListener("keyup", watch.keyup, { capture: true });
      window.removeEventListener("blur", watch.blur);
    }
  }

  private _setSpace(down: boolean) {
    if (this._spaceDown !== down) {
      this._spaceDown = down;
      this._notifyState();
    }
    if (this.view) {
      this.view.canvas.style.cursor = down ? "grab" : "";
    }
  }

  // this editor's entry in the context's list, and canvas.*, since the context may name it
  private _notifyState() {
    const api = this.paintCtx?.api;
    api?.notifyChange(`canvases[${this._area_id}]`);
    api?.notifyChange("canvas");
  }
}

function setText(label: Label<IContextBase>, text: string) {
  if (label.text !== text) {
    label.text = text;
  }
}

simple.Editor.register(CanvasEditor);
