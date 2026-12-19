import { UIBase } from "../../core/ui_base";
import type { UIBaseDefinition } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import { t } from "../../core/theme_schema";
import { getMeta, StdUXMeta, type MetaOwner } from "../../core/base/ui_meta_tags";
import type { ToolTip } from "../ui_widgets2";
import { SliderPanel } from "./panel";
import { css, el, fontCSS, themeNum } from "./panel_parts";
import { SliderTarget, splitUnit, trackFractionOf, type ValueSlider } from "./touch_mode";

/** The slider a trigger stands for, and how to reach the targets its panel edits. */
export interface TriggerSource {
  /** The value widget that writes. */
  slider: ValueSlider;
  style: "roller" | "simple";
  /** The targets a panel opened from this trigger edits, and which one it starts on. */
  targets(): { targets: SliderTarget[]; index: number };
  /** Compact: the axis letter and the value, three to a row in a vector. */
  compact?: boolean;
  /** Whether the slider asks for the compact look; read at each draw. */
  narrow?(): boolean;
}

/**
 * A number slider drawn for a finger: one button showing its name and value. A press draws it
 * pressed; a release over it opens the slider's floating panel. Nothing changes the value here
 * but the arrow keys.
 */
export class SliderTrigger<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "SliderTrigger"
> {
  source: TriggerSource | undefined;
  private box = el("div");
  private nameEl = el("span");
  private valueEl = el("span");
  private glyph: SVGSVGElement = rulerGlyph();
  private fill = el("span");
  private fillBar = el("i");
  private pressedPointer: number | undefined;
  private disabledPress: { id: number; x: number; y: number } | undefined;
  private open = false;

  constructor() {
    super();
    this.fill.appendChild(this.fillBar);
    this.box.append(this.nameEl, this.valueEl, this.glyph, this.fill);
    this.shadow.appendChild(this.box);
    this.box.setAttribute("role", "slider");
    this.box.setAttribute("aria-haspopup", "dialog");
    this.box.tabIndex = 0;
    this._bind();
  }

  static define(): UIBaseDefinition {
    return {
      tagname    : "numslider-trigger-x",
      style      : "numslider_touch",
      parentStyle: "button",
      theme: {
        TriggerHeight   : t.number,
        TriggerPadding  : t.number,
        TriggerNameText : t.font,
        TriggerValueText: t.font,
        OpenBorderColor : t.color,
        OpenBorderWidth : t.number,
        ValueChipBG     : t.color,
        ValueChipBorder : t.color,
        FillHeight      : t.number,
        FillColor       : t.color,
        FillTrackColor  : t.color,
        GlyphColor      : t.color,
        PressedBG       : t.color,
        DisabledBG      : t.color,
        DisabledText    : t.color,
      },
    };
  }

  /** The target this trigger's own slider is. */
  get target(): SliderTarget | undefined {
    const source = this.source;
    if (!source) {
      return undefined;
    }
    const { targets } = source.targets();
    return targets.find((target) => target.slider === source.slider) ?? targets[0];
  }

  init() {
    super.init();
    this.render();
  }

  private _bind() {
    const box = this.box;
    box.addEventListener("pointerdown", (e) => {
      const target = this.target;
      if (!target || e.button) {
        return;
      }
      if (target.disabled) {
        this.disabledPress = { id: e.pointerId, x: e.clientX, y: e.clientY };
        return;
      }
      if (target.readOnly) {
        return;
      }
      this.pressedPointer = e.pointerId;
      try {
        box.setPointerCapture(e.pointerId);
      } catch {
        // with no capture, a release off the trigger leaves it pressed until the next release
      }
      this.render();
    });
    box.addEventListener("pointerup", (e) => {
      const disabled = this.disabledPress;
      if (disabled && disabled.id === e.pointerId) {
        this.disabledPress = undefined;
        this._explain(e.clientX, e.clientY);
        return;
      }
      if (this.pressedPointer === undefined || e.pointerId !== this.pressedPointer) {
        return;
      }
      this.pressedPointer = undefined;
      const r = box.getBoundingClientRect();
      const over =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      this.render();
      if (over) {
        this.openPanel();
      }
    });
    const cancel = (e: PointerEvent) => {
      if (this.disabledPress?.id === e.pointerId) {
        this.disabledPress = undefined;
      }
      if (this.pressedPointer !== undefined && e.pointerId === this.pressedPointer) {
        this.pressedPointer = undefined;
        this.render();
      }
    };
    box.addEventListener("pointercancel", cancel);
    box.addEventListener("lostpointercapture", cancel);
    box.addEventListener("keydown", (e) => this._onKey(e));
  }

  private _onKey(e: KeyboardEvent) {
    const target = this.target;
    if (!target || target.disabled || target.readOnly) {
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      this.openPanel();
      return;
    }
    const dir =
      e.key === "ArrowLeft" || e.key === "ArrowDown"
        ? -1
        : e.key === "ArrowRight" || e.key === "ArrowUp"
          ? 1
          : 0;
    if (dir) {
      e.preventDefault();
      e.stopPropagation();
      // the arrows step as the desktop sliders do, each its own undo step
      target.owner.beginUndoStep();
      target.write(target.clamp(target.value + dir * target.shownStep));
    }
  }

  /** Opens the floating panel for this slider. */
  openPanel() {
    const source = this.source;
    if (!source || !this.ctx) {
      return;
    }
    const { targets, index } = source.targets();
    SliderPanel.open(targets, index, this);
  }

  setOpen(open: boolean) {
    this.open = open;
    this.render();
  }

  focusTrigger() {
    this.box.focus();
  }

  // a disabled trigger's release says why, above the finger: there is no hover on a phone
  private _explain(x: number, y: number) {
    const target = this.target;
    const screen = this.ctx?.screen;
    const tipClass = customElements.get("tool-tip-x") as unknown as typeof ToolTip | undefined;
    if (!target || !screen || !tipClass) {
      return;
    }
    const tag =
      getMeta(target.outer as unknown as MetaOwner, StdUXMeta) ??
      getMeta(target.slider as unknown as MetaOwner, StdUXMeta);
    const lines = [target.name];
    if (tag?.description) {
      lines.push(tag.description);
    }
    lines.push(`Unavailable: ${tag?.refusal?.reason ?? "it cannot be changed now"}`);
    const tip = tipClass.show(lines.join("\n"), screen as never, x, y, undefined, true);
    const close = () => {
      window.removeEventListener("pointerdown", close, true);
      tip.end();
    };
    window.addEventListener("pointerdown", close, { capture: true });
  }

  /** Draws the trigger from its slider's current value and state. */
  render() {
    const source = this.source;
    const target = this.target;
    if (!source || !target) {
      return;
    }
    const disabled = target.disabled;
    const readOnly = !disabled && target.readOnly;
    const pressed = this.pressedPointer !== undefined;
    const pad = themeNum(this, "TriggerPadding", 12);
    const openWidth = themeNum(this, "OpenBorderWidth", 2);
    const edge = String(this.getDefault("border-color", undefined, "grey" as never));
    const radius = themeNum(this, "border-radius", 3);
    const nameFont = this.getDefault("TriggerNameText") as { color?: string } | undefined;
    const ink = disabled ? String(this.getDefault("DisabledText")) : (nameFont?.color ?? "");
    const fill = disabled
      ? String(this.getDefault("DisabledBG"))
      : pressed
        ? String(this.getDefault("PressedBG"))
        : String(this.getDefault("background-color"));
    const compact = !!source.compact;
    const narrow = !compact && !!source.narrow?.();
    const chip = target.hasTextBox && !compact;
    const simple = target.body === "track";

    this.style.display = "block";
    this.style.flex = "1 1 0";
    this.style.minWidth = "0";
    css(this.box, {
      position    : "relative",
      display     : "flex",
      alignItems  : "center",
      gap         : narrow ? "6px" : "8px",
      boxSizing   : "border-box",
      height      : themeNum(this, "TriggerHeight", 44) + "px",
      padding     : `0 ${(compact ? 10 : narrow ? 8 : pad) - (this.open ? openWidth - 1 : 0)}px`,
      background  : readOnly ? "transparent" : fill,
      border: readOnly
        ? "1px solid transparent"
        : this.open
          ? `${openWidth}px solid ${this.getDefault("OpenBorderColor")}`
          : `1px solid ${edge}`,
      borderRadius: radius + "px",
      overflow    : "hidden",
      color       : ink,
      cursor      : readOnly ? "default" : "pointer",
      userSelect  : "none",
      outline     : "none",
      touchAction : "auto",
    });
    css(this.nameEl, {
      flex        : compact ? "0 0 auto" : "1 1 auto",
      minWidth    : "0",
      whiteSpace  : "nowrap",
      overflow    : "hidden",
      textOverflow: "ellipsis",
      font        : fontCSS(this, "TriggerNameText"),
      color       : compact ? String(this.getDefault("GlyphColor")) : ink,
    });
    css(this.valueEl, {
      flex              : compact ? "1 1 auto" : "0 0 auto",
      textAlign         : "right",
      whiteSpace        : "nowrap",
      font              : fontCSS(this, "TriggerValueText"),
      color             : ink,
      fontVariantNumeric: "tabular-nums",
      background: chip ? String(this.getDefault(disabled ? "DisabledBG" : "ValueChipBG")) : "",
      border            : chip ? `1px solid ${this.getDefault("ValueChipBorder")}` : "",
      borderRadius      : chip ? radius + "px" : "",
      padding           : chip ? (narrow ? "4px 6px" : "4px 8px") : "",
      minWidth          : chip && !narrow ? "64px" : "",
      boxSizing         : "border-box",
    });
    const marked = !simple && !compact && !narrow && !disabled && !readOnly;
    this.glyph.style.display = marked ? "" : "none";
    this.glyph.style.stroke = String(this.getDefault("GlyphColor"));
    this.glyph.style.flex = "0 0 auto";

    const fillH = themeNum(this, "FillHeight", 3);
    css(this.fill, {
      display   : simple && !readOnly ? "block" : "none",
      position  : "absolute",
      left      : "0",
      right     : "0",
      bottom    : "0",
      height    : fillH + "px",
      background: String(this.getDefault("FillTrackColor")),
    });
    const { fraction } = trackFractionOf(target, target.value);
    css(this.fillBar, {
      display   : "block",
      height    : "100%",
      width     : fraction * 100 + "%",
      background: disabled ? edge : String(this.getDefault("FillColor")),
    });

    const text = target.text();
    this.nameEl.textContent = compact ? target.label : target.name;
    this.valueEl.textContent = compact ? splitUnit(text).number : text;

    const [lo, hi] = target.range;
    const box = this.box;
    box.setAttribute("aria-label", target.name);
    box.setAttribute("aria-valuenow", String(target.value));
    box.setAttribute("aria-valuetext", text);
    if (Math.abs(lo) < 1e16) box.setAttribute("aria-valuemin", String(lo));
    if (Math.abs(hi) < 1e16) box.setAttribute("aria-valuemax", String(hi));
    box.setAttribute("aria-expanded", String(this.open));
    box.setAttribute("aria-disabled", String(disabled));
    box.setAttribute("aria-readonly", String(readOnly));
    box.tabIndex = readOnly ? -1 : 0;
    this.title = target.outer.title ?? "";
  }
}
UIBase.internalRegister(SliderTrigger);

/** The roller's mark: a few ticks, the motif of its panel's ruler. */
function rulerGlyph(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 18 18");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M3 5v8M7 8v5M11 5v8M15 8v5");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linecap", "round");
  svg.appendChild(path);
  return svg;
}
