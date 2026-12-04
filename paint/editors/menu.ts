import { simple, type Container } from "path.ux";

import { ToolPaths } from "../core/toolpaths";

// the main menu; each row is a toolpath, added once the command it runs exists

/** Registers the main menu with the simple framework. */
export function registerMainMenu() {
  simple.Editor.registerAppMenu((_ctx, container) => {
    const con = container as Container;

    con.menu("File", [ToolPaths.NEW, ToolPaths.OPEN, ToolPaths.SAVE, ToolPaths.SAVE_AS]);
    con.menu("Edit", [ToolPaths.UNDO, ToolPaths.REDO]);
    con.menu("Layer", [
      ToolPaths.LAYER_NEW_RASTER,
      ToolPaths.LAYER_DUPLICATE,
      ToolPaths.LAYER_DELETE,
      ToolPaths.LAYER_UP,
      ToolPaths.LAYER_DOWN,
      ToolPaths.LAYER_CLEAR,
    ]);
    con.menu("View", [ToolPaths.ZOOM_IN, ToolPaths.ZOOM_OUT, ToolPaths.FIT, ToolPaths.ACTUAL_SIZE]);
  });
}
