import { UIBase, type IContextBase, type UIBaseDefinition } from "path.ux";

import type { PaintDocument } from "../../model/document";
import { addFrameView, type FrameView } from "../../render/frame_loop";
import { drawDocument } from "../../render/view_render";
import type { ViewTransform } from "../../render/view_render";
import type { ShapePreview } from "../../render/shape_render";

/** What the view needs from the editor around it. */
export interface CanvasViewHost {
  readonly doc: PaintDocument | undefined;
  readonly viewTransform: ViewTransform;
  /** A shape gesture's preview; shapes it moves are drawn moved. */
  readonly shapePreview: ShapePreview | undefined;
  /** Changes whenever the overlay must be drawn again. */
  overlayKey(): string;
  drawOverlay(g: CanvasRenderingContext2D): void;
  /** Called when the view's size in CSS pixels changes, so the editor can fit the document. */
  onViewResize(width: number, height: number): void;
  onViewPointerDown(e: PointerEvent): void;
  onViewPointerMove(e: PointerEvent): void;
  onViewPointerLeave(): void;
  onViewWheel(e: WheelEvent): void;
}

const docSerials = new WeakMap<object, number>();
let nextSerial = 1;

// a number for each document object, so a new document always draws again
function serialOf(obj: object) {
  let n = docSerials.get(obj);
  if (n === undefined) {
    n = nextSerial++;
    docSerials.set(obj, n);
  }
  return n;
}

/**
 * The widget that owns the canvas's `<canvas>` element. It draws the document under the
 * editor's transform from the app's frame loop and hands pointer events to the editor.
 */
export class CanvasView<CTX extends IContextBase = IContextBase>
  extends UIBase<CTX>
  implements FrameView
{
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  host: CanvasViewHost | undefined;

  /** The view's size in CSS pixels, as last measured. */
  width = 0;
  height = 0;

  constructor() {
    super();

    this.canvas = document.createElement("canvas");
    this.g = this.canvas.getContext("2d")!;

    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.touchAction = "none";
    this.shadow.appendChild(this.canvas);

    // raw-listener: each press takes a row of the mode's gesture machine (paint/core/gestures.ts)
    this.canvas.addEventListener("pointerdown", (e) => this.host?.onViewPointerDown(e));
    this.canvas.addEventListener("pointermove", (e) => this.host?.onViewPointerMove(e));
    this.canvas.addEventListener("pointerleave", () => this.host?.onViewPointerLeave());
    this.canvas.addEventListener("wheel", (e) => this.host?.onViewWheel(e), { passive: false });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  static define(): UIBaseDefinition {
    return {
      tagname: "paint-canvas-view-x",
      style  : "paintcanvas",
    };
  }

  init() {
    super.init();
    this.style.display = "block";
    this.style.flexGrow = "1";
    this.style.minHeight = "0px";
    this.style.overflow = "hidden";
  }

  update() {
    super.update();

    if (this.isConnected) {
      addFrameView(this);
    }
  }

  /** The point of an event in the view, in CSS pixels from its top left. */
  eventToView(e: { clientX: number; clientY: number }): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  drawKey() {
    const rect = this.canvas.getBoundingClientRect();
    const host = this.host;
    const doc = host?.doc;

    if (rect.width !== this.width || rect.height !== this.height) {
      this.width = rect.width;
      this.height = rect.height;
      host?.onViewResize(rect.width, rect.height);
    }

    const parts: (string | number | boolean)[] = [rect.width, rect.height, this.getDPI()];

    if (host && doc) {
      const t = host.viewTransform;
      parts.push(serialOf(doc), t.panX, t.panY, t.zoom, Array.from(doc.background).join());
      for (const layer of doc.layers) {
        parts.push(layer.id, layer.revision, layer.visible, layer.opacity);
      }
      parts.push(host.overlayKey());
    }

    return parts.join(" ");
  }

  draw() {
    const dpi = this.getDPI();
    const canvas = this.canvas;
    const width = Math.max(1, Math.round(this.width * dpi));
    const height = Math.max(1, Math.round(this.height * dpi));

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const g = this.g;
    const host = this.host;
    const doc = host?.doc;

    if (!host || !doc) {
      g.setTransform(dpi, 0, 0, dpi, 0, 0);
      g.fillStyle = this.getDefault("WellColor") as string;
      g.fillRect(0, 0, this.width, this.height);
      return;
    }

    drawDocument(
      g,
      doc,
      host.viewTransform,
      this.width,
      this.height,
      dpi,
      {
        well        : this.getDefault("WellColor") as string,
        edge        : this.getDefault("DocumentEdge") as string,
        checkerLight: this.getDefault("CheckerLight") as string,
        checkerDark : this.getDefault("CheckerDark") as string,
      },
      host.shapePreview
    );

    host.drawOverlay(g);
  }
}
UIBase.register(CanvasView);
