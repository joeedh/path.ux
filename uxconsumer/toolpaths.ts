// the toolpath strings the keymap and the menu both use, written once because a menu row finds
// its hotkey by comparing strings

export const NotePaths = {
  ADD   : "note.add()",
  DELETE: "note.delete()",
  CLEAR : "note.clear()",
  UNDO  : "app.undo()",
  REDO  : "app.redo()",
} as const;
