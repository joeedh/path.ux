import { Menu, type MenuTemplate } from "path.ux";

import { ToolPaths } from "./toolpaths";

// the main menu as data, which the desktop menu bar and the touch shell's command lists both
// read. Each row is a toolpath; a label after a bar names a row whose tool's own name would not
// tell it apart, and a hotkey text after :: is written the way the other rows write theirs (the
// library joins two modifiers with " + ")

/** One group of the main menu: its title and its rows. */
export interface CommandGroup {
  readonly name: string;
  readonly rows: MenuTemplate;
}

/** The main menu's groups, in the order the menu bar shows them. */
export const COMMAND_GROUPS: readonly CommandGroup[] = [
  {
    name: "File",
    rows: [
      ToolPaths.NEW,
      ToolPaths.OPEN,
      ToolPaths.SAVE,
      `${ToolPaths.SAVE_AS}::Ctrl+Shift+S`,
      Menu.SEP,
      ToolPaths.EXPORT_PNG,
    ],
  },
  {
    name: "Edit",
    rows: [
      ToolPaths.UNDO,
      `${ToolPaths.REDO}::Ctrl+Shift+Z`,
      ToolPaths.SHAPE_CUT,
      ToolPaths.SHAPE_COPY,
      ToolPaths.SHAPE_PASTE,
      ToolPaths.SHAPE_DUPLICATE,
      ToolPaths.SHAPE_DELETE,
      `${ToolPaths.SHAPE_RAISE}|Raise Shapes`,
      `${ToolPaths.SHAPE_LOWER}|Lower Shapes`,
    ],
  },
  {
    name: "Select",
    rows: [`${ToolPaths.SHAPE_SELECT_ALL}|All`, `${ToolPaths.SHAPE_SELECT_NONE}|None`],
  },
  {
    name: "Layer",
    rows: [
      `${ToolPaths.LAYER_NEW_RASTER}|New Raster Layer::Ctrl+Shift+N`,
      `${ToolPaths.LAYER_NEW_VECTOR}|New Vector Layer`,
      ToolPaths.LAYER_DUPLICATE,
      ToolPaths.LAYER_DELETE,
      `${ToolPaths.LAYER_UP}|Move Layer Up`,
      `${ToolPaths.LAYER_DOWN}|Move Layer Down`,
      ToolPaths.LAYER_CLEAR,
    ],
  },
  {
    name: "View",
    rows: [
      `${ToolPaths.ZOOM_IN}|Zoom In`,
      `${ToolPaths.ZOOM_OUT}|Zoom Out`,
      ToolPaths.FIT,
      `${ToolPaths.ACTUAL_SIZE}::1`,
    ],
  },
];
