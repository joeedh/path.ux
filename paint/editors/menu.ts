import { Menu, simple, type Container } from "path.ux";

import { ToolPaths } from "../core/toolpaths";

// the main menu; each row is a toolpath, added once the command it runs exists, and a
// label after a bar names a row whose tool's own name would not tell it apart

/** Registers the main menu with the simple framework. */
export function registerMainMenu() {
  simple.Editor.registerAppMenu((_ctx, container) => {
    const con = container as Container;

    con.menu("File", [
      ToolPaths.NEW,
      ToolPaths.OPEN,
      ToolPaths.SAVE,
      ToolPaths.SAVE_AS,
      Menu.SEP,
      ToolPaths.EXPORT_PNG,
    ]);
    con.menu("Edit", [
      ToolPaths.UNDO,
      ToolPaths.REDO,
      ToolPaths.SHAPE_CUT,
      ToolPaths.SHAPE_COPY,
      ToolPaths.SHAPE_PASTE,
      ToolPaths.SHAPE_DUPLICATE,
      ToolPaths.SHAPE_DELETE,
    ]);
    con.menu("Select", [
      `${ToolPaths.SHAPE_SELECT_ALL}|All`,
      `${ToolPaths.SHAPE_SELECT_NONE}|None`,
    ]);
    con.menu("Layer", [
      `${ToolPaths.LAYER_NEW_RASTER}|New Raster Layer`,
      `${ToolPaths.LAYER_NEW_VECTOR}|New Vector Layer`,
      ToolPaths.LAYER_DUPLICATE,
      ToolPaths.LAYER_DELETE,
      ToolPaths.LAYER_UP,
      ToolPaths.LAYER_DOWN,
      ToolPaths.LAYER_CLEAR,
    ]);
    con.menu("View", [ToolPaths.ZOOM_IN, ToolPaths.ZOOM_OUT, ToolPaths.FIT, ToolPaths.ACTUAL_SIZE]);
  });
}
