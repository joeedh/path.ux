import { ToolPaths } from "../../core/toolpaths";

// the layer commands, which the Layers editor's button row and the touch shell's layer bar both read

/** A layer command: its toolpath, the short label its button shows, and its tooltip if any. */
export interface LayerCommand {
  readonly path: string;
  readonly label: string;
  /** The tooltip of a button whose tool shares its description with another, and its hotkey. */
  readonly text?: readonly [string, string?];
}

/** The seven commands under the layer list, in the order the desktop shows them. */
export const LAYER_COMMANDS: readonly LayerCommand[] = [
  {
    path : ToolPaths.LAYER_NEW_RASTER,
    label: "Raster",
    text : ["Add a raster layer above the active one", "Ctrl+Shift+N"],
  },
  {
    path : ToolPaths.LAYER_NEW_VECTOR,
    label: "Vector",
    text : ["Add a vector layer above the active one"],
  },
  { path: ToolPaths.LAYER_DUPLICATE, label: "Duplicate" },
  { path: ToolPaths.LAYER_DELETE, label: "Delete" },
  { path: ToolPaths.LAYER_UP, label: "Up", text: ["Move the active layer up"] },
  { path: ToolPaths.LAYER_DOWN, label: "Down", text: ["Move the active layer down"] },
  { path: ToolPaths.LAYER_CLEAR, label: "Clear" },
];
