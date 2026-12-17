import { reportRefusal } from "../path-controller/toolsys/refusal";
import { ToolRefusedError } from "../path-controller/toolsys/toolop";

/** The reason a layout change gives when the screen's layout is fixed. */
export const FIXED_LAYOUT_REASON = "The layout of this screen is fixed.";

/**
 * Answers true, and reports the refusal, when `screen` has a fixed layout. A caller about to
 * change the layout returns at once on true.
 */
export function refuseLayoutChange(
  screen: { fixedLayout: boolean; ctx?: unknown } | undefined,
  toolpath?: string
): boolean {
  if (!screen?.fixedLayout) {
    return false;
  }
  reportRefusal(new ToolRefusedError(FIXED_LAYOUT_REASON, undefined, toolpath), screen.ctx);
  return true;
}
