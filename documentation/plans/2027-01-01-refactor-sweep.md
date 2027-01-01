# Refactor sweep

An analysis of path.ux and path-controller on 2027-01-01 found four bugs, eight places worth
refactoring and a set of files nothing imports. The owner approved all of it. This plan puts the work
in order. `pc/` stands for `scripts/path-controller/`.

Work is on `claude/adoring-shannon-z6ljee` in both repos. Every stage ends with a commit in each repo it
touched, the submodule's first.

## Rules for every stage

- No new name on the `pathux` barrel. `Object.keys()` of the built `dist/pathux.js` is compared with the
  list from `b22a47be` after every split.
- A split moves code. A commit that moves code changes no behaviour, and the other way round.
- `pnpm run typecheck`, `pnpm run test` and `pnpm run lint:check` pass at each commit. A stage that
  touches `pc/toolsys/` or widget code that runs tools also passes `pnpm run test:tracked`.
- A change to input handling also passes the browser specs under playwright/, compared with a run on
  `b22a47be`, since some may fail here for reasons of their own.

## Stage 1: bugs

Status: not started

1. **The generator of `vectormath.ts` is stale.** `pc/util/genVectormath.ts` writes over
   `pc/util/vectormath.ts`, drops the fixes made there by hand (the `Matrix4.rotate` overloads among
   them) and brings back a bug in `normalizedDot3`. Delete the generator and its shell script, and
   make `vectormath.ts` the source. A test pins `Vector2.normalizedDot3([3,0],[0,0],[5,0]) === 1`.
   The file is 87 KB, and was exempt from the 35 KB rule as generated code, so its split goes into
   `todos.md`.
2. **`closeOnMouseUp = false` has no effect on a menu.** `MenuWrangler.on_pointerup` passes `DropBox` and
   `Menu` as positional arguments that `Screen.pickElement` ignores, so its first branch always runs and
   its second never does. Passing them by name is not the fix. Each row has listened for `pointerup`
   itself since then, and a press on a row selects it at once, so the wrangler's pick would select the
   last active row from a release in the menu's padding. What is missing is the other half: letting go of
   the button that opened a right-click menu selects the row under it, though documentation/menus.md says
   it does not. A row now ignores a `pointerup` when the root menu has `closeOnMouseUp` off, and the
   wrangler's handler goes.
3. **The ignored arguments of `pickElement` and `pickElements` go** (`marginy`, `nodeclass`,
   `excluded_classes`), on `UIBase` and `Screen`. `PickArgs` has carried the last two since it was added.
4. **`UIBase.pushModal` takes a `pointerId` and `pointerElem` that do nothing.** The analysis proposed
   to pass them on. 2026-12-17-touch-cancel.md stage 2 decided against that: a captured pointer's
   `click` fires on the capturing element, so a mouse released off a button would click it.
   `IconButton` also acts for a finger in `on_mouseup`, which a captured modal never calls. The
   parameters go instead, with the branch that reads them.

## Stage 2: path-controller stands alone

Status: not started

- `pc/toolsys/toolprop.ts` imports `pc/units/units` in place of `scripts/core/units.ts`.
- `pc/controller/controller_abstract.ts` types `ContextLike.screen` by an interface of its own, with an
  open registry that path.ux fills in with `Screen`, as `StructCatalog` is filled. Every `ctx.screen` in
  path.ux and its apps has to keep the type it has today.
- The global declarations for what path-controller defines (the polyfill's `Array`, `Math`, `String`
  members, `Symbol.keystr`, its `window` debug names) move from scripts/global.d.ts to
  `pc/global.d.ts`, which scripts/global.d.ts references, so an app that includes only the latter
  still sees them.
- `pnpm run typecheck` gains a pass over `pc/tsconfig.json`, which fails on an import that leaves the
  submodule. A test scans `pc/` for such an import as well, since a type-only import of a file that
  happens to typecheck would pass.

## Stage 3: the path resolver

Status: not started

1. Tests first, in tests/resolvePath.test.ts, against today's resolver: a plain path, a nested path, a
   dotted `dpath.path`, list items by number and by string, `.length`, `.active` with and without an
   active item, enum `=`, flag `&`, `[item]` on an enum and on a flag, a vector component, custom
   getters, dynamic structs, a property struct, `ignoreExistence`, and each error's message.
2. `resolvePath_intern` (406 lines) becomes a small resolver state and one function for each step: the
   key lookup, the list keys `length` and `active`, the struct step, the value read, and one for each
   token that can follow. The three copies of the enum item parse become one.
3. `.length` and `.active` return a `dpath` of their own, built for the call. The shared `_dummypath` and
   the writes to `DummyIntProperty` go.
4. `controller.ts` (57 KB) splits under 35 KB: the path lexer, `DataStruct`, the resolver, and the tool
   path functions each get a module. `controller.ts` re-exports what it exports today.

## Stage 4: drags through ToolHandler

Status: not started

- `PanelManager`'s panel drag, frame drag and grip drag (scripts/screen/dock_panels.ts) become
  three `ToolHandler` classes started with `start(ctx, { event })`. They have no op, since a panel
  layout is view state that no undo step holds.
- The panel drag and the frame drag share the zone hit test and highlight.
- `DragBox` (scripts/widgets/dragbox.ts) does the same, starting on `pointerdown`. It skips a press
  a child has handled (`defaultPrevented`), since `preventDefault` on a `pointerdown` is what keeps a
  child's press from reaching today's `mousedown` listener. Its `console.log` per move goes.
- Escape and a cancelled pointer put back what they do today (tests/touchCancel).
- No handler class reaches the barrel, which re-exports both files with `export *`.

## Stage 5: split the two largest screen files

Status: not started

- scripts/screen/dock_panels.ts (63 KB) → scripts/screen/dock/: layout state (the STRUCT classes and the
  flag enums), `DockPanel`, drop zones, the drag handlers, the rail and tab building, and the manager.
  nstructjs registers by class name, so a saved layout still loads; a test loads one.
- scripts/editors/nodeeditor/nodegraphview.ts (59 KB) → modules beside it, along its own sections.
- Both files stay as the public face.

## Stage 6: `pushModalLight`

Status: not started

- A `ModalHandlers` interface types the handler set. Each event may be spelled `k`, `onk` or `on_k`, and the
  set may hold other methods of its own, so the parameter accepts an object type with no index
  signature. The casts at the callers in path.ux go.
- The 408 lines split into the window listeners, the touch fallback, the cancel state, the pointer
  listeners, and the fallback for a capture that fails. They move to `pc/util/modal_events.ts` if that
  makes no import cycle, and simple_events.ts re-exports them.
- tests/touchCancel/modal.test.ts and tests/secondPointer.test.ts pass unchanged.

## Stage 7: the sliders

Status: not started

`NumSlider` extends `ValueButtonBase` and `NumSliderSimpleBase` extends `UIBase`, so a common base class
would change the class chain. They share by composition instead, in scripts/widgets/numslider/shared.ts
or a module beside it: the clamp and floor and round of a value, and the life of a drag (the undo step,
`beginPathInteractive`, the modal, the failed start, and the end with or without a restore).

Each keeps what differs on purpose: when `on_change` fires, and a second press ending a roller's drag.

## Stage 8: the last import cycles

Status: not started

esbuild's metafile for `scripts/pathux.ts` shows two cycles that stay after type-only imports are dropped:
`core/ui_base.ts` with five modules of `core/base/`, and `menu/{menu,dropbox,wrangler,menu_ops}.ts`.
uxadapter has two more (`build_keys` with `build_screen_keys`, `read_app` with `parts`). Remove all four, and
add a test that finds cycles in the metafile, so a new one fails.

## Stage 9: `traceFindings`

Status: not started

`traceFindings` (scripts/uxmodel/trace.ts, 510 lines) becomes one function for each check, over a shared
state for the run. The findings, their order and their wording stay the same. The unit tests under
tests/uxmodel compare them, and `pnpm run uxmodel` runs the specs.

## Stage 10: dead code, and the record

Status: not started

- Delete the files nothing imports. In `pc/`: `util/{vectormath.js_old_,matrix4.js,jobs.js,expr.ts,
kdtree.ts,image.ts,cssutils.ts,matrix.js,matrix4.ts}` and `controller/contextProxy.ts`. In `scripts/`:
  `core/{ui_save,safeobservable}.ts`, `platforms/electron/icogen.ts`, `util/graphpack.ts`,
  `simple/setup.ts` and `widgets/ui_colorpicker.ts`.
- Mark the exports of `pc/util/util.ts` that nothing here uses `@deprecated`. They reach apps through
  the `util` namespace, so they stay until a later record removes them.
- Close the migration record, tick `todos.md`, and run everything: unit tests, tracked tests, the
  browser specs, `pnpm run uxmodel` and `pnpm run uxmodel:fixture`.

## Pressure test

Status: not started
