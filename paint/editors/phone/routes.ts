import { ToolPaths } from "../../core/toolpaths";

// where a finger reaches each command that a key or a menu runs on the desktop. The tests read it:
// touch_routes.test.ts asks a route of every such command, and phone_commands.spec.ts walks each one

/** A press that opens the next place, in the order a route takes them. */
export type RouteStep =
  // the top bar's Commands button
  | "commands"
  // the main bar's tool tile, and the picker's Shape half
  | "tool"
  | "tool.shape"
  // More in the selection's action bar
  | "selection.more";

/** What has to be so before a route's first step: the brush, or a shape selected. */
export type RouteState = "paint" | "selection";

/** A way to a command without a key. */
export type TouchRoute = {
  readonly state?: RouteState;
  readonly steps: readonly RouteStep[];
} & (
  | {
      /** A control whose meta tag names the command. */
      readonly kind: "control";
    }
  | {
      /** A control bound to the value the command writes. `*` stands for the active brush's id. */
      readonly kind: "datapath";
      readonly path: string;
    }
);

const listed: TouchRoute = { kind: "control", steps: ["commands"] };
const nudge: TouchRoute = { kind: "control", state: "selection", steps: ["selection.more"] };
const radius: TouchRoute = {
  kind : "datapath",
  path : "tools.brushes[*].radius",
  state: "paint",
  steps: [],
};
const mode = (value: number): TouchRoute => ({
  kind : "datapath",
  path : `tools.mode == ${value}`,
  steps: ["tool"],
});
const shapeTool = (value: number): TouchRoute => ({
  kind : "datapath",
  path : `tools.shapeTool == ${value}`,
  steps: ["tool", "tool.shape"],
});

/** Each command's route, by toolpath. */
export const TOUCH_ROUTES: Readonly<Record<string, TouchRoute>> = {
  [ToolPaths.NEW]              : listed,
  [ToolPaths.OPEN]             : listed,
  [ToolPaths.SAVE]             : listed,
  [ToolPaths.SAVE_AS]          : listed,
  [ToolPaths.EXPORT_PNG]       : listed,
  [ToolPaths.UNDO]             : { kind: "control", steps: [] },
  [ToolPaths.REDO]             : { kind: "control", steps: [] },
  [ToolPaths.SHAPE_CUT]        : listed,
  [ToolPaths.SHAPE_COPY]       : listed,
  [ToolPaths.SHAPE_PASTE]      : listed,
  [ToolPaths.SHAPE_DUPLICATE]  : listed,
  [ToolPaths.SHAPE_DELETE]     : listed,
  [ToolPaths.SHAPE_RAISE]      : listed,
  [ToolPaths.SHAPE_LOWER]      : listed,
  [ToolPaths.SHAPE_SELECT_ALL] : listed,
  [ToolPaths.SHAPE_SELECT_NONE]: listed,
  [ToolPaths.LAYER_NEW_RASTER] : listed,
  [ToolPaths.LAYER_NEW_VECTOR] : listed,
  [ToolPaths.LAYER_DUPLICATE]  : listed,
  [ToolPaths.LAYER_DELETE]     : listed,
  [ToolPaths.LAYER_UP]         : listed,
  [ToolPaths.LAYER_DOWN]       : listed,
  [ToolPaths.LAYER_CLEAR]      : listed,
  [ToolPaths.ZOOM_IN]          : listed,
  [ToolPaths.ZOOM_OUT]         : listed,
  [ToolPaths.FIT]              : listed,
  [ToolPaths.ACTUAL_SIZE]      : listed,
  // the top bar's help button
  [ToolPaths.HELP]             : { kind: "control", steps: [] },
  [ToolPaths.HELP_GUIDE]       : listed,
  [ToolPaths.SHAPE_LEFT]       : nudge,
  [ToolPaths.SHAPE_RIGHT]      : nudge,
  [ToolPaths.SHAPE_UP]         : nudge,
  [ToolPaths.SHAPE_DOWN]       : nudge,
  [ToolPaths.BRUSH_LARGER]     : radius,
  [ToolPaths.BRUSH_SMALLER]    : radius,
  [ToolPaths.MODE_PAINT]       : mode(0),
  [ToolPaths.MODE_SHAPE]       : mode(1),
  [ToolPaths.TOOL_SELECT]      : shapeTool(0),
  [ToolPaths.TOOL_RECT]        : shapeTool(1),
  [ToolPaths.TOOL_ELLIPSE]     : shapeTool(2),
  [ToolPaths.TOOL_LINE]        : shapeTool(3),
};
