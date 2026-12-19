"use strict";
import "./ui_richedit";

import * as util from "../path-controller/util/util";
import * as ui_base from "../core/ui_base";
import { Vector2, Vector3, Vector4, Quat } from "../path-controller/util/vectormath";
import { RowFrame, ColumnFrame } from "../core/ui_containers";
import { isVecProperty, PropFlags } from "../path-controller/toolsys";
import type { PathWatchInfo } from "../path-controller/controller/pathwatch";

import "./ui_widgets";

import { UIBase, PackFlags } from "../core/ui_base";

import { ToolProperty } from "../path-controller/toolsys/toolprop";
import { Button } from "./ui_button";
import { IContextBase } from "../core/context_base";
import type { PopupContainer } from "../screen/FrameManager_popup";
import type { Screen } from "../screen/FrameManager";
import type { CSSFont } from "../core/cssfont";
import { SliderTarget, sliderPresentation, type ValueSlider } from "./numslider/touch_mode";
import { SliderPanel } from "./numslider/panel";

type AnySlider = UIBase & Record<string, unknown>;

export class VectorPopupButton<CTX extends IContextBase = IContextBase> extends Button<
  CTX,
  "VectorPopupButton"
> {
  _value: Vector2 | Vector3 | Vector4 | Quat;

  constructor() {
    super();

    this._value = new Vector4();
  }

  get value() {
    return this._value;
  }
  set value(v: Vector2 | Vector3 | Vector4 | Quat) {
    this._value = v;
  }

  private castValue<V extends Vector2 | Vector3 | Vector4 | Quat>() {
    return this._value as V;
  }

  static define() {
    return {
      tagname: "vector-popup-button-x",
      style  : "vecPopupButton",
    };
  }

  _onpress = (e: unknown) => {
    const evt = e as { button?: number };
    if (evt.button && evt.button !== 0) {
      return;
    }

    if (sliderPresentation(this) === "trigger") {
      this._touchPress(e);
      return;
    }

    const panel = UIBase.createElement<UIBase>("vector-panel-x");
    const screen = this.ctx.screen;

    const popup = screen.popup(this, this) as unknown as PopupContainer;
    // a popup's parent is the screen, so the undo setting is copied rather than inherited
    popup.mergeConsecutiveEdits = this.mergeConsecutiveEdits;

    popup.add(panel);
    panel.checkInit();

    popup.button("ok", () => {
      popup.end();
    });

    if (this.hasAttribute("datapath")) {
      panel.setAttribute("datapath", this.getAttribute("datapath")!);
    }
    if (this.hasAttribute("mass_set_path")) {
      panel.setAttribute("mass_set_path", this.getAttribute("mass_set_path")!);
    }

    popup.flushUpdate();
  };

  /** The vector panel a finger edits through, built hidden at the first press and kept. */
  _touchPanel: VectorPanel<CTX> | undefined;

  // for a finger a press only arms the button; the release over it opens the slider panel
  _touchPress(e: unknown) {
    if (e !== this || this._pressOnRelease) {
      // the keyboard through click(), or a finger's release
      this._openTouchPanel();
      return;
    }
    const listen = new AbortController();
    const options = { capture: true, signal: listen.signal };
    // raw-listener: the release that ends a press the button took
    window.addEventListener(
      "pointerup",
      (up: PointerEvent) => {
        listen.abort();
        const r = this.getBoundingClientRect();
        if (
          up.clientX >= r.left &&
          up.clientX <= r.right &&
          up.clientY >= r.top &&
          up.clientY <= r.bottom
        ) {
          this._openTouchPanel();
        }
      },
      options
    );
    // raw-listener: a cancelled press opens nothing
    window.addEventListener("pointercancel", () => listen.abort(), options);
  }

  // built before the first press, so the rebuild its first value asks for lands first
  _buildTouchPanel(): VectorPanel<CTX> {
    let panel = this._touchPanel;
    if (!panel) {
      panel = UIBase.createElement("vector-panel-x") as unknown as VectorPanel<CTX>;
      panel.style.display = "none";
      for (const attr of ["datapath", "mass_set_path"]) {
        if (this.hasAttribute(attr)) {
          panel.setAttribute(attr, this.getAttribute(attr)!);
        }
      }
      panel.ctx = this.ctx;
      panel.parentWidget = this;
      this.shadow.appendChild(panel);
      panel.checkInit();
      this._touchPanel = panel;
    }
    return panel;
  }

  _openTouchPanel() {
    const panel = this._buildTouchPanel();
    panel.flushUpdate(true);
    const { targets } = panel.touchTargets();
    if (targets.length === 0) {
      return;
    }
    SliderPanel.open(targets, 0, {
      ctx                  : this.ctx,
      getBoundingClientRect: () => this.getBoundingClientRect(),
      setOpen              : () => {},
      focusTrigger         : () => this.focus(),
    });
  }

  update() {
    super.update();
    if (this._touchPanel === undefined && this.ctx && sliderPresentation(this) === "trigger") {
      this._buildTouchPanel();
    }
    // the hidden panel sits in this button's shadow root, which the screen's walk does not reach
    this._touchPanel?.update();
  }

  updateFromPath(rawValue: unknown, info: PathWatchInfo) {
    const value = rawValue as (Vector2 | Vector3 | Vector4 | Quat) | undefined;

    if (!info.resolved || !value) {
      this.internalDisabled = true;
      return;
    }

    if (this.internalDisabled) {
      this.internalDisabled = false;
    }

    if (this.value.length !== value.length) {
      switch (value.length) {
        case 2:
          this.value = new Vector2();
          break;
        case 3:
          this.value = new Vector3();
          break;
        case 4:
          this.value = new Vector4();
          break;
      }
    }

    if (this.castValue<typeof value>().vectorDistance(value as any) > 0.0001) {
      this.castValue<typeof value>().load(value as any);
      console.log("updated vector popup button value");
    }
  }
}
UIBase.internalRegister(VectorPopupButton);

export class VectorPanel<CTX extends IContextBase = IContextBase> extends ColumnFrame<
  CTX,
  "VectorPanel"
> {
  _value: Vector2 | Vector3 | Vector4 | Quat;
  declare name: string;
  axes: string;
  sliders: AnySlider[];
  /** Whether rebuild() has run; a datapath-bound panel waits for its first value. */
  _built = false;
  hasUniformSlider: boolean;
  __range: [number, number];
  _range: [number, number];
  uslider: AnySlider | undefined;

  private castValue<V extends Vector2 | Vector3 | Vector4 | Quat>() {
    return this._value as V;
  }

  get value() {
    return this._value;
  }
  set value(v: Vector2 | Vector3 | Vector4 | Quat) {
    this._value = v;
  }

  constructor() {
    super();

    this.range = [-1e17, 1e17];

    this.name = "";

    this.axes = "XYZW";
    this._value = new Vector3();
    this.sliders = [];
    this.hasUniformSlider = false;

    this.packflag |= PackFlags.FORCE_ROLLER_SLIDER;

    const makeParam = (key: string) => {
      Object.defineProperty(this, key, {
        get: function () {
          return (this as VectorPanel)._getNumParam(key);
        },

        set: function (val: unknown) {
          (this as VectorPanel)._setNumParam(key, val);
        },
      });
    };

    this.__range = [-1e17, 1e17];
    this._range = new Array(2) as [number, number];

    Object.defineProperty(this._range, 0, {
      get: () => this.__range[0],
      set: (val: number) => (this.__range[0] = val),
    });
    Object.defineProperty(this._range, 1, {
      get: () => this.__range[1],
      set: (val: number) => (this.__range[1] = val),
    });

    makeParam("isInt");
    makeParam("radix");
    makeParam("decimalPlaces");
    makeParam("baseUnit");
    makeParam("displayUnit");
    makeParam("step");
    makeParam("slideSpeed");
    makeParam("expRate");
    makeParam("stepIsRelative");

    window.vp = this;
  }

  init() {
    super.init();
    //a bound panel is rebuilt as soon as its path delivers a name and value, so building
    //here would be thrown away; updateFromPath builds it instead
    if (!this.hasAttribute("datapath")) {
      this.rebuild();
    }
    this.setCSS();

    this.background = this.getDefault("InnerPanelBG");
  }

  _getNumParam(key: string): unknown {
    return (this as unknown as Record<string, unknown>)["_" + key];
  }

  _setNumParam(key: string, val: unknown) {
    if (key === "range") {
      const v = val as [number, number];
      this.__range[0] = v[0];
      this.__range[1] = v[1];

      return;
    }

    (this as unknown as Record<string, unknown>)["_" + key] = val;

    for (const slider of this.sliders) {
      slider[key] = val;
    }
  }

  rebuild() {
    this._built = true;
    this.clear();

    if (this.name) {
      this.label(this.name);
    }

    let frame: UIBase;
    let row: RowFrame<CTX> | undefined;
    // for a finger the components sit three to a row, and the panel's "All" segment drags them
    this.compactSliders = sliderPresentation(this) === "trigger";

    if (this.compactSliders) {
      row = this.row();
      frame = row;
      row.style.gap = "8px";
      row.style.width = "100%";
    } else if (this.hasUniformSlider) {
      row = this.row();
      frame = row.col();
    } else {
      frame = this;
    }

    this.sliders = [];

    for (let i = 0; i < this.value.length; i++) {
      const vArr = this.value as unknown as number[];
      const slider = (frame as ColumnFrame<CTX>).slider(undefined, {
        name      : this.axes[i],
        defaultval: vArr[i],
        min       : this.range![0],
        max       : this.range![1],
        step      : this.step ?? 0.001,
        is_int    : this.isInt,
        packflag  : this.packflag,
      }) as unknown as AnySlider;

      slider["addLabel"] = false;
      slider["labelOnTop"] = false;

      slider["axis"] = i;
      const this2 = this;
      slider.pathOwner = { widget: this, sub: `[${i}]` };

      slider["baseUnit"] = this.baseUnit;
      slider["slideSpeed"] = this.slideSpeed;
      slider["decimalPlaces"] = this.decimalPlaces;
      slider["displayUnit"] = this.displayUnit;
      slider["isInt"] = this.isInt;
      slider["range"] = this.__range;
      slider["radix"] = this.radix;
      slider["step"] = this.step;
      slider["expRate"] = this.expRate;
      slider["stepIsRelative"] = this.stepIsRelative;

      if (this.stepIsRelative) {
        slider["step"] = ToolProperty.calcRelativeStep(this.step ?? 0, vArr[i]);
      }

      slider["on_change"] = function (this: AnySlider) {
        (this2.value as unknown as Record<number, number>)[this["axis"] as number] = this[
          "value"
        ] as number;

        if (this2.hasAttribute("datapath")) {
          this2.setPathValue(this2.ctx, this2.getAttribute("datapath")!, this2.value);
        }

        if (this2.uslider) {
          (this2.uslider as unknown as { setValue(v: number, b: boolean): void }).setValue(
            this2.uniformValue,
            false
          );
        }

        if (this2.on_change) {
          this2.on_change(this2.value);
        }
      };

      this.sliders.push(slider);
    }

    if (this.hasUniformSlider) {
      const uslider = (this.uslider = UIBase.createElement("numslider-x") as AnySlider);
      row!._prepend(uslider as unknown as UIBase<CTX>);
      if (this.compactSliders) {
        uslider.sliderPopup = false;
        uslider.style.display = "none";
      }
      uslider.checkInit();
      // it drags the whole vector, and shows its number the way the first component does
      uslider.pathOwner = { widget: this, sub: "[0]" };

      uslider["range"] = this.range;
      uslider["baseUnit"] = this.baseUnit;
      uslider["slideSpeed"] = this.slideSpeed;
      uslider["decimalPlaces"] = this.decimalPlaces;
      uslider["displayUnit"] = this.displayUnit;
      uslider["expRate"] = this.expRate;
      uslider["step"] = this.step;
      uslider["isInt"] = this.isInt;
      uslider["radix"] = this.radix;
      uslider["stepIsRelative"] = this.stepIsRelative;

      uslider["vertical"] = true;
      (uslider as unknown as { setValue(v: number, b: boolean): void }).setValue(
        this.uniformValue,
        false
      );

      this.sliders.push(uslider);

      uslider["on_change"] = () => {
        this.uniformValue = uslider["value"] as number;
      };
    } else {
      this.uslider = undefined;
    }

    this.setCSS();
  }

  /** Whether the components draw as compact triggers that open one panel for the vector. */
  compactSliders = false;

  /** The panel targets for a touch slider of this vector: each component, then "All". */
  touchTargets(slider?: ValueSlider): { targets: SliderTarget[]; index: number } {
    const targets = this.sliders
      .filter((s) => s !== this.uslider)
      .map((s, i) => {
        const wrapper = s as unknown as { numslider?: ValueSlider; _textbox?: unknown };
        return new SliderTarget({
          slider    : wrapper.numslider ?? (s as unknown as ValueSlider),
          style     : "roller",
          owner     : this,
          outer     : s,
          hasTextBox: wrapper._textbox !== undefined,
          label     : this.axes[i],
        });
      });
    if (this.uslider) {
      targets.push(
        new SliderTarget({
          slider: this.uslider as unknown as ValueSlider,
          style : "roller",
          owner : this,
          label : "All",
        })
      );
    }
    const index = targets.findIndex((target) => target.slider === slider);
    return { targets, index: Math.max(index, 0) };
  }

  get uniformValue() {
    let sum = 0.0;
    const vArr = this.value as unknown as number[];

    for (let i = 0; i < this.value.length; i++) {
      sum += isNaN(vArr[i]) ? 0.0 : vArr[i];
    }

    return sum / this.value.length;
  }

  set uniformValue(val: number) {
    const old = this.uniformValue;
    let doupdate: boolean;

    const vArr = this.value as unknown as number[];

    if (old === 0.0 || val === 0.0) {
      doupdate = (this.value as unknown as { dot(v: unknown): number }).dot(this.value) !== 0.0;

      this.value.zero();
    } else {
      const ratio = val / old;
      for (let i = 0; i < this.value.length; i++) {
        vArr[i] *= ratio;
      }

      doupdate = true;
    }

    if (doupdate) {
      if (this.hasAttribute("datapath")) {
        this.setPathValue(this.ctx, this.getAttribute("datapath")!, this.value);
      }

      if (this.on_change) {
        this.on_change(this.value);
      }

      for (let i = 0; i < this.value.length; i++) {
        (this.sliders[i] as unknown as { setValue(v: number, b: boolean): void }).setValue(
          vArr[i],
          false
        );
        (this.sliders[i] as unknown as { _redraw(): void })._redraw();
      }

      if (this.uslider) {
        (this.uslider as unknown as { setValue(v: number, b: boolean): void }).setValue(val, false);
        (this.uslider as unknown as { _redraw(): void })._redraw();
      }
    }
  }

  setValue(value: Vector2 | Vector3 | Vector4 | Quat | null | undefined) {
    if (value === null || value === undefined) {
      return;
    }

    if (value.length !== this.value.length) {
      switch (value.length) {
        case 2:
          this.value = new Vector2(value as Vector2);
          break;
        case 3:
          this.value = new Vector3(value as Vector3);
          break;
        case 4:
          this.value = new Vector4(value as Vector4);
          break;
        default:
          throw new Error("invalid vector size " + value.length);
      }

      this.rebuild();
    } else {
      this.castValue<typeof value>().load(value as any);
    }

    if (this.on_change) {
      this.on_change(this.value);
    }

    return this;
  }

  updateFromPath(value: unknown, info: PathWatchInfo) {
    const path = info.path;

    const val = value as (Vector2 & Vector3 & Vector4 & Quat) | undefined;
    if (!info.resolved || val === undefined) {
      this.internalDisabled = true;
      //show the default sliders, disabled, as an unbound panel would
      if (!this._built) {
        this.rebuild();
      }
      return;
    }

    const meta = this.getPathMeta(this.ctx, path);
    if (!isVecProperty(meta)) {
      if (!this._built) {
        this.rebuild();
      }
      return;
    }

    const name = this.getAttribute("name") ?? meta?.uiname ?? meta?.apiname;

    // keep going after the rebuild: the value and unit params below arrive in this same
    // delivery, and the watcher won't redeliver an unchanged value
    if (name !== undefined && name !== this.name) {
      this.name = name;
      this.rebuild();
    } else if (!this._built) {
      this.rebuild();
    }

    const loadNumParam = (k: string, do_rebuild = false) => {
      const self = this as unknown as Record<string, unknown>;
      const m = meta as unknown as Record<string, unknown> | undefined;
      if (m?.[k] !== undefined && self[k] === undefined) {
        self[k] = m[k];

        if (self[k] !== m[k] && do_rebuild) {
          this.doOnce(this.rebuild);
        }
      }
    };

    loadNumParam("decimalPlaces");
    loadNumParam("baseUnit");
    loadNumParam("slideSpeed");
    loadNumParam("displayUnit");
    loadNumParam("decimalPlaces");
    loadNumParam("isInt");
    loadNumParam("radix");
    loadNumParam("step");
    loadNumParam("expRate");
    loadNumParam("stepIsRelative");

    if (meta?.hasUniformSlider !== undefined && meta.hasUniformSlider !== this.hasUniformSlider) {
      this.hasUniformSlider = meta.hasUniformSlider;
      this.doOnce(this.rebuild);
    }

    if (meta?.range) {
      const update = this.range![0] !== meta.range[0] || this.range![1] !== meta.range[1];

      this.range![0] = meta.range[0];
      this.range![1] = meta.range[1];

      if (update) {
        this.doOnce(this.rebuild);
      }
    }

    this.internalDisabled = false;

    let length = (val as any)?.length ?? 0;

    if (meta !== undefined && meta.flag & PropFlags.USE_CUSTOM_GETSET) {
      const rdef = this.ctx.api.resolvePath(this.ctx, path);

      if (rdef !== undefined) {
        // set up context for getValue
        using ctx = meta.execWithContext();
        ctx.ctx = this.ctx;
        ctx.dataref = rdef.obj;
        ctx.datapath = path;

        length = meta.getValue().length;
      }
    }

    if (this.value.length !== length) {
      let newVal: Vector2 | Vector3 | Vector4 | Quat;
      switch (length) {
        case 2:
          newVal = new Vector2(val as Vector2);
          break;
        case 3:
          newVal = new Vector3(val as Vector3);
          break;
        case 4:
          newVal = new Vector4(val as Vector4);
          break;
        default: {
          const getValFn = (
            meta as unknown as {
              getValue(): { copy(): { load(v: unknown): Vector2 | Vector3 | Vector4 | Quat } };
            }
          ).getValue;
          newVal = getValFn.call(meta).copy().load(val);
          break;
        }
      }

      this.value = newVal;
      this.rebuild();

      for (let i = 0; i < this.value.length; i++) {
        (this.sliders[i] as unknown as { setValue(v: number, b: boolean): void }).setValue(
          (newVal as unknown as Record<number, number>)[i],
          false
        );
        (this.sliders[i] as unknown as { _redraw(): void })._redraw();
      }
    } else {
      const valNN = val!;
      if (
        (this.value as unknown as { vectorDistance(v: unknown): number }).vectorDistance(valNN) > 0
      ) {
        this.value.load(valNN as Vector2 & Vector3 & Vector4 & Quat);

        if (this.uslider) {
          (this.uslider as unknown as { setValue(v: number, b: boolean): void }).setValue(
            this.uniformValue,
            false
          );
        }

        for (let i = 0; i < this.value.length; i++) {
          (this.sliders[i] as unknown as { setValue(v: number, b: boolean): void }).setValue(
            (val as unknown as Record<number, number>)[i],
            false
          );
          (this.sliders[i] as unknown as { _redraw(): void })._redraw();
        }
      }
    }
  }

  update() {
    super.update();

    if (this._built && (sliderPresentation(this) === "trigger") !== this.compactSliders) {
      this.rebuild();
    }

    if (this.stepIsRelative) {
      for (const slider of this.sliders) {
        slider["step"] = ToolProperty.calcRelativeStep(
          this.step ?? 0,
          (slider as unknown as { value: number }).value
        );
      }
    }

    if (this.uslider) {
      this.uslider["step"] = this.step;
      if (this.stepIsRelative) {
        this.uslider["step"] = ToolProperty.calcRelativeStep(this.step ?? 0, this.uniformValue);
      }
    }
  }

  static define() {
    return {
      tagname: "vector-panel-x",
    };
  }
}
UIBase.internalRegister(VectorPanel);

export class ToolTip<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "ToolTip"
> {
  div: HTMLDivElement;
  _start_time: number | undefined;
  timeout: number | undefined;
  _popup: PopupContainer | undefined;
  /** Whether a finger raised the tip, which sets it in the theme's touch type and width. */
  touch = false;

  constructor() {
    super();

    this.visibleToPick = false;
    this.div = document.createElement("div");

    this.shadow.appendChild(this.div);
    this._start_time = undefined;
    this.timeout = undefined;
  }

  /**
   * Pop a tooltip at `x, y`. `timeout` is how long it stays, in milliseconds; pass `Infinity` for
   * one that stays until {@link end} is called, which is what the help picker wants — there the
   * pointer is the timer.
   *
   * With `touch`, the tip is for a finger at `x, y`: it is set in `TouchText`, centred above the
   * finger by `touchGap` and kept `touchEdge` inside the screen. Only when there is no room above
   * does it go below, by the same gap, so the finger never covers it.
   */
  static show<CTX extends IContextBase = IContextBase>(
    message: string,
    screen: UIBase<CTX>,
    x: number,
    y: number,
    timeout?: number,
    touch = false
  ) {
    const ret = UIBase.createElement<ToolTip<CTX>>(this.define().tagname);

    ret._start_time = util.time_ms();
    ret.timeout = timeout ?? (ret.getDefault("timeout") as number);
    ret.touch = touch;

    ret.text = message;
    const size = ret._estimateSize();
    if (touch) {
      return ret._showAbove(screen as unknown as Screen, x, y, size);
    }

    const pad = 5;
    const size2 = [size[0] + pad, size[1] + pad];
    const sscreen = screen as unknown as Screen;

    x = Math.min(Math.max(x, 0), sscreen.size[0] - size2[0]);
    y = Math.min(Math.max(y, 0), sscreen.size[1] - size2[1]);

    const dpi = UIBase.getDPI();

    x += 10 / dpi;
    y += 15 / dpi;

    ret._popup = sscreen.popup(ret, x, y);
    // the tip draws its own box, which the popup's theme fill would otherwise frame again
    ret._popup.frameless = true;
    ret._popup.leaveBackStack();
    ret._popup.setCSS();
    ret.div.style["padding"] = "15px";

    ret._popup.add(ret);

    return ret;
  }

  // the touch placement: centred on the finger, above it unless the screen's top is in the way
  private _showAbove(screen: Screen, x: number, y: number, size: number[]) {
    const gap = this.getDefault("touchGap", undefined, 56) as number;
    const edge = this.getDefault("touchEdge", undefined, 8) as number;
    const [width, height] = size;
    const left = Math.min(Math.max(x - width / 2, edge), screen.size[0] - width - edge);
    const above = y - gap - height;
    const top = above >= edge ? above : Math.min(y + gap, screen.size[1] - height - edge);

    this._popup = screen.popup(this, Math.max(left, 0), Math.max(top, 0));
    this._popup.frameless = true;
    this._popup.leaveBackStack();
    this._popup.setCSS();
    this._popup.add(this);
    return this;
  }

  end() {
    const popup = this._popup;
    this._popup = undefined;
    popup?.end();
  }

  init() {
    super.init();
    this.setCSS();
  }

  set text(val: string) {
    this.div.innerHTML = val.replace(/[\n]/g, "<br>\n");
  }

  get text() {
    return this.div.innerHTML;
  }

  _estimateSize() {
    const text = this.div.textContent ?? "";
    const font = this.getDefault(this.touch ? "TouchText" : "ToolTipText") as CSSFont;
    const measure = (s: string) =>
      ui_base.measureTextBlock(this, s, undefined, undefined, undefined, font);
    const block = measure(text);
    if (!this.touch) {
      return [block.width + 50, block.height + 30];
    }

    // a touch tip wraps at touchMaxWidth, so each line may take several rows
    const maxWidth = this.getDefault("touchMaxWidth", undefined, 280) as number;
    const lines = text.split("\n");
    const rows = lines.reduce(
      (n, line) => n + Math.max(1, Math.ceil(measure(line).width / maxWidth)),
      0
    );
    const rowHeight = (font.size ?? 15) * 1.35;
    const padding = this.getDefault("touchPadding", undefined, 10) as number;
    return [Math.min(block.width, maxWidth) + padding * 2 + 2, rows * rowHeight + padding * 2 + 2];
  }

  update() {
    super.update();

    const timeout = this.timeout ?? 0;
    if (isFinite(timeout) && util.time_ms() - (this._start_time ?? 0) > timeout) {
      this.end();
    }
  }

  setCSS() {
    super.setCSS();

    const color = this.getDefault("background-color") as string;
    const bcolor = this.getDefault("border-color") as string;

    this.background = color;

    const radius = this.getDefault("border-radius", undefined, 5) as number;
    const bstyle = this.getDefault("border-style", undefined, "solid") as string;
    const bwidth = this.getDefault("border-width", undefined, 1) as number;
    const padding = this.getDefault("padding", undefined, 15) as number;

    this.noMarginsOrPadding();

    const divStyle = this.div.style as unknown as Record<string, string>;
    const selfStyle = this.style as unknown as Record<string, string>;

    divStyle["padding"] = padding + "px";

    divStyle["background-color"] = "rgba(0,0,0,0)";
    divStyle["border"] = `${bwidth}px ${bstyle} ${bcolor}`;
    divStyle["border-radius"] = radius + "px";
    selfStyle["border-radius"] = radius + "px";

    const font = this.getDefault(this.touch ? "TouchText" : "ToolTipText") as {
      color: string;
      genCSS(): string;
    };
    this.div.style["color"] = font.color;
    this.div.style["font"] = font.genCSS();
    if (this.touch) {
      // one box, not the host's fill around the bordered text; set on the style, since the
      // background setter overrides the theme's fill that the next setCSS reads above
      selfStyle["background-color"] = "rgba(0,0,0,0)";
      divStyle["background-color"] = color;
      divStyle["padding"] = `${this.getDefault("touchPadding", undefined, 10) as number}px`;
      this.div.style["maxWidth"] =
        `${this.getDefault("touchMaxWidth", undefined, 280) as number}px`;
      this.div.style["lineHeight"] = "1.35";
    }
  }

  static define() {
    return {
      tagname: "tool-tip-x",
      style  : "tooltip",
    };
  }
}
UIBase.internalRegister(ToolTip);

window._ToolTip = ToolTip;
