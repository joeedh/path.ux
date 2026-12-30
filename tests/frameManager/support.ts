import { SecondEditor, startApp } from "../fixedLayout/app";
import type { Screen } from "../../scripts/screen/FrameManager";
import type { ScreenBorder } from "../../scripts/screen/FrameManager_mesh";
import type { ScreenAreaAny } from "../../scripts/screen/ScreenArea";

/** A screen with one tile, its size fixed at 1024 by 768. */
export function oneTile(): Screen {
  const screen = startApp(false).screen!;
  screen._do_updateSize = false;
  return screen;
}

/** Runs the pass in progress to its end, so that no pass is left paused. */
export function settle(screen: Screen) {
  screen.completeUpdate();
  while (screen._update_gen) {
    screen.update();
  }
}

/** Two tiles side by side, each 512 wide. The right one shows a `SecondEditor`. */
export function leftRight() {
  const screen = oneTile();
  const left = screen.sareas[0];
  const right = screen.splitArea(left, 0.5, false);
  right.switchEditor(SecondEditor, { deleteExisting: true });
  settle(screen);
  return { screen, left, right };
}

/** A tile on the left, and two stacked on the right, so the middle line has a T-junction. */
export function leftAndStack() {
  const { screen, left, right } = leftRight();
  const bottom = screen.splitArea(right, 0.5, true);
  settle(screen);
  return { screen, left, top: right, bottom };
}

/** Position and size as whole numbers. */
export function box(sarea: ScreenAreaAny): number[] {
  return [...sarea.pos, ...sarea.size].map(Math.round);
}

/** The border that `a` and `b` share. */
export function borderBetween(a: ScreenAreaAny, b: ScreenAreaAny): ScreenBorder {
  const border = a._borders.find((side) => side.sareas.includes(b));
  if (!border) {
    throw new Error("the tiles share no border");
  }
  return border;
}

/** A pointer event with the `x` and `y` happy-dom leaves out. */
export function pointer(type: string, x: number, y: number) {
  const e = new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true });
  Object.defineProperties(e, { x: { value: x }, y: { value: y } });
  return e;
}
