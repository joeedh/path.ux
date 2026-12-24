import type { UIBase } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import type { SliderTarget } from "./touch_mode";
import { splitUnit } from "./touch_mode";

// Small pieces the slider panel and trigger build from. Never re-exported to the barrel

/** Sets inline styles on `node`. */
export function css(node: HTMLElement, styles: Record<string, string>) {
  Object.assign(node.style, styles);
}

/** A new element, with inline styles. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Record<string, string> = {}
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  css(node, styles);
  return node;
}

/** A number theme key, or `fallback` when it is unset. */
export function themeNum(elem: UIBase<IContextBase>, key: string, fallback: number): number {
  const v = Number(elem.getDefault(key, undefined, fallback as never));
  return Number.isFinite(v) ? v : fallback;
}

/** A font theme key as a CSS `font` value, with its colour applied to `color` by the caller. */
export function fontCSS(elem: UIBase<IContextBase>, key: string): string {
  const font = elem.getDefault(key) as { genCSS?(): string } | string | undefined;
  if (font && typeof font === "object" && font.genCSS) {
    return font.genCSS();
  }
  return typeof font === "string" ? font : "15px sans-serif";
}

/**
 * Makes `node` act as a touch button: a press draws it pressed and does nothing; a release over
 * it acts; a release off it, a cancelled pointer or a lost capture puts it back. Enter and Space
 * act from the keyboard. `pressedBG` is the pressed fill.
 */
export function pressable(node: HTMLElement, act: () => void, pressedBG = "rgba(0,0,0,0.18)") {
  let pointer: number | undefined;
  let saved = "";
  node.tabIndex = 0;
  node.setAttribute("role", node.getAttribute("role") ?? "button");

  const release = () => {
    pointer = undefined;
    node.style.background = saved;
  };
  node.addEventListener("pointerdown", (e) => {
    if (e.button || node.getAttribute("aria-disabled") === "true") {
      return;
    }
    pointer = e.pointerId;
    saved = node.style.background;
    node.style.background = pressedBG;
    try {
      node.setPointerCapture(e.pointerId);
    } catch {
      // with no capture, a release off the button leaves it pressed until the next release
    }
    e.stopPropagation();
  });
  node.addEventListener("pointerup", (e) => {
    if (pointer === undefined || e.pointerId !== pointer) {
      return;
    }
    const r = node.getBoundingClientRect();
    const over =
      e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    release();
    e.stopPropagation();
    if (over) {
      act();
    }
  });
  const cancel = (e: PointerEvent) => {
    if (pointer !== undefined && e.pointerId === pointer) {
      release();
    }
  };
  node.addEventListener("pointercancel", cancel);
  node.addEventListener("lostpointercapture", cancel);
  node.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      act();
    }
  });
}

/** A compact number: no trailing zeros, at most six significant digits. */
function compact(n: number): string {
  return String(Number(n.toPrecision(6)));
}

/**
 * A step button's label: the step with its sign ("−1", "+0.1") when that fits in five
 * characters, else the bare sign. `plain` gives the unsigned step, for a screen reader.
 */
export function stepLabel(step: number, target: SliderTarget, plain = false): string {
  const shown = target.slider.integer ? Math.round(Math.abs(step)) : Math.abs(step);
  const text = compact(shown);
  if (plain) {
    return text;
  }
  const sign = step < 0 ? "−" : "+";
  return sign.length + text.length <= 5 ? sign + text : sign;
}

/**
 * The panel's caption for `value`: the range ("1 to 500 px", "0 or more", "No limit"), or where
 * the value sits against it ("At the minimum, 0.01", "Past the slider's range (0 to 1)"). A NaN
 * `value` gives the range alone.
 */
export function rangeCaption(target: SliderTarget, value: number): string {
  const [lo, hi] = target.range;
  const finite = (v: number) => Math.abs(v) < 1e16;
  const num = (v: number) => splitUnit(target.text(v)).number;
  const full = (v: number) => target.text(v);

  if (!Number.isNaN(value)) {
    if (finite(lo) && value <= lo) {
      return `At the minimum, ${full(lo)}`;
    }
    if (finite(hi) && value >= hi) {
      return `At the maximum, ${full(hi)}`;
    }
    if (target.body === "track") {
      const [vlo, vhi] = target.visibleRange;
      if (value < vlo || value > vhi) {
        return `Past the slider's range (${num(vlo)} to ${full(vhi)})`;
      }
    }
  }
  if (finite(lo) && finite(hi)) {
    return `${num(lo)} to ${full(hi)}`;
  }
  if (finite(lo)) {
    return `${full(lo)} or more`;
  }
  if (finite(hi)) {
    return `Up to ${full(hi)}`;
  }
  return "No limit";
}
