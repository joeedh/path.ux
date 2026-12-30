import type { Screen } from "../FrameManager";

type AnyScreen = Screen<any, any>;

/**
 * Brings the mesh, the tiles and their CSS up to date once tiles were added, removed, moved or
 * resized through their `pos` and `size`. The layout operations and the screen's tools end with it.
 * If `complete` is set, every widget has been updated when it returns; if not, the timed pass
 * updates them.
 */
export function commitLayout(screen: AnyScreen, complete: boolean) {
  screen.regenBorders();
  screen.snapScreenVerts();
  screen.solveAreaConstraints();
  // the last two moved the verts, which the mesh finds by position
  screen.regenBorders();

  if (!complete) {
    screen._updateAll();
    return;
  }

  screen.calcTabOrder();
  screen.setCSS();

  screen.completeUpdate();
  screen.completeSetCSS();
  screen.completeUpdate();
}
