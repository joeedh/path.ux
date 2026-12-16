import { UIBase, Icons, PackFlags, saveUIData, loadUIData } from "../core/ui_base";
import type { Container } from "../core/ui";
import { ColumnFrame } from "../core/ui_containers";
import { Curve1D } from "../path-controller/curve/curve1d";
import { PropFlags } from "../path-controller/toolsys/toolprop_abstract";
import type { CurveTypeData } from "../path-controller/curve/curve1d_base";
import { IContextBase } from "../core/context_base";
import type { PathWatchInfo } from "../path-controller/controller/pathwatch";
import { CurveEditor, getCurveEditor, type CurveEditorBinding } from "./curve1d/curve_editor";
import "./curve1d/bspline_editor";
import "./curve1d/param_editors";
import { LocalCurveContext } from "./curve1d/local_context";

/** Builds a curve type's deprecated `makeGUI`, for a type that has registered no editor. */
class LegacyCurveEditor extends CurveEditor {
  #gen: CurveTypeData | undefined;
  #container: Container | undefined;

  build(container: Container, binding: CurveEditorBinding) {
    super.build(container, binding);

    this.#gen = this.curve()?.generators.active;
    this.#container = container;
    this.#gen?.makeGUI(
      container,
      binding.canvas,
      binding.drawTransform,
      binding.path,
      undefined,
      binding.toolUndo
    );
  }

  destroy() {
    this.#gen?.killGUI(this.#container, this.binding?.canvas);
  }
}

/** The JSON text of a curve, by which the widget tells whether it changed. */
function snapshot(curve: Curve1D) {
  return JSON.stringify(curve.toJSON());
}

/**
 * Edits a `Curve1D`. Bound to a datapath, it edits the curve there and writes it through paths
 * below that one (`<path>.active.deg` and so on); unbound, it edits a curve of its own through a
 * local context. The active curve type's controls come from its registered `CurveEditor`.
 */
export class Curve1DWidget<CTX extends IContextBase = IContextBase> extends ColumnFrame<
  CTX,
  "Curve1DWidget"
> {
  declare canvas: HTMLCanvasElement;
  declare g: CanvasRenderingContext2D;
  declare drawTransform: [number, [number, number]];
  /** The column the curve type's editor is built in. */
  container: ColumnFrame<CTX> | undefined;
  _last_dpi: number | undefined;

  // assigned in the constructor rather than as fields, since `set ctx` may run inside super()
  declare _local: LocalCurveContext;
  declare _curveBody: ColumnFrame<CTX> | undefined;

  #toolUndo = true;
  #builtKey: string | undefined;
  #editor: CurveEditor | undefined;
  #editorType: string | undefined;
  #curve: Curve1D | undefined;
  #zoom: number | undefined;
  #reported: string | undefined;

  constructor() {
    super();

    this.useDataPathUndo = false;
    this.drawTransform = [1.0, [0, 0]];
    this._local = new LocalCurveContext(new Curve1D(), () => this.ctx);

    this.canvas = document.createElement("canvas");
    this.g = this.canvas.getContext("2d")!;
    this.shadow.appendChild(this.canvas);
  }

  override get ctx(): CTX {
    return this._ctx;
  }

  // an unbound widget's controls keep the local context when the app's is set again
  override set ctx(c: CTX) {
    this._ctx = c;
    this._forEachChildWidget((n) => {
      n.ctx = n === this._curveBody && !this.bound ? (this._local as unknown as CTX) : c;
    });
  }

  /** Whether the widget edits the curve at its `datapath`, rather than a curve of its own. */
  get bound(): boolean {
    return this.hasAttribute("datapath");
  }

  /** The context the widget's controls write through. */
  get curveCtx(): IContextBase {
    return this.bound ? this.ctx : (this._local as unknown as IContextBase);
  }

  /** The curve's datapath in `curveCtx`. */
  get curvePath(): string {
    return this.bound ? this.getAttribute("datapath")! : "curve";
  }

  /**
   * Whether the curve editor's writes leave undo steps. `Container.prop` sets it from the
   * container's undo flag and the property's `noUndo`; `useDataPathUndo` is always false here.
   */
  get toolUndo(): boolean {
    return this.#toolUndo;
  }

  set toolUndo(value: boolean) {
    this.#toolUndo = value;
    if (this.#builtKey !== undefined) {
      this.rebuild();
    }
  }

  /**
   * `toolUndo` for a bound widget whose curve property is not `noUndo`. An unbound widget's writes
   * leave no step.
   */
  get writesUndo(): boolean {
    return this.bound && this.#toolUndo && !this.#noUndoProp();
  }

  // Container.prop folds noUndo into toolUndo, but Container.curve1d does not
  #noUndoProp(): boolean {
    const ctx = this.ctx;
    if (!ctx) {
      return false;
    }
    try {
      const prop = ctx.api.resolvePath(ctx, this.curvePath)?.prop;
      return prop !== undefined && (prop.flag & PropFlags.NO_UNDO) !== 0;
    } catch {
      return false;
    }
  }

  /** The curve the widget edits. */
  get value(): Curve1D {
    return this.#resolve() ?? this._local.curve;
  }

  /** Writes the whole curve, through the datapath for a bound widget, as one undoable write (D6). */
  set value(curve: Curve1D) {
    if (!this.bound) {
      this._local.curve.load(curve);
      this.#refresh();
      return;
    }

    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const copy = curve.copy();
    if (this.writesUndo) {
      this.setPathValueUndo(ctx, this.curvePath, copy).catch((error: unknown) => {
        console.error(error);
      });
    } else {
      this.setPathValue(ctx, this.curvePath, copy);
      this.#refresh();
    }
  }

  #resolve(): Curve1D | undefined {
    if (!this.bound) {
      return this._local.curve;
    }

    const ctx = this.ctx;
    if (!ctx) {
      return undefined;
    }

    try {
      const curve = ctx.api.getValue(ctx, this.curvePath);
      return curve instanceof Curve1D ? curve : undefined;
    } catch {
      return undefined;
    }
  }

  init() {
    super.init();

    this.useDataPathUndo = false;
    // the datapath attribute already carries the prefix, so the controls must not add it again
    this.dataPrefix = "";
    this.massSetPrefix = "";
    this.#sync();
  }

  /** Builds the widget's controls again, and the editor with them. */
  rebuild() {
    this.#builtKey = undefined;
    this.#sync();
  }

  #buildKey() {
    return `${this.bound ? this.curvePath : ""}|${this.writesUndo}`;
  }

  /** Follows the curve: rebinds to a new curve object, and rebuilds what is out of date. */
  #sync() {
    if (!this.ctx) {
      return;
    }

    const curve = this.#resolve();
    if (curve === undefined) {
      if (!this.internalDisabled) {
        this.internalDisabled = true;
      }
      return;
    }
    if (this.internalDisabled) {
      this.internalDisabled = false;
    }

    if (this.#builtKey !== this.#buildKey()) {
      this.#build();
    }
    this.#listen(curve);
    this.#syncEditor(curve);
  }

  #build() {
    this.#editor?.destroy();
    this.#editor = undefined;
    this.#editorType = undefined;
    this._curveBody?.remove();

    const body = this.col();
    this._curveBody = body;
    if (!this.bound) {
      body.ctx = this._local as unknown as CTX;
    }
    // the controls built below take both from the body; each names itself, as the old ones did,
    // so a panel that labels its fields does not widen the widget with labels of its own
    body.useDataPathUndo = this.writesUndo;
    body.inherit_packflag |= PackFlags.NO_PROP_LABELS;

    const path = this.curvePath;
    const massPath = this.#massPath;

    const row = body.row();
    row.prop(`${path}.generatorType`, 0, massPath("generatorType"));
    row.iconbutton(Icons.ZOOM_OUT, "Zoom Out", () => this.zoomBy(0.9)).iconsheet = 0;
    row.iconbutton(Icons.ZOOM_IN, "Zoom In", () => this.zoomBy(1.1)).iconsheet = 0;

    this.container = body.col();

    const panel = body.panel("Range");
    panel.prop(`${path}.clipToRange`, 0, massPath("clipToRange"));
    const ranges = [
      ["xRange[0]", "X Min"],
      ["xRange[1]", "X Max"],
      ["yRange[0]", "Y Min"],
      ["yRange[1]", "Y Max"],
    ] as const;
    for (const [sub, name] of ranges) {
      const slider = panel.slider(`${path}.${sub}`, name);
      const mass = massPath(sub);
      if (mass) {
        slider.setAttribute("mass_set_path", mass);
      }
    }
    panel.closed = false;

    this.#builtKey = this.#buildKey();
  }

  #massPath = (sub: string): string | undefined => {
    const mass = this.getAttribute("mass_set_path");
    return mass ? `${mass}.${sub}` : undefined;
  };

  /** Builds the active curve type's editor, if the type changed since the last one was built. */
  #syncEditor(curve: Curve1D) {
    const type = curve.generators.active.type;
    const container = this.container;
    if (container === undefined || this.#editorType === type) {
      return;
    }

    this.#editor?.destroy();
    const uidata = saveUIData(container, "curve1d");
    container.clear();

    const Editor = getCurveEditor(type) ?? LegacyCurveEditor;
    const editor = new Editor();
    editor.build(container as unknown as Container, {
      path         : this.curvePath,
      ctx          : () => this.curveCtx,
      toolUndo     : () => this.writesUndo,
      massPath     : this.#massPath,
      canvas       : this.canvas,
      drawTransform: this.drawTransform,
      redraw       : () => this._redraw(),
      disabled     : () => this.disabled,
    });

    loadUIData(container, uidata);
    container.flushUpdate();

    this.#editor = editor;
    this.#editorType = type;
    this._redraw();
  }

  /** The editor of the active curve type. */
  get editor(): CurveEditor | undefined {
    return this.#editor;
  }

  // the curve's own events, which come synchronously: a drag's moves, and every write below it
  #onTransform = () => {
    this._redraw();
    this.#report();
  };

  #onUpdate = () => {
    this.#refresh();
  };

  #onDraw = () => {
    this._redraw();
  };

  /** Listens to `curve`, the one the widget's path names now. */
  #listen(curve: Curve1D) {
    if (curve === this.#curve && curve.subscribed("update", this)) {
      return;
    }

    for (const cb of [this.#onTransform, this.#onUpdate, this.#onDraw]) {
      this.#curve?.off("", cb);
      curve.off("", cb);
    }

    this.#curve = curve;
    this.#zoom ??= curve.uiZoom;
    this.#reported ??= snapshot(curve);

    // a callback goes at the curve's next event once the widget has left the document
    const dead = () => this.#curve !== curve || !this.isConnected;
    curve.on("transform", this.#onTransform, this, dead);
    curve.on("update", this.#onUpdate, this, dead);
    curve.on("draw", this.#onDraw, this, dead);
    curve.on("select", this.#onDraw, this, dead);
  }

  #refresh() {
    this.#sync();
    this._redraw();
    this.#report();
  }

  /**
   * Calls `on_change` with the curve, if it changed since the widget last did (D5). A bound
   * widget whose path does not resolve reports nothing, rather than its local curve.
   */
  #report() {
    const curve = this.#resolve();
    if (curve === undefined) {
      return;
    }
    const snap = snapshot(curve);
    if (snap === this.#reported) {
      return;
    }

    this.#reported = snap;
    if (this.on_change) {
      this.on_change(curve);
    }
  }

  /** Zooms the canvas by `factor`. Zoom is the widget's own, and is never written (D1). */
  zoomBy(factor: number) {
    this.#zoom = (this.#zoom ?? this.value.uiZoom) * factor;
    this._redraw();
  }

  setCSS() {
    super.setCSS();

    (this.style as unknown as Record<string, string>)["width"] = "min-contents";
    (this.style as unknown as Record<string, string>)["height"] = "min-contents";
    this.updateSize();
  }

  updateSize() {
    const dpi = UIBase.getDPI();
    const w = ~~((this.getDefault("CanvasWidth") as number) * dpi);
    const h = ~~((this.getDefault("CanvasHeight") as number) * dpi);

    let bad = w !== this.canvas.width || h !== this.canvas.height;
    bad = bad || dpi !== this._last_dpi;

    if (!bad) {
      return;
    }

    this._last_dpi = dpi;
    this.canvas.width = w;
    this.canvas.height = h;

    this.canvas.style.width = w / dpi + "px";
    this.canvas.style.height = h / dpi + "px";

    this._redraw();
  }

  _redraw() {
    //forcibly clear canvas, works better then clearRect
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.canvas.width = w;
    this.canvas.height = h;

    const canvas = this.canvas;
    const g = this.g;

    g.beginPath();
    g.rect(0, 0, canvas.width, canvas.height);
    g.fillStyle = this.getDefault("CanvasBG") as string;
    g.fill();

    g.save();

    const curve = this.value;
    const zoom = this.#zoom ?? curve.uiZoom;
    const scale = Math.max(canvas.width, canvas.height);

    g.lineWidth /= scale;

    this.drawTransform[0] = scale * zoom;
    this.drawTransform[1][0] = 0.0;
    this.drawTransform[1][1] = -1.0;

    this.drawTransform[1][0] -= 0.5 - 0.5 / zoom;
    this.drawTransform[1][1] += 0.5 - 0.5 / zoom;

    g.scale(this.drawTransform[0], -this.drawTransform[0]);
    g.translate(this.drawTransform[1][0], this.drawTransform[1][1]);

    g.lineWidth /= zoom;

    curve.draw(this.canvas, this.g, this.drawTransform);
    this.#editor?.draw(g);
    g.restore();
  }

  watchPath() {
    if (this.bound) {
      this.addPathWatch("datapath");
    }
  }

  updateFromPath(_val: unknown, _info: PathWatchInfo) {
    this.#refresh();
  }

  update() {
    super.update();

    this.updateSize();
    this.#sync();
  }

  static define() {
    return {
      tagname: "curve-widget-x",
      style  : "curvewidget",
    };
  }
}

UIBase.internalRegister(Curve1DWidget);
