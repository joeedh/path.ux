import { defineUxRules, type Rule } from "path.ux/uxmodel";

// The notes app's rules, beyond the house rules every app is held to. A rule carries its reason,
// so a person who sees it fail knows what it protects

/** The commands that take a person's notes away. */
const REMOVALS = ["note.delete()", "note.clear()"];

/** A note removed with one click, with no question, has to be undoable. */
const removalsUndoable: Rule = {
  kind : "custom",
  id   : "notes.removals-undoable",
  why  : "Work taken away by one click, with no undo and no question, is lost to a slip",
  text : `Each of ${REMOVALS.join(", ")} can be undone`,
  reads: {},
  check: (model) =>
    REMOVALS.map((id) => ({
      ok     : model.commands.get(id)?.undoable === true,
      subject: id,
      message:
        model.commands.get(id) === undefined
          ? "the model has no such command"
          : `undoable is ${String(model.commands.get(id)?.undoable)}`,
    })),
};

export default defineUxRules({
  rules: () => [removalsUndoable],
});
