import {
  defineUxRules,
  distinctNames,
  removalsUndoable,
  tooltipNamesHotkey,
} from "path.ux/uxmodel";

// The notes app's rules, beyond the house rules every app is held to. A rule carries its reason,
// so a person who sees it fail knows what it protects. The review rules come from the library

// hotkeyText is left out: path.ux writes a chord with two modifiers as "Ctrl + Shift+N", which it reads
// as two styles, and this app's redo has one. The static model step has no control texts, so a waiver
// for a rule about text would look stale there

/** The commands that take a person's notes away. */
const REMOVALS = ["note.delete()", "note.clear()"];

export default defineUxRules({
  rules: (_model, { text }) => [
    removalsUndoable(REMOVALS, { id: "notes.removals-undoable" }),
    distinctNames(text, { id: "notes.distinct-names" }),
    tooltipNamesHotkey(text, { id: "notes.tooltip-names-hotkey" }),
  ],
});
