import { simple, type Screen, type ScreenArea } from "path.ux";

import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { PropertiesEditor } from "../editors/properties/properties_editor";
import { LayersEditor } from "../editors/layers/layers_editor";

// the one module that decides which editors sit where; the phone shell will have its own

/** The canvas's share of the window's width, and the Properties editor's share of the right column. */
const CANVAS_WIDTH = 0.75;
const PROPERTIES_HEIGHT = 0.55;

type EditorClass = Parameters<ScreenArea["switchEditor"]>[0];

function findArea(screen: Screen, cls: EditorClass): ScreenArea | undefined {
  return screen.sareas.find(
    (sarea) => sarea.area instanceof (cls as unknown as typeof simple.Editor)
  );
}

/**
 * Lays out a screen that holds one canvas area: the canvas on the left, and on the right
 * the Properties editor above the Layers editor. The menu bar is added by the library.
 */
export function buildDefaultLayout(screen: Screen) {
  const canvas = findArea(screen, CanvasEditor as unknown as EditorClass);
  if (!canvas) {
    throw new Error("the default layout needs a screen that holds a canvas");
  }

  // splitArea copies the whole area, so each new area arrives holding a canvas as well
  const right = screen.splitArea(canvas, CANVAS_WIDTH, false);
  right.switchEditor(PropertiesEditor as unknown as EditorClass, { deleteExisting: true });

  const bottom = screen.splitArea(right, PROPERTIES_HEIGHT, true);
  bottom.switchEditor(LayersEditor as unknown as EditorClass, { deleteExisting: true });

  screen.solveAreaConstraints();
  screen.completeSetCSS();
  screen.completeUpdate();
}
