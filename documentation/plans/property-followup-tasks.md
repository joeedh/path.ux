# Property and tool system: follow-up tasks

Problems found in path.ux, `webgl-app-framework` and `visualnovel` while the
[property and tool system tasks](property-system-tasks.md) landed. An item is checked off when its fix
is on its repo's local `master`.

## `webgl-app-framework`

- [x] **W1. A project saved with its tool stack does not open.** Fixed.
  - The panel `LastToolPanel` threw `tool.constructor.tooldef is not a function` while the file was
    being opened, so the open stopped partway.
  - Cause: path.ux registers a tool's class with nstructjs only when a tool stack is saved. A stack
    opened before that found none of its classes, and the app put a `MissingToolMode` in place of each
    tool.
  - A second fault: `createFile` wrote the file's list of structs before the tools were registered. The
    first save in a session left the tools out of that list, and the file could not be opened again.
  - Fix: the app registers the tools before it reads a stack and before it writes that list. A tool that
    the build does not have loads as a `MissingToolOp`, which a re-save keeps and which refuses undo and
    redo.
  - Test: `tests/integration/saved_tool_stack.test.ts`.
- [ ] **W2. A file saved by the second fault of W1 still does not open.** The fix stops new ones from
      being written. Decide whether opening such a file should drop its tool stack and load the rest.
- [ ] **W3. Undo of a sculpting stroke that was loaded from a file does nothing.** The stroke's undo data
      is in the C++ mesh log, which is not saved, so `SculptPaintOp.undo` returns early and the stack
      still moves back one step. It should refuse, with a reason. Read from the code, not yet tested.
- [ ] **W4. Turning an addon on does not bring its classes back in the same session.** When a file with
      unknown classes is opened, `registerMissingStructGlobally` gives nstructjs a stand-in for each
      one. nstructjs then ignores the real class when the addon registers it, until the app restarts.
      Removing the stand-in is not enough, because an open placeholder needs its struct for a save.
- [ ] **W5. Redo in the Edit menu runs undo.** `scripts/editors/menu/MainMenu.js` calls
      `toolstack.undo()` for both items.
- [ ] **W6. The generated data path catalogue is out of date.** Run `pnpm gen:paths`. It lacks the
      `image.load` paths and the `width` of `leafmesh.bevel_verts`, `litemesh.bevel_verts` and
      `litemesh.inset_region`.
- [ ] **W7. The test "draw-sharp displacement stays bounded" fails** in `sculptcore_brushes`, on the wasm
      and the native backend. It receives 2.67.
- [ ] **W8. `pnpm lint` does not pass.**
  - The prose check has 84 findings.
  - `lint:eslint` cannot start, because `tsx` is not a dependency.
  - ESLint, run directly, reports 6 errors.
- [ ] **W9. Smaller known faults.**
  - The typecheck has 3 BigInt errors (TS2737) in the `wasiLoader.ts` of `sculptcore`.
  - `@litestl/tests` fails because the generated `test_binding_system.path.txt` is missing.
  - The loop cut preview ignores the object's matrix.

## path.ux

- [ ] **P1. Seven library browser tests fail.**
  - `playwright/richtext/forms.spec.ts`, lines 82, 189, 224, 371 (two variants) and 536.
  - `playwright/richtext/markdown.spec.ts`, line 695.
- [ ] **P2. Two paint browser tests fail.** `playwright/paint/canvas_in_use.spec.ts:62`, which
      `todos.md` lists as flaky, and `playwright/paint/uxmodel_recorder_edges.spec.ts:259`.
- [ ] **P3. `pnpm run uxmodel --traces` has 2 failures in 551 tests.** The logs do not name them. Find
      out first whether they are the two tests of P2.
- [ ] **P4. Some unit tests reach their 5 s limit in a full run.**
  - Seen most often: `tests/paint/raw_listeners.test.ts` and `tests/readOnlyWidgets.test.ts`.
  - Seen sometimes: `tests/nodeeditor_edit.test.ts`, `tests/nodeeditor_lazy.test.ts`, and the stress
    and crash tests under `tests/uxmodel/`.
- [ ] **P5. Two samples of `tests/richtext/markdownSyntax.test.ts` fail inside `webgl-app-framework`.**
  - That app installs `mdast-util-to-markdown` 2.1.3, which writes text that is both bold and italic as
    `**_both_**`. path.ux's own lockfile has 2.1.2, which writes `***both***`.
  - An app that installs path.ux today gets 2.1.3 too, because path.ux accepts `^2.1.2`. Update path.ux,
    the samples and `documentation/markdown_syntax.md` together.

## `visualnovel`

- [ ] **V1. Git still lists four worktrees whose folders are gone**: `visualnovel-deleting-things`,
      `visualnovel-gemini-cache`, `visualnovel-git-editor` and `visualnovel-multiple-windows`.
      `git worktree prune` clears the records and keeps the branches.
