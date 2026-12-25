// The touch presentation's shared parts: which way a slider draws, and the adapter the panel, the
// bodies and the ops read and write a slider through. Never re-exported to the barrel

import cconst, { isMobileUI } from "../../config/const";
import type { UIBase } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import { isReadOnlyPath } from "../../core/base/ui_base_datapath";
import { getSliderPopup } from "../../core/base/ui_base_props";
import { parsePathNumber, pathNumberText } from "../../core/base/ui_base_number_text";
import * as units from "../../core/units";
import type { NumberWidget } from "../../core/base/ui_base_numeric";
import type { Integer, Numeric, UnitSpec } from "../../path-controller/toolsys/toolprop";
import { ToolPropertyBase } from "../../path-controller/toolsys/toolprop";
import { shownStep, writePlaces } from "../slider_round";

/**
 * How a slider draws: as today (`inline`), as a button that opens a panel (`trigger`), or as a
 * panel body in place, for a slider that already sits in a popup (`body`).
 */
export type SliderPresentation = "inline" | "trigger" | "body";

/** Whether `cconst.sliderPopups` asks for triggers, `"auto"` following the touch shell. */
export function sliderPopupsOn(): boolean {
  const setting = cconst.sliderPopups ?? "auto";
  return setting === "auto" ? isMobileUI() : setting;
}

/** How `widget`, a slider, draws now. */
export function sliderPresentation(widget: UIBase): SliderPresentation {
  // with popups off app-wide, only a widget's own setting can turn a slider on
  const appOn = sliderPopupsOn();
  const { setting, inPopup } = getSliderPopup(widget, appOn);
  if (!(setting ?? appOn)) {
    return "inline";
  }
  return inPopup ? "body" : "trigger";
}

/** The slider members the touch parts read and write: `NumSlider` and `NumSliderSimpleBase`. */
export interface ValueSlider extends UIBase<IContextBase>, NumberWidget {
  numeric: Numeric;
  integer?: Integer;
  units: UnitSpec;
  readonly value: number;
  setValue(value: number, fire?: boolean, write?: boolean, check?: boolean, round?: boolean): void;
}

/** One value the panel edits: a slider, and the widget whose undo run and bracket it shares. */
export class SliderTarget {
  /** The slider that writes. */
  readonly slider: ValueSlider;
  /** The widget whose undo generation keys the session's run, and which holds the bracket. */
  readonly owner: UIBase<IContextBase>;
  /** The widget an app holds, which hears the typed-value events. */
  readonly outer: UIBase<IContextBase>;
  /** The style the slider draws in. */
  readonly style: "roller" | "simple";
  /** Whether the slider shows a text box beside it on the desktop. */
  readonly hasTextBox: boolean;
  /** A short name for a switcher segment, such as an axis letter. */
  readonly label: string;

  constructor(opts: {
    slider: ValueSlider;
    style: "roller" | "simple";
    owner?: UIBase<IContextBase>;
    outer?: UIBase<IContextBase>;
    hasTextBox?: boolean;
    label?: string;
  }) {
    this.slider = opts.slider;
    this.style = opts.style;
    this.owner = opts.owner ?? opts.slider;
    this.outer = opts.outer ?? opts.slider;
    this.hasTextBox = opts.hasTextBox ?? false;
    this.label = opts.label ?? "";
  }

  get value(): number {
    return this.slider.value;
  }

  /** The hard range. */
  get range(): [number, number] {
    const [a, b] = this.slider.numeric.range;
    return [Math.min(a, b), Math.max(a, b)];
  }

  /** The range a track spans: `uiRange` where the slider has one, else the hard range. */
  get visibleRange(): [number, number] {
    const r = this.style === "simple" ? this.slider.numeric.uiRange : undefined;
    return r ? [Math.min(r[0], r[1]), Math.max(r[0], r[1])] : this.range;
  }

  /** Whether `r`'s ends are both usable numbers, short of NumSlider's ±1e17 default. */
  static finite(r: [number, number]): boolean {
    return Math.abs(r[0]) < 1e16 && Math.abs(r[1]) < 1e16;
  }

  /** The body the panel shows: a track only for a simple slider with a finite visible range. */
  get body(): "ruler" | "track" {
    return this.style === "simple" && SliderTarget.finite(this.visibleRange) ? "track" : "ruler";
  }

  /** The step, at least 1 for an integer, worked out from the value when relative. */
  get step(): number {
    const { numeric, integer } = this.slider;
    let step = numeric.step || 0.01;
    if (numeric.stepIsRelative) {
      step = ToolPropertyBase.calcRelativeStep(step, this.value);
    }
    if (integer) {
      step = Math.max(step, 1);
    }
    if (!Number.isFinite(step) || step <= 0) {
      step = integer ? 1 : 0.1;
    }
    return step;
  }

  /** The step a step button moves by, widened so rounding cannot swallow it. */
  get shownStep(): number {
    return Math.abs(shownStep(this.step, writePlaces(this.slider), this.slider));
  }

  get name(): string {
    const s = this.outer as UIBase<IContextBase> & { _name?: string };
    const attr = s.getAttribute("name") ?? this.slider.getAttribute("name");
    if (attr) {
      return attr;
    }
    const path = this.slider.getAttribute("datapath") ?? s.getAttribute("datapath");
    if (path && this.slider.ctx) {
      const prop = this.slider.getPathMeta(this.slider.ctx, path);
      if (prop?.uiname) {
        return "" + prop.uiname;
      }
    }
    return s._name && s._name !== "slider" ? s._name : this.label;
  }

  get disabled(): boolean {
    return !!this.slider.disabled;
  }

  get readOnly(): boolean {
    const path = this.slider.getAttribute("datapath");
    const ctx = this.slider.ctx;
    return !!(path && ctx && isReadOnlyPath(ctx, path));
  }

  get realtime(): boolean {
    return this.slider.realtime;
  }

  /** Whether the roller maps a drag linearly, as the `linear` attribute asks. */
  get linear(): boolean {
    return this.slider.hasAttribute("linear");
  }

  /** The radix the number is written in, which is 10 unless it is an integer. */
  get radix(): number {
    return this.slider.integer?.radix ?? 10;
  }

  /** The value as the slider writes it, with its unit. */
  text(value = this.value): string {
    const s = this.slider;
    if (this.radix !== 10) {
      return radixText(Math.floor(value), this.radix);
    }
    return pathNumberText(s, s.integer ? Math.floor(value) : value);
  }

  /** The text to edit: the number with no base-unit conversion when `editAsBaseUnit`. */
  editText(value = this.value): string {
    const s = this.slider;
    if (this.radix === 10 && s.units.ui.editAsBaseUnit) {
      const { base } = s.units;
      return units.buildString(value, base, s.numeric.decimalPlaces, base);
    }
    return this.text(value);
  }

  /** Reads typed text as the slider does, or NaN. */
  parse(text: string): number {
    const s = this.slider;
    text = text.trim();
    return this.radix !== 10 ? parseRadix(text, this.radix) : parsePathNumber(s, text, s.units);
  }

  /** Keeps `value` inside the hard range, as an integer for an integer slider. */
  clamp(value: number): number {
    const [lo, hi] = this.range;
    value = Math.min(Math.max(value, lo), hi);
    return this.slider.integer ? Math.floor(value) : value;
  }

  /** Writes `value` through the slider. `round` false writes it exactly, as a restore does. */
  write(value: number, round = true) {
    this.slider.setValue(value, true, true, true, round);
  }

  /** Shows `value` on the slider without writing it, for a drag that writes at the release. */
  preview(value: number) {
    this.slider.setValue(value, false, false, true, true);
  }
}

/** `value` in radix 2 as `0b…` or radix 16 as `…h`, as `swapWithTextbox` writes it. */
export function radixText(value: number, radix: number): string {
  const text = value.toString(radix);
  if (radix === 2) {
    return "0b" + text;
  }
  return radix === 16 ? text + "h" : text;
}

/** Reads `0b101`, `1Fh` or plain digits in `radix`, or NaN. */
export function parseRadix(text: string, radix: number): number {
  let t = text.trim().toLowerCase();
  if (radix === 2 && t.startsWith("0b")) {
    t = t.slice(2);
  } else if (radix === 16 && t.endsWith("h")) {
    t = t.slice(0, -1);
  } else if (radix === 16 && t.startsWith("0x")) {
    t = t.slice(2);
  }
  const valid = radix === 2 ? /^-?[01]+$/ : /^-?[0-9a-f]+$/;
  return valid.test(t) ? parseInt(t, radix) : NaN;
}

/** Splits shown text such as "18 px" into the number and its unit. */
export function splitUnit(text: string): { number: string; unit: string } {
  const m = /^(.*?[0-9.])\s*([^0-9.\s][^0-9]*)$/.exec(text.trim());
  if (!m || /h$/.test(text)) {
    return { number: text, unit: "" };
  }
  return { number: m[1], unit: m[2] };
}

/** What a panel drag op asks of the panel that started it. */
export interface SliderDragHost {
  readonly target: SliderTarget;
  /** Whether a drag moves at a tenth of the rate. */
  readonly fine: boolean;
  /** Shows a drag's value; `offset` slides the ruler's ticks, in CSS pixels. */
  dragShow(value: number, offset?: number): void;
  /** The track's position at `clientX`, from 0 at its start to 1 at its end. */
  trackFraction(clientX: number): number;
  /** The track's length in CSS pixels. */
  trackLength(): number;
  /** The op has ended; `cancelled` when it put the press value back. */
  dragEnded(cancelled: boolean): void;
}

/** The track position `fraction` stands for, under `sliderDisplayExp` when the slider has one. */
export function trackValue(target: SliderTarget, fraction: number): number {
  const [lo, hi] = target.visibleRange;
  let t = Math.min(Math.max(fraction, 0), 1);
  const exp = target.slider.numeric.sliderDisplayExp;
  if (exp && exp !== 1) {
    t = Math.pow(t, 1 / exp);
  }
  return lo + t * (hi - lo);
}

/** Where `value` sits on the track, from 0 to 1, and whether it lies past the visible range. */
export function trackFractionOf(target: SliderTarget, value: number) {
  const [lo, hi] = target.visibleRange;
  let t = hi > lo ? (value - lo) / (hi - lo) : 0;
  const past = t > 1 || t < 0;
  t = Math.min(Math.max(t, 0), 1);
  const exp = target.slider.numeric.sliderDisplayExp;
  if (exp && exp !== 1) {
    t = Math.pow(t, exp);
  }
  return { fraction: t, past };
}

/** What a watcher of a slider hears: a new value or state, or that the slider is gone. */
export type SliderEvent = "changed" | "unresolved" | "removed";

const sliderWatchers = new WeakMap<object, Set<(event: SliderEvent) => void>>();

/** Calls `fn` when `slider` changes, stops resolving or leaves the document. Returns a remover. */
export function watchSlider(slider: object, fn: (event: SliderEvent) => void): () => void {
  let set = sliderWatchers.get(slider);
  if (set === undefined) {
    set = new Set();
    sliderWatchers.set(slider, set);
  }
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

/** Tells `slider`'s watchers; the sliders call it from `setValue` and `updateFromPath`. */
export function sliderEvent(slider: object, event: SliderEvent) {
  const set = sliderWatchers.get(slider);
  if (set === undefined) {
    return;
  }
  for (const fn of [...set]) {
    fn(event);
  }
}
