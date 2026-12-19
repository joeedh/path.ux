import type { UIBase } from "../core/ui_base";
import { tooltipText } from "../core/base/ui_base_props";
import type { ToolTip } from "./ui_widgets2";

// any widget, typed as the tooltip composer takes it
type AnyWidget = Parameters<typeof tooltipText>[0];

// the finger pressing each disabled control, so its release says why once
const pressing = new WeakMap<object, number>();

/**
 * Makes a finger's release on `button`, while it is disabled, show its refusal and description
 * above the finger. There is no hover on a phone, so a dim control would otherwise stay silent.
 * The listeners capture, so they run before the button's own.
 */
export function explainDisabledTouch(button: AnyWidget): void {
  // raw-listener: the touch half of a disabled button's tooltip, which a hover gives a mouse
  button.addEventListener(
    "pointerdown",
    (e) => {
      if (button.disabled && (e.pointerType === "touch" || e.pointerType === "pen")) {
        pressing.set(button, e.pointerId);
      }
    },
    { capture: true }
  );
  // raw-listener: the release that shows it
  button.addEventListener("pointerup", (e) => releaseDisabledPress(button, e), { capture: true });
  // raw-listener: a press that turns into a scroll shows nothing
  button.addEventListener("pointercancel", () => pressing.delete(button), { capture: true });
}

/**
 * Shows the tooltip for a release that ends a finger's press on a disabled `button`, and returns
 * whether it did. A button whose release is taken by a modal handler calls this from there.
 */
export function releaseDisabledPress(button: AnyWidget, e: PointerEvent): boolean {
  if (pressing.get(button) !== e.pointerId) {
    return false;
  }
  pressing.delete(button);
  if (!button.disabled) {
    return false;
  }
  showAboveFinger(button, e.clientX, e.clientY);
  return true;
}

function showAboveFinger(button: AnyWidget, x: number, y: number) {
  const screen = button.ctx?.screen as UIBase | undefined;
  // looked up by tag, as ui_widgets2 imports the button modules
  const tipClass = customElements.get("tool-tip-x") as unknown as typeof ToolTip | undefined;
  const text = tooltipText(button) ?? "It cannot be used now.";
  if (!screen || !tipClass) {
    return;
  }
  const tip = tipClass.show(text, screen as never, x, y, undefined, true);
  const close = () => {
    window.removeEventListener("pointerdown", close, true);
    tip.end();
  };
  window.addEventListener("pointerdown", close, { capture: true });
}
