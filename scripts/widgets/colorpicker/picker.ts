// ColorPicker: the full picker widget, built on ColorField

import { TabContainer } from "../ui_tabs";
import { Number4, Vector3, Vector4 } from "../../path-controller/util/vectormath";
import { UIBase, color2web, web2color, validateWebColor } from "../../core/ui_base";
import { ColumnFrame } from "../../core/ui_containers";
import { PropTypes } from "../../path-controller/toolsys/toolprop";
import type { PathWatchInfo } from "../../path-controller/controller/pathwatch";
import type { IContextBase } from "../../core/context_base";
import { TextBox } from "../ui_textbox";
import { ColorField } from "./colorfield";
import { colorClipboardCopy, colorClipboardPaste } from "./shared";

const _update_temp = new Vector4();

interface SliderWidget extends UIBase {
  setValue(val: number, fire_onchange?: boolean): void;
  baseUnit: string | undefined;
  displayUnit: string | undefined;
  text?: string;
}

// @ts-expect-error - TypeScript limitation: generic classes can't properly override static methods
export class ColorPicker<CTX extends IContextBase = IContextBase> extends ColumnFrame<
  CTX,
  "ColorPicker"
> {
  _lastThemeStyle: string;
  field!: ColorField<CTX>;
  colorbox!: HTMLDivElement;
  _style!: HTMLStyleElement;
  cssText!: TextBox;
  h: SliderWidget | undefined;
  s: SliderWidget | undefined;
  v: SliderWidget | undefined;
  a: SliderWidget | undefined;
  r: SliderWidget | undefined;
  g: SliderWidget | undefined;
  b: SliderWidget | undefined;
  a2: SliderWidget | undefined;
  cmyk: SliderWidget[] | undefined;
  _no_update_textbox: boolean;
  _onchange: ((rgba: Vector4) => void) | undefined;

  constructor() {
    super();

    this._no_update_textbox = false;
    this._lastThemeStyle = this.constructor.define().style!;
  }

  //*
  get hsva(): Vector4 {
    return this.field.hsva;
  }

  get rgba(): Vector4 {
    return this.field.rgba;
  } //*/

  set description(_val: string) {
    //do not allow setting description of the colorpicker container
  }

  static setDefault(node: ColorPicker): void {
    let tabs: TabContainer;

    if (node.getClassDefault("usePanels")) {
      const panel = node.panel("Color");
      tabs = panel.tabs();
      panel.closed = true;

      panel.style["flexGrow"] = "unset";

      /* force compactness */
      panel.panelFrame.titleframe.style["flexGrow"] = "unset";
    } else {
      tabs = node.tabs();
    }

    node.cssText = node.textbox();
    node.cssText.on_change = (val: unknown) => {
      const strVal = "" + val;
      const ok = validateWebColor(strVal);
      if (!ok) {
        node.cssText.flash("red");
        return;
      } else {
        node.cssText.flash("green");
      }

      const trimmed = strVal.trim();
      const color = web2color(trimmed);

      node._no_update_textbox = true;
      node.field.setRGBA(color[0], color[1], color[2], color[3]);
      node._setSliders();

      node._no_update_textbox = false;
    };

    //tabs.overrideDefault("background-color", node.getDefault("background-color"));

    let tab = tabs.tab("HSV");

    const makeSlider = (
      tabFrame: ReturnType<typeof tabs.tab>,
      label: string,
      cb: (e: { value: number }) => void
    ): SliderWidget => {
      return tabFrame.slider(undefined, {
        name      : label,
        defaultval: 0.0,
        min       : 0.0,
        max       : 1.0,
        step      : 0.001,
        is_int    : false,
        do_redraw : true,
        callback  : cb,
      });
    };

    node.h = makeSlider(tab, "Hue", (e) => {
      const hsva = node.hsva;
      node.setHSVA(e.value, hsva[1], hsva[2], hsva[3]);
    });

    node.s = makeSlider(tab, "Saturation", (e) => {
      const hsva = node.hsva;
      node.setHSVA(hsva[0], e.value, hsva[2], hsva[3]);
    });
    node.v = makeSlider(tab, "Value", (e) => {
      const hsva = node.hsva;
      node.setHSVA(hsva[0], hsva[1], e.value, hsva[3]);
    });
    node.a = makeSlider(tab, "Alpha", (e) => {
      const hsva = node.hsva;
      node.setHSVA(hsva[0], hsva[1], hsva[2], e.value);
    });

    node.h.baseUnit = node.h.displayUnit = "none";
    node.s.baseUnit = node.s.displayUnit = "none";
    node.v.baseUnit = node.v.displayUnit = "none";
    node.a.baseUnit = node.a.displayUnit = "none";

    tab = tabs.tab("RGB");

    node.r = makeSlider(tab, "R", (e) => {
      const rgba = node.rgba;
      node.setRGBA(e.value, rgba[1], rgba[2], rgba[3]);
    });
    node.g = makeSlider(tab, "G", (e) => {
      const rgba = node.rgba;
      node.setRGBA(rgba[0], e.value, rgba[2], rgba[3]);
    });
    node.b = makeSlider(tab, "B", (e) => {
      const rgba = node.rgba;
      node.setRGBA(rgba[0], rgba[1], e.value, rgba[3]);
    });
    node.a2 = makeSlider(tab, "Alpha", (e) => {
      const rgba = node.rgba;
      node.setRGBA(rgba[0], rgba[1], rgba[2], e.value);
    });

    node.r.baseUnit = node.r.displayUnit = "none";
    node.g.baseUnit = node.g.displayUnit = "none";
    node.b.baseUnit = node.b.displayUnit = "none";
    node.a2.baseUnit = node.a2.displayUnit = "none";

    if (!node.getDefault("noCMYK")) {
      tab = tabs.tab("CMYK");
      const cmyk = node.getCMYK();

      const makeCMYKSlider = (label: string, idx: number): SliderWidget => {
        const slider = tab.slider(undefined, {
          name      : label,
          min       : 0.0,
          max       : 1.0,
          is_int    : false,
          defaultval: cmyk[idx],
          callback: (e: { value: number }) => {
            const cmyk2 = node.getCMYK();
            cmyk2[idx] = e.value;
            node.setCMYK(cmyk2[0], cmyk2[1], cmyk2[2], cmyk2[3]);
          },
          step      : 0.001,
        });

        slider.baseUnit = slider.displayUnit = "none";
        return slider;
      };

      node.cmyk = [
        makeCMYKSlider("C", 0),
        makeCMYKSlider("M", 1),
        makeCMYKSlider("Y", 2),
        makeCMYKSlider("K", 3),
      ];
    }

    node._setSliders();
  }

  static define() {
    return {
      tagname            : "colorpicker-x",
      style              : "colorfield",
      havePickClipboard  : true,
      copyForAllChildren : true,
      pasteForAllChildren: true,
    };
  }

  clipboardCopy(): void {
    colorClipboardCopy.call(this as unknown as ColorPicker);
  }

  clipboardPaste(): void {
    colorClipboardPaste.call(this as unknown as ColorPicker);
  }

  init(): void {
    super.init();

    this.field = UIBase.createElement<ColorField<CTX>>("colorfield-x");
    this.field.setAttribute("class", "colorpicker");

    this.field.packflag |= this.inherit_packflag;
    this.field.packflag |= this.packflag;

    this.field._onchange = () => {
      this._setDataPath();
      this._setSliders();

      if (this._onchange) {
        this._onchange(this.field.rgba);
      }
    };

    const style = document.createElement("style");
    style.textContent = `
      .colorpicker {
        background-color : ${this.getDefault("background-color")};
      }
    `;

    this._style = style;

    this.colorbox = document.createElement("div");
    this.colorbox.style["width"] = "100%";
    this.colorbox.style["height"] = this.getDefault("colorBoxHeight") + "px";
    this.colorbox.style["backgroundColor"] = "black";

    this.shadow.appendChild(style);
    this.field.ctx = this.ctx;

    this.shadow.appendChild(this.colorbox);
    this.add(this.field);

    this.style["width"] = this.getDefault("width") + "px";
  }

  updateColorBox(): void {
    const r = ~~(this.field.rgba[0] * 255);
    const g = ~~(this.field.rgba[1] * 255);
    const b = ~~(this.field.rgba[2] * 255);

    this.colorbox.style["backgroundColor"] = `rgb(${r},${g},${b})`;
  }

  _setSliders(): void {
    if (this.h === undefined) {
      //setDefault() wasn't called
      console.warn("colorpicker ERROR");
      return;
    }

    const hsva = this.field.hsva;
    this.h.setValue(hsva[0], false);
    this.s!.setValue(hsva[1], false);
    this.v!.setValue(hsva[2], false);
    this.a!.setValue(hsva[3], false);

    const rgba = this.field.rgba;

    this.r!.setValue(rgba[0], false);
    this.g!.setValue(rgba[1], false);
    this.b!.setValue(rgba[2], false);
    this.a2!.setValue(rgba[3], false);

    if (this.cmyk) {
      const cmyk = this.field.getCMYK();

      for (let i = 0; i < 4; i++) {
        this.cmyk[i].setValue(cmyk[i as Number4], false);
      }
    }

    this.updateColorBox();

    if (!this._no_update_textbox) {
      this.cssText.text = color2web(this.field.rgba as unknown as number[]);
    }
  }

  watchPath(): void {
    if (this.hasAttribute("datapath")) {
      /* heavy reaction (field redraw + slider sync): trailing debounce */
      this.addPathWatch("datapath", { debounce: { trailing: 100 } });
    }
  }

  updateFromPath(val: unknown, info: PathWatchInfo): void {
    if (!info.resolved) {
      //console.warn("Bad datapath", this.getAttribute("datapath"));
      this.internalDisabled = true;
      return;
    }

    this.internalDisabled = false;

    const prop = info.prop ?? this.getPathMeta(this.ctx, info.path);

    _update_temp.load(val as number[]);

    if (prop?.type === PropTypes.VEC3) {
      _update_temp[3] = 1.0;
    }

    if (_update_temp.vectorDistance(this.field.rgba) > 0.01) {
      this.field.setRGBA(_update_temp[0], _update_temp[1], _update_temp[2], _update_temp[3], false);
      this._setSliders();
      this.field.update(true);
    }
  }

  updateThemeOverride(): boolean {
    const themeClass = this.getStyleClass();
    if (themeClass === this._lastThemeStyle) {
      return false;
    }

    this._lastThemeStyle = themeClass;
    this.field.overrideClass(themeClass);

    this.flushSetCSS();
    this.flushUpdate();

    return true;
  }

  update(): void {
    this.updateThemeOverride();

    super.update();
  }

  _setDataPath(): void {
    if (this.hasAttribute("datapath")) {
      const prop = this.getPathMeta(this.ctx, this.getAttribute("datapath")!);

      if (prop === undefined) {
        console.warn("Bad data path for color field:", this.getAttribute("datapath"));
      }

      let val: Vector4 | Vector3 = this.field.rgba;
      if (prop?.type === PropTypes.VEC3) {
        val = new Vector3();
        (val as Vector3).load(this.field.rgba);
      }

      this.setPathValue(this.ctx, this.getAttribute("datapath")!, val);
    }
  }

  getCMYK(): Vector4 {
    return this.field.getCMYK();
  }

  setCMYK(c: number, m: number, y: number, k: number): void {
    this.field.setCMYK(c, m, y, k);
    this._setSliders();
    this._setDataPath();
  }

  setHSVA(h: number, s: number, v: number, a: number): void {
    this.field.setHSVA(h, s, v, a);
    this._setSliders();
    this._setDataPath();
  }

  getRGBA(): Vector4 {
    return this.field.getRGBA();
  }

  setRGBA(r: number | number[], g?: number, b?: number, a?: number): void {
    this.field.setRGBA(r, g, b, a);
    this._setSliders();
    this._setDataPath();
  }
}

UIBase.internalRegister(ColorPicker as unknown as typeof UIBase);
