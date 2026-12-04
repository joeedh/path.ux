// toolpath strings a keymap and a menu both use, written once because a menu row finds
// its hotkey by comparing strings

export const ToolPaths = {
  NEW    : "app.new()",
  OPEN   : "app.open()",
  SAVE   : "app.save()",
  SAVE_AS: "app.save_as()",
  UNDO   : "app.undo()",
  REDO   : "app.redo()",
} as const;
