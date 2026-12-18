import { UIBase } from "../../core/ui_base";
import * as ui_base from "../../core/ui_base";
import * as units from "../../core/units";
import { Container, Label } from "../../core/ui";
import { ColumnFrame } from "../../core/ui_containers";
import * as util from "../../path-controller/util/util";
import { IContextBase } from "../../core/context_base";
import { TextBox } from "../ui_textbox";
import { continueKeyRunOnPress } from "../../core/base/ui_base_datapath";
import { modelNumberText } from "../../core/base/ui_base_number_text";
import type { PathWatchInfo } from "../../path-controller/controller/pathwatch";
import { updateSliderFromDom } from "./shared";
import { sliderPresentation } from "./touch_mode";
import { NumSlider } from "./roller";
import type { NumSliderSimpleBase } from "./simple";
// registers numslider-simple-base-x, which NumSliderSimple builds
import "./simple";

export class SliderWithTextbox<
  CTX extends IContextBase = IContextBase,
  SELF extends string = "UIBase",
> extends ColumnFrame<CTX, SELF> {
  _value: number;
  _name: string | undefined;
  _lock_textbox: boolean;
  _labelOnTop: boolean | undefined;
  _last_label_on_top: boolean | undefined;
  container: Container<CTX>;
  declare _numslider: NumSlider<CTX>;
  _last_value: number | undefined;
  declare l: Label<CTX>;
  _textbox: TextBox<CTX>;

  constructor() {
    super();

    this._value = 0;
    this._name = undefined;
    this._lock_textbox = false;
    this._labelOnTop = undefined;

    this._last_label_on_top = undefined;

    this.container = this;

    this._textbox = UIBase.createElement("textbox-x");
    this._textbox.width = 55;

    this._textbox.overrideDefault("width", this.getDefault("TextBoxWidth"));
    this._textbox.setAttribute("class", "numslider_simple_textbox");
    this._textbox.revertOnAbort = true;
    this._textbox.startSelected = true;
    this._textbox.pathOwner = { widget: this };
    // the text box commits through the slider, its sibling, which its own break never reaches
    const dom = this._textbox.dom;
    const resetKeyRun = continueKeyRunOnPress(dom, () => this._numslider);
    dom.addEventListener("focus", () => {
      this._numslider?.beginUndoStep();
      resetKeyRun();
    });

    this._last_value = undefined;
  }

  get addLabel() {
    if (this.hasAttribute("add-label")) {
      const val = ("" + this.getAttribute("add-label")).toLowerCase();
      return val === "true" || val === "yes";
    }

    return this.getDefault("addLabel");
  }

  set addLabel(v) {
    this.setAttribute("add-label", v ? "true" : "false");

    if (this.addLabel && !this.l) {
      this.doOnce(this.rebuild);
    }
  }

  /**
   * whether to put label on top or to the left of sliders
   *
   * If undefined value will be either this.getAtttribute("labelOnTop"),
   * if "labelOnTop" attribute exists, or it will be this.getDefault("labelOnTop")
   * (theme default)
   *
   * @deprecated use PackFlags.LABEL_ON_TOP
   **/
  get labelOnTop() {
    if (this.packflag & ui_base.PackFlags.LABEL_ON_TOP) {
      return true;
    }
    let ret = this._labelOnTop;

    if (ret === undefined && this.hasAttribute("labelOnTop")) {
      let val = this.getAttribute("labelOnTop");
      if (typeof val === "string") {
        val = val.toLowerCase();
        ret = val === "true" || val === "yes";
      } else {
        ret = !!val;
      }
    }

    if (ret === undefined) {
      ret = Boolean(this.getDefault("labelOnTop") as number);
    }

    return !!ret;
  }

  set labelOnTop(v) {
    if (v) {
      this.packflag |= ui_base.PackFlags.LABEL_ON_TOP;
    } else {
      this.packflag &= ~ui_base.PackFlags.LABEL_ON_TOP;
    }
    this._labelOnTop = v;
  }

  get numslider() {
    return this._numslider!;
  }

  //child classes set this in their constructors
  set numslider(v: this["_numslider"]) {
    this._numslider = v;
    this._numslider.pathOwner = { widget: this };
    this._textbox.range = this._numslider.range;
  }

  get editAsBaseUnit() {
    return this._numslider.editAsBaseUnit;
  }

  set editAsBaseUnit(v: boolean | undefined) {
    this.numslider.editAsBaseUnit = v;
  }

  get range() {
    return this.numslider.range;
  }

  set range(v: [number, number] | undefined) {
    this.numslider.range = v as [number, number];
  }

  get step() {
    return this.numslider.step;
  }

  set step(v: number | undefined) {
    this.numslider.step = v;
  }

  get expRate() {
    return this.numslider.expRate;
  }

  set expRate(v: number | undefined) {
    this.numslider.expRate = v;
  }

  get decimalPlaces() {
    return this.numslider.decimalPlaces;
  }

  set decimalPlaces(v: number | undefined) {
    this.numslider.decimalPlaces = v;
  }

  get isInt() {
    return this.numslider.isInt;
  }

  set isInt(v: boolean | undefined) {
    this.numslider.isInt = v;
  }

  get slideSpeed() {
    return this.numslider.slideSpeed;
  }

  set slideSpeed(v: number | undefined) {
    this.numslider.slideSpeed = v;
  }

  get sliderDisplayExp() {
    return this.numslider.sliderDisplayExp;
  }

  set sliderDisplayExp(v: number | undefined) {
    this.numslider.sliderDisplayExp = v;
  }

  get radix() {
    return this.numslider.radix;
  }

  set radix(v: number | undefined) {
    this.numslider.radix = v;
  }

  get stepIsRelative() {
    return this.numslider.stepIsRelative;
  }

  set stepIsRelative(v: boolean | undefined) {
    this.numslider.stepIsRelative = v;
  }

  get displayUnit() {
    return this.numslider.displayUnit;
  }

  set displayUnit(val: string | undefined) {
    const update = val !== this.displayUnit;

    this.numslider.displayUnit = this._textbox.displayUnit = val;

    if (update) {
      //this.numslider._redraw();
      this.updateTextBox();
    }
  }

  get baseUnit() {
    return this._textbox.baseUnit;
  }

  set baseUnit(val: string | undefined) {
    const update = val !== this.baseUnit;
    this.numslider.baseUnit = this._textbox.baseUnit = val;

    if (update) {
      //this.slider._redraw();
      this.updateTextBox();
    }
  }

  /** @deprecated use realtime instead */
  get realTimeTextBox() {
    return this.realtime;
  }

  /** @deprecated use realtime instead */
  set realTimeTextBox(val) {
    this.realtime = val;
  }

  get value() {
    return this._value;
  }

  set value(val) {
    this.setValue(val);
  }

  init() {
    super.init();

    this.rebuild();
    this.doOnce(() => this.updateTextBox());
  }

  rebuild() {
    this.container.clear();

    if (this.hasAttribute("name")) {
      this._name = this.getAttribute("name") ?? undefined;
    } else {
      this._name = "slider";
    }

    const strip = this.container.row();

    //strip.style['justify-content'] = 'space-between';
    strip.add(this.numslider);

    const textbox = this._textbox;
    this._textbox.overrideDefault("width", this.getDefault("TextBoxWidth"));

    // propagate pack flags
    this.numslider.packflag = this.packflag & ~ui_base.PackFlags.NO_UPDATE;
    textbox.packflag = this.packflag & ~ui_base.PackFlags.NO_UPDATE;

    const apply_textbox = () => {
      if (textbox.showsUneditedNumber) {
        return;
      }

      const text = textbox.text as unknown as string;
      const typed = this._showsRadix ? undefined : textbox.modelNumber(text);

      if (typed === undefined ? !units.isNumber(text) : isNaN(typed)) {
        textbox.flash?.("red");
        return;
      } else {
        textbox.flash?.("green");

        const displayUnit = this.editAsBaseUnit ? undefined : this.displayUnit;

        let f = typed ?? units.parseValue(text as string, this.baseUnit, displayUnit);

        if (isNaN(f as unknown as number)) {
          this.flash("red");
          return;
        }

        if (this.isInt) {
          f = Math.floor(f as unknown as number);
        }

        this._lock_textbox = true;
        this._numslider.setValue?.(f);
        this._lock_textbox = false;
      }
    };

    // read at each key, so realtime set after the build still applies
    textbox.on_change = () => {
      if (this.realtime) {
        apply_textbox();
      }
    };

    textbox.onend = (ok: boolean) => {
      if (ok && !this.realtime) {
        // the commit can follow a press on the slider that has already written
        this.numslider.beginUndoStep();
      }
      // on abort the textbox has restored its start value, which only needs
      // applying back if realtime already wrote each keystroke
      if (ok || this.realtime) {
        apply_textbox();
      }
      // the box shows the slider's value once the edit ends, not text the model clamped or
      // refused (J102)
      this.updateTextBox();
    };

    textbox.ctx = this.ctx;
    textbox.packflag = textbox.packflag | this.inherit_packflag;
    this._textbox.overrideDefault?.("width", this.getDefault("TextBoxWidth"));

    textbox.style["height"] = this.getDefault<number>("height") - 2 + "px";
    textbox.checkInit();

    // drawn for a finger, the slider's trigger shows the value and its panel types it
    this._builtTouch = sliderPresentation(this as never) !== "inline";
    if (!this._builtTouch) {
      strip.add(textbox);
    }

    textbox.setCSS();
    this.linkTextBox();

    let in_onchange = 0;

    this.numslider.on_change = (val) => {
      this._value = this.numslider.value;
      this.updateTextBox();

      if (in_onchange) {
        return;
      }

      if (this.on_change !== undefined) {
        in_onchange++;
        try {
          if (this.on_change) {
            this.on_change(this);
          }
        } catch (error) {
          util.print_stack(error as Error);
        }
      }

      in_onchange--;
    };
  }

  /** An integer in another radix, whose text is path.ux's own on a mounted path too. */
  get _showsRadix() {
    return !!this.isInt && (this.radix ?? 10) !== 10;
  }

  updateTextBox() {
    if (!this._init_done) {
      return;
    }

    if (this._lock_textbox || this._textbox.editing) return;

    // the text box writes through the slider alone; written by both, each key left two steps
    if (this._textbox.realtime) {
      this._textbox.realtime = false;
    }
    const modelText = this._showsRadix ? undefined : modelNumberText(this, this._value);
    this._textbox.text = modelText ?? this.formatNumber(this._value);
    this._textbox._shownNumber = this._value;
    this._textbox._modelText = modelText;
    this._textbox.update();

    updateSliderFromDom(this, this.numslider);
  }

  linkTextBox() {
    this.updateTextBox();

    const onchange = this.numslider.on_change!;
    this.numslider.on_change = (slider) => {
      this._value = slider.value as number;
      this.updateTextBox();
      onchange(slider);
    };
  }

  setValue(val: number, fire_onchange = true) {
    this._value = val;
    this.numslider.setValue(val, fire_onchange);
    this.updateTextBox();
  }

  updateName() {
    let name = this.getAttribute("name");

    if (!name && this.hasAttribute("datapath")) {
      const prop = this.getPathMeta(this.ctx, this.getAttribute("datapath")!);

      if (prop) {
        name = prop.uiname!;
      }
    }

    if (!name) {
      name = "[error]";
    }

    if (name !== this._name) {
      this._name = name;
      if (this.l) {
        this.l.text = name;
      }
    }
  }

  /** Whether the last rebuild packed the slider alone, for a finger. */
  _builtTouch = false;

  updateLabelOnTop() {
    const touch = sliderPresentation(this as never) !== "inline";
    if (this.labelOnTop !== this._last_label_on_top || touch !== this._builtTouch) {
      this._last_label_on_top = this.labelOnTop;
      this.rebuild();
    }
  }

  updateFromPath(value: unknown, info: PathWatchInfo) {
    if (!this.ctx || !info.resolved) {
      return;
    }

    const prop = info.prop ?? this.getPathMeta(this.ctx, info.path);

    if (!prop) {
      return;
    }

    const val = value as number;
    if (val !== this._last_value) {
      this._last_value = this._value = val;
      this.updateTextBox();
    }
  }

  _packflag = 0;
  get packflag() {
    return this._packflag;
  }
  set packflag(p) {
    this._packflag = p;
    if (this.numslider) {
      this.numslider.packflag = p;
    }
    if (this._textbox) {
      this._textbox.packflag = p;
    }
  }

  update() {
    this.updateLabelOnTop();
    super.update();

    const redraw = false;

    updateSliderFromDom(this, this.numslider);
    updateSliderFromDom(this, this._textbox);

    // propagate pack flags
    this.numslider.packflag = this.packflag & ~ui_base.PackFlags.NO_UPDATE;
    this._textbox.packflag = this.packflag & ~ui_base.PackFlags.NO_UPDATE;

    if (redraw) {
      this.setCSS();
      this.numslider.setCSS();
      this.numslider._redraw();
    }

    this.updateName();

    this.numslider.description = this.description;
    this._textbox.description = this.title; //get full, transformed toolip

    if (this.hasAttribute("datapath")) {
      this.numslider.setAttribute("datapath", this.getAttribute("datapath")!);
      this._textbox.setAttribute("datapath", this.getAttribute("datapath")!);
    }

    if (this.hasAttribute("mass_set_path")) {
      this.numslider.setAttribute("mass_set_path", this.getAttribute("mass_set_path")!);
      this._textbox.setAttribute("mass_set_path", this.getAttribute("mass_set_path")!);
    }
  }

  setCSS() {
    super.setCSS();
    this._textbox.setCSS();
    //textbox.style["margin"] = "5px";
  }
}

export class NumSliderSimple<CTX extends IContextBase = IContextBase> extends SliderWithTextbox<
  CTX,
  "NumSliderSimple"
> {
  constructor() {
    super();

    this.numslider = UIBase.createElement("numslider-simple-base-x") as this["numslider"];
  }

  static define() {
    return {
      tagname: "numslider-simple-x",
      style  : "numslider_simple",
    };
  }

  _redraw() {
    this.numslider._redraw();
  }
}

UIBase.internalRegister(NumSliderSimple);

export class NumSliderWithTextBox<
  CTX extends IContextBase = IContextBase,
> extends SliderWithTextbox<CTX, "NumSliderWithTextBox"> {
  constructor() {
    super();

    this.numslider = UIBase.createElement("numslider-x");
  }

  static define() {
    return {
      tagname: "numslider-textbox-x",
      style  : "numslider_textbox",
    };
  }

  update() {
    super.update();

    if (this.hasAttribute("name")) {
      const name = this.getAttribute("name")!;

      if (name !== this.numslider.name) {
        this.numslider.setAttribute("name", name);
        this.numslider._redraw();
      }
    }
  }

  _redraw() {
    this.numslider._redraw();
  }
}

UIBase.internalRegister(NumSliderWithTextBox);

export type NumSliderTypes<CTX extends IContextBase = IContextBase> =
  NumSlider<CTX> | NumSliderSimple<CTX> | NumSliderWithTextBox<CTX> | NumSliderSimpleBase<CTX>;
