# Paint app: implementation plan for the desktop app

Status: **pressure-tested once, findings folded in. Stage 2 done; stage 3 in progress.** Date: 2026-12-04.
Companions: [the design](2026-12-04-paint-app-design.md), [notes on the library](2026-12-04-paint-app-library-notes.md) and the app folder's `paint/CLAUDE.md`.

This plan is for the agent that builds the app. Its session is launched in the worktree that section 2 names. It covers the library and build work the app needs first (stage 2) and the app itself in six milestones (stage 3).

## 1. What is being built

- A simple paint application on path.ux, in the folder `paint/` at the repository root.
- It is written from scratch on the library's "simple" framework (scripts/simple).
- The owner expects it to replace the `example/` app in time. Nobody who writes it reads `example/`.
- A second shell for phones is planned after the desktop app. This plan does not build it. One rule follows from it: the code that decides which editors sit where lives in one module, and no editor assumes its neighbours.

In scope:

- A document with a size, a background colour and an ordered list of layers. A raster layer holds pixels and a vector layer holds shapes.
- Two brushes, draw and blur. Each brush has a radius, a spacing, a strength and a falloff curve, and a draw brush has a colour.
- Rectangles, ellipses and lines with a fill and a stroke. Shapes can be selected, moved, deleted, duplicated, reordered, copied and pasted.
- Two tool modes, paint and shape. Each has its own tools, hotkeys and pointer handling.
- Four editor types: the main menu, the canvas, properties and layers.
- Undo and redo for every command that changes the document.
- Save and open in binary nstructjs form, and export to PNG.
- The web in Chromium, NW.js and Electron.

Not in scope:

- Changing a document's size, and choosing a size for a new one.
- An eraser, pen pressure, blend modes, selections of pixels, text, gradients and filters.
- Handles that resize a shape. A shape's numbers are edited in the Properties editor.
- A phone or tablet layout, touch input and gestures with two fingers. The library maps touch onto mouse handlers during a modal op, and a later stage repairs that.
- Firefox and Safari. A fault there is recorded and not fixed.

## 2. Working arrangement

- **A sibling worktree.** `C:\dev\path.ux-paint-app` on the branch `paint-app`, cut from `master`. It exists already. The builder's session is launched in that folder and stays in it. The main checkout `C:\dev\path.ux` stays on `master`, another session works there, and the builder reads and edits nothing in it.
- **Claude's settings in the worktree** are the file `.claude/settings.json`, and they belong to the owner. Do not edit the file and do not commit it. It refuses reads of the paths that `paint/CLAUDE.md` lists. A refused read is expected, and nothing reaches the same file another way.
- **The first check.** After reading `paint/CLAUDE.md`, try the Read tool once on `example/package.json`. The read has to be refused. If it goes through, stop and tell the owner, since the settings did not load.
- **The planning session** wrote this plan and the design. Its name for messages is `pathux-uxmodel-designer`.
  - Ask it for a fact that sits in a path you may not read, such as a setting in the other app's `tsconfig.json`. It sends back the fact alone.
  - Send it a short message when stage 2 is finished and at each review stop, with the commit hashes and anything added to section 9.
- **The submodule.** Run `git submodule update --init scripts/path-controller` in the worktree, without `--recursive`. Before the first change inside it, make a branch `paint-app` there as well, so the parent and the submodule are committed together under the rule in the root CLAUDE.md.
- **Dependencies.** `pnpm install` in the worktree. If a launcher reports a missing binary, `pnpm rebuild nw` or `pnpm rebuild electron`.
- **Ports.** Another checkout may be running the other app. Start this app's launchers with `--port=9333` and pass the same port to `pnpm cdp`. Task T7 gives Playwright its own port.
- **Commits.**
  - Each library fix and each tooling task is its own commit.
  - Each milestone ends with a commit, and may hold several.
  - Every commit passes `pnpm run typecheck`, `pnpm run test` and `pnpm run lint:eslint:check`.
  - `pnpm run lint:prose` and `pnpm run format:check` already report findings in files this work does not touch. Record both lists before the first commit. A commit adds nothing to either.
  - `pnpm run build` rewrites `example/dist`, which is tracked. Do not commit that change.
- **Landing is the owner's decision.** Do not merge into `master`, do not push, and do not move the submodule's default branch.
- **Status.** Mark each task and milestone in this file as `todo`, `in progress` or `done` as the work goes.
- **What not to read** is listed in `paint/CLAUDE.md`. A brief written for a subagent repeats that list.
- **`example/` and the other test folders keep working.** Run the `example/` build and typecheck, and the whole test suite, after a library change. If `example/` fails, or a test under a folder on the list of what not to read fails, stop and report the error. Do not open the source to repair it. While working, `pnpm exec vitest run tests/paint` runs the app's tests alone.
- **Two stops for review.** After milestone 3 and after milestone 6, commit, report to the owner in your session and wait. The owner arranges a review by a separate agent and says when to go on.
- **When to ask the owner.**
  - The library behaves differently from the notes in a way that changes the design.
  - A library fix would change behaviour that other apps may rely on. The owner agreed to task L4 on 2026-12-04, so it needs no further question.
  - A milestone's done condition cannot be met.
- **A library fault that is not listed** is added to the table in section 9 and fixed in the library in its own commit. The app does not work around it.
- **Debugging lessons** go in documentation/debugging.md, as the root CLAUDE.md asks.

## 3. Rules for the app's code

These come from path.ux's own conventions. Each has a plain reason.

1. **Every command is a ToolOp with a toolpath.** A menu row, a button and a hotkey can then all run the same command, and a test can run it. Undo and redo are included.
2. **A hotkey binds a toolpath string, never a function.** A menu row finds its hotkey by the toolpath.
3. **A drag is a modal ToolOp.** No editor or widget tracks a drag with its own flags and listeners. The op previews, commits on release and restores on Escape or on a system cancel.
4. **Every command states when it cannot run.** `canRun` returns a `Refusal` with a reason a person can read, and `exec` checks again. A menu shows the reason on a disabled row.
5. **Every piece of state that a command or a `canRun` reads is reachable by datapath.** A test can then set up and check any case through the data API, and a widget can show the same state a command acts on. That covers the document, the tool mode, the active tool and brush, the selection, and the view of the current canvas.
6. **One setter for each selection.** Every write to the shape selection goes through one method, and every write to the active layer goes through another. The rule that a selection holds shapes of the active layer is then kept in one place.
7. **The shape selection has a select-all command and a select-none command.** Without them some states of the selection can only be reached with the pointer.
8. **Hover and press resolve their target through one function.** The cursor, the highlight and the press cannot then disagree about what is under the pointer.
9. **`paint/model` and `paint/brush` have no DOM in them, and `paint/ops` reaches the DOM only through the two modules named in 4.8.** All three run in vitest without a 2D canvas.
10. **The library is used through its public entry point,** `import { ... } from "path.ux"`. A deep import into `scripts/` is a sign that something is missing from the entry point, and that is a library fault.

## 4. Design

Section 4 is in [the design file](2026-12-04-paint-app-design.md): where state lives, the model, the brush engine, undo, tool modes, the list of commands, hotkeys, the editors, rendering, files, the look and the folder layout. Its sub-sections are numbered 4.1 to 4.14.

## 5. Stage 2: library and build work

Status: **done** for every task stage 2 needs. L6 to L9 and L12 belong to the milestones. Each task is one commit, and its status follows its name. The T tasks come first and in this order, so that every commit builds.

Tooling:

- `done` **T1. The app folder's scaffolding.** `package.json`, `tsconfig.json`, the three host pages, `electron_app.cjs`, an `app.ts` that starts an empty app, and `core/api_define.ts` with a factory that returns the app's api. Section 9 of the notes lists what each file must hold. The task also confirms that `import ... from "path.ux"` resolves under both `tsgo` and esbuild.
  - Done: `paint/tsconfig.json` extends the root one and includes `*.cjs`, because ESLint's project service needs a project for `electron_app.cjs`. The Node globals for `paint/*.cjs` moved here from T5 for the same reason. The app needed `IContextBase` from the entry point, which was a library gap (section 9).
- `done` **T2. `buildtools/esbuild.mjs`** builds a list of apps, `example` first and unchanged, then `paint` with entry `paint/app.ts` and output copied to `paint/dist/`.
- `done` **T3. The launchers** take `--app=<dir>`, default `example`. `pnpm nwjs --app=paint` and `pnpm electron --app=paint` run the new app.
- `done` **T4. The workspace and scripts.** Add `paint` to `pnpm-workspace.yaml`. Extend `typecheck` with `paint/tsconfig.json`, and the two format globs with `paint`.
- `done` **T5. The datapath catalogue.**
  - `gen:paths:paint` runs `gen-datapaths.mjs` on `paint/core/api_define.ts` and writes to `generated/paint/`. `buildtools/resolve-struct-imports.mjs` has the same default path and takes the same argument.
  - `eslint.config.js` gives `paint/**` its own `catalogPath`, and adds `paint/*.cjs` to the block of Node globals.
  - The factory builds the app state and returns its api. `makeAPI` sets the root struct the generator needs.
  - Done. `resolve-struct-imports.mjs` takes its file from the generator, so only its comment changed. It finds `mapStruct` calls in the factory's own module, so `struct-catalog.ts` is written only once `api_define.ts` maps structs itself.
- `done` **T6. `.gitignore`** gains `dist/paint`, `paint/dist/` and `paint/artifacts/`.
- `done` **T7. Playwright.** The port comes from an environment variable with 5050 as the default, in both `playwright.config.ts` and `playwright/location.ts`, so a server from another checkout is never reused by accident. Six specs under `playwright/richtext` write `http://localhost:5050` out in full, and each changes to the constant. Add a constant for the paint app's page.
  - Done. The variable is `PLAYWRIGHT_PORT`, and `playwright/location.ts` exports `PAINT_PAGE`. Six of the 26 tests in `richtext/forms.spec.ts` fail on assertions both before and after the change, which touched only their URL.

The root `tsconfig.json` already includes `tests/**/*.ts` and `playwright/**/*.ts`, so the app's tests are type-checked by the first pass of `typecheck` with nothing added.

Library, needed before milestone 1:

- `done` **L1. No global in `app_ops.ts`.** The three ops reach the app state through `ctx.state`.
- `done` **L2. Binary files in `file.ts`.**
  - Write through a `BinWriter` and return a `Uint8Array` of the exact size. `BinWriter.finish()` returns a view over a larger buffer, and the web save path writes the whole of a view's buffer.
  - Accept a `Uint8Array` and respect the byte offset of any view. This covers Electron's `Buffer` too.
  - Electron's and NW.js's `writeFile` accept a `Uint8Array`.
  - Pass the file's version to the schema parser.
  - Run `afterSTRUCT` and `on_fileload` on every load, and make the area bookkeeping forget editors of the screen that was replaced.
  - Make the two `saveFilesInJSON` flags one.
  - A test saves and loads a 4 MB byte field and compares it.
  - Done. `tests/simpleApp.test.ts` covers the byte field, an exact-size save, a view with an offset and the version. happy-dom cannot carry a screen, so the load hooks, the reset of the area bookkeeping and the one flag were checked in NW.js over CDP.
- `done` **L3. The web file dialogs.** Confirm each fault in the notes, then fix it.
  - A cancelled picker rejects its promise.
  - `write` and `close` are awaited.
  - The file filter gets one dot in front of the extension and not two.
  - A browser without the file pickers falls back to a download for save and to an `<input type="file">` for open. Test this in Chromium with the picker functions removed from `window`.
  - Done. `playwright/platform/web_dialogs.spec.ts` has a test for each fault, and all six failed against the old code. On the web, `writeFile` now refuses a FilePath with no handle, such as a download leaves, so L4 can fall back to Save As.
- `done` **L4. `app.save` and `app.save_as`.** There is no `app.save_as` today, and `app.save` has a `forceDialog` input that nothing reads.
  - Save reuses the remembered file, and Save As always asks.
  - A remembered file is a file handle on the web and a path under NW.js and Electron.
  - Where a platform cannot write to a remembered file, Save behaves as Save As.
  - This changes what `app.save` does in other apps. The owner agreed to it on 2026-12-04.
  - Done. The work is in `saveAppFile` and `openAppFile`, which take the platform as an argument so a test can pass a stub. The ops do not await them, so the toolstack stays free while a dialog is open. `forceDialog` still makes `app.save` a Save As, and no longer sticks as a saved default. `SimpleScreen` binds Ctrl+Shift+S to `app.save_as()`, and a dismissed dialog shows no error.
- `done` **L5. `app.undo` and `app.redo`** as ToolOps in scripts/simple.
  - They are registered whether or not `registerSaveOpenOps` is set.
  - `canRun` refuses when there is nothing to step. It reads the toolstack and calls nothing on it.
  - `exec` queues the step and catches its rejection.
  - `SimpleScreen` binds them by toolpath. The keys stay the same. With nothing to step, a key is now refused with a reason, where it used to do nothing (review item C1). The owner kept this, and added `HotKey.ignoreRefusal` for a key that should only log its refusal.
  - Done. `registerUndoRedo()` runs in every `start()`. `canUndo` and `canRedo` are exported from `app_ops.ts` and read `cur`, `length` and the head's undo flag. A hotkey with nothing to step is now a refusal rather than a silent no-op, so until L6 it logs a warning.
- `done` **L10. The menu bar under Electron.** `MenuBarEditor` reads a global `electron_api` that nothing assigns, and throws.
  - Done. `menubar.ts` imports the module. Checked in Electron with a throwaway app menu: the native File and Edit menus appeared through `paint/electron_app.cjs`.
- `done` **L11. Remove the two leftover `console.log` calls** in scripts/simple/editor.ts.

Library, done in the milestone that first needs it:

- `done` **L6. One place that reports a refused command** (milestone 3). A hotkey logs a refusal to the console, and a `container.tool` button leaves a rejected promise. Both hand the refusal to one hook, whose default shows the reason. Read documentation/plans/menu-item-disabling.md and tests/canRunRefusal.test.ts first.
  - Done. `reportRefusal` in the submodule's toolsys hands a refusal to the app's reporter (`setRefusalReporter`) or to the default, which ui_noteframe sets to show the reason as a warning on the context's screen. The hotkey, the `container.tool` button and `ContextAPI.execTool`'s unawaited run all report through it. A refused undo or redo step still went to the console until review item B4 sent it through the reporter as well. The barrel gains `reportRefusal`, `reportIfRefused`, `setRefusalReporter` and the type `RefusalReporter`. `tests/refusalReporter.test.ts`.
  - A refused hotkey used to only log. It now also shows the reason on screen, which every app sees.
- `done` **L7. Key-up reaches the active area** (milestone 2). The screen listens for `keydown` only.
  - Done. The screen listens for `keyup` on the window, and `ScreenArea.on_keyup` hands the release to its editor inside the editor's context. `tests/screenKeyup.test.ts`.
- `done` **L8. Two faults in the toolstack** (milestone 2, in the submodule).
  - Cancelling a modal op drops the redo entries that were there before it started. The other two cancel paths put them back.
  - An op's memory size is cached the first time it is asked for. A modal op's size is asked for while it is still small. Clear the cached size when a modal op ends.
  - Done in the submodule's `paint-app` branch. The cancel path restores the redo entries it saved when the op started. The cached size is cleared when the modal op settles, and the next call measures it. `tests/toolstackModalCancel.test.ts` drives a real `modalStart` and `modalEnd`.
- `done` **L9. `FloatArrayProperty` keeps its value when copied** (milestone 2, in the submodule).
  - Done. The class gained a `copyTo` that copies the array. `tests/floatArrayPropertyCopy.test.ts`.
- `done` **L12. `documentation/simple.md`** (milestone 6), a guide to the simple framework written from what the work taught. The same commit corrects documentation/toolsystem.md where it describes a default undo that does not exist.
  - Done in 0f5da1b4. The guide is linked from documentation/index.md.

Stage 2 is done when:

- Every T task and L1 to L5, L10 and L11 are `done`, or recorded as out of reach with the reason.
- `example/` still builds and typechecks.
- `pnpm nwjs --app=paint --port=9333` starts the empty app, checked with `pnpm cdp eval` and `pnpm cdp screenshot`.
- Met on 2026-12-04. `pnpm run lint:prose` reports the same 5 findings as before the work and `pnpm run format:check` the same 71 files. A fresh worktree also needed `npx playwright install chromium`.

## 6. Stage 3: the app in six milestones

Each milestone's status follows its heading.

### Milestone 1: the shell

Status: `done`.

- The app state, the context, the data API, the document with one raster layer, the tool settings.
- The four editors registered, each with real structure and placeholder content, and the default layout.
- The main menu from templates. A row is added with the command it runs, so the menu grows with the milestones.
- The theme, the icons and `design.md`.
- New, save, save as and open.
- `gen:paths:paint` and the lint rule's catalogue for `paint/**`.
- Done when:
  - `tests/paint/file.test.ts` saves and loads a new document and compares every field. It saves without the screen.
  - The app state is built in a vitest test without a screen. Three snags are known, and each is fixed in the library if it bites: saving defaults to including the screen, the context's `message`, `warning` and `error` need a screen, and the toolstack is built with a placeholder context.
  - `playwright/paint/shell.spec.ts` finds the four editors, opens a menu, and calls `screen.splitArea` on the canvas area to make two canvases.
  - A matched hotkey stops the browser's own action for Ctrl+S, Ctrl+O, Ctrl+D and Ctrl+A.
  - The app starts in Chromium, NW.js and Electron, checked through CDP.
  - The choice between the two ways of adding icons in 4.13 is recorded.
- Done on 2026-12-04.
  - `tests/paint/file.test.ts` builds the app state without a screen and round-trips a new document and an edited one, field by field. It also finds a damaged file refused with the app unchanged.
  - None of the three snags of a headless app state bit. The tests pass `doScreen: false`, and nothing reached the context's message functions or the toolstack's placeholder context.
  - `playwright/paint/shell.spec.ts` passes. The hotkey case binds Ctrl+D and Ctrl+A on the screen's keymap itself, since the shape mode that owns them comes in milestone 5.
  - The app starts in Chromium, NW.js and Electron, checked through CDP.
  - Scalar fields a person sets by number are saved as `double`. nstructjs's `float` is 32 bits, and 0.15 came back as 0.15000000596.

### Milestone 2: the canvas and the draw brush

Status: `done`.

- The render layer, the frame loop, pan, zoom and the view commands.
- The tool mode base class and `PaintMode`.
- The brush engine for draw, the tile store, `paint.stroke` and `brush.step_radius`.
- The memory limit turned on.
- Tasks L7, L8 and L9.
- Done when:
  - Unit tests cover the falloff table, the spacing of dabs, compositing and the tile store.
  - A test runs `paint.stroke` from points, undoes it and redoes it, and compares the pixel arrays each time.
  - A test cancels a modal stroke and finds the pixels unchanged and the redo entries still there. It runs in vitest if a modal op can be driven there, and in Playwright if not.
  - A Playwright spec drags on the canvas and finds changed pixels, presses Ctrl+Z and finds them restored, clicks once and finds one dab, and finds a stroke in one canvas drawn in a second.
  - A Playwright spec holds Space, drags and finds the view moved, then releases Space and finds that a drag paints again.
- Done on 2026-12-04.
  - `tests/paint/brush.test.ts` covers the falloff table, spacing, compositing and the tile store. `tests/paint/stroke.test.ts` runs `paint.stroke` from points through undo and redo, cancels a modal stroke in vitest, and checks the refusals and `brush.step_radius`.
  - `playwright/paint/canvas.spec.ts` covers the drag, Ctrl+Z, the single dab, the second canvas and Space.
  - A drag, undo and redo were also checked in NW.js and Electron over CDP, and the canvas hotkeys in NW.js.
  - `B` and `V` are not bound yet. They run `toolmode.set`, which arrives with the second mode in milestone 5.

### Milestone 3: the Properties and Layers editors

Status: `done`.

- The Tool tab for paint mode and the Document tab.
- The layer list widget, the layer commands, and the layer properties by datapath.
- The check of the tab widget's theming in 4.13.
- Task L6, and the last refusal shown in the canvas's status line.
- Done when:
  - Each layer command has a test that runs it, undoes it and redoes it, and compares the layer list, the active layer and the selection.
  - A test adds a layer, changes its opacity through the data API, undoes both, redoes both, and finds the opacity on the same layer.
  - A test finds a stroke refused on a hidden layer and on a locked layer, each with its reason.
  - A Playwright spec changes the radius with the slider and finds a wider stroke, hides a layer and finds the picture changed, and renames a layer.
- **Stop for review.**
- Done on 2026-12-04.
  - Commands: `layer.add`, `layer.delete`, `layer.duplicate`, `layer.move`, `layer.set_active` and `layer.clear` (paint/ops/layer_ops.ts), with `brush.add` and `brush.delete` (paint/ops/brush_ops.ts). The Layer and View menus list them.
  - `tests/paint/layers.test.ts` runs each layer command through undo and redo and compares the list, the active layer and the selection. It also checks each refusal, and an opacity set through the data API landing on the same layer after undo and redo. The stroke refusals were already covered in `tests/paint/stroke.test.ts`.
  - `playwright/paint/layers.spec.ts` drags the radius slider and finds a taller stroke, hides a layer and finds the canvas changed and Ctrl+Z restoring it, renames a layer and finds Escape leaving it, and adds a layer with the New button and selects a row by clicking. The shared helpers moved to `playwright/paint/app.ts`.
  - The app's refusal reporter (paint/app.ts) stores the reason in `state.lastRefusal`, and every canvas's status line shows it.
  - The tab widget's states checked against the theme: the active tab takes `TabActive` and `TabStrokeStyle2`, an inactive tab sits on `TabInactive` with `TabStrokeStyle1` dividers, and the text takes `TabText`. The hover highlight stuck and the active outline was uneven, and both were fixed (section 9).
  - Checked in NW.js over CDP: the layer rows, the toggles, the brush list following `brush.add` and `brush.delete`, and the Properties body scrolling.
- Review fixes, 2026-12-04:
  - Groups A and B of the planning session's review are done. The faults it found in the library are in the section 9 table, and the choices it asked to have written down are under "Choices recorded".
  - A10: the first bullet under "Undo" in paint/CLAUDE.md and design 4.5 both say an op may keep an object it removed from the document as its undo data. The owner approved the paint/CLAUDE.md edit.
  - C1: the owner kept the new behaviour, where a refused hotkey is reported like any other refused command. A key can opt out with `HotKey.ignoreRefusal`, which logs the refusal to the console and skips the reporter. No key in the library or the app sets it.
  - C2: the owner chose format detection and a warning. A file now loads in either format whatever the flag says, and `start()` warns when the two flags disagree.
  - Milestone 4 waits for the owner.

### Milestone 4: the blur brush

Status: `done`.

- The blur dab, and the brush type in the Tool tab.
- Done when:
  - Unit tests find that a blur dab lowers the contrast of a hard edge, leaves a flat area unchanged, and keeps a fully transparent area transparent.
  - Undo, redo and cancel work for a blur stroke as for a draw stroke.
  - The speed in 4.4 is measured and written into section 9.
- Done on 2026-12-04.
  - `blurDab` in paint/brush/blur.ts. It copies the dab's rectangle and a margin into a scratch buffer in premultiplied alpha, runs a separable box filter with running sums, and mixes the result into the layer. The scratch arrays are kept between dabs.
  - The stroke picks the dab from its `brushType` input, so undo, redo and cancel are the draw stroke's own.
  - The brush type was already in the Tool tab from milestone 3.
  - `tests/paint/brush.test.ts` compares the dab with a blur worked out directly on random pixels, within 1 per channel. It also finds a hard edge's contrast lowered, a flat area unchanged, and a transparent area kept transparent, with red spreading into it at full colour. A deliberate off-by-one in the filter's radius fails the first test.
  - `tests/paint/stroke.test.ts` blurs across a drawn line, undoes and redoes it, and cancels a modal blur stroke.
  - `playwright/paint/blur_speed.spec.ts` measures the speed when `MEASURE_BLUR=1` is set. The result is in section 9.
  - Checked in Chromium: a blur stroke across two drawn lines softens them where it crosses, with no dark fringe.

### Milestone 5: vector layers, shapes and the shape mode

Status: `done`.

- The vector layer, the three shapes, hit testing and drawing.
- `ShapeMode`, the three modal gestures and every shape command in 4.8.
- The Tool tab for shape mode, the shape rows in the Layers editor, and the Edit and Select menus.
- Copy, cut and paste.
- Done when:
  - Each shape command has a test that runs it, undoes it and redoes it.
  - A test adds a shape, moves it, undoes both and redoes both, and finds the same id moved.
  - A test finds each gesture leaving exactly one entry on the undo stack, and none when cancelled. A press and drag on an unselected shape is one of the cases.
  - A test finds paste refused with an empty clipboard and allowed after a copy, with the clipboard module replaced by a stub.
  - A Playwright spec drags out a rectangle, selects it by a click and by a box, moves it, finds its row marked in the Layers editor, selects another shape from the Layers editor and finds it marked on the canvas, and deletes it with the pointer over the Layers editor.
  - A Playwright spec leaves paint mode, returns, and finds the same brush active and the shape tools gone from the header.
  - Alt+A is checked in all three runtimes.
- Done on 2026-12-04.
  - The model is in paint/model/shape.ts and `VectorLayer` in paint/model/layer.ts. A shape tells its layer of every change, including a datapath set, so the layer's `revision` moves and the view draws again. `doc.shapes` reaches a shape by id on any vector layer.
  - The commands are in paint/ops: shape_ops.ts, shape_gestures.ts, clipboard_ops.ts and toolmode_ops.ts. `layer.add` makes vector layers, `layer.duplicate` gives copied shapes new ids that a redo keeps, and `layer.clear` empties a vector layer. The milestone 3 `CLAUDENOTE:` in layer_ops.ts is gone.
  - `tests/paint/shapes.test.ts` runs, undoes and redoes every shape command. It adds a shape, moves it, undoes both, redoes both and finds the same id moved. Each gesture leaves one entry, and none when cancelled with Escape or a pointer cancel; a press and drag on an unselected shape moves it alone. Paste is refused with an empty clipboard and allowed after a copy, with the clipboard backend replaced. `tests/paint/layers.test.ts` covers the vector cases of the layer commands.
  - `playwright/paint/shapes.spec.ts` drags out a rectangle, selects it by click and by box, moves it, finds its row marked, selects it from the Layers editor and finds its corner squares on the canvas, and deletes it with the pointer over the Layers editor. A second spec leaves paint mode and returns, and finds the same brush active, the shape tools gone from the header, and the header's fill unchanged. A third checks Ctrl+A and Alt+A.
  - `playwright/paint/shell.spec.ts` now checks Ctrl+D and Ctrl+A against the shape mode's own bindings, refused with nothing selected, instead of binding them itself.
  - Alt+A clears the selection in Chromium (the spec), and in NW.js and Electron through CDP on port 9333.
  - The main menu has Cut, Copy, Paste, Duplicate and Delete under Edit, a Select menu, and New Vector Layer. That needed the library fault in section 9: a menu row could not carry its own label.

### Milestone 6: files, export and finish

Status: `done`, stopped for review.

- A file with raster and vector layers, a selection, several brushes and a split layout survives a round trip.
- Export PNG.
- Task L12, and the last pass on the look.
- Every `CLAUDENOTE:` comment removed.
- Done when:
  - `tests/paint/undo_all.test.ts` holds one case for each op in the app's own list that is on the undo stack, and fails when one has no case.
  - A round-trip test compares the whole document, the tool settings and both canvases' views.
  - A Playwright spec opens each menu and finds a hotkey on every row whose command a live keymap binds.
  - Reading and writing a file by path works under NW.js and Electron, checked through CDP.
  - Typecheck, tests, lint and the Playwright specs under `playwright/paint` pass.
- **Stop for review.** At this stop the owner tries the file dialogs by hand in the three runtimes.
- Done on 2026-12-04.
  - `tests/paint/undo_all.test.ts` keeps one case for each toolpath on the undo stack, read from `paintOps` through each op's `undoflag`. It runs each op, undoes, redoes and undoes again, and compares the whole document each time (tests/paint/fields.ts). A test fails when an op on the stack has no case, or a case names no such op; removing one case was checked to fail it.
  - `tests/paint/file.test.ts` now saves a vector layer holding one shape of each kind with its own style, and a selection.
  - `playwright/paint/files.spec.ts` builds a file with a painted raster layer, a vector layer of two shapes, three brushes, the ellipse tool and two canvases with their own views. It saves it through `app.save`, makes a new document, opens the file through `app.open`, and compares the document, the tool settings and both views. The browser's file pickers are replaced with ones that keep files in memory.
  - Export PNG is `paint.export_png` (paint/ops/file_ops.ts), in the File menu under a separator. It composites the visible layers at the document's size through `exportPNG` in paint/render/export.ts, whose encoder and save are one backend a test replaces. The spec decodes the file it writes and checks its signature, its size and two pixels.
  - `playwright/paint/menus.spec.ts` opens each menu of the bar, reads each row's toolpath from its meta tag, and checks the hotkey text against every live keymap, in paint mode and in shape mode. It found the library fault in section 9 that hid the screen's keys.
  - buildtools/paint-desktop-files.mjs drives a running NW.js or Electron app over CDP. It saves through Save As, saves again by the remembered path, opens the file, exports a PNG, and opens the file the other runtime saved. Only the native dialog is stood in for; the platform's reads and writes by path run as they are. Both runtimes passed, each opening the other's file. NW.js first failed to open its own file, a library fault in section 9.
  - The last pass on the look made notices neutral and gave check boxes a dark tick (paint/documentation/design.md, Notices).
  - No `CLAUDENOTE:` comment remains.
- Review fixes, 2026-12-04:
  - Groups A and B of the planning session's code review are done. The library faults are in the section 9 table, the faults seen and left are listed under it, and the choices are under "Choices recorded".
  - The app's fixes are one commit, a1a31851. Each new test was run against the code before its fix and failed.
  - The UX review is kept apart and asked for no change.
  - Stage 3 ends here. What comes next is the owner's decision.

## 7. Tests

- **Unit tests** (`tests/paint/`, vitest) cover the model, the brush engine, every command and the file format.
- **Playwright specs** (`playwright/paint/`) cover what needs a real browser: drawing, pointer gestures, the editors and the layout. They read the document through `window.C`. They run in Chromium on the web, where the main menu is drawn by the library. Under Electron the menu is native.
- **File dialogs are not driven by Playwright.** A spec saves to bytes and loads from bytes through the app state.
- **Commands for one run:**
  - `pnpm run typecheck`
  - `pnpm run test`
  - `pnpm run lint:eslint:check`
  - `pnpm run build`
  - `pnpm exec playwright test playwright/paint`
  - `pnpm run gen:paths:paint` after a change to the data API

## 8. Risks

- **Blur speed** at a large radius. 4.4 says what happens if the target is missed.
- **Memory.** A stroke over the whole of a large document holds two copies of every tile it touched. The memory limit drops old strokes first. The library's own set op reports no memory at all.
- **The headless app state.** Milestone 1 finds out what it needs.
- **The clipboard.** Reading it needs permission in a browser, and the three runtimes differ. The copy inside the app is the fallback.
- **The web file dialogs** may not be repairable on every browser. Chromium is the target.
- **Changes in the submodule.** L8 and L9 change the toolstack and a property class that other apps use. Each is a repair with a test, and the owner decides when the submodule's branch lands.

## 9. Record

Filled in as the work goes.

### Library faults found and fixed

| Fault                                                                                                                                                                                                                                                                                                  | Where                                                                                                                 | Commit                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `IContextBase` was not exported from the entry point                                                                                                                                                                                                                                                   | scripts/pathux.ts                                                                                                     | b2c6bae1                           |
| `app.undo` and `app.redo` had no icon, so a tool button built with `USE_ICONS` showed text                                                                                                                                                                                                             | scripts/simple/app_ops.ts                                                                                             | bb72a6df                           |
| Under Electron, a menu row with an icon threw: `getNativeIcon` required an `icogen.cjs` beside the page that it never used. It also wrote every icon to one `myicon2.png` in the working folder                                                                                                        | scripts/platforms/electron/electron_api.ts                                                                            | 82c942f0                           |
| L7: no editor received a key-up                                                                                                                                                                                                                                                                        | scripts/screen/FrameManager.ts, ScreenArea.ts                                                                         | b2a9dbc0                           |
| L8: a cancelled modal op dropped the redo entries, and its memory size was cached while it was small                                                                                                                                                                                                   | scripts/path-controller/toolsys/toolstack.ts                                                                          | submodule e55c10c, parent 18793e9a |
| L9: a copy of a `FloatArrayProperty` came back empty                                                                                                                                                                                                                                                   | scripts/path-controller/toolsys/props/array.ts                                                                        | submodule 7fd2452, parent 48e55038 |
| L6: a refused hotkey, tool button or press had no shared way to report its reason                                                                                                                                                                                                                      | scripts/path-controller/toolsys/refusal.ts                                                                            | submodule 1c68aff, parent f2fcb2ca |
| An active list item could not be given light text, so a theme with a dark active fill made it unreadable. `ListBox` also always showed both scrollbars                                                                                                                                                 | scripts/widgets/ui_listbox.ts                                                                                         | ed027ed3                           |
| Tabs (4.13): the hover highlight never cleared once the pointer left a tab, and one corner of the active tab's outline was 2 px off                                                                                                                                                                    | scripts/widgets/ui_tabs.ts                                                                                            | 4caa498d                           |
| A `Curve1D` had no snapshot, so a path watcher on one could not see an edit made in place and warned at start-up                                                                                                                                                                                       | scripts/path-controller/curve/curve1d.ts                                                                              | submodule 10bcf1b, parent e497a6b9 |
| A modal cancel undid whatever op was at the head of the stack, and put the redo entries back on top of it                                                                                                                                                                                              | scripts/path-controller/toolsys/toolstack.ts                                                                          | submodule 89d2392, parent 2bdddc0d |
| An editor received the key-up of a key typed into a text box, though never its key-down                                                                                                                                                                                                                | scripts/screen/FrameManager.ts                                                                                        | 42f086a7                           |
| `ListBox` took its theme width and height in pixels only, so a list could not fill its column                                                                                                                                                                                                          | scripts/widgets/ui_listbox.ts                                                                                         | 5cc91901                           |
| The web platform threw on a bare list of extensions as a file filter, which the other platforms accept                                                                                                                                                                                                 | scripts/platforms/web/web_api.ts                                                                                      | 757a42d6                           |
| Save kept the remembered file when a document was replaced another way, opened Save As on any failed write, and ran twice at once                                                                                                                                                                      | scripts/simple/app.ts, app_ops.ts                                                                                     | d832a239                           |
| A refused undo or redo step was logged with a stack rather than reported, and `registerUndoRedo` replaced an app's own `app.undo` or `app.redo`                                                                                                                                                        | scripts/simple/app_ops.ts                                                                                             | d832a239                           |
| A generic `Editor` subclass needed a cast for `findEditor`, `defaultEditorClass` and `ToolOp.isRegistered`                                                                                                                                                                                             | scripts/simple/editor.ts, app.ts, toolop.ts                                                                           | submodule de1798f, parent f7c338ae |
| A JSON save handed the platform an object, which no platform writes, so `app.save` failed in an app with `saveFilesInJSON` on                                                                                                                                                                          | scripts/simple/app_ops.ts                                                                                             | d5a48ec3                           |
| A menu row written `path\|Label` or `path::Hotkey`, as documentation/menus.md describes, had its suffixes read by two parsers. With a real `DataAPI`, `getToolDef` split them, so the row showed its label and key; but the click, the refusal check and the meta tag used the whole string and failed | scripts/menu/menu_ops.ts                                                                                              | c8760cf1                           |
| A key bound on the screen's keymap (save, open, undo, redo) never showed on a menu row once the screen had areas: `getToolPathHotkey` skipped the screen's keymap                                                                                                                                      | scripts/path-controller/controller/controller.ts                                                                      | submodule f533e76, parent c3d34550 |
| Under NW.js a binary file opened by path loaded as JSON and read nothing: `readFile` returned Node's ArrayBuffer, which fails the page's `instanceof ArrayBuffer`                                                                                                                                      | scripts/platforms/nwjs/nwjs_api.ts, scripts/simple/file.ts                                                            | 51083b05                           |
| Notices were tinted with fixed green, yellow and red that no theme could change, and a message showed the exclamation mark it asked to drop                                                                                                                                                            | scripts/widgets/ui_noteframe.ts, scripts/core/theme.ts                                                                | 70c23960                           |
| `createMenu` kept its own suffix parser after c8760cf1, with other rules: "path::Key\|Label" gave the key "Key\|Label"                                                                                                                                                                                 | scripts/menu/menu_ops.ts, scripts/path-controller/controller/path_overrides.ts                                        | submodule 17ebfd6, parent b646cf4e |
| A check read (no screen, no reset) marked the document replaced, so a refused open lost the remembered file                                                                                                                                                                                            | scripts/simple/app.ts                                                                                                 | 35a8ebf2                           |
| A save whose document was replaced while an asynchronous `saveFile` ran wrote the new document to the old file                                                                                                                                                                                         | scripts/simple/app_ops.ts                                                                                             | 35a8ebf2                           |
| A binary file whose magic starts with "{" loaded as JSON, and an empty, cut-short or foreign file failed without a reason                                                                                                                                                                              | scripts/simple/file.ts, scripts/simple/file_format.ts                                                                 | 35a8ebf2                           |
| `app.open` handed an app's `loadFile` the bytes of a JSON file, which it reads as text                                                                                                                                                                                                                 | scripts/simple/app_ops.ts                                                                                             | 35a8ebf2                           |
| `registerUndoRedo` looked only in the default registry, so it added `app.undo` beside an app registry's own, and `api.toolPaths` threw on the pair                                                                                                                                                     | scripts/simple/app.ts, scripts/simple/app_ops.ts                                                                      | 35a8ebf2                           |
| A key held over one area and released over another lost its key-up                                                                                                                                                                                                                                     | scripts/screen/FrameManager.ts                                                                                        | 5d7e32fb                           |
| `ListBox` dropped a theme size written as a bare number, and a resize of a content-box list jumped by its padding and border                                                                                                                                                                           | scripts/widgets/ui_listbox.ts                                                                                         | 8c716e5e                           |
| paint-desktop-files.mjs cut a value at a second "=", and ran without `--runtime` or `--dir`                                                                                                                                                                                                            | buildtools/paint-desktop-files.mjs                                                                                    | e7cbff91                           |
| `eslint .` linted the reviewers' scripts in the git-ignored paint/artifacts                                                                                                                                                                                                                            | eslint.config.js                                                                                                      | 9204a8bc                           |
| A `DropBox` wrote the client `disabled` at each resolve, which overwrote a consumer's own value (a read-only enum's)                                                                                                                                                                                   | scripts/menu/dropbox.ts                                                                                               | 024165bc                           |
| A disabled `ColorPickerButton` still opened its picker at a press, and drew grey in place of its colour                                                                                                                                                                                                | scripts/widgets/ui_colorpicker2.ts                                                                                    | 024165bc                           |
| A disabled widget changed its layout size: `updateDisable` wrote the theme's `border-style` into the css but not its bare-number `border-width`, so a disabled slider grew 3 px on every side; a disabled `Label` switched to another font                                                             | scripts/core/base/ui_base_modal.ts, scripts/core/ui.ts                                                                | a7b76086                           |
| A modal with no cancel handler stayed up after a cancelled pointer, so the next press or release committed wherever it landed; a `touchcancel` reached some sets as a mouse-up                                                                                                                         | scripts/path-controller/util/simple_events.ts, scripts/core/base/ui_base_modal.ts, scripts/screen/FrameManager_ops.ts | submodule edcf421, parent 65479117 |
| A cancelled touch clicked an `IconButton`; the colour fields, `DragBox`, a NumSlider arrow press, a tab move and a `ListBox` resize kept what a cancelled drag previewed; `Check` toggled at the press                                                                                                 | scripts/widgets/                                                                                                      | 9a8d1720                           |
| A cancelled border resize, area move, dock frame drag or pan kept its preview, and a dock title stayed armed after a cancelled press                                                                                                                                                                   | scripts/screen/FrameManager_ops.ts, dock_panels.ts, scripts/widgets/ui_panzoom.ts                                     | 1cf4a7f8                           |
| On a mobile user agent `_doMobileDefault` scaled a missing theme key's `undefined` by `mobileSizeMultiplier`, giving `NaN`, so a caller's fallback never applied: buttons lost their borders and icons their sizes                                                                                     | scripts/core/base/ui_base_theme_lookup.ts                                                                             | 33e82f0f                           |
| The dev server answered 404 for a page with a query string, such as /paint/index.html?mobile=1                                                                                                                                                                                                         | servers/serv.js                                                                                                       | 341e0fa3                           |
| `visualViewport` listeners threw under the path-controller polyfill, which has no events (found and fixed in 5.6)                                                                                                                                                                                      | scripts/screen/keyboard_viewport.ts                                                                                   | f2ffa13f                           |
| A tooltip drew a second box around its text: `PopupContainer.setCSS` put the theme's fill and shadow back over the transparent popup `ToolTip.show` asked for, and a touch tip's second `setCSS` read its own transparent override as its fill                                                         | scripts/screen/FrameManager_popup.ts, scripts/widgets/ui_widgets2.ts                                                  | 360712e9                           |
| A bare `numslider-simple-base-x` ignored a path that stopped resolving, so it stayed enabled over a value that was gone (found in the touch slider work)                                                                                                                                               | scripts/widgets/numslider/simple.ts                                                                                   | ef20bbc5                           |

### Library changes the owner asked for

| Change                                                                                                                                                                                                            | Where                                                                               | Commit                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------- |
| `HotKey.ignoreRefusal`: a key that logs its tool's refusal to the console instead of handing it to the reporter                                                                                                   | scripts/path-controller/util/simple_events.ts                                       | submodule 6b2c9f7, parent 62765e8f |
| C2: a file loads in either format whatever `saveFilesInJSON` says, the open op reads bytes, and `start()` warns when the start argument and the app state disagree                                                | scripts/simple/file.ts, app_ops.ts, app.ts                                          | 1548cae2                           |
| J23: the tool-activity readers are exported from the barrel as one namespace, `toolActivity`                                                                                                                      | scripts/core/tool_activity.ts, scripts/pathux.ts                                    | 228dbef4                           |
| The UX model's read recorder (`ReadRecorder`, `canRunReads`) is exported from `path.ux/uxadapter`, and the input tap from its own entry, `path.ux/uxadapter/input_tap`                                            | scripts/uxadapter/index.ts, package.json, package_dist.json                         | 8b565028                           |
| Read-only properties get their type's usual widget, disabled; a read-only curve refuses its tools and writes below it                                                                                             | scripts/core/utils/container_prop.ts, ui_base_datapath.ts, curve widgets            | submodule 5a6a1a8, parent 024165bc |
| J65: a primary press outside a focused bound text box ends its edit, committing as Enter does                                                                                                                     | scripts/widgets/ui_textbox.ts                                                       | 8da096db                           |
| D1 (stage 5.1): one mobile switch, `cconst.mobile` and `isMobileUI()`                                                                                                                                             | scripts/config/const.ts                                                             | dc922570                           |
| D5 (stage 5.2): `Screen.fixedLayout`; a desktop and a mobile layout slot per file                                                                                                                                 | scripts/screen/, scripts/simple/file.ts                                             | 60813bb7                           |
| D2 (stage 5.4): a pointer modal routes a second pointer by id; `ToolStack.handOver`; `PinchViewOp`                                                                                                                | util/extra_pointers.ts, toolsys/toolstack.ts, widgets/ui_pinch.ts                   | submodule 484b67e, parent ba03dc36 |
| Stage 5.5: the help picker reads meta tags and places a touch tip above the finger                                                                                                                                | scripts/screen/tooltip_viewer.ts, widgets/ui_widgets2.ts                            | b24d94b8                           |
| D4 (stage 5.6): the screen keeps its height while a keyboard is up; TextBox inputmode                                                                                                                             | scripts/screen/keyboard_viewport.ts, widgets/ui_textbox.ts                          | f2ffa13f                           |
| L7 (stage 6.1): a scroll that starts on a `Button` scrolls, and a tap on a `button-x` acts on a phone; a modal handler set may carry `letTouchScroll`                                                             | util/simple_events.ts, core/base/ui_base_modal.ts, widgets/ui_button.ts             | submodule 42b35fb, parent b871d0be |
| L7 follow-up: a finger's press on a `ButtonEventBase` only arms, and `_onpress` runs at its release, so a scroll that starts on a `DropBox` opens no menu                                                         | widgets/ui_button.ts, widgets/ui_widgets2.ts                                        | a1023480                           |
| L1 (stage 6.3): `AreaFlags.NO_HEADER` and `Area.setNoHeader`                                                                                                                                                      | scripts/screen/area_base.ts, ScreenArea.ts                                          | b1682418                           |
| L2 (stage 6.3): sheet areas through `popupArea({ sheet })`; `popupArea` takes `flag` and `configure`; `SwitchEditorOptions.configure`; `popupArea` takes any editor class, where `typeof Area` refused a subclass | scripts/screen/sheet_area.ts, widgets/ui_dialog.ts, FrameManager.ts                 | fa780b37                           |
| Tool button icon (stage 6.5, not one of the plan's L items): `tool()`'s object form takes `icon`, so a tool with no icon of its own can draw an icon button that follows `canRun`                                 | scripts/core/utils/container_menu.ts                                                | da70ed12                           |
| Menus on a phone (stage 6.5, a fault): a tap on a menu row closed the menu and ran nothing, since the wrangler ended the menus at any press whose `pickElement` found the screen under the popup                  | scripts/menu/wrangler.ts                                                            | 13686a88                           |
| L2 follow-up (stage 6.5): a hidden sheet keeps its scroll offsets, which `display: none` drops                                                                                                                    | scripts/screen/sheet_area.ts                                                        | 13686a88                           |
| Popup clamp (stage 6.5, a fault): `clampPopup` measured the popup container, which a menu inside does not size, so a menu opened at the right edge ran off the screen; it skips what an element clips             | scripts/screen/FrameManager_popup.ts                                                | 4fab1509, 5460c83b                 |
| Sheet borders (stage 6.5, a fault): a sheet's screen borders stayed drawn after it closed, a grey bar across the screen; an edge that only sheets own is now hidden                                               | scripts/screen/FrameManager_mesh.ts                                                 | ac0a532c                           |
| L8 (stage 6.6): a finger lifted from a disabled `Button` or `IconButton` shows its refusal and description above the finger                                                                                       | widgets/disabled_touch.ts, widgets/ui_button.ts, widgets/ui_widgets.ts              | c368a170                           |
| List row font (stage 6.6, not one of the plan's L items): `ListItemText` themes the rows other than the active one, as `ListActiveText` themes that one                                                           | widgets/ui_listbox.ts                                                               | 619d6723                           |
| Icon check keys (stage 6.6, a fault): `IconCheck.click()`, which Enter and Space reach, toggled the check's look and wrote nothing, so a bound icon check changed its value only under a pointer                  | widgets/ui_widgets.ts                                                               | b4afaa09                           |
| Enum selector write (stage 6.6, a fault): an undoable write to `path == value` resolved `path =` and failed to parse, since `DataPathSetOp.create` cut the selector at the second `=`                             | path-controller/controller/controller_ops.ts                                        | submodule ed2ec8c, parent 444eaeb4 |
| Compact slider trigger (before stage 7 of the touch shell, opt-in): `trigger-look="compact"` on a touch slider narrows its value box and drops the ruler mark, for a crowded row                                  | widgets/numslider/trigger.ts, touch_host.ts                                         | d248be40                           |
| `ListBox.decorateItems` (before stage 7, opt-in): an app adds to the rows of a data-bound list, and what it adds follows the row's element                                                                        | widgets/ui_listbox.ts                                                               | a9c6bb68                           |
| L3 (before stage 7 of the touch shell): `readTemplateRow`, one reader for a menu template's toolpath rows, which `createMenu` and the UX model's adapter now both use; no change of behaviour                     | scripts/menu/template_row.ts, menu_ops.ts, scripts/uxadapter/menus.ts               | d7f682fd                           |
| L3: `CommandSheet`, an app's commands as a list for a finger, with notes, refusals, search, group chips and pins                                                                                                  | scripts/menu/command_sheet.ts, command_row.ts                                       | c3c4727e, d42d6b7a                 |
| L4: the back stack. With `cconst.backCloses` on, Back closes the topmost popup, slider panel or sheet; `pushBackEntry` adds anything else. Off by default                                                         | scripts/screen/back_stack.ts, FrameManager_popup.ts, sheet_area.ts                  | c643ae34                           |
| L5: `MarkingMenu` and `MarkingMenuOp`, a fan of commands around a button for a hold or a drag; a tap still does what the button does                                                                              | scripts/menu/marking_menu.ts, core/theme.ts                                         | c1ec7ea1                           |
| L6: a save offers the remembered file's name: the download's name, the save picker's `suggestedName`, and the dialog's default under NW.js and Electron                                                           | scripts/simple/app_ops.ts, scripts/platforms/web/web_api.ts                         | 3904d996                           |
| `Screen.updateSize` fills the window: it no longer takes 4 px off its width and height                                                                                                                            | scripts/screen/FrameManager.ts                                                      | ad44a401                           |
| `IconButton` writes its theme's border width with a unit, so a theme's width draws a border; the default theme's hovered and pressed icon buttons now show one                                                    | scripts/widgets/ui_widgets.ts                                                       | 2914c60b                           |
| A scroll that starts on an `IconButton` scrolls: it presses on `pointerdown` with `letTouchScroll`, as `Button` does, and a finger acts at its `touchend`                                                         | scripts/widgets/ui_widgets.ts                                                       | b9f8d21d                           |
| The tab bar's `TabStrokeWidth` is in CSS pixels and scaled by the screen's density, as its text is                                                                                                                | scripts/widgets/tabs/bar_draw.ts                                                    | fd31f507                           |
| The help picker's lookup, `pickDescribed`, and the text it shows, `helpText`, are exported from the barrel (stage 7, O16)                                                                                         | scripts/pathux.ts                                                                   | 0d6121dd                           |
| `CommandInfo.description`: the help text a command sheet's row shows in place of its tool's own, for two rows that run one tool with different arguments (stage 7, log M44)                                       | scripts/menu/command_row.ts                                                         | 95b27f05                           |
| The checkbox theme record's `HitSize`: the least height and width of the part of a `check-x` that takes a press. 0, the default, leaves a check box as it was (stage 7, log M47)                                  | scripts/widgets/ui_widgets.ts, scripts/core/theme.ts                                | 90327fb1                           |
| The textbox theme record's `InputBorderWidth`: the width of the border round the input inside a `textbox-x`. Unset, the default, it is `border-width`, as before, so a box draws two borders. 0 leaves one        | scripts/widgets/ui_textbox.ts                                                       | `ae2cfe67`                         |
| `Screen.hintPickerTool`'s optional argument, a `HelpPickerWatcher`: it hears each help the picker shows and takes down, and the picker's end. Without one the picker does what it did                             | scripts/screen/tooltip_viewer.ts, scripts/screen/FrameManager.ts, scripts/pathux.ts | (this change)                      |

### Library faults seen and left

- A hotkey bound with `"meta"` never matches (scripts/path-controller/util/simple_events.ts:994). The app binds none.
- The library's undoable set op reports no memory to the undo stack.
- `AppState.saveFileSync` and `loadFileSync` ignore `saveFilesInJSON` unless the caller passes `useJSON`, because `_makeFileArgs` fills in `false`. Loading no longer depends on it. Saving through the file ops passes the flag, and a direct `saveFileSync` call still writes binary.
- Touch reaches a modal op as mouse events, and a system cancel of a touch arrives as a release. Touch is out of scope here.
- `setDefaultUndoHandlers` stores two handlers that nothing calls, and `ToolOp.undoPre` and `undo` throw. Task L12 corrected the documentation that said otherwise; the function is left in place.
- `HotKey.buildString` writes modifiers apart and the key joined ("Ctrl + Shift+S" beside "Ctrl+O"). Electron's menus pass the text on as an accelerator, and a node editor test pins the format, so changing it changes what every app shows. Left for the owner to decide.
- A notice appears in the header of every area, the menu bar included, and its centred text is cut by a few pixels at its left edge. `NoteFrame` also sets its width to `min-contents`, which is not a CSS value.
- The Electron platform's file dialogs log their filters with `console.log` (scripts/platforms/electron/electron_api.ts).
- `AppState.start` warns about `saveFile` and `loadFile` when an app overrides only `saveFileSync` and `loadFileSync`, which those call. The paint app sees both warnings at start.
- A modal op cancelled when another op is at the head of the stack only logs a warning, and its preview stays applied (review item B10). Undoing it out of order could undo it under ops that depend on it, so there is no safe general fix. documentation/toolsystem.md, "Modal tools", records the limit and the way round it. The app's gestures push nothing until they end.
- scripts/screen/FrameManager.ts is 73 KB, past the 35 KB limit, from before this work. The key-up fix (5d7e32fb) added to it without splitting it.
- A `Container<CTX>` built by a generic editor cannot be passed where a `Container<ContextLike>` is wanted, so the canvas and properties editors cast it to hand it to the tool mode (review item A9). `Container`, `UIBase` and `Screen` are invariant in their context type through fields such as `childWidgets` and `_pathInteractive`. `paint.export_png` casts `ctx.screen` for `message` for the same reason. Making those types covariant touches every widget, so it is left for the owner. The KeyMap casts the review named were not needed and are gone.
- A header rebuilt with `Area.makeHeader` after the area's first `setCSS` has no `AreaHeaderBG` fill until the next theme change, because the row sets its fill in a `setCSSAfter` callback. The app no longer rebuilds a header (see the choices below), so the fault is not reached.

### Choices recorded

- **Icons (4.13).** The app composes one sheet at start-up: the library's SVG sheet with the app's tiles drawn into it from tile 32 (paint/core/icons.ts). `IconManager.addCustomIcon` was not used, for three reasons read in scripts/core/base/ui_icons.ts.
  - It draws the icon once per sheet, at the sheet's size and without the pixel ratio, so it blurs at a ratio of 1.25.
  - It fills the sheet's slot from a `toBlob` callback, so a widget built before the callback shows nothing, and nothing redraws it.
  - It draws the image at once, so an SVG image that has not loaded yet draws blank.
- **Layer caches are keyed by the layer object, not its id (4.11).** A new document starts its ids again from the same number, so an id would find the old document's cache.
- **The canvas editor keeps `panX`, `panY` and `zoom` as its own fields (4.11).** Its `STRUCT` saves them with the screen as plain doubles, and the zoom-about-a-point arithmetic is three lines. `PanZoomTransform` would need converting on save and load, for no gain.
- **A refusal reaches the status line through the library's reporter (L6).** The app's reporter stores the reason on the app state, and every canvas shows it. A press on the canvas passes its rejection to `reportIfRefused` like any other.
- **The layer list is the app's own widget, not a `ListBox`.** A row holds two toggles, an icon and a name that renames in place, and a `ListBox` row holds a label.
- **The opacity slider binds to `doc.layers[<id>].opacity` and is rebuilt when the active layer changes,** so an undo of an opacity change lands on the layer it changed (the undo rule in paint/CLAUDE.md).
- **The Tool tab is built by the active mode's `buildProperties`,** and rebuilt when the mode changes.
- **The tool mode enum stays the fixed `ToolModes` table,** and the registry maps each value to its mode's one instance. Building the enum from the registry would gain nothing with two modes.
- **The editors' `copy()` builds the new editor with `createElement`, not `constructElement`.** The library's `Area.copy` protocol returns an element that is not initialised yet, and the caller sets its `ctx` and `parentWidget` before its first update.
- **Wheel zoom runs `view.zoom`** (review item A6). The op takes the step's direction and an optional point to zoom about. The wheel also hands it the canvas it turned over, which the op holds only until it runs, so a split view zooms the canvas under the pointer.
- **Two tests import from `scripts/` directly** (review item A11). `tests/paint/layers.test.ts` imports `getDataPathToolOp` to find the op an opacity set pushed. An app sets values through the exported `setPathValue` and never needs the op, so the entry point stays as it is. `tests/paint/stroke.test.ts` imports `_setModalAreaClass`, a test hook that the screen module normally calls.
- **The canvas header keeps its row and rebuilds only a sub-row of mode controls** when the mode changes. Rebuilding the whole header with `makeHeader` left it without height for a frame or more, and the view jumped 8 px on every mode switch.
- **The shape panel of the Tool tab is built once** and pointed at each new active shape by setting its widgets' `datapath` attributes, through a `ToolMode.updateProperties` hook. Rebuilding the tab on every selection change flashed unstyled widgets. Each path still holds the shape's id, so an undo lands on the shape it changed.
- **`pick` finds a shape on the top visible, unlocked vector layer** that has one under the point, active or not. `shape.select` and `shape.translate` then make that layer active.
- **A box selects the shapes of the active layer whose bounds it touches.** A click on empty canvas selects nothing, and runs no command when nothing was selected, so it leaves no undo entry.
- **A gesture's preview lives on the canvas editor** (`shapePreview`), typed in paint/render/shape_render.ts. The renderer draws a moved shape at its preview place, so the model changes only when the gesture commits.
- **A vector layer below full opacity is drawn on a scratch canvas first,** so its overlapping shapes do not show through each other.
- **The clipboard holds a marker line and the shapes as JSON** (paint/core/clipboard.ts). The marker tells a paste the text is shapes. A failed system write still keeps the copy in the app.
- **`shape.order` has no menu row or hotkey.** The design lists none; the Tool tab's shape panel has Raise and Lower buttons.
- **`toolmode.set` is never refused,** so B in paint mode does nothing rather than reporting a refusal.
- **`layer.add`, `brush.add` and `paint.export_png` have no `canRun`** (rule 4). A document always has room for a new layer and a brush list for a new brush, and always has something to export, so nothing can refuse them.
- **A file is checked as it loads.** One saved by a later major version (`FILE_VERSION` in paint/core/appstate.ts) is refused, and so is one whose ids repeat. What can be put right without guessing is repaired: an id counter below an id in use, an active layer that is not there, and a selection holding shapes that are not on the active vector layer.
- **`undo_all` takes several cases for one op** where a single fixture would miss a path through it: a translate of the selection, a fractional move, a select or translate on a layer that is not active, and deleting a vector layer that holds a selection. Each run also checks that the op holds no layer or shape still in the document.
- **Export PNG** is not on the undo stack, leaves the remembered file alone, and reports the file it wrote in a notice. Its encoder and save are one backend in paint/render/export.ts, so the op reaches the DOM only through that module.
- **The full round trip is a Playwright spec, not a unit test,** because both canvases' views need a running screen. The unit test covers the document and the tool settings without one.
- **The desktop file check stands in for the native dialog alone.** Under Electron it answers the dialog's IPC call in the page; under NW.js it answers the file input's click with a file that carries a path. A file set through CDP's file chooser under NW.js has an empty `path`, since NW fills it in only from its own dialog.
- **Notices are neutral** (`notification.MessageColor`, `WarningColor` and `ErrorColor` are the ink colour), and the check box's tick is the app's own tile, which the icon name `LARGE_CHECK` points at as `UNDO` and `REDO` do.
- **The library's undo and redo tiles are coloured.** The app draws neutral ones and points the names `UNDO` and `REDO` at them through the `icons` start argument. The library's tiles are unchanged.

### Limits accepted

- A view command from the main menu reaches the canvas the pointer was over last, and `canvas.*` datapaths reach that canvas only.
- A paste followed at once by an undo may run in the other order.
- In a browser, reading the system clipboard may ask the person for permission, and opening the Edit menu asks the clipboard whether Paste can run. Where the read is refused, the copy kept in the app is used.

### Measurements

- Blur speed (design 4.4), measured 2026-12-04 in headless Chromium through Playwright on the development machine, with `MEASURE_BLUR=1 pnpm exec playwright test playwright/paint/blur_speed.spec.ts`:
  - Radius 100, spacing 0.15, so one dab every 30 px, on the default 1024 × 768 document, dragged 824 px across it.
  - A blur dab takes 2.0 to 2.6 ms (median of the stroke's `on_pointermove` over two runs), and 4.8 ms at worst. A draw dab of the same radius takes about 1 ms.
  - The drag held 60 frames a second, and no frame took longer than 16.8 ms. The target of 30 frames a second is met with room for about seven dabs a frame.
  - Each drag's figures are a `measurement` annotation on the test, which the JSON and HTML reporters show.
- A `Curve1D` snapshot (review item B9) costs 2.8 µs for the default curve, which holds seven generators and serializes to 757 characters. That is cheap enough per poll, so the snapshot is left as `JSON.stringify(toJSON())`.

### Notes corrected

- Section 9 of the notes: six richtext specs wrote the host out in full, not seven.

## 10. Pressure test (2026-12-04)

Two agents with fresh context tested this plan, the design and the notes before any work started. One checked the designs against the library's source, and the other checked whether the plan could be carried out as written. Neither opened `example/`. What changed:

- **The stroke op.** The first dab moved into `modalStart`, the second tile copies into `modalEnd`, and the op got its own `on_keydown`. Inputs ignore saved defaults. Three library faults became tasks L8 and L9.
- **Redo and ids.** The library's redo runs `exec` again, so an op that makes objects now keeps their ids. Widgets that edit a layer or a shape bind by id, because the library's set op resolves its path again when it undoes.
- **Select and drag** became one modal op that decides between a click and a drag.
- **Keys.** Key-up never reaches an area (L7), several key names were wrong, Ctrl+N cannot be bound on the web, and the Layers editor needed the mode's keymap.
- **Refusals** had no route to the user from a hotkey or a button (L6).
- **Files.** `app.save_as` does not exist, the binary writer returns a view over a larger buffer, and the web dialogs have a fourth fault.
- **The order of stage 2** was changed so that every commit builds, and the lint condition was restated, since the prose linter already reports findings.
- **Scope.** Resizing a document was removed. The `"meta"` hotkey fault was left unfixed.
