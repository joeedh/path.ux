// The groups of terms the ops' availability tables name in `writes`, each moving together

/** The undo stack's terms, which a command that pushes a step moves. */
export const UNDO_STACK = [
  "toolstack.cur",
  "toolstack.length",
  "toolstack.canUndo",
  "toolstack.canRedo",
  "toolstack.dropped",
];

/** What the context says of the active layer (context.ts ActiveLayerFacts), which follows it. */
export const ACTIVE_LAYER = [
  "activeLayer.isVector",
  "activeLayer.visible",
  "activeLayer.locked",
  "activeLayer.isEmpty",
  "activeLayer.isTop",
  "activeLayer.isBottom",
  "activeLayer.shapes",
  "activeLayer.selectionAtTop",
  "activeLayer.selectionAtBottom",
];

/** Whether shape.order can move the selection, which follows the selection and the layer's order. */
export const SELECTION_PLACE = ["activeLayer.selectionAtTop", "activeLayer.selectionAtBottom"];

/** The selection and its active shape, which a command that selects writes together. */
export const SELECTION = ["doc.selection", "doc.activeShape", ...SELECTION_PLACE];

/** The shapes of the active layer, with the selection a change of them clears or sets. */
export const SHAPES = ["doc.shapes", "activeLayer.shapes", "activeLayer.isEmpty", ...SELECTION];

/** The brush in use: tools.brush is read through tools.activeBrush. */
export const ACTIVE_BRUSH = [
  "tools.brushes",
  "tools.activeBrush",
  "tools.brush.name",
  "tools.brush.type",
  "tools.brush.radius",
  "tools.brush.spacing",
  "tools.brush.strength",
  "brushAtLargest",
  "brushAtSmallest",
];

/**
 * A canvas's view: the instance's own zoom and pan. The one list of view terms, which the unsaved
 * flag leaves alone (F23) and `tests/paint/view_marker.test.ts` holds the view marker to.
 */
export const VIEW = ["canvases[n].zoom", "canvases[n].panX", "canvases[n].panY"];

/** The terms of several groups, each once. */
export function terms(...groups: readonly (readonly string[])[]): string[] {
  return [...new Set(groups.flat())];
}
