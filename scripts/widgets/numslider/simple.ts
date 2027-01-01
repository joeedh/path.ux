import { UIBase } from "../../core/ui_base";
import * as ui_base from "../../core/ui_base";
import { widgetContext2D } from "../../core/base/ui_canvas";
import { Vector2 } from "../../path-controller/util/vectormath";
import * as util from "../../path-controller/util/util";
import { eventWasTouch } from "../../path-controller/util/simple_events";
import type { ModalHandlers } from "../../path-controller/util/modal_events";
import { keymap } from "../../path-controller/util/simple_events";
import { IContextBase } from "../../core/context_base";
import type { Integer, ToolPropertyBase } from "../../path-controller/toolsys/toolprop";
import { Numeric, UnitSpec } from "../../path-controller/toolsys/toolprop";
import type { PathWatchInfo } from "../../path-controller/controller/pathwatch";
import { roundInRange, shownStep, writePlaces } from "../slider_round";
import { endRemovedDrag, hostListen, updateSliderFromDom } from "./shared";
import { TouchPresenter } from "./touch_host";
import { sliderEvent } from "./touch_mode";

export class NumSliderSimpleBase<CTX extends IContextBase> extends UIBase<
  CTX,
  unknown,
  "NumSliderSimpleBase"
> {
  canvas: HTMLCanvasElement;
  /** How the slider draws for a finger: inline, as a trigger, or as a panel body. */
  touch: TouchPresenter;
  g: CanvasRenderingContext2D | null;
  highlight: boolean;
  _value: number;
  ma: InstanceType<typeof util.MovingAvg> | undefined;
  _focus: boolean;
  modal: unknown;
  _last_slider_key: string;
  /** Receives the slider, like NumSlider's on_change. */
  // @ts-expect-error narrows UIBase's (val: VALUE) parameter, which sliders never pass
  declare on_change: ((slider: NumSliderSimpleBase<CTX>) => void) | null;

  declare numeric: Numeric;
  declare integer?: Integer;
  declare units: UnitSpec;

  constructor() {
    super();

    this.numeric = new Numeric().load({ range: [0, 1] });
    this.units = new UnitSpec();

    this.canvas = document.createElement("canvas");
    this.g = widgetContext2D(this.canvas);

    this.canvas.style["pointerEvents"] = "none";

    this.highlight = false;

    this.shadow.appendChild(this.canvas);
    this.touch = new TouchPresenter(this as never, "simple", () => this.canvas);
    this._value = 0.5;
    this.ma = undefined;
    this._focus = false;

    this.modal = undefined;

    this._last_slider_key = "";
  }

  loadNumConstraints(
    prop?: ToolPropertyBase,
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

  set value(val) {
    this.setValue(val);
  }

  static define() {
    return {
      tagname    : "numslider-simple-base-x",
      style      : "numslider_simple",
      parentStyle: "button",
    };
  }

  setValue(val: number, fire_onchange = true, setDataPath = true, force = false, round = true) {
    const [min, max] = this.numeric.range;
    val = Math.min(Math.max(val, min), max);

    if (this.integer) {
      val = Math.floor(val);
    }

    if (round && setDataPath && this.getAttribute("datapath")) {
      // a slider writes the value it shows (J101), except the start value Escape puts back
      val = roundInRange(val, writePlaces(this), this, min, max);
    }

    if (force || this._value !== val) {
      this._value = val;
      this._redraw();

      if (this.on_change && fire_onchange) {
        this.on_change(this);
      }

      if (setDataPath && this.getAttribute("datapath")) {
        const path = this.getAttribute("datapath") ?? "";
        this.setPathValue(this.ctx, path, this._value);
      }
    }
    sliderEvent(this, "changed");
  }

  updateFromPath(value: unknown, info: PathWatchInfo) {
    const path = info.path;

    if (!path || path === "null" || path === "undefined") {
      return;
    }
    // a path that stops resolving disables the bar, as it does a roller (ValueButtonBase)
    if (!info.resolved) {
      if (!this.internalDisabled) {
        this.internalDisabled = true;
        this._redraw();
      }
      sliderEvent(this, "unresolved");
      return;
    }
    if (this.internalDisabled) {
      this.internalDisabled = false;
      this._redraw();
    }

    let val = value as number;

    if (this.integer) {
      val = Math.floor(val);
    }

    if (val !== this._value) {
      const prop = info.prop ?? this.getPathMeta(this.ctx, path);
      if (!prop) {
        return;
      }

      this.loadNumConstraints(prop);
      this.setValue(val, true, false);
    }
  }

  _setFromMouse(e: PointerEvent, isDragging?: boolean) {
    const rect = this.getClientRects()[0];
    if (rect === undefined) {
      return;
    }

    const x = e.x - rect.left;
    const dpi = UIBase.getDPI();

    const val = this._invertButtonX(x * dpi);
    const fire = !isDragging || this.realtime;
    this.setValue(val, fire, fire);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    // removed mid-drag: the writes so far stand, so the model's step is committed
    endRemovedDrag(this);
    sliderEvent(this, "removed");
  }

  _startModal(e: PointerEvent | undefined) {
    if (this.disabled) {
      return;
    }

    // what Escape restores
    const startValue = this._value;

    if (!this.modal) {
      // before the drag's first write (the press sets the value), so the drag is a step of
      // its own and the model can make it one step
      this.beginUndoStep();
      this.beginPathInteractive();
    }

    if (e !== undefined) {
      this._setFromMouse(e);
    }

    if (this.modal) {
      console.warn("Double call to _startModal!");
      return;
    }

    this.ma = new util.MovingAvg(e && eventWasTouch(e) ? 4 : 2);
    let handlers: unknown;

    const end = (cancelled = false) => {
      if (handlers === undefined) {
        return;
      }

      this.popModal();
      handlers = undefined;

      try {
        if (cancelled) {
          // inside the drag, like NumSlider's Escape
          this.setValue(startValue, true, true, true, false);
        } else if (!this.realtime && this._value !== startValue) {
          this.setValue(this._value, true, true, true);
        }
      } finally {
        this.endPathInteractive(cancelled);
      }
    };

    handlers = {
      pointermove: (e: PointerEvent) => {
        this._setFromMouse(e, true);
      },

      pointerover : (e: PointerEvent) => {},
      pointerout  : (e: PointerEvent) => {},
      pointerleave: (e: PointerEvent) => {},
      pointerenter: (e: PointerEvent) => {},
      blur        : (e: Event) => {},
      focus       : (e: Event) => {},

      pointerup: (e: PointerEvent) => {
        // after end(), which makes a non-realtime drag's one write
        end();
        this.undoBreakPoint();
      },

      keydown: (e: KeyboardEvent) => {
        switch (e.keyCode) {
          case keymap["Enter"]:
          case keymap["Space"]:
            end();
            break;
          case keymap["Escape"]:
            end(true);
            break;
        }
      },

      // a cancelled pointer ends the drag as Escape does
      on_cancel: () => end(true),
    } as Record<string, (e: Event | KeyboardEvent | PointerEvent) => void>;

    function makefunc(
      f: (e: Event | KeyboardEvent | PointerEvent) => void
    ): (e: Event | KeyboardEvent | PointerEvent) => void {
      return (e: Event | KeyboardEvent | PointerEvent) => {
        if (e instanceof Event) {
          e.stopPropagation();
          e.preventDefault();
        }

        return f(e);
      };
    }

    for (const k in handlers as Record<string, unknown>) {
      (handlers as Record<string, unknown>)[k] = makefunc(
        (handlers as Record<string, (e: Event | KeyboardEvent | PointerEvent) => void>)[k]
      );
    }

    try {
      this.pushModal(handlers as ModalHandlers);
    } catch (error) {
      // no modal, so no exit will end the drag begun above
      this.endPathInteractive(false);
      throw error;
    }
  }

  init() {
    super.init();

    if (!this.hasAttribute("tab-index")) {
      this.setAttribute("tab-index", "0");
    }

    this.updateSize();

    hostListen(this, "keydown", (e: KeyboardEvent) => {
      const { range, step } = this.numeric;
      const dt = range[1] > range[0] ? 1 : -1;

      switch (e.keyCode) {
        case keymap["Left"]:
        case keymap["Right"]: {
          let fac = step;

          if (e.shiftKey) {
            fac *= 0.1;
          }

          if (this.integer) {
            fac = Math.max(fac, 1);
          }

          fac = shownStep(fac, writePlaces(this), this);

          this.beginUndoStep();
          this.value += e.keyCode === keymap["Left"] ? -dt * fac : dt * fac;

          break;
        }
      }
    });

    hostListen(this, "focusin", () => {
      if (this.disabled) return;

      this._focus = true;
      this._redraw();
      this.focus();
    });

    hostListen(this, "pointerdown", (e: PointerEvent) => {
      if (this.disabled) {
        return;
      }

      /* ensure browser doesn't spawn its own (incompatible)
         touch->mouse emulation events}; */
      e.preventDefault();
      this._startModal(e);
    });

    this.addEventListener("pointerin", (e: Event) => {
      this.setHighlight(e as PointerEvent);
      this._redraw();
    });
    hostListen(this, "pointerout", (e: PointerEvent) => {
      this.highlight = false;
      this._redraw();
    });
    hostListen(this, "pointerover", (e: PointerEvent) => {
      this.setHighlight(e);
      this._redraw();
    });
    hostListen(this, "pointermove", (e: PointerEvent) => {
      this.setHighlight(e);
      this._redraw();
    });
    hostListen(this, "pointerleave", (e: PointerEvent) => {
      this.highlight = false;
      this._redraw();
    });
    hostListen(this, "blur", (e: Event) => {
      this._focus = false;
      this.highlight = false;
      this._redraw();
    });

    this.setCSS();
  }

  setHighlight(e: PointerEvent) {
    this.highlight = this.isOverButton(e) ? true : false;
  }

  _redraw() {
    if (!this.touch.inline) {
      return;
    }
    const g = this.g;
    const canvas = this.canvas;
    const w = canvas.width;
    const h = canvas.height;
    const dpi = UIBase.getDPI();

    let color = this.getDefault("background-color") as unknown as string;
    const sh = ~~((this.getDefault("SlideHeight") as unknown as number) * dpi + 0.5);

    g!.clearRect(0, 0, canvas.width, canvas.height);

    g!.fillStyle = color;

    const y = (h - sh) * 0.5;

    const r = this.getDefault("border-radius") as unknown as number;

    g!.translate(0, y);
    ui_base.drawRoundBox(this, this.canvas, g!, w, sh, r, "fill", color, undefined, true);

    const bcolor = this.getDefault("border-color") as unknown as string;
    ui_base.drawRoundBox(this, this.canvas, g!, w, sh, r, "stroke", bcolor, undefined, true);
    g!.translate(0, -y);

    const displayExp = this.numeric.sliderDisplayExp;
    if (displayExp && displayExp !== 1.0) {
      g!.strokeStyle = ((this.getDefault("SliderDivColor") as unknown as string) ||
        this.getDefault("border-color") ||
        "grey") as unknown as string;

      const steps = 8;
      let t = 0.0;
      const dt = 1.0 / (steps - 1);

      g!.beginPath();
      for (let i = 0; i < steps; i++, t += dt) {
        const t2 = Math.pow(t, displayExp);

        const x = t2 * w;
        g!.moveTo(x, y);
        g!.lineTo(x, h - y);
      }
      g!.stroke();
    }

    /*
    if (this.highlight) {
      color = this.getDefault("BoxHighlight") as unknown as string;
    } else {
      color = this.getDefault("border-color") as unknown as string;
    }

    g.strokeStyle = color;
    g.stroke();
    */

    const co = this._getButtonPos();

    g!.beginPath();

    if (this.highlight) {
      color = this.getDefault("BoxHighlight") as unknown as string;
    } else {
      color = this.getDefault("border-color") as unknown as string;
    }

    g!.arc(co[0], co[1], Math.abs(co[2]), -Math.PI, Math.PI);
    g!.fill();

    g!.strokeStyle = color;
    g!.stroke();

    g!.beginPath();
    g!.setLineDash([4, 4]);

    if (this._focus) {
      g!.strokeStyle = this.getDefault("BoxHighlight") as unknown as string;
      g!.arc(co[0], co[1], co[2] - 4, -Math.PI, Math.PI);
      g!.stroke();
    }

    g!.setLineDash([]);
  }

  isOverButton(e: PointerEvent) {
    let x = e.x;
    let y = e.y;
    const rect = this.getClientRects()[0];

    if (!rect) {
      return false;
    }

    x -= rect.left;
    y -= rect.top;

    const co = this._getButtonPos();

    const dpi = UIBase.getDPI();
    const dv = new Vector2([co[0] / dpi - x, co[1] / dpi - y]);
    const dis = dv.vectorLength();

    return dis < co[2] / dpi;
  }

  _invertButtonX(x: number): number {
    const w = this.canvas.width;
    const boxw = this.canvas.height - 4;
    const w2 = w - boxw;

    const { sliderDisplayExp } = this.numeric;
    const range = this.numeric.uiRange ?? this.numeric.range;

    x = (x - boxw * 0.5) / w2;
    if (sliderDisplayExp) {
      x = Math.max(x, 0.0);
      x = Math.pow(x, 1.0 / sliderDisplayExp);
    }
    x = x * (range[1] - range[0]) + range[0];

    return x;
  }

  _getButtonPos() {
    const w = this.canvas.width;
    let x = this._value;

    const { sliderDisplayExp } = this.numeric;
    const range = this.numeric.uiRange ?? this.numeric.range;

    x = (x - range[0]) / (range[1] - range[0]);

    if (sliderDisplayExp) {
      x = Math.pow(x, sliderDisplayExp);
    }

    const boxw = this.canvas.height - 4;
    const w2 = w - boxw;

    x = x * w2 + boxw * 0.5;

    return [x, boxw * 0.5, boxw * 0.5];
  }

  setCSS() {
    if (!this.touch.inline) {
      return;
    }
    //UIBase.setCSS does annoying things with background-color
    //super.setCSS();

    const dpi = UIBase.getDPI();
    this.style["minWidth"] = this.getDefault("width") + "px";
    this.style["width"] = this.getDefault("width") + "px";

    this.canvas.style["width"] = "" + this.canvas.width / dpi + "px";
    this.canvas.style["height"] = "" + this.canvas.height / dpi + "px`";

    this.canvas.height = this.getDefault<number>("height") * UIBase.getDPI();

    this._redraw();
  }

  updateSize() {
    if (this.canvas === undefined || !this.touch.inline) {
      return;
    }

    const rect = this.getClientRects()[0];

    if (rect === undefined) {
      return;
    }

    const dpi = UIBase.getDPI();
    const canvas = this.canvas;
    const w = ~~(rect.width * dpi);
    const h = ~~(rect.height * dpi);

    if (w !== canvas.width || h !== canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;

      this.setCSS();
      this._redraw();
    }
  }

  _ondestroy() {
    if (this.modalRunning) {
      this.popModal();
    }
  }

  update() {
    super.update();
    if (this.touch.check() && this.touch.inline) {
      this._last_slider_key = "";
    }
    if (!this.touch.inline) {
      updateSliderFromDom(this);
      this.touch.tick();
      return;
    }

    /*
    if (this.checkThemeUpdate()) {
      this._redraw();
    }
    */

    const key =
      "" +
      this.getDefault("width") +
      ":" +
      this.getDefault("height") +
      ":" +
      this.getDefault("SlideHeight") +
      ":" +
      this.packflag;

    if (key !== this._last_slider_key) {
      this._last_slider_key = key;

      this.flushUpdate();
      this.setCSS();
      this._redraw();
    }

    if (parseInt(this.getAttribute("tab-index")!) !== this.tabIndex) {
      this.tabIndex = parseInt(this.getAttribute("tab-index")!);
    }

    this.updateSize();
    updateSliderFromDom(this);
  }
}
UIBase.internalRegister(NumSliderSimpleBase);
