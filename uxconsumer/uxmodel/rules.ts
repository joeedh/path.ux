import {
  defineUxRules,
  distinctNames,
  hotkeyText,
  removalsUndoable,
  tooltipNamesHotkey,
} from "path.ux/uxmodel";

// The notes app's rules, beyond the house rules every app is held to. A rule carries its reason,
// so a person who sees it fail knows what it protects. The review rules come from the library

/** The commands that take a person's notes away. */
const REMOVALS = ["note.delete()", "note.clear()"];

export default defineUxRules({
  rules: (_model, { text }) => [
    removalsUndoable(REMOVALS, { id: "notes.removals-undoable" }),
    distinctNames(text, { id: "notes.distinct-names" }),
    hotkeyText(text, { id: "notes.hotkey-text" }),
    tooltipNamesHotkey(text, { id: "notes.tooltip-names-hotkey" }),
  ],
});
