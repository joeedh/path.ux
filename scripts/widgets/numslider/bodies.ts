import { UIBase } from "../../core/ui_base";
import type { UIBaseDefinition } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import { t } from "../../core/theme_schema";

// The slider panel's two bodies, drawn with CSS: the roller's ruler and the simple slider's track

/** A number theme key, read as CSS pixels. */
function px(elem: UIBase<IContextBase>, key: string, fallback: number): number {
  const v = Number(elem.getDefault(key, undefined, fallback as never));
  return Number.isFinite(v) ? v : fallback;
}

function color(elem: UIBase<IContextBase>, key: string, fallback: string): string {
  return String(elem.getDefault(key, undefined, fallback as never) ?? fallback);
}

/**
 * The roller's body: an endless strip of ticks under a fixed needle. `offset` slides the ticks;
 * at a hard limit a hatched stop covers the side past it.
 */
export class SliderRuler<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "SliderRuler"
> {
  private strip: HTMLDivElement;
  private needle: HTMLDivElement;
  private hatch: HTMLDivElement;
  private fade: HTMLDivElement;
  private _offset = 0;
  private _limit: "min" | "max" | undefined;

  constructor() {
    super();
    this.strip = document.createElement("div");
    this.hatch = document.createElement("div");
    this.fade = document.createElement("div");
    this.needle = document.createElement("div");
    this.needle.appendChild(document.createElement("div"));
    this.strip.append(this.hatch, this.fade, this.needle);
    this.shadow.appendChild(this.strip);
  }

  static define(): UIBaseDefinition {
    return {
      tagname    : "slider-ruler-x",
      style      : "numslider_touch",
      parentStyle: "button",
      theme: {
        RulerHeight        : t.number,
        RulerTickSpacing   : t.number,
        RulerMajorEvery    : t.number,
        RulerTickColor     : t.color,
        RulerMajorTickColor: t.color,
        NeedleColor        : t.color,
        NeedleWidth        : t.number,
        LimitHatchColor    : t.color,
        InsetBG            : t.color,
        "border-color"     : t.color,
        "border-radius"    : t.number,
      },
    };
  }

  init() {
    super.init();
    this.setCSS();
  }

  /** How far the ticks have slid, in CSS pixels. */
  get offset() {
    return this._offset;
  }

  set offset(v: number) {
    this._offset = v;
    this._place();
  }

  /** The hard limit the value sits at, if any. */
  get limit() {
    return this._limit;
  }

  set limit(v: "min" | "max" | undefined) {
    this._limit = v;
    this._place();
  }

  setCSS() {
    super.setCSS();
    const spacing = px(this, "RulerTickSpacing", 12);
    const major = spacing * px(this, "RulerMajorEvery", 5);
    const minor = color(this, "RulerTickColor", "rgba(139,139,139,0.6)");
    const majorColor = color(this, "RulerMajorTickColor", "rgb(139,139,139)");
    const inset = color(this, "InsetBG", "white");
    const needleWidth = px(this, "NeedleWidth", 2);
    const needle = color(this, "NeedleColor", "rgb(35,35,35)");

    this.style.display = "block";
    this.style.flex = "1 1 auto";
    this.style.minWidth = "0";
    Object.assign(this.strip.style, {
      position        : "relative",
      boxSizing       : "border-box",
      height          : px(this, "RulerHeight", 56) + "px",
      overflow        : "hidden",
      background: `repeating-linear-gradient(to right, ${majorColor} 0 1px, transparent 1px ${major}px),
        repeating-linear-gradient(to right, ${minor} 0 1px, transparent 1px ${spacing}px), ${inset}`,
      backgroundSize  : "100% 22px, 100% 12px, 100% 100%",
      backgroundRepeat: "repeat-x, repeat-x, no-repeat",
      border          : `1px solid ${color(this, "border-color", "grey")}`,
      borderRadius    : px(this, "border-radius", 3) + "px",
      touchAction     : "none",
    } as Partial<CSSStyleDeclaration>);
    Object.assign(this.fade.style, {
      position     : "absolute",
      inset        : "0",
      pointerEvents: "none",
      background: `linear-gradient(to right, ${inset} 0, transparent 30%, transparent 70%, ${inset} 100%)`,
    } as Partial<CSSStyleDeclaration>);
    Object.assign(this.needle.style, {
      position     : "absolute",
      top          : "0",
      bottom       : "0",
      left         : "50%",
      width        : needleWidth + "px",
      marginLeft   : -needleWidth / 2 + "px",
      background   : needle,
      pointerEvents: "none",
    } as Partial<CSSStyleDeclaration>);
    Object.assign((this.needle.firstChild as HTMLElement).style, {
      position   : "absolute",
      top        : "0",
      left       : needleWidth / 2 - 6 + "px",
      borderLeft : "6px solid transparent",
      borderRight: "6px solid transparent",
      borderTop  : `7px solid ${needle}`,
    } as Partial<CSSStyleDeclaration>);
    Object.assign(this.hatch.style, {
      position     : "absolute",
      top          : "0",
      bottom       : "0",
      pointerEvents: "none",
      background: `repeating-linear-gradient(135deg, ${color(this, "LimitHatchColor", "rgba(0,0,0,0.12)")} 0 2px, transparent 2px 7px)`,
    } as Partial<CSSStyleDeclaration>);
    this._place();
  }

  private _place() {
    this.strip.style.backgroundPosition = `${this._offset}px 100%, ${this._offset}px 100%, 0 0`;
    const hatch = this.hatch.style;
    hatch.display = this._limit ? "block" : "none";
    hatch.left = this._limit === "max" ? "50%" : "0";
    hatch.right = this._limit === "min" ? "50%" : "0";
  }
}
UIBase.internalRegister(SliderRuler);

/**
 * The simple slider's body: a bounded bar with a large thumb. `fraction` places the thumb; `past`
 * marks a value beyond the visible range, which pins the thumb at the end.
 */
export class SliderTrack<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "SliderTrack"
> {
  private bar: HTMLDivElement;
  private fill: HTMLDivElement;
  private thumb: HTMLDivElement;
  private ticks: HTMLDivElement;
  private pastMark: HTMLDivElement;
  private _fraction = 0;
  private _past = false;
  private _divisions: number[] = [];

  constructor() {
    super();
    this.bar = document.createElement("div");
    this.fill = document.createElement("div");
    this.thumb = document.createElement("div");
    this.ticks = document.createElement("div");
    this.pastMark = document.createElement("div");
    this.pastMark.textContent = "›";
    this.bar.appendChild(this.fill);
    this.shadow.append(this.bar, this.ticks, this.thumb, this.pastMark);
  }

  static define(): UIBaseDefinition {
    return {
      tagname    : "slider-track-x",
      style      : "numslider_touch",
      parentStyle: "button",
      theme: {
        TrackHeight     : t.number,
        BarHeight       : t.number,
        BarBG           : t.color,
        BarFill         : t.color,
        ThumbSize       : t.number,
        ThumbBorder     : t.color,
        ThumbBorderWidth: t.number,
        InsetBG         : t.color,
        CaptionText     : t.font,
      },
    };
  }

  init() {
    super.init();
    this.setCSS();
  }

  get fraction() {
    return this._fraction;
  }

  set fraction(v: number) {
    this._fraction = Math.min(Math.max(v, 0), 1);
    this._place();
  }

  get past() {
    return this._past;
  }

  set past(v: boolean) {
    this._past = v;
    this._place();
  }

  /** Track positions, from 0 to 1, at which to draw division ticks (`sliderDisplayExp`). */
  set divisions(v: number[]) {
    this._divisions = v;
    this._drawTicks();
  }

  /** The thumb's diameter, which the bar is inset by half of at each end. */
  get thumbSize() {
    return px(this, "ThumbSize", 28);
  }

  /** The bar's position at `clientX`, from 0 to 1. */
  fractionAt(clientX: number): number {
    const r = this.getBoundingClientRect();
    const half = this.thumbSize / 2;
    const length = Math.max(r.width - half * 2, 1);
    return Math.min(Math.max((clientX - r.left - half) / length, 0), 1);
  }

  /** The bar's length in CSS pixels. */
  barLength(): number {
    return Math.max(this.getBoundingClientRect().width - this.thumbSize, 1);
  }

  setCSS() {
    super.setCSS();
    const thumb = this.thumbSize;
    const half = thumb / 2;
    const barH = px(this, "BarHeight", 6);
    this.style.display = "block";
    this.style.position = "relative";
    this.style.flex = "1 1 auto";
    this.style.minWidth = "0";
    this.style.height = px(this, "TrackHeight", 44) + "px";
    this.style.touchAction = "none";
    Object.assign(this.bar.style, {
      position    : "absolute",
      left        : half + "px",
      right       : half + "px",
      top         : "50%",
      height      : barH + "px",
      marginTop   : -barH / 2 + "px",
      borderRadius: barH / 2 + "px",
      background  : color(this, "BarBG", "rgb(219,219,219)"),
      overflow    : "hidden",
    } as Partial<CSSStyleDeclaration>);
    Object.assign(this.fill.style, {
      height    : "100%",
      background: color(this, "BarFill", "rgb(138,222,255)"),
    } as Partial<CSSStyleDeclaration>);
    Object.assign(this.thumb.style, {
      position     : "absolute",
      top          : "50%",
      width        : thumb + "px",
      height       : thumb + "px",
      marginTop    : -half + "px",
      marginLeft   : -half + "px",
      boxSizing    : "border-box",
      borderRadius : "50%",
      background   : color(this, "InsetBG", "white"),
      border: `${px(this, "ThumbBorderWidth", 2)}px solid ${color(this, "ThumbBorder", "grey")}`,
      pointerEvents: "none",
    } as Partial<CSSStyleDeclaration>);
    const caption = this.getDefault("CaptionText") as { genCSS?(): string; color?: string };
    Object.assign(this.pastMark.style, {
      position     : "absolute",
      right        : "0",
      top          : "50%",
      transform    : "translateY(-50%)",
      font         : caption?.genCSS?.() ?? "14px sans-serif",
      color        : caption?.color ?? "grey",
      pointerEvents: "none",
    } as Partial<CSSStyleDeclaration>);
    Object.assign(this.ticks.style, {
      position     : "absolute",
      left         : half + "px",
      right        : half + "px",
      top          : `calc(50% + ${barH / 2 + 3}px)`,
      height       : "6px",
      pointerEvents: "none",
    } as Partial<CSSStyleDeclaration>);
    this._drawTicks();
    this._place();
  }

  private _drawTicks() {
    const tickColor = color(this, "BarBG", "grey");
    this.ticks.replaceChildren(
      ...this._divisions.map((f) => {
        const tick = document.createElement("div");
        Object.assign(tick.style, {
          position  : "absolute",
          left      : f * 100 + "%",
          top       : "0",
          width     : "1px",
          height    : "100%",
          background: tickColor,
        } as Partial<CSSStyleDeclaration>);
        return tick;
      })
    );
  }

  private _place() {
    const pct = this._fraction * 100;
    const half = this.thumbSize / 2;
    this.fill.style.width = pct + "%";
    this.thumb.style.left = `calc(${half}px + (100% - ${half * 2}px) * ${this._fraction})`;
    this.pastMark.style.display = this._past ? "block" : "none";
  }
}
UIBase.internalRegister(SliderTrack);
