import { UIBase, type MarkingMenu, type MarkingSlot } from "path.ux";

import { PaintIcons } from "../../core/icon_ids";
import { ToolPaths } from "../../core/toolpaths";
import { paintCtx } from "../../ops/op_base";

// the marking menu on the tool tile: a hold or a drag on it switches tools without the picker

const SHAPE_SLOTS: readonly MarkingSlot[] = [
  {
    toolpath   : ToolPaths.TOOL_SELECT,
    label      : "Select",
    icon       : PaintIcons.TOOL_SELECT,
    description: "Shape mode. Tap a shape to select it, or drag it to move it.",
  },
  {
    toolpath   : ToolPaths.TOOL_RECT,
    label      : "Rectangle",
    icon       : PaintIcons.TOOL_RECT,
    description: "Shape mode. Drag on the canvas to draw one.",
  },
  {
    toolpath   : ToolPaths.TOOL_ELLIPSE,
    label      : "Ellipse",
    icon       : PaintIcons.TOOL_ELLIPSE,
    description: "Shape mode. Drag on the canvas to draw one.",
  },
  {
    toolpath   : ToolPaths.TOOL_LINE,
    label      : "Line",
    icon       : PaintIcons.TOOL_LINE,
    description: "Shape mode. Drag on the canvas to draw one.",
  },
];

/**
 * Puts the marking menu on `tile`, the main bar's tool tile. `onTap` opens the tool picker. The
 * bar calls the menu's `refresh` at each update, and `detach` when it goes.
 */
export function attachToolMarks(bar: UIBase, tile: HTMLElement, onTap: () => void): MarkingMenu {
  const menu = UIBase.createElement("marking-menu-x") as unknown as MarkingMenu;
  menu.setAttribute("data-tool-marks", "");
  menu.hint = "Lift here to switch, or slide back to Cancel.";
  menu.slots = () => [
    {
      toolpath   : ToolPaths.MODE_PAINT,
      label      : "Draw",
      icon       : PaintIcons.PAINT_MODE,
      description: `Paint mode. Drag on the canvas to paint with ${paintCtx(bar.ctx).tools.brush.name}.`,
    },
    ...SHAPE_SLOTS,
  ];
  menu.attach(bar, tile, onTap);
  return menu;
}
