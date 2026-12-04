// toolpath strings a keymap and a menu both use, written once because a menu row finds
// its hotkey by comparing strings

export const ToolPaths = {
  NEW    : "app.new()",
  OPEN   : "app.open()",
  SAVE   : "app.save()",
  SAVE_AS: "app.save_as()",
  UNDO   : "app.undo()",
  REDO   : "app.redo()",

  BRUSH_LARGER : "brush.step_radius(dir=1)",
  BRUSH_SMALLER: "brush.step_radius(dir=-1)",

  ZOOM_IN    : "view.zoom(dir=1)",
  ZOOM_OUT   : "view.zoom(dir=-1)",
  FIT        : "view.fit()",
  ACTUAL_SIZE: "view.actual_size()",
} as const;
