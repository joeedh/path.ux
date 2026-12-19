import type { Screen, ScreenArea, simple } from "path.ux";

import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { PhoneTopBar } from "../editors/phone/top_bar";
import { PhoneMainBar } from "../editors/phone/main_bar";

// the touch shell's arrangement, beside layout.ts: the top bar, the canvas, the main bar

function findArea(screen: Screen, cls: new () => simple.Editor): ScreenArea | undefined {
  return screen.sareas.find((sarea) => sarea.area instanceof cls);
}

/** Whether `screen` holds the phone layout, judged by its main bar. */
export function isPhoneLayout(screen: Screen) {
  return findArea(screen, PhoneMainBar) !== undefined;
}

/**
 * Lays out a screen that holds one canvas area for a phone: the top bar above the canvas, and
 * the main bar below it. The canvas has no header, since the bars hold what it would.
 */
export function buildPhoneLayout(screen: Screen) {
  const top = findArea(screen, CanvasEditor);
  if (!top) {
    throw new Error("the phone layout needs a screen that holds a canvas");
  }
  // splitArea copies the whole area, so each new area arrives holding a canvas as well; the
  // first cut's sizes are a guess the bars' fixed heights then correct
  const middle = screen.splitArea(top, 0.08, true);
  top.switchEditor(PhoneTopBar, { deleteExisting: true });

  const bottom = screen.splitArea(middle, 0.9, true);
  bottom.switchEditor(PhoneMainBar, { deleteExisting: true });

  (middle.area as CanvasEditor | undefined)?.setNoHeader(true);

  screen.solveAreaConstraints();
  // the copied canvas builds its rows at its first update, so the css pass comes after one
  screen.completeUpdate();
  screen.completeSetCSS();
  screen.completeUpdate();
}
