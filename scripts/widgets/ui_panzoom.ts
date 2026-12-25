import { UIBase } from "../core/ui_base";
import type { UIBaseDefinition } from "../core/ui_base";
import { Container } from "../core/ui";
import { IContextBase } from "../core/context_base";
import { t } from "../core/theme_schema";
import { ToolOp, ToolRefusedError, UndoFlags } from "../path-controller/toolsys/toolop";
import { ToolHandler, type GestureStart } from "../path-controller/toolsys/toolhandler";
import type { ContextLike } from "../path-controller/controller/controller_abstract";
import { Vector2 } from "../path-controller/util/vectormath";
import { PinchViewOp, type HandedPointer, type PinchHost } from "./ui_pinch";

export interface PanZoomRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A uniform scale plus screen-space translation between content and screen
 * coordinates: screen = content * scale + pan. Pure math, so it is testable
 * without a DOM; {@link PanZoomContainer} applies it as a CSS matrix.
 */
export class PanZoomTransform {
  scale = 1;
  pan = new Vector2([0, 0]);
  minScale = 0.1;
  maxScale = 8;

  /** The screen point a content point maps to. */
  project(p: readonly [number, number] | Vector2): Vector2 {
    return new Vector2([p[0] * this.scale + this.pan[0], p[1] * this.scale + this.pan[1]]);
  }

  /** The content point a screen point maps to. */
  unproject(p: readonly [number, number] | Vector2): Vector2 {
    return new Vector2([(p[0] - this.pan[0]) / this.scale, (p[1] - this.pan[1]) / this.scale]);
  }

  panBy(dx: number, dy: number): this {
    this.pan[0] += dx;
    this.pan[1] += dy;
    return this;
  }

  /** Sets the (clamped) scale while keeping the screen point center fixed. */
  setScale(scale: number, center: readonly [number, number] | Vector2): this {
    const s = Math.min(Math.max(scale, this.minScale), this.maxScale);
    const k = s / this.scale;

    this.pan[0] = center[0] - (center[0] - this.pan[0]) * k;
    this.pan[1] = center[1] - (center[1] - this.pan[1]) * k;
    this.scale = s;

    return this;
  }

  zoomBy(factor: number, center: readonly [number, number] | Vector2): this {
    return this.setScale(this.scale * factor, center);
  }

  /** Fits rect (content space) inside the view and centers it. */
  zoomToRect(rect: PanZoomRect, viewWidth: number, viewHeight: number): this {
    const fit = Math.min(viewWidth / rect.width, viewHeight / rect.height);
    this.scale = Math.min(Math.max(fit, this.minScale), this.maxScale);

    this.pan[0] = viewWidth * 0.5 - (rect.x + rect.width * 0.5) * this.scale;
    this.pan[1] = viewHeight * 0.5 - (rect.y + rect.height * 0.5) * this.scale;

    return this;
  }

  toCSS(): string {
    return `matrix(${this.scale}, 0, 0, ${this.scale}, ${this.pan[0]}, ${this.pan[1]})`;
  }
}

/** A right-drag shorter than this in both axes still counts as a click, so its
 *  context menu opens. */
const PAN_MENU_SLOP_PX = 3;

/**
 * A container whose single content child pans and zooms under a CSS matrix.
 * Wheel zooms about the cursor; middle-drag, right-drag, or space plus
 * left-drag pans, by starting {@link PanZoomPanOp} on
 * ctx.toolstack. A right-drag that moved swallows the contextmenu event its
 * release fires, so descendants' context menus open only on a stationary
 * right-click. Children go into {@link content}; every transform change
 * dispatches a "transform" CustomEvent whose detail carries the
 * {@link PanZoomTransform}.
 */
export class PanZoomContainer<CTX extends IContextBase = IContextBase> extends Container<
  CTX,
  "PanZoomContainer"
> {
  content: Container<CTX>;
  transform = new PanZoomTransform();
  // the touch pointers down on the container, at their latest positions
  private _touches = new Map<number, HandedPointer>();

  private _suppressMenu = false;
  private _spaceDown = false;
  private _onKey = (e: KeyboardEvent) => {
    if (e.code === "Space") {
      this._spaceDown = e.type === "keydown";
    }
  };

  constructor() {
    super();

    this.content = UIBase.createElement<Container<CTX>>("container-x");
    this.content.parentWidget = this;
    this._add(this.content);
    this.content.checkInit();
  }

  static define(): UIBaseDefinition {
    return {
      tagname: "panzoom-x",
      style  : "panzoom",
      theme: {
        ZoomMin      : t.number,
        ZoomMax      : t.number,
        ZoomWheelRate: t.number,
      },
    };
  }

  init() {
    super.init();
    this._touches.clear();

    this.style.overflow = "hidden";
    this.style.position = "relative";

    this.content.ctx = this.ctx;
    this.content.checkInit();
    this.content.style.position = "absolute";
    this.content.style.transformOrigin = "0 0";

    this.transform.minScale = this.getDefault("ZoomMin") as number;
    this.transform.maxScale = this.getDefault("ZoomMax") as number;

    this.addEventListener(
      "wheel",
      (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();

        const rate = this.getDefault("ZoomWheelRate") as number;
        this.transform.zoomBy(Math.pow(rate, -e.deltaY / 120), this._local(e));
        this._updateTransform();
      },
      { passive: false }
    );

    this.addEventListener("pointerdown", (e: PointerEvent) => {
      if (this._pinchFrom(e)) {
        return;
      }
      if (e.button === 1 || e.button === 2 || (e.button === 0 && this._spaceDown)) {
        e.preventDefault();
        e.stopPropagation();
        this._suppressMenu = false;
        const ctx = this.ctx as ContextLike;
        const handler = new PanZoomPanHandler(this, e);
        ctx.toolstack.execTool(ctx, new PanZoomPanOp(), e, { handler });
      }
    });

    // Capture phase, so a moved right-drag's contextmenu is swallowed before
    // any descendant's own contextmenu handler sees it.
    this.addEventListener(
      "contextmenu",
      (e: MouseEvent) => {
        if (this._suppressMenu) {
          this._suppressMenu = false;
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true }
    );

    // The listeners are on window so a held space bar is seen without focus.
    window.addEventListener("keydown", this._onKey);
    window.addEventListener("keyup", this._onKey);
    for (const type of ["pointermove", "pointerup", "pointercancel"]) {
      window.addEventListener(type, this._onTouch, { capture: true, passive: true });
    }

    this._updateTransform();
    this.setCSS();
  }

  override remove() {
    // the window listeners that would forget them go with the container
    this._touches.clear();
    window.removeEventListener("keydown", this._onKey);
    window.removeEventListener("keyup", this._onKey);
    for (const type of ["pointermove", "pointerup", "pointercancel"]) {
      window.removeEventListener(type, this._onTouch, { capture: true });
    }
    super.remove();
  }

  /** Swallows the contextmenu event the current right-drag's release fires. */
  suppressNextMenu() {
    this._suppressMenu = true;
  }

  /** Inserts elem beneath the transformed content, in this widget's own
   *  (untransformed) coordinate space. Underlays receive no pointer events. */
  addUnderlay<T extends HTMLElement>(elem: T): T {
    elem.style.position = "absolute";
    elem.style.left = elem.style.top = "0px";
    elem.style.pointerEvents = "none";
    this.shadow.insertBefore(elem, this.content);
    return elem;
  }

  /** The screen point (widget-local) a content point maps to. */
  project(p: readonly [number, number] | Vector2): Vector2 {
    return this.transform.project(p);
  }

  /** The content point a widget-local screen point maps to. */
  unproject(p: readonly [number, number] | Vector2): Vector2 {
    return this.transform.unproject(p);
  }

  /** Sets scale and pan directly, applying the CSS matrix and firing "transform". */
  setTransform(scale: number, pan: readonly [number, number] | Vector2) {
    this.transform.scale = Math.min(
      Math.max(scale, this.transform.minScale),
      this.transform.maxScale
    );
    this.transform.pan.loadXY(pan[0], pan[1]);
    this._updateTransform();
  }

  /** Fits rect (content space) inside the widget's current bounds. */
  zoomToRect(rect: PanZoomRect) {
    const r = this.getBoundingClientRect();
    this.transform.zoomToRect(rect, r.width, r.height);
    this._updateTransform();
  }

  /** The container as the view a pinch moves, in widget-local pixels. */
  get pinchHost(): PinchHost {
    return {
      getView: () => ({
        panX: this.transform.pan[0],
        panY: this.transform.pan[1],
        zoom: this.transform.scale,
      }),
      setView     : (panX, panY, zoom) => this.setTransform(zoom, [panX, panY]),
      clientToView: (x, y) => {
        const r = this.getBoundingClientRect();
        return [x - r.x, y - r.y];
      },
    };
  }

  // a second touch on the container, while the first is down and no modal runs, starts a pinch
  private _pinchFrom(e: PointerEvent): boolean {
    if (e.pointerType !== "touch") {
      return false;
    }
    const first = [...this._touches.values()][0];
    this._touches.set(e.pointerId, {
      pointerId  : e.pointerId,
      pointerType: e.pointerType,
      x          : e.clientX,
      y          : e.clientY,
    });
    const ctx = this.ctx as ContextLike | undefined;
    const busy = (ctx?.toolstack as { modal_running?: boolean } | undefined)?.modal_running;
    if (first === undefined || ctx === undefined || busy) {
      return false;
    }
    e.preventDefault();
    e.stopPropagation();
    void PinchViewOp.start(ctx, this.pinchHost, [first, this._touches.get(e.pointerId)!]);
    return true;
  }

  private _onTouch = (event: Event) => {
    const e = event as PointerEvent;
    const touch = this._touches.get(e.pointerId);
    if (touch === undefined) {
      return;
    }
    if (e.type === "pointermove") {
      touch.x = e.clientX;
      touch.y = e.clientY;
    } else {
      this._touches.delete(e.pointerId);
    }
  };

  private _local(e: MouseEvent): [number, number] {
    const r = this.getBoundingClientRect();
    return [e.clientX - r.x, e.clientY - r.y];
  }

  private _updateTransform() {
    this.content.style.transform = this.transform.toCSS();
    this.dispatchEvent(new CustomEvent("transform", { detail: { transform: this.transform } }));
  }

  override add(...args: unknown[]) {
    return (this.content as any).add(...args);
  }

  override appendChild<T extends Node>(n: T): T {
    return this.content.appendChild(n);
  }
}
UIBase.internalRegister(PanZoomContainer);

/**
 * Pans a {@link PanZoomContainer}, in the gesture {@link PanZoomPanHandler}. Navigation is not
 * document state, so the op carries UndoFlags.NO_UNDO and commits nothing.
 */
export class PanZoomPanOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Pan",
      description: "Drag to pan the view",
      toolpath   : "panzoom.pan",
      modal      : PanZoomPanHandler,
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }
}

/**
 * The gesture of {@link PanZoomPanOp}: moves translate the container's transform, release ends it,
 * and Escape or a cancelled pointer puts the view back. A right-drag that moved past
 * PAN_MENU_SLOP_PX asks the container to swallow the contextmenu event its release fires.
 */
export class PanZoomPanHandler<
  CTX extends IContextBase = IContextBase,
> extends ToolHandler<PanZoomPanOp> {
  private _pz: PanZoomContainer<CTX> | undefined;
  private _button = 0;
  private _moved = false;
  private _startX = 0;
  private _startY = 0;
  private _lastX = 0;
  private _lastY = 0;
  /** The view the gesture found, which Escape and a cancelled pointer put back. */
  private _startScale = 1;
  private _startPan: [number, number] = [0, 0];

  constructor(pz?: PanZoomContainer<CTX>, e?: PointerEvent) {
    super();
    this._pz = pz;
    if (pz !== undefined) {
      this._startScale = pz.transform.scale;
      this._startPan = [pz.transform.pan[0], pz.transform.pan[1]];
    }
    if (e !== undefined) {
      this._button = e.button;
      this._lastX = this._startX = e.clientX;
      this._lastY = this._startY = e.clientY;
    }
  }

  override start(ctx: ContextLike, how?: GestureStart) {
    if (this._pz === undefined) {
      throw new ToolRefusedError("A pan starts from a press on a view", this.op);
    }
    super.start(ctx, how);
  }

  on_pointermove(e: PointerEvent) {
    const pz = this._pz;
    if (pz === undefined) {
      return;
    }
    if (
      Math.abs(e.clientX - this._startX) >= PAN_MENU_SLOP_PX ||
      Math.abs(e.clientY - this._startY) >= PAN_MENU_SLOP_PX
    ) {
      this._moved = true;
    }
    const t = pz.transform;
    pz.setTransform(t.scale, [
      t.pan[0] + e.clientX - this._lastX,
      t.pan[1] + e.clientY - this._lastY,
    ]);
    this._lastX = e.clientX;
    this._lastY = e.clientY;
  }

  on_pointerup(_e: PointerEvent) {
    this._finish();
  }

  on_pointercancel(_e: PointerEvent) {
    this._cancel();
  }

  override on_keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      this._cancel();
    } else if (e.key === "Enter" || e.key === " ") {
      this._finish();
    }
  }

  /** Puts the view back where the gesture found it, then ends it. */
  private _cancel() {
    this._pz?.setTransform(this._startScale, this._startPan);
    this.end(true);
  }

  private _finish() {
    const pz = this._pz;
    this._pz = undefined;
    if (pz !== undefined && this._button === 2 && this._moved) {
      pz.suppressNextMenu();
    }
    this.end(false);
  }

  override end(cancelled?: boolean) {
    this._pz = undefined;
    super.end(cancelled);
  }
}
ToolOp.register(PanZoomPanOp as unknown as Parameters<typeof ToolOp.register>[0]);
