import { UIBase } from "../../core/ui_base";
import { ValueButtonBase } from "../ui_widgets";
import cconst from "../../config/const";
import * as ui_base from "../../core/ui_base";
import * as units from "../../core/units";
import { Vector2 } from "../../path-controller/util/vectormath";
import * as util from "../../path-controller/util/util";
import { eventWasTouch } from "../../path-controller/util/simple_events";
import { keymap } from "../../path-controller/util/simple_events";
import type { CSSFont } from "../../core/cssfont";
import { IContextBase } from "../../core/context_base";
import { TextBox } from "../ui_textbox";
import {
  exactNumberText,
  parsePathNumber,
  pathNumberText,
} from "../../core/base/ui_base_number_text";
import { ToolPropertyTypes } from "../../path-controller/toolsys";
import type { PathWatchInfo } from "../../path-controller/controller/pathwatch";
import { roundInRange, shownStep, writePlaces } from "../slider_round";
import { SliderDefaults } from "./defaults";
import {
  endRemovedDrag,
  hasProvenLayout,
  hostListen,
  loadNumConstraints,
  unwatchSliderCanvas,
  updateSliderFromDom,
  watchSliderCanvas,
} from "./shared";
import { drawRoller } from "./roller_draw";
import { TouchPresenter } from "./touch_host";
import { sliderEvent } from "./touch_mode";

//use .setAttribute("linear") to disable nonlinear sliding
export class NumSlider<CTX extends IContextBase = IContextBase> extends ValueButtonBase<
  CTX,
  "NumSlider"
> {
  /**
   * Whether connected sliders defer drawing until their canvas has been laid out.
   * `undefined` detects it: off until a ResizeObserver has reported a laid-out page.
   */
  static deferDrawsToLayout: boolean | undefined = undefined;

  /** Every path that fires on_change passes the slider itself, never the bare number. */
  // @ts-expect-error narrows UIBase's (val: VALUE) parameter, which sliders never pass
  declare on_change: ((slider: NumSlider<CTX>) => void) | null;

  /** The canvas has had a non-zero layout since it was last hidden. */
  _laidOut = false;
  /** A redraw was deferred until the canvas is laid out. */
  _drawPending = false;
  _watchingLayout = false;
  _last_label: string | undefined;
  mdown: boolean;
  ma: InstanceType<typeof util.MovingAvg> | undefined;
  mpos: Vector2;
  start_mpos: Vector2;
  _last_overarrow: number;
  vertical: boolean;
  _last_disabled: boolean;
  _last_width: number;
  last_time: number;
  /**
   * Set while an arrow is held, until the press ends or becomes a drag. `value` is from before
   * it, and `model` says whether a model heard of the press.
   */
  _arrowPress: { value: number; model: boolean; listeners: AbortController } | undefined;
  _on_click: ((e: PointerEvent) => void) | undefined;
  __pressed: boolean;
  declare g: CanvasRenderingContext2D;
  _name: string;
  _value: number;

  constructor() {
    super();
    loadNumConstraints(this);

    this._last_label = undefined;

    this.mdown = false;
    this.ma = undefined;

    this.mpos = new Vector2();
    this.start_mpos = new Vector2();

    this._last_overarrow = 0;

    this._name = "";
    this._value = 0.0;
    this.expRate = SliderDefaults.expRate;

    this.vertical = false;
    this._last_disabled = false;
    this._last_width = 0;
    this.last_time = 0;
    this._on_click = undefined;
    this.__pressed = false;

    this.range = [-1e17, 1e17];
    this.isInt = false;
    this.editAsBaseUnit = undefined;
    this.touch = new TouchPresenter(this as never, "roller", () => this.dom);
  }

  /** How the slider draws for a finger: inline, as a trigger, or as a panel body. */
  touch: TouchPresenter;

  loadNumConstraints(
    prop?: ToolPropertyTypes | undefined,
    dom?: HTMLElement | UIBase<CTX, unknown>,
    onModifiedCallback?: (this: UIBase) => void
  ): void {
    super.loadNumConstraints(prop, dom, () => {
      if (onModifiedCallback) {
        onModifiedCallback.call(this);
      }
      this._redraw();
    });
  }

  get value() {
    return this._value;
  }

  set value(val: number) {
    this.setValue(val);
  }

  /** Current name label.  If set to null label will
   * be pulled from the datapath api.*/
  get name() {
    return (this.getAttribute("name") ?? null) || this._name;
  }

  /** Current name label.  If set to null label will
   * be pulled from the datapath api.*/
  set name(name: string | null | undefined) {
    if (name === undefined || name === null) {
      this.removeAttribute("name");
    } else {
      this.setAttribute("name", name);
    }
  }

  static define() {
    return {
      tagname          : "numslider-x",
      style            : "numslider",
      parentStyle      : "button",
      havePickClipboard: true,
    };
  }

  updateWidth(w_add = 0) {
    if (!this.touch.inline) {
      return;
    }
    const dpi = UIBase.getDPI();
    const wid = ~~((this.getDefault("width") as number) * dpi);

    if (w_add || wid !== this._last_width) {
      this._last_width = wid;
      this.setCSS(undefined, false);
    }
  }

  updateFromPath(value: unknown, info: PathWatchInfo) {
    const prop = info.prop ?? this.getPathMeta(this.ctx, info.path);

    if (prop) {
      let name: string | null | undefined;

      if (this.hasAttribute("name")) {
        name = this.getAttribute("name");
      } else {
        name = "" + prop.uiname;
      }

      if (name !== null && name !== this._name) {
        this._name = name;
        this.setCSS(undefined, false);
      }

      /* the watcher only fires on change, so constraints reload exactly when
       * the old updateConstraints flag was set */
      this.loadNumConstraints(prop);
    }

    /* super.updateFromPath updates .value for us */
    super.updateFromPath(value, info);
    sliderEvent(this, info.resolved ? "changed" : "unresolved");
  }

  private _last_packflag = 0;
  update() {
    if (this.touch.check() && this.touch.inline) {
      this.setCSS(undefined, false);
    }
    if (!this.touch.inline) {
      super.update();
      updateSliderFromDom(this);
      this.touch.tick();
      return;
    }
    if (!!this._last_disabled !== !!this.disabled || this._last_packflag !== this.packflag) {
      this._last_disabled = !!this.disabled;
      this._last_packflag = this.packflag;
      this._redraw(false);
      this.setCSS(undefined, false);
    }

    this.updateWidth();
    super.update();

    updateSliderFromDom(this);
  }

  clipboardCopy() {
    const text = exactNumberText(this, this.value) ?? "" + this.value;
    console.log("Copy", text);
    cconst.setClipboardData("value", "text/plain", text);
  }

  clipboardPaste() {
    const clipEntry = cconst.getClipboardData("text/plain");
    console.log("Paste", clipEntry);

    const data: string | undefined = typeof clipEntry === "object" ? clipEntry?.data : clipEntry;

    const displayUnit = this.editAsBaseUnit ? undefined : this.displayUnit;
    const val = parsePathNumber(this, data!, { baseUnit: this.baseUnit, displayUnit });

    if (typeof val === "number" && !isNaN(val)) {
      this.beginUndoStep();
      this.setValue(val);
    }
  }

  swapWithTextbox() {
    const tbox = UIBase.createElement<UIBase>("textbox-x") as TextBox<CTX>;
    tbox.revertOnAbort = true;

    if (this.modalRunning) {
      this.popModal();
    }

    this.mdown = false;
    this._pressed = false;

    tbox.ctx = this.ctx;
    tbox.pathOwner = { widget: this };
    tbox.checkInit();

    tbox.decimalPlaces = this.decimalPlaces;
    tbox.isInt = this.isInt;
    tbox.editAsBaseUnit = this.editAsBaseUnit;

    if (this.isInt && this.radix != 10) {
      let text = (this.value as number).toString(this.radix);
      if (this.radix === 2) text = "0b" + text;
      else if (this.radix === 16) text += "h";

      (tbox as unknown as { text: string }).text = text;
    } else {
      (tbox as unknown as { text: string }).text = pathNumberText(this, this.value);
      tbox._shownNumber = this.value;
    }

    this.parentNode!.insertBefore(tbox, this);
    //this.remove();
    this.hidden = true;
    //this.dom.hidden = true;

    const finish = (ok: boolean) => {
      const ownRadix = this.isInt && this.radix !== 10;
      // removing the box ends its edit, so the model reads the text first
      const apply = ok && !tbox.showsUneditedNumber;
      const typed = apply && !ownRadix ? tbox.modelNumber(tbox.text.trim()) : undefined;

      tbox.remove();
      this.hidden = false;

      if (apply) {
        let val: number | string = (tbox as unknown as { text: string }).text.trim();

        if (ownRadix) {
          val = parseInt(val as string);
        } else {
          const displayUnit = this.editAsBaseUnit ? undefined : this.displayUnit;

          val = typed ?? (units.parseValue(val as string, this.baseUnit, displayUnit) as number);
        }

        if (isNaN(val as number)) {
          console.log(
            "Text input error",
            val,
            (tbox as unknown as { text: string }).text.trim(),
            this.isInt
          );
          this.flash(ui_base.ErrorColors.ERROR);
        } else {
          this.beginUndoStep();
          this.setValue(val as number);
        }
      }
    };

    tbox.onend = finish;
    tbox.focus();
    tbox.select();

    //this.shadow.appendChild(tbox);
    return;
  }

  bindEvents() {
    const dir = this.range && this.range[0] > this.range[1] ? -1 : 1;

    hostListen(this, "keydown", (e) => {
      switch (e.keyCode) {
        case keymap["Left"]:
        case keymap["Down"]:
          this.beginUndoStep();
          this.setValue(
            this.value - shownStep(dir * 5 * (this.step ?? 0.1), writePlaces(this), this)
          );
          break;
        case keymap["Up"]:
        case keymap["Right"]:
          this.beginUndoStep();
          this.setValue(
            this.value + shownStep(dir * 5 * (this.step ?? 0.1), writePlaces(this), this)
          );
          break;
      }
    });

    const onmousedown = (e: PointerEvent) => {
      e.preventDefault();

      if (this.disabled) {
        this.mdown = false;
        this._pressed = false;
        e.stopPropagation();

        return;
      }

      if (e.button) {
        return;
      }

      this.mdown = true;
      this._pressed = true;
      this._redraw(false);

      if (this.overArrow(e.x, e.y)) {
        this._on_click!(e);
      } else {
        this.dragStart(e);
        e.stopPropagation();
      }
    };

    this._on_click = (e: PointerEvent) => {
      this.setMpos(e);

      if (this.disabled) {
        e.preventDefault();
        e.stopPropagation();

        return;
      }

      let step;

      if ((step = this.overArrow(e.x, e.y))) {
        if (e.shiftKey) {
          step *= 0.1;
        }

        this.beginUndoStep();
        this._beginArrowPress(e.pointerId);
        this.setValue(this.value + shownStep(step, writePlaces(this), this));
      }
    };

    hostListen(this, "pointermove", (e) => {
      this.setMpos(e);

      if (this.mdown && !this._modaldata && this.mpos.vectorDistance(this.start_mpos) > 13) {
        // the press on the arrow already started this gesture's step
        this.dragStart(e, false);
      }
    });

    hostListen(this, "dblclick", (e: MouseEvent) => {
      this.setMpos(e as unknown as PointerEvent);

      this.mdown = false;
      this._pressed = false;

      if (this.disabled || this.overArrow(e.x, e.y)) {
        e.preventDefault();
        e.stopPropagation();

        return;
      }

      e.preventDefault();
      e.stopPropagation();

      this.swapWithTextbox();
    });

    hostListen(
      this,
      "pointerdown",
      (e) => {
        this.setMpos(e);

        if (this.disabled) return;
        onmousedown(e);
      },
      { capture: true }
    );

    hostListen(this, "pointerup", (e) => {
      this.mdown = false;
      this._pressed = false;
      this._redraw(false);
    });
    /*
    hostListen(this, "touchstart", (e) => {
      if (this.disabled) return;

      e.x = e.touches[0].screenX;
      e.y = e.touches[0].screenY;

      this.dragStart(e);

      e.preventDefault();
      e.stopPropagation();
    }, {passive : false});
    //*/

    //this.addEventListener("pointerup", (e) => {
    //  return onmouseup(e);
    //});

    hostListen(this, "pointerover", (e: PointerEvent) => {
      this.setMpos(e);
      if (this.disabled) return;

      if (!this._highlight) {
        this._highlight = true;
        this._repos_canvas();
        this._redraw(false);
      }
    });

    hostListen(this, "blur", (e) => {
      this._highlight = false;
      this.mdown = false;
    });

    hostListen(this, "pointerout", (e) => {
      this.setMpos(e as unknown as PointerEvent);
      if (this.disabled) return;

      this._highlight = false;

      this.dom._background = this.getDefault("background-color");
      this._repos_canvas();
      this._redraw(false);
    });
  }

  overArrow(x: number, y: number) {
    const r = this.getBoundingClientRect();
    let rwidth;
    let rx;

    if (this.vertical) {
      rwidth = r.height;
      rx = r.y;
      x = y;
    } else {
      rwidth = r.width;
      rx = r.x;
    }

    x -= rx;
    const sz = this._getArrowSize();

    const szmargin = sz + cconst.numSliderArrowLimit;

    let step = this.step || 0.01;

    if (this.isInt) {
      step = Math.max(step, 1);
    }

    if (isNaN(step)) {
      console.error("NaN step size", "step:", this.step, "numslider:", this._id);
      this.flash("red");
      step = this.isInt ? 1 : 0.1;
    }

    if (x < szmargin) {
      return -step;
    } else if (x > rwidth - szmargin) {
      return step;
    }

    return 0;
  }

  doRange() {
    console.warn("Deprecated: NumSlider.prototype.doRange, use loadNumConstraints instead!");
    this.loadNumConstraints();
  }

  setValue(
    value: number,
    fire_onchange = true,
    setDataPath = true,
    checkConstraints = true,
    round = true
  ) {
    value = Math.min(Math.max(value, this.range![0]), this.range![1]);

    this._value = value;

    if (this.hasAttribute("integer")) {
      this.isInt = true;
    }

    if (this.isInt) {
      this._value = Math.floor(this._value);
    }

    if (checkConstraints) {
      this.loadNumConstraints();
    }

    if (setDataPath && this.ctx && this.hasAttribute("datapath")) {
      // a slider writes the value it shows (J101), except the start value Escape puts back
      if (round) {
        this._value = roundInRange(
          this._value,
          writePlaces(this),
          this,
          this.range![0],
          this.range![1]
        );
      }
      this.setPathValue(this.ctx, this.getAttribute("datapath")!, this._value);
    }

    if (fire_onchange && this.on_change) {
      this.on_change(this);
    }

    this._redraw(false);
    sliderEvent(this, "changed");
  }

  setMpos(e: PointerEvent) {
    this.mpos[0] = e.x;
    this.mpos[1] = e.y;

    if (!this.mdown) {
      this.start_mpos[0] = e.x;
      this.start_mpos[1] = e.y;
    }

    const over = this.overArrow(e.x, e.y);

    if (over !== this._last_overarrow) {
      this._last_overarrow = over;
      this._redraw(false);
    }
  }

  /**
   * Tells the model a drag starts at a press on an arrow, before the arrow's write, since the
   * press may become a drag. The release ends it, wherever the pointer is by then.
   */
  _beginArrowPress(pointerId: number) {
    this._stopArrowPress();
    this.beginPathInteractive();
    const listeners = new AbortController();
    this._arrowPress = { value: this.value, model: !!this._pathInteractive, listeners };

    const release = () => {
      this._stopArrowPress();
      this.endPathInteractive(false);
    };
    // the browser took the press over, so the arrow's write is taken back
    const cancel = (e: PointerEvent) => {
      // another finger's cancel leaves this press alone
      if (e.pointerId !== pointerId) {
        return;
      }
      // no pointerup follows, so the press that would turn into a drag ends here too
      this.mdown = false;
      this._pressed = false;
      const value = this._stopArrowPress();
      if (value !== undefined) {
        this.setValue(value, true, true, true, false);
      }
      this.endPathInteractive(true);
    };
    const options = { capture: true, signal: listeners.signal };
    // raw-listener: the press has written already, and only its end is missing
    window.addEventListener("pointerup", release, options);
    // raw-listener: a cancelled press is taken back
    window.addEventListener("pointercancel", cancel, options);
    // a window that loses the focus may never hear the release. Capture would hear every widget's blur
    window.addEventListener("blur", release, { signal: listeners.signal });
  }

  /** Stops waiting for an arrow's release. Returns the value from before the press, if one is held. */
  _stopArrowPress(): number | undefined {
    const press = this._arrowPress;
    this._arrowPress = undefined;
    press?.listeners.abort();
    return press?.value;
  }

  /** Starts a drag. `newStep` is false when the drag continues a press that already wrote. */
  dragStart(e: PointerEvent, newStep = true) {
    this.mdown = false;
    this._pressed = true;

    if (this.disabled) return;

    if (this.modalRunning) {
      console.log("modal already running for numslider", this);
      return;
    }

    // before the drag's first write, so the drag is a step of its own and the model can
    // make it one step
    if (newStep) {
      this.beginUndoStep();
    }
    // Escape goes back to before the arrow's write only when a model heard of that press
    const press = this._arrowPress;
    this._stopArrowPress();
    const pressValue = press?.model ? press.value : undefined;
    if (pressValue === undefined) {
      this.beginPathInteractive();
    }

    this.last_time = util.time_ms();

    let last_background = this.dom._background;

    this.ma = new util.MovingAvg(eventWasTouch(e) ? 8 : 2);

    const startvalue = this.value as number;
    let value = startvalue;

    let startx = this.vertical ? e.y : e.x;

    this.dom._background = this.getDefault("BoxDepressed");
    const fire = () => {
      if (this.on_change) {
        this.on_change(this);
      }
    };

    const cancel = (restore_value: boolean) => {
      this._pressed = false;

      // every exit fires on_change once below, realtime sliders included, so a realtime
      // Enter now fires once with the last move's value; a realtime release already did
      try {
        if (restore_value) {
          this.setValue(pressValue ?? startvalue, false, true, true, false);
        } else if (!this.realtime && this.value !== startvalue) {
          // a press that moved nothing leaves the model, and the undo stack, as they were
          this.setValue(this.value, false, true, true);
        }

        if (!this.realtime || restore_value) {
          this.updateWidth();
        }
        fire();

        this.dom._background = last_background; //ui_base.getDefault("background-color");
        this._redraw(false);
      } finally {
        this.popModal();
        // after the last write: a cancel has written startvalue back inside the drag
        this.endPathInteractive(restore_value);
      }
    };

    const handlers = {
      on_keydown: (e: KeyboardEvent) => {
        switch (e.keyCode) {
          case 27: //escape key
            cancel(true);
            break;
          case 13: //enter key
            cancel(false);
            break;
        }

        e.preventDefault();
        e.stopPropagation();
      },

      on_pointermove: (e: PointerEvent) => {
        if (this.disabled) return;

        e.preventDefault();
        e.stopPropagation();

        const x = this.ma!.add(this.vertical ? e.y : e.x);
        let dx = x - startx;
        startx = x;

        if (util.time_ms() - this.last_time < 35) {
          return;
        }
        this.last_time = util.time_ms();

        if (e.shiftKey) {
          dx *= 0.1;
        }

        dx *= this.vertical ? -1 : 1;
        value += dx * (this.step ?? 0.1) * 0.1 * (this.slideSpeed ?? 1.0);

        let dvalue = value - startvalue;
        const dsign = Math.sign(dvalue);

        const expRate = this.expRate ?? 1.0;

        //if (eventWasTouch(e)) {
        //  expRate = (1 + expRate)*0.5;
        //}

        if (!this.hasAttribute("linear")) {
          dvalue = Math.pow(Math.abs(dvalue), expRate) * dsign;
        }

        const realtime = this.realtime;

        // we will fire on_change ourselves in a bit
        this.setValue(startvalue + dvalue, false, realtime, true);

        /*
        if (e.shiftKey) {
          dx *= 0.1;
          this.value = startvalue2 + dx*0.1*this.step*this.slideSpeed;
          startvalue3 = this.value;
        } else {
          startvalue2 = this.value;
          this.value = startvalue3 + dx*0.1*this.step*this.slideSpeed;
        }*/

        this.updateWidth();
        this._redraw(false);
        if (this.realtime) {
          fire();
        }
      },

      on_pointerup: (e: PointerEvent) => {
        this.setMpos(e);

        // after the last write, which cancel() makes and its on_change may repeat (VectorPanel)
        cancel(false);
        this.undoBreakPoint();

        e.preventDefault();
        e.stopPropagation();
      },

      on_pointerout: (e: PointerEvent) => {
        last_background = this.getDefault<string>("background-color");

        e.preventDefault();
        e.stopPropagation();
      },

      on_pointerover: (e: PointerEvent) => {
        last_background = this.getDefault<string>("BoxHighlight");

        e.preventDefault();
        e.stopPropagation();
      },

      on_pointerdown: (e: PointerEvent) => {
        // a second press ends the drag the way a release does; cancel() fires
        // on_change itself when it writes the final value
        cancel(false);
        this.undoBreakPoint();
      },

      // a cancelled pointer ends the drag as Escape does
      on_cancel: () => cancel(true),
    };

    //events.pushModal(this.getScreen(), handlers);
    try {
      this.pushModal(handlers);
    } catch (error) {
      // no modal, so no exit will end the drag begun above
      this.endPathInteractive(false);
      throw error;
    }
  }

  get _pressed() {
    return this.__pressed;
  }

  set _pressed(v: boolean) {
    /* Try to improve usability on pen/touch displays
     * by forcing pressed state to last at least 100ms.
     */
    if (!v) {
      window.setTimeout(() => {
        const redraw = this.__pressed;

        this.__pressed = false;
        if (redraw) {
          this._redraw(false);
        }
      }, 100);
    } else {
      this.__pressed = v;
    }
  }

  setCSS(unused_setBG?: unknown, fromRedraw?: boolean) {
    /* Do not call parent class implementation. */
    if (!this.touch.inline) {
      return;
    }

    const dpi = this.getDPI();
    const ts = (this.getDefault("DefaultText") as { size: number }).size * UIBase.getDPI();
    const label = this._genLabel();

    let tw =
      ui_base.measureText(this, label, {
        size: ts,
        font: this.getDefault("DefaultText") as CSSFont,
      }).width / dpi;

    /* Enforce a minimum size based on final text. */
    tw = Math.max(tw + this._getArrowSize() * 1, this.getDefault("width") as number);

    tw += ts;
    tw = ~~tw;

    let w: number;
    let h: number;

    if (this.vertical) {
      w = this.getDefault("height") as number;
      h = tw;
    } else {
      h = this.getDefault("height") as number;
      w = tw;
    }

    w = ~~(w * dpi);
    h = ~~(h * dpi);

    this.style["width"] = this.dom.style["width"] = w / dpi + "px";
    this.style["height"] = this.dom.style["height"] = h / dpi + "px";
    this.dom.width = w;
    this.dom.height = h;

    if (!fromRedraw) {
      this._repos_canvas();
      this._redraw(true);
    }
  }

  _repos_canvas() {
    //super._repos_canvas();
  }

  updateDefaultSize() {
    /* Do nothing, don't invoke parent class method. */
  }

  updateName(force?: boolean) {
    if (!this.hasAttribute("name")) {
      return;
    }

    const name = this.getAttribute("name");

    if (name !== null && (force || name !== this._name)) {
      this._name = name;
      this.setCSS(undefined, false);
    }

    const label = this._genLabel();
    if (label !== this._last_label) {
      this._last_label = label;
      this.setCSS(undefined, false);
    }
  }

  _genLabel() {
    const val = this.value;
    let text: string;

    if (val === undefined) {
      text = "error";
    } else {
      let numVal = val === undefined ? 0.0 : val;

      if (this.isInt) {
        numVal = Math.floor(numVal);
      }

      const valStr = pathNumberText(this, numVal);

      text = valStr;
      if (!this.havePropLabel) {
        if (this._name) {
          text = this._name + ": " + text;
        } else if (this.hasAttribute("name")) {
          text = (this.getAttribute("name") ?? "") + ": " + text;
        }
      }
    }

    return text;
  }

  _watchLayout(): void {
    if (!this._watchingLayout) {
      this._watchingLayout = true;
      watchSliderCanvas(this as unknown as NumSlider);
    }
  }

  connectedCallback(): void {
    super.connectedCallback();

    //a draw deferred before the slider was removed
    if (this._drawPending) {
      this._watchLayout();
    }
  }

  disconnectedCallback(): void {
    this._laidOut = false;
    this._stopArrowPress();
    // removed mid-drag: the writes so far stand, so the model's step is committed
    endRemovedDrag(this);
    sliderEvent(this, "removed");

    if (this._watchingLayout) {
      this._watchingLayout = false;
      unwatchSliderCanvas(this as unknown as NumSlider);
    }
  }

  _redraw(fromCSS?: boolean) {
    if (!this.touch.inline) {
      return;
    }
    drawRoller(this, fromCSS);
  }

  _getArrowSize() {
    return UIBase.getDPI() * 10;
  }

  _defersDraws(): boolean {
    return NumSlider.deferDrawsToLayout ?? hasProvenLayout();
  }
}
UIBase.internalRegister(NumSlider);
