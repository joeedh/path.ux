// The hue field, the sat/val field and the small box type they draw with

import { Vector2, Vector4 } from "../../path-controller/util/vectormath";
import { UIBase } from "../../core/ui_base";
import { keymap } from "../../path-controller/util/simple_events";
import { rgb_to_hsv, hsv_to_rgb } from "../../path-controller/util/colorutils";
import type { IContextBase } from "../../core/context_base";
import { getHueField, getFieldImage, type FieldImage } from "./images";
import { colorClipboardCopy, colorClipboardPaste, restoreOnCancel } from "./shared";

export class SimpleBox {
  pos: Vector2;
  size: Vector2;
  r: number;

  constructor(pos: number[] = [0, 0], size: number[] = [1, 1]) {
    this.pos = new Vector2(pos);
    this.size = new Vector2(size);
    this.r = 0;
  }
}

export class HueField<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "HueField"
> {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  hsva: Vector4;
  _onchange: ((hsva?: Vector4) => void) | undefined;
  // HueField

  constructor() {
    super();

    this.canvas = document.createElement("canvas");
    this.g = this.canvas.getContext("2d")!;
    this.hsva = new Vector4([0, 0, 0, 1]);
    this._onchange = undefined;
    this.shadow.appendChild(this.canvas);

    const setFromXY = (x: number, _y: number): void => {
      const dpi = this.getDPI();
      const pad = this._getPad();

      const w = this.canvas.width / dpi - pad * 2.0;
      const xp = x - pad;

      let h = xp / w;
      h = Math.min(Math.max(h, 0.0), 1.0);

      this.hsva[0] = h;

      if (this._onchange) {
        this._onchange(this.hsva);
      }

      this._redraw();
    };

    this.addEventListener("keydown", (e) => {
      switch (e.keyCode) {
        case keymap["Left"]:
        case keymap["Right"]: {
          const sign = e.keyCode === keymap["Left"] ? -1 : 1;

          this.beginUndoStep();
          this.hsva[0] = Math.min(Math.max(this.hsva[0] + 0.05 * sign, 0.0), 1.0);
          this._redraw();

          if (this._onchange) {
            this._onchange();
          }
          break;
        }
      }
    });

    this.addEventListener("mousedown", (e) => {
      if (this.modalRunning) {
        return;
      }

      // a drag starts here, so it is a step of its own
      this.beginUndoStep();

      /* ensure browser doesn't spawn its own (incompatible)
         touch->mouse emulation events}; */
      e.preventDefault();

      const restore = restoreOnCancel(this);

      const rect = this.canvas.getClientRects()[0];
      const x = e.clientX - rect.x;
      const y = e.clientY - rect.y;

      setFromXY(x, y);

      this.pushModal({
        on_mousemove: (e: MouseEvent) => {
          const rect = this.canvas.getClientRects()[0];
          const x = e.clientX - rect.x;
          const y = e.clientY - rect.y;

          setFromXY(x, y);
        },
        on_mousedown: (_e: MouseEvent) => {
          this.popModal();
        },
        on_mouseup: (_e: MouseEvent) => {
          this.popModal();
        },
        on_keydown: (e: KeyboardEvent) => {
          if (e.keyCode === keymap["Escape"]) {
            restore();
          } else if (e.keyCode === keymap["Enter"] || e.keyCode === keymap["Space"]) {
            this.popModal();
          }
        },
        on_cancel   : restore,
      });
    });
  }

  static define() {
    return {
      tagname          : "huefield-x",
      style            : "colorfield",
      havePickClipboard: true,
    };
  }

  getRGBA(): Vector4 {
    const rgb = hsv_to_rgb(this.hsva[0], this.hsva[1], this.hsva[2]);
    return new Vector4().loadXYZW(rgb[0], rgb[1], rgb[2], this.hsva[3]);
  }

  setRGBA(rgba: Vector4 | number[]): void {
    const hsv = rgb_to_hsv(rgba[0], rgba[1], rgba[2]);
    this.hsva.loadXYZW(hsv[0], hsv[1], hsv[2], rgba[3]);

    this._redraw();

    if (this._onchange) {
      this._onchange(this.hsva);
    }
  }

  clipboardCopy(): void {
    colorClipboardCopy.call(this);
  }

  clipboardPaste(): void {
    colorClipboardPaste.call(this);
  }

  _getPad(): number {
    return Math.max(this.getDefault<number>("circleSize"), 15);
  }

  _redraw(): void {
    const g = this.g;
    const canvas = this.canvas;
    const dpi = this.getDPI();

    const w = this.getDefault<number>("width");
    const h = this.getDefault<number>("hueHeight");

    canvas.width = ~~(w * dpi);
    canvas.height = ~~(h * dpi);

    canvas.style["width"] = w + "px";
    canvas.style["height"] = h + "px";

    /* create horizontal padding to make selection of
     *  endpoint hue easier */

    const rselector = ~~(this._getPad() * dpi); //~~(this.getDefault("circleSize")*dpi);
    const r_circle = this.getDefault<number>("circleSize") * dpi;

    let w2 = canvas.width;

    w2 -= rselector * 2.0;

    //g.drawImage(getHueField(w2, h2, dpi), 0, 0, w2, h2, rselector*2, 0, w2, h2);
    g.drawImage(
      getHueField(w2, canvas.height, dpi),
      0,
      0,
      w2,
      canvas.height,
      rselector,
      0,
      w2,
      canvas.height
    );

    const x = this.hsva[0] * w2 + rselector;
    const y = canvas.height * 0.5;

    g.beginPath();
    g.arc(x, y, r_circle, -Math.PI, Math.PI);
    g.closePath();

    g.strokeStyle = "white";
    g.lineWidth = 3 * dpi;
    g.stroke();

    g.strokeStyle = "grey";
    g.lineWidth = 1 * dpi;
    g.stroke();

    if (this.disabled) {
      g.beginPath();
      g.fillStyle = "rgba(25,25,25,0.75)";
      g.rect(0, 0, this.canvas.width, this.canvas.height);
      g.fill();
    }
  }

  on_disabled(): void {
    this._redraw();
  }

  on_enabled(): void {
    this._redraw();
  }
}

UIBase.internalRegister(HueField);

export class SatValField<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "SatValField"
> {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  hsva: Vector4;
  _onchange: ((hsva?: Vector4) => void) | undefined;

  constructor() {
    super();

    this.hsva = new Vector4([0, 0, 0, 1]);

    this.canvas = document.createElement("canvas");
    this.g = this.canvas.getContext("2d")!;
    this.shadow.appendChild(this.canvas);

    this._onchange = undefined;

    const setFromXY = (x: number, y: number): void => {
      const field = this._getField();
      const r = ~~(this.getDefault<number>("circleSize") * this.getDPI());

      const sat = field.x2sat(x - r);
      const val = field.y2val(y - r);

      this.hsva[1] = sat;
      this.hsva[2] = val;

      if (this._onchange) {
        this._onchange(this.hsva);
      }

      this._redraw();
    };

    this.addEventListener("keydown", (e) => {
      switch (e.keyCode) {
        case keymap["Left"]:
        case keymap["Right"]: {
          const sign = e.keyCode === keymap["Left"] ? -1 : 1;

          this.beginUndoStep();
          this.hsva[1] = Math.min(Math.max(this.hsva[1] + 0.05 * sign, 0.0), 1.0);
          this._redraw();

          if (this._onchange) {
            this._onchange(this.hsva);
          }

          break;
        }

        case keymap["Up"]:
        case keymap["Down"]: {
          const sign = e.keyCode === keymap["Down"] ? -1 : 1;

          this.beginUndoStep();
          this.hsva[2] = Math.min(Math.max(this.hsva[2] + 0.05 * sign, 0.0), 1.0);
          this._redraw();

          if (this._onchange) {
            this._onchange(this.hsva);
          }
          break;
        }
      }
    });

    this.canvas.addEventListener("mousedown", (e: MouseEvent) => {
      //a drag starts here, so the last one's undo entry is sealed here
      this.undoBreakPoint();

      if (this.modalRunning) {
        return;
      }

      /* ensure browser doesn't spawn its own (incompatible)
         touch->mouse emulation events}; */
      e.preventDefault();

      const restore = restoreOnCancel(this);

      const rect = this.canvas.getClientRects()[0];
      const x = e.clientX - rect.x;
      const y = e.clientY - rect.y;

      setFromXY(x, y);

      const mouseHandlers = {
        on_mousemove: (e: MouseEvent) => {
          const rect = this.canvas.getClientRects()[0];
          if (rect === undefined) {
            return;
          }

          const x = e.clientX - rect.x;
          const y = e.clientY - rect.y;

          setFromXY(x, y);
        },
        on_pointermove(e: PointerEvent) {
          this.on_mousemove(e);
        },
        on_mousedown: (_e: MouseEvent) => {
          this.popModal();
        },
        on_mouseup: (_e: MouseEvent) => {
          this.popModal();
        },
        on_keydown: (e: KeyboardEvent) => {
          if (e.keyCode === keymap["Escape"]) {
            restore();
          } else if (e.keyCode === keymap["Enter"] || e.keyCode === keymap["Space"]) {
            this.popModal();
          }
        },
        on_cancel   : restore,
      };
      this.pushModal(mouseHandlers);
    });

    this.canvas.addEventListener("touchstart", (e: TouchEvent) => {
      //a drag starts here, so the last one's undo entry is sealed here
      this.undoBreakPoint();

      if (this.modalRunning) {
        return;
      }

      /* ensure browser doesn't spawn its own (incompatible)
         touch->mouse emulation events}; */
      e.preventDefault();

      const restore = restoreOnCancel(this);

      const rect = this.canvas.getClientRects()[0];
      const x = e.touches[0].clientX - rect.x;
      const y = e.touches[0].clientY - rect.y;

      setFromXY(x, y);

      this.pushModal({
        on_mousemove: (e: MouseEvent & { touches?: TouchList; x?: number; y?: number }) => {
          const rect = this.canvas.getClientRects()[0];
          let mx: number;
          let my: number;

          if (e.touches?.length) {
            mx = e.touches[0].clientX - rect.x;
            my = e.touches[0].clientY - rect.y;
          } else {
            mx = e.x ?? 0;
            my = e.y ?? 0;
          }

          setFromXY(mx, my);
        },
        on_touchmove: (e: TouchEvent) => {
          const rect = this.canvas.getClientRects()[0];
          const x = e.touches[0].clientX - rect.x;
          const y = e.touches[0].clientY - rect.y;

          setFromXY(x, y);
        },
        on_mousedown: (_e: MouseEvent) => {
          this.popModal();
        },
        on_touchend: (_e: TouchEvent) => {
          this.popModal();
        },
        on_mouseup: (_e: MouseEvent) => {
          this.popModal();
        },
        on_keydown: (e: KeyboardEvent) => {
          if (e.keyCode === keymap["Escape"]) {
            restore();
          } else if (e.keyCode === keymap["Enter"] || e.keyCode === keymap["Space"]) {
            this.popModal();
          }
        },
        on_cancel   : restore,
      });
    });
  }

  static define() {
    return {
      tagname          : "satvalfield-x",
      style            : "colorfield",
      havePickClipboard: true,
    };
  }

  getRGBA(): Vector4 {
    const rgb = hsv_to_rgb(this.hsva[0], this.hsva[1], this.hsva[2]);
    return new Vector4().loadXYZW(rgb[0], rgb[1], rgb[2], this.hsva[3]);
  }

  setRGBA(rgba: Vector4 | number[]): void {
    const hsv = rgb_to_hsv(rgba[0], rgba[1], rgba[2]);
    this.hsva.loadXYZW(hsv[0], hsv[1], hsv[2], rgba[3]);

    this.update(true);
    this._redraw();

    if (this._onchange) {
      this._onchange(this.hsva);
    }
  }

  clipboardCopy(): void {
    colorClipboardCopy.call(this);
  }

  clipboardPaste(): void {
    colorClipboardPaste.call(this);
  }

  _getField(): FieldImage {
    const r = this.getDefault<number>("circleSize");
    const w = this.getDefault<number>("width");
    const h = this.getDefault<number>("height");

    //r = ~~(r*dpi);

    return getFieldImage(
      this.getDefault<number>("fieldSize"),
      w - r * 2,
      h - r * 2,
      Array.from(this.hsva) as number[]
    );
  }

  update(force_update = false): void {
    super.update();

    if (force_update) {
      this._redraw();
    }
  }

  _redraw(): void {
    const g = this.g;
    const canvas = this.canvas;
    const dpi = this.getDPI();

    const w = this.getDefault<number>("width");
    const h = this.getDefault<number>("height");

    canvas.width = ~~(w * dpi);
    canvas.height = ~~(h * dpi);

    canvas.style["width"] = w + "px";
    canvas.style["height"] = h + "px";
    //SatValField

    const rselector = ~~(this.getDefault<number>("circleSize") * dpi);

    const field = this._getField();
    const image = field.canvas;

    g.globalAlpha = 1.0;
    g.beginPath();
    g.rect(0, 0, canvas.width, canvas.height);
    g.fillStyle = "rgb(200, 200, 200)";
    g.fill();

    g.beginPath();

    const steps = 17;
    const dx = canvas.width / steps;
    const dy = canvas.height / steps;

    for (let i = 0; i < steps * steps; i++) {
      const x = (i % steps) * dx;
      const y = ~~(i / steps) * dy;

      if (i % 2 === 0) {
        continue;
      }
      g.rect(x, y, dx, dy);
    }

    g.fillStyle = "rgb(110, 110, 110)";
    g.fill();

    g.globalAlpha = this.hsva[3];
    g.drawImage(
      image,
      0,
      0,
      image.width,
      image.height,
      rselector,
      rselector,
      canvas.width - rselector * 2,
      canvas.height - rselector * 2
    );

    const hsva = this.hsva;

    const x = field.sat2x(hsva[1]) * dpi + rselector;
    const y = field.val2y(hsva[2]) * dpi + rselector;
    const r = rselector;

    g.beginPath();
    g.arc(x, y, r, -Math.PI, Math.PI);
    g.closePath();

    g.strokeStyle = "white";
    g.lineWidth = 3 * dpi;
    g.stroke();

    g.strokeStyle = "grey";
    g.lineWidth = 1 * dpi;
    g.stroke();

    if (this.disabled) {
      g.beginPath();
      g.fillStyle = "rgba(25,25,25,0.75)";
      g.rect(0, 0, this.canvas.width, this.canvas.height);
      g.fill();
    }
  }

  on_disabled(): void {
    this._redraw();
  }

  on_enabled() {
    this._redraw();
  }
}

UIBase.internalRegister(SatValField);
