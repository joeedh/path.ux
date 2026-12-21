// ColorField: the sat/val and hue fields together with the colour-model state

import { Vector4 } from "../../path-controller/util/vectormath";
import { UIBase } from "../../core/ui_base";
import { ColumnFrame } from "../../core/ui_containers";
import {
  rgb_to_hsv,
  hsv_to_rgb,
  cmyk_to_rgb,
  rgb_to_cmyk,
} from "../../path-controller/util/colorutils";
import type { IContextBase } from "../../core/context_base";
import { HueField, SatValField } from "./fields";

export class ColorField<CTX extends IContextBase = IContextBase> extends ColumnFrame<
  CTX,
  "ColorField"
> {
  hsva: Vector4;
  rgba: Vector4;
  satvalfield: SatValField<CTX>;
  huefield: HueField<CTX>;
  _onchange: ((hsvaOrRgba: Vector4, rgba?: Vector4) => void) | undefined;
  _lastThemeStyle: string;
  _last_dpi: number | undefined;

  constructor() {
    super();

    this.hsva = new Vector4([0.05, 0.6, 0.15, 1.0]);
    this.rgba = new Vector4([0, 0, 0, 0]);
    this._onchange = undefined;
    this._last_dpi = undefined;

    this._recalcRGBA();

    this._lastThemeStyle = this.constructor.define().style!;

    const satvalfield = UIBase.createElement<SatValField<CTX>>("satvalfield-x");
    this.satvalfield = satvalfield;
    satvalfield.hsva = this.hsva;

    const huefield = UIBase.createElement<HueField<CTX>>("huefield-x");
    this.huefield = huefield;
    huefield.hsva = this.hsva;

    huefield._onchange = () => {
      this.satvalfield._redraw();
      this._recalcRGBA();

      if (this._onchange) {
        this._onchange(this.rgba);
      }
    };

    satvalfield._onchange = () => {
      this._recalcRGBA();

      if (this._onchange) {
        this._onchange(this.rgba);
      }
    };

    this._add(satvalfield);
    this._add(huefield);

    satvalfield.checkInit();
    huefield.checkInit();
  }

  static define() {
    return {
      tagname: "colorfield-x",
      style  : "colorfield",
    };
  }

  setCMYK(c: number, m: number, y: number, k: number): void {
    const rgb = cmyk_to_rgb(c, m, y, k);
    const hsv = rgb_to_hsv(rgb[0], rgb[1], rgb[2]);

    this.setHSVA(hsv[0], hsv[1], hsv[2], this.hsva[3]);
  }

  getCMYK(): Vector4 {
    const rgb = hsv_to_rgb(this.hsva[0], this.hsva[1], this.hsva[2]);
    return rgb_to_cmyk(rgb[0], rgb[1], rgb[2]);
  }

  setHSVA(h: number, s: number, v: number, a = 1.0, fire_onchange = true): void {
    this.hsva[0] = h;
    this.hsva[1] = s;
    this.hsva[2] = v;
    this.hsva[3] = a;

    this._recalcRGBA();
    this.update(true);

    if (this._onchange && fire_onchange) {
      this._onchange(this.hsva, this.rgba);
    }
  }

  _recalcRGBA(): this {
    const ret = hsv_to_rgb(this.hsva[0], this.hsva[1], this.hsva[2]);

    this.rgba[0] = ret[0];
    this.rgba[1] = ret[1];
    this.rgba[2] = ret[2];
    this.rgba[3] = this.hsva[3];

    return this;
  }

  updateDPI(force_update: boolean = false, _in_update: boolean = false): boolean | undefined {
    const dpi = this.getDPI();

    let update = force_update;
    update = update || dpi != this._last_dpi;

    if (update) {
      this._last_dpi = dpi;

      if (!_in_update) this._redraw();

      return true;
    }
    return undefined;
  }

  getRGBA(): Vector4 {
    const rgb = hsv_to_rgb(this.hsva[0], this.hsva[1], this.hsva[2]);
    return new Vector4().loadXYZW(rgb[0], rgb[1], rgb[2], this.hsva[3]);
  }

  setRGBA(
    r: number | Vector4 | number[],
    g?: number,
    b?: number,
    a = 1.0,
    fire_onchange = true
  ): void {
    let r0: number;
    let g0: number;
    let b0: number;
    let a0: number;

    if (typeof r === "object") {
      r0 = r[0];
      g0 = r[1];
      b0 = r[2];
      a0 = r[3] ?? a;
    } else {
      r0 = r;
      g0 = g!;
      b0 = b!;
      a0 = a;
    }

    const hsv = rgb_to_hsv(r0, g0, b0);

    this.hsva[0] = hsv[0];
    this.hsva[1] = hsv[1];
    this.hsva[2] = hsv[2];
    this.hsva[3] = a0;

    this._recalcRGBA();
    this.update(true);

    if (this._onchange && fire_onchange) {
      this._onchange(this.hsva, this.rgba);
    }
  }

  updateThemeOverride(): boolean {
    const themeClass = this.getStyleClass();
    if (themeClass === this._lastThemeStyle) {
      return false;
    }

    this._lastThemeStyle = themeClass;
    this.huefield.overrideClass(themeClass);
    this.satvalfield.overrideClass(themeClass);

    for (let i = 0; i < 3; i++) {
      this.flushSetCSS();
      this.flushUpdate();
    }

    return true;
  }

  update(force_update = false): void {
    super.update();

    this.updateThemeOverride();

    const redrawDPI = this.updateDPI(force_update, true);
    const redraw = redrawDPI || force_update;

    if (redraw) {
      this.satvalfield.update(true);
      this._redraw();
    }
  }

  setCSS(): void {
    super.setCSS();

    this.style.flexGrow = "" + this.getDefault<number>("flex-grow");
  }

  _redraw(): void {
    this.satvalfield._redraw();
    this.huefield._redraw();
  }
}

UIBase.internalRegister(ColorField);
