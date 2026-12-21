// ColorPickerButton: the swatch button that opens a ColorPicker popup

import type { CSSFont } from "../../core/cssfont";
import { Vector3, Vector4 } from "../../path-controller/util/vectormath";
import { PackFlags, UIBase, drawRoundBox, getFont, color2css } from "../../core/ui_base";
import { PropTypes } from "../../path-controller/toolsys/toolprop";
import type { PathWatchInfo } from "../../path-controller/controller/pathwatch";
import cconst from "../../config/const";
import { widgetContext2D } from "../../core/base/ui_canvas";
import { mountedAt } from "../../core/base/ui_base_model";
import type { IContextBase } from "../../core/context_base";
import { contextWrangler } from "../../screen/area_wrangler";
import { colorClipboardCopy, colorClipboardPaste, type ColorWidget } from "./shared";

export class ColorPickerButton<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  Vector4,
  "ColorPickerButton"
> {
  _highlight: boolean;
  _depress: boolean;
  _label: string;
  customLabel: string | undefined;
  rgba: Vector4;
  labelDom: HTMLSpanElement;
  dom: HTMLCanvasElement;
  g: CanvasRenderingContext2D | null;
  _font: string = "DefaultText";
  _last_key: string = "";

  constructor() {
    super();

    this._highlight = false;
    this._depress = false;
    this._label = "error";

    this.customLabel = undefined;

    this.rgba = new Vector4([1, 1, 1, 1]);

    this.labelDom = document.createElement("span");
    this.labelDom.textContent = this._label;
    this.dom = document.createElement("canvas");
    this.g = widgetContext2D(this.dom);

    this.shadow.appendChild(this.labelDom);
    this.shadow.appendChild(this.dom);
  }

  get value(): Vector4 {
    return this.rgba;
  }
  set value(v: Vector4) {
    this.setValue(v, true, true);
  }

  setValue(v: Vector4, triggerOnChange = true, writeDataPath = true) {
    this.rgba.load(v);
    if (triggerOnChange) {
      this.on_change?.(this.rgba);
    }
    if (writeDataPath && this.hasAttribute("datapath")) {
      this.setPathValue(this.ctx, this.getAttribute("datapath")!, this.rgba);
    }
    this._redraw();
  }

  get label() {
    return this._label;
  }

  set label(val) {
    this._label = val;
    this.labelDom.textContent = val;
  }

  get font() {
    return this._font;
  }

  set font(val) {
    this._font = val;

    this.setCSS();
  }

  get noLabel() {
    if (!this.hasAttribute("no-label") && this.packflag & PackFlags.FORCE_PROP_LABELS) {
      return true;
    }

    let ret = "" + this.getAttribute("no-label");
    ret = ret.toLowerCase();

    return ret === "true" || ret === "yes" || ret === "on";
  }

  set noLabel(v) {
    if (this.labelDom) {
      this.labelDom.hidden = true; //will be deleted later
    }

    this.setAttribute("no-label", v ? "true" : "false");
  }

  static define() {
    return {
      tagname          : "color-picker-button-x",
      style            : "colorpickerbutton",
      havePickClipboard: true,
    };
  }

  init(): void {
    super.init();
    this._font = "DefaultText"; //this.getDefault("defaultFont");

    const enter = (_e: PointerEvent) => {
      this._highlight = true;
      this._redraw();
    };

    const leave = (_e: PointerEvent | FocusEvent) => {
      this._highlight = false;
      this._redraw();
    };

    this.addEventListener("pointerover", enter, { capture: true, passive: true });
    this.addEventListener("pointerout", leave, { capture: true, passive: true });
    this.addEventListener("focus", leave, { capture: true, passive: true });

    this.addEventListener("mousedown", (e: MouseEvent) => {
      /* ensure browser doesn't spawn its own (incompatible)
         touch->mouse emulation events}; */
      e.preventDefault();

      this._onClickButton(e);
    });

    this.setCSS();
  }

  clipboardCopy(): void {
    (colorClipboardCopy as (this: ColorWidget) => void).call(this as unknown as ColorWidget);
  }

  clipboardPaste(): void {
    (colorClipboardPaste as (this: ColorWidget) => void).call(this as unknown as ColorWidget);
  }

  getRGBA(): Vector4 {
    return this.rgba;
  }

  _onClickButton(e: MouseEvent): void {
    // a disabled button (a read-only colour's) opens no picker
    if (this.disabled) {
      return;
    }
    this.abortToolTips(4000);
    this.blur();

    if (this.onclick) {
      this.onclick(e as unknown as PointerEvent);
    }

    const colorpicker = this.ctx.screen.popup(this, this);
    const ctx = contextWrangler.makeSafeContext(this.ctx);

    colorpicker.ctx = ctx;
    colorpicker.useDataPathUndo = this.useDataPathUndo;
    colorpicker.mergeConsecutiveEdits = this.mergeConsecutiveEdits;

    const path = this.hasAttribute("datapath")
      ? (this.getAttribute("datapath") ?? undefined)
      : undefined;

    const massSetPath = this.getAttribute("mass_set_path") ?? undefined;
    const widget = colorpicker.colorPicker(path, undefined, massSetPath);

    widget.ctx = ctx;
    widget.checkInit();
    if (path !== undefined && mountedAt(this.ctx, path)) {
      // setRGBA would write the color back, with the rounding of its trip through HSV
      widget.field.setRGBA(this.rgba, undefined, undefined, undefined, false);
      widget._setSliders();
    } else {
      widget.setRGBA(this.rgba[0], this.rgba[1], this.rgba[2], this.rgba[3]);
    }

    widget.style["padding"] = "20px";

    const onchange = () => {
      this.rgba.load(widget.rgba);
      this.redraw();

      this.on_change?.(this.value);
    };

    (widget as unknown as { _onchange: (() => void) | undefined })._onchange = onchange;

    colorpicker.style["backgroundColor"] = widget.getDefault("background-color") as string;
    //colorpicker.style["border-radius"] = "25px";
    colorpicker.style["borderWidth"] = widget.getDefault("border-width") as string;
  }

  setRGBA(val: Vector4 | number[]): this {
    const a = this.rgba[3];

    const old = new Vector4(this.rgba);

    this.rgba.load(val);

    if (val.length < 4) {
      this.rgba[3] = a;
    }

    if (this.rgba.vectorDistance(old) < 0.001) {
      return this;
    }

    this.setValue(this.rgba, true, true);
    return this;
  }

  on_disabled(): void {
    this.setCSS();
    this._redraw();
  }

  _redraw(): void {
    const canvas = this.dom;
    const g = this.g;

    if (!g) {
      return;
    }

    g.clearRect(0, 0, canvas.width, canvas.height);

    //do checker pattern for alpha
    g.save();

    const grid1 = "rgb(100, 100, 100)";
    const grid2 = "rgb(175, 175, 175)";

    drawRoundBox(this, canvas, g, canvas.width, canvas.height, undefined, "clip");
    drawRoundBox(this, canvas, g, canvas.width, canvas.height, undefined, "fill", grid1);

    const cellsize = 10;
    const totx = Math.ceil(canvas.width / cellsize);
    const toty = Math.ceil(canvas.height / cellsize);

    drawRoundBox(
      this,
      canvas,
      g,
      canvas.width,
      canvas.height,
      undefined,
      "clip",
      undefined,
      undefined,
      true
    );
    g.clip();

    g.beginPath();
    for (let x = 0; x < totx; x++) {
      for (let y = 0; y < toty; y++) {
        if ((x + y) & 1) {
          continue;
        }

        g.rect(x * cellsize, y * cellsize, cellsize, cellsize);
      }
    }

    g.fillStyle = grid2;
    g.fill();

    //g.fillStyle = "orange";
    //g.beginPath();
    //g.rect(0, 0, canvas.width, canvas.height);
    //g.fill();

    const color = color2css(this.rgba);
    drawRoundBox(
      this,
      canvas,
      g,
      canvas.width,
      canvas.height,
      undefined,
      "fill",
      color,
      undefined,
      true
    );
    //drawRoundBox(elem, canvas, g, width, height, r=undefined, op="fill", color=undefined, pad=undefined) {

    if (this.disabled) {
      this._drawDisabledVeil(canvas, g);
    } else if (this._highlight) {
      //let color = "rgba(200, 200, 255, 0.5)";
      const color = this.getDefault("BoxHighlight");
      drawRoundBox(this, canvas, g, canvas.width, canvas.height, undefined, "fill", color);
    }

    g.restore();
  }

  /** Dims and hatches the swatch so a disabled button still shows its colour. */
  _drawDisabledVeil(canvas: HTMLCanvasElement, g: CanvasRenderingContext2D): void {
    const veil = this.getDefault("DisabledVeil") as string;
    drawRoundBox(
      this,
      canvas,
      g,
      canvas.width,
      canvas.height,
      undefined,
      "fill",
      veil,
      undefined,
      true
    );

    const steps = 5;
    const dt = canvas.width / steps;
    let t = 0;

    g.beginPath();
    g.lineWidth = 2;
    g.strokeStyle = this.getDefault("DisabledHatch") as string;

    for (let i = 0; i < steps; i++, t += dt) {
      g.moveTo(t, 0);
      g.lineTo(t + dt, canvas.height);
      g.moveTo(t + dt, 0);
      g.lineTo(t, canvas.height);
    }

    g.stroke();
  }

  setCSS(): void {
    super.setCSS();

    const w = this.getDefault("width") as number;
    const h = this.getDefault("height") as number;
    const dpi = this.getDPI();

    this.style["width"] = "min-contents" + "px";
    this.style["height"] = h + "px";

    this.style["flexDirection"] = "row";
    this.style["display"] = "flex";

    this.labelDom.style["color"] = this.getDefault<CSSFont>(this._font).color;
    this.labelDom.style["font"] = getFont(this, undefined, this._font, false);

    const canvas = this.dom;

    canvas.style["width"] = w + "px";
    canvas.style["height"] = h + "px";
    canvas.width = ~~(w * dpi);
    canvas.height = ~~(h * dpi);

    this.style["backgroundColor"] = "rgba(0,0,0,0)";
    this._redraw();
  }

  updateFromPath(val: unknown, info: PathWatchInfo): void {
    const path = info.path;
    const prop = info.prop ?? this.getPathMeta(this.ctx, path);

    if (prop?.data === undefined && cconst.DEBUG.verboseDataPath) {
      console.log("bad path", path);
      return;
    } else if (prop === undefined) {
      const redraw = !this.disabled;

      this.internalDisabled = true;

      if (redraw) {
        this._redraw();
      }
      return;
    }

    let redraw = this.disabled;

    this.internalDisabled = false;

    if (this.customLabel === undefined && prop.uiname && prop.uiname !== this._label) {
      this.label = prop.uiname;
    }

    if (val === undefined || val === null) {
      redraw = redraw || !this.disabled;

      this.internalDisabled = true;

      if (redraw) {
        this._redraw();
      }
    } else {
      this.internalDisabled = false;

      let dis;

      if ((val as ArrayLike<number>).length === 3) {
        dis = Vector3.prototype.vectorDistance.call(val, this.rgba);
      } else {
        dis = this.rgba.vectorDistance(val as Vector4);
      }

      if (dis > 0.0001) {
        if (prop.type === PropTypes.VEC3) {
          this.rgba.load(val as Vector4);
          this.rgba[3] = 1.0;
        } else {
          this.rgba.load(val as Vector4);
        }

        redraw = true;
      }

      if (redraw) {
        this._redraw();
      }
    }
  }

  update() {
    super.update();

    if (this.noLabel && this.labelDom.isConnected) {
      this.labelDom.remove();
    }

    if (this.customLabel !== undefined && this.customLabel !== this._label) {
      this.label = this.customLabel;
    }

    for (let i = 0; i < 4; i++) {
      const idx = i as 0 | 1 | 2 | 3;
      if (this.rgba[idx] === undefined) {
        console.warn("corrupted color or alpha detected", this.rgba);
        this.rgba[idx] = 1.0;
      }
    }

    let key =
      "" +
      this.rgba[0].toFixed(4) +
      " " +
      this.rgba[1].toFixed(4) +
      " " +
      this.rgba[2].toFixed(4) +
      " " +
      this.rgba[3].toFixed(4);
    key += this.disabled;

    if (key !== this._last_key) {
      this._last_key = key;
      this.redraw();
    }
  }

  redraw() {
    this._redraw();
  }
}
UIBase.internalRegister(ColorPickerButton as unknown as typeof UIBase);
