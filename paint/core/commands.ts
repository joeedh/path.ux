import { Menu, type MenuTemplate } from "path.ux";

import { PaintIcons } from "./icon_ids";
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
  {
    name: "Help",
    rows: [ToolPaths.HELP, `${ToolPaths.HELP_GUIDE}|Show the Help Guide`],
  },
];

/** What the phone's command lists show for a command beside its row. */
export interface CommandLook {
  readonly icon: number;
  /** The name where no group title stands over the row. */
  readonly label?: string;
  /** The help text of a command whose tool shares its own description with another's. */
  readonly description?: string;
}

/**
 * The icon of each command, by toolpath. A side table, as the rows stay strings, which the menu
 * bar and the UX model read.
 */
export const COMMAND_LOOKS: Readonly<Record<string, CommandLook | undefined>> = {
  [ToolPaths.NEW]              : { icon: PaintIcons.FILE_NEW },
  [ToolPaths.OPEN]             : { icon: PaintIcons.FILE_OPEN },
  [ToolPaths.SAVE]             : { icon: PaintIcons.SAVE },
  [ToolPaths.SAVE_AS]          : { icon: PaintIcons.SAVE },
  [ToolPaths.EXPORT_PNG]       : { icon: PaintIcons.EXPORT },
  [ToolPaths.UNDO]             : { icon: PaintIcons.UNDO_NEUTRAL },
  [ToolPaths.REDO]             : { icon: PaintIcons.REDO_NEUTRAL },
  [ToolPaths.LAYER_NEW_RASTER]: {
    icon       : PaintIcons.LAYER_RASTER,
    description: "Add a raster layer above the active one",
  },
  [ToolPaths.LAYER_NEW_VECTOR]: {
    icon       : PaintIcons.LAYER_VECTOR,
    description: "Add a vector layer above the active one",
  },
  [ToolPaths.LAYER_DUPLICATE]  : { icon: PaintIcons.DUPLICATE },
  [ToolPaths.LAYER_DELETE]     : { icon: PaintIcons.DELETE },
  [ToolPaths.LAYER_UP]: {
    icon       : PaintIcons.ARROW_UP,
    description: "Move the active layer up",
  },
  [ToolPaths.LAYER_DOWN]: {
    icon       : PaintIcons.ARROW_DOWN,
    description: "Move the active layer down",
  },
  [ToolPaths.LAYER_CLEAR]      : { icon: PaintIcons.CLEAR },
  [ToolPaths.ZOOM_IN]          : { icon: PaintIcons.ZOOM_IN, description: "Zoom the view in" },
  [ToolPaths.ZOOM_OUT]         : { icon: PaintIcons.ZOOM_OUT, description: "Zoom the view out" },
  [ToolPaths.FIT]              : { icon: PaintIcons.FIT },
  [ToolPaths.ACTUAL_SIZE]      : { icon: PaintIcons.ACTUAL_SIZE },
  [ToolPaths.SHAPE_CUT]        : { icon: PaintIcons.CUT },
  [ToolPaths.SHAPE_COPY]: {
    icon       : PaintIcons.COPY,
    description: "Copy the selected shapes to the clipboard",
  },
  [ToolPaths.SHAPE_PASTE]      : { icon: PaintIcons.PASTE },
  [ToolPaths.SHAPE_DUPLICATE]: {
    icon       : PaintIcons.DUPLICATE,
    description: "Add a copy of the selected shapes to the picture",
  },
  [ToolPaths.SHAPE_DELETE]     : { icon: PaintIcons.DELETE },
  [ToolPaths.SHAPE_RAISE]: {
    icon       : PaintIcons.ARROW_UP,
    description: "Raise the selected shapes one place",
  },
  [ToolPaths.SHAPE_LOWER]: {
    icon       : PaintIcons.ARROW_DOWN,
    description: "Lower the selected shapes one place",
  },
  [ToolPaths.SHAPE_SELECT_ALL] : { icon: PaintIcons.SELECT_ALL, label: "Select All" },
  [ToolPaths.SHAPE_SELECT_NONE]: { icon: PaintIcons.SELECT_NONE, label: "Select None" },
  [ToolPaths.HELP]             : { icon: PaintIcons.HELP_NEUTRAL },
  [ToolPaths.HELP_GUIDE]: {
    icon       : PaintIcons.HELP_NEUTRAL,
    description: "Read about a control, with a picture that shows how",
  },
};

/** The menu rows that act on the shape selection: Edit after Undo and Redo, then Select. */
export function selectionRows(): MenuTemplate {
  const rowsOf = (name: string) => COMMAND_GROUPS.find((group) => group.name === name)!.rows;
  const history = [ToolPaths.UNDO, ToolPaths.REDO];
  const edit = rowsOf("Edit").filter(
    (row) => !history.some((path) => typeof row === "string" && row.startsWith(path))
  );
  return [...edit, ...rowsOf("Select")];
}
