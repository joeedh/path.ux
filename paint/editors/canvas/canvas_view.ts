import { UIBase, type IContextBase, type UIBaseDefinition } from "path.ux";

import type { PaintDocument } from "../../model/document";

/** Space kept between the document and the edge of the view when it is fitted, in CSS pixels. */
const FIT_MARGIN = 24;

/**
 * The widget that owns the canvas's `<canvas>` element. Milestone 1 draws the well and
 * the document's sheet; the render layer of milestone 2 draws the layers.
 */
export class CanvasView<CTX extends IContextBase = IContextBase> extends UIBase<CTX> {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;

  /** The zoom the sheet is drawn at. */
  zoom = 1;

  private _lastKey = "";

  constructor() {
    super();

    this.canvas = document.createElement("canvas");
    this.g = this.canvas.getContext("2d")!;

    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.shadow.appendChild(this.canvas);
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

  get doc(): PaintDocument | undefined {
    return (this.ctx as unknown as { doc?: PaintDocument } | undefined)?.doc;
  }

  update() {
    super.update();

    const rect = this.canvas.getBoundingClientRect();
    const dpi = this.getDPI();
    const doc = this.doc;
    const key = [
      rect.width,
      rect.height,
      dpi,
      doc?.width,
      doc?.height,
      doc && Array.from(doc.background).join(),
    ].join();

    if (key !== this._lastKey) {
      this._lastKey = key;
      this.draw(rect.width, rect.height, dpi);
    }
  }

  draw(width: number, height: number, dpi: number) {
    const canvas = this.canvas;
    canvas.width = Math.max(1, Math.round(width * dpi));
    canvas.height = Math.max(1, Math.round(height * dpi));

    const g = this.g;
    g.setTransform(dpi, 0, 0, dpi, 0, 0);
    g.fillStyle = this.getDefault("WellColor") as string;
    g.fillRect(0, 0, width, height);

    const doc = this.doc;
    if (!doc) {
      return;
    }

    this.zoom = Math.min(
      1,
      (width - FIT_MARGIN * 2) / doc.width,
      (height - FIT_MARGIN * 2) / doc.height
    );
    const w = doc.width * this.zoom;
    const h = doc.height * this.zoom;
    const x = Math.round((width - w) / 2);
    const y = Math.round((height - h) / 2);

    const [r, gr, b, a] = doc.background;
    g.fillStyle = `rgba(${r * 255}, ${gr * 255}, ${b * 255}, ${a})`;
    g.fillRect(x, y, w, h);

    g.strokeStyle = this.getDefault("DocumentEdge") as string;
    g.lineWidth = 1;
    g.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
  }
}
UIBase.register(CanvasView);
