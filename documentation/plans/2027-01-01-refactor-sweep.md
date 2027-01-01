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

Status: done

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
   it does not. With `closeOnMouseUp` off on the root menu, a row now ignores a `pointerup` whose press
   began outside the menus. A press on a submenu's row selects nothing, so its slide to a child row
   and release still does. The wrangler's handler goes.
3. **The ignored arguments of `pickElement` and `pickElements` go** (`marginy`, `nodeclass`,
   `excluded_classes`), on `UIBase` and `Screen`. `PickArgs` has carried the last two since it was added.
4. **`UIBase.pushModal` takes a `pointerId` and `pointerElem` that do nothing.** The analysis proposed
   to pass them on. 2026-12-17-touch-cancel.md stage 2 decided against that: a captured pointer's
   `click` fires on the capturing element, so a mouse released off a button would click it.
   `IconButton` also acts for a finger in `on_mouseup`, which a captured modal never calls. The
   parameters go instead, with the branch that reads them.

## Stage 2: path-controller stands alone

Status: done

- `pc/toolsys/toolprop.ts` imports `pc/units/units` in place of `scripts/core/units.ts`.
- `ContextLike` loses `screen` in the submodule, and scripts/core/context_base.ts merges it back in, typed
  as path.ux's `Screen`. Every program that loads path.ux sees the type it saw before.
- The global declarations for what path-controller defines (the polyfill's `Array`, `Math`, `String`
  members, `Symbol.keystr`, its `window` debug names) move from scripts/global.d.ts to
  `pc/global.d.ts`, which scripts/global.d.ts references, so an app that includes only the latter
  still sees them.
- `pnpm run typecheck` gains a pass over `pc/tsconfig.json`. It follows an import that leaves the
  submodule, so a test scans `pc/` for one.
- The files in `pc/` that nothing imports go here, since one of them needed a path.ux global:
  `util/{vectormath.js_old_,matrix4.js,jobs.js,expr.ts,kdtree.ts,image.ts,cssutils.ts,matrix.js,matrix4.ts,matrix4Code.ts}`
  and `controller/contextProxy.ts`. Only the deleted generator read `matrix4Code.ts`.

## Stage 3: the path resolver

Status: done. The modules are `path_lexer.ts`, `path_resolver.ts`, `data_struct.ts` and
`tool_from_path.ts`, beside `controller.ts`. An unknown `[item]` no longer prints a warning, as an unknown
`=item` never did; both leave the message in `lastResolveError`.

1. Tests first, in tests/resolvePath.test.ts, against today's resolver: a plain path, a nested path, a
   dotted `dpath.path`, list items by number and by string, `.length`, `.active` with and without an
   active item, enum `=`, flag `&`, `[item]` on an enum and on a flag, a vector component, custom
   getters, dynamic structs, a property struct, `ignoreExistence`, and each error's message.
2. `resolvePath_intern` (406 lines) becomes a small resolver state and one function for each step: the
   key lookup, the list keys `length` and `active`, the struct step, the value read, and one for each
   token that can follow. The three copies of the enum item parse become one.
3. `.length` and `.active` go on returning no `dpath`, which pathwatch.ts, controller_ops.ts, the UX adapter
   and `hasCustomGetSet` all branch on. They do return the module's one shared `DummyIntProperty` as
   `prop`, with the last caller's name and range on it. Each call gets a property of its own, and the
   private `_dummypath` goes.
4. `controller.ts` (57 KB) splits under 35 KB: the path lexer, `DataStruct`, the resolver, and the tool
   path functions each get a module. `controller.ts` re-exports what it exports today.

## Stage 4: drags through ToolHandler

Status: done. The shared base is `ScreenDrag` (scripts/screen/screen_drag.ts). The dock's three drags are in
scripts/screen/dock/drags.ts and the zones in drop_zones.ts beside it. `DragBox._modal` keeps its name, so
the test that reads it did not change.

- `PanelManager`'s panel drag, frame drag and grip drag (scripts/screen/dock_panels.ts), `DragBox`'s drag
  (scripts/widgets/dragbox.ts) and a dialog's title drag (scripts/widgets/ui_dialog.ts) become
  `ToolHandler` classes. They have no op, since where a panel or a popup sits is view state that no
  undo step holds.
- They start as they do today and capture no pointer: `start(ctx, { elem })` with no event. `DragBox`
  stays on `mousedown`. A captured start on `pointerdown` was tried in Chromium, and the color
  picker button, hue field, check box, list box and panel label inside a `DragBox` all stopped answering,
  since none of them prevents its `pointerdown`. Capture would also send the header of a floating
  frame a `pointerleave` at the press and a `pointerenter` after it.
- `elem` is always passed, since a dock host may have no `ctx` and `start` otherwise reads `ctx.screen`.
- Keys stay as they are. `ToolHandler.on_keydown` ends on Enter and Space and reads `e.key`. The dock
  drags end on Escape alone, and `DragBox` on Escape and Enter, by `keyCode` in both. Each overrides it.
- The panel drag and the frame drag share the zone hit test and highlight.
- `DragBox`'s `console.log` per move goes.
- The existing drag tests pass unchanged, apart from one that reads a private field.
- No handler class reaches the barrel, which re-exports these files with `export *`.

## Stage 5: split the two largest screen files

Status: done. Tests spy on `_startMenu`, `_openNodeMenu`, `_redrawLinks` and `_linkRefs`, so the view keeps
those, and the new modules do the work behind them. tests/fixtures/saved-dock-layout.json is a layout
written by the code from before the split.

- scripts/screen/dock_panels.ts (63 KB) → scripts/screen/dock/: layout state (the STRUCT classes and the
  flag enums), `DockPanel`, drop zones, the drag handlers, the rail and tab building, and the manager.
  nstructjs registers by class name, so a saved layout still loads; a test loads one.
- scripts/editors/nodeeditor/nodegraphview.ts (59 KB) → modules beside it, along its own sections.
- Both files stay as the public face.

## Stage 6: `pushModalLight`

Status: done. The fallback for a pointer that cannot be captured used to release the area lock of the
modal under it, which tests/touchCancel/captureFallback.test.ts now covers. Two casts stay in
`pc/util/events.ts`, whose base class declares no handlers of its own.

- A `ModalHandlers` interface types the handler set. Each event may be spelled `k`, `onk` or `on_k`, and the
  set may hold other methods of its own, so the parameter accepts an object type with no index
  signature and gives their methods the set as `this`
  (`<T extends ModalHandlers>(obj: T & ThisType<T>)`). The casts at the callers in path.ux go.
- The 408 lines split into the window listeners, the touch fallback, the cancel state, the pointer
  listeners, and the fallback for a capture that fails. They move to `pc/util/modal_events.ts` if that
  makes no import cycle, and simple_events.ts re-exports them.
- tests/touchCancel/modal.test.ts and tests/secondPointer.test.ts pass unchanged.

## Stage 7: the sliders

Status: done. `shared.ts` holds the clamp and floor, the rounding, the modal that fails to start and the
last write. Two differences stay as they were: a roller pops its modal after the last write and the
simple slider before it, and only the simple slider's last write fires `on_change` itself.

`NumSlider` extends `ValueButtonBase` and `NumSliderSimpleBase` extends `UIBase`, so a common base class
would change the class chain. They share by composition instead, in scripts/widgets/numslider/shared.ts
or a module beside it: the clamp and floor and round of a value, and the life of a drag (the undo step,
`beginPathInteractive`, the modal, the failed start, and the end with or without a restore).

Each keeps what differs on purpose: when `on_change` fires, and a second press ending a roller's drag.

## Stage 8: the last import cycles

Status: done

esbuild's metafile for `scripts/pathux.ts` shows two cycles that stay after type-only imports are dropped:
`core/ui_base.ts` with five modules of `core/base/`, and `menu/{menu,dropbox,wrangler,menu_ops}.ts`.
uxadapter has two more (`build_keys` with `build_screen_keys`, `read_app` with `parts`). Remove all four, and
add a test that finds cycles in the metafile, so a new one fails.

What landed: a module that only tests for a class asks a `LateClass` (`core/base/late_class.ts`), which the
class's own module fills in. `internalSetTimeout` moved to `core/base/ui_timeout.ts`, and uxadapter's shared
functions moved to `state_env.ts` and `editors.ts`. `tests/buildtools/importCycles.test.ts` bundles the
barrel, both ux entries and paint, and lists any cycle it finds.

## Stage 9: `traceFindings`

Status: done

`traceFindings` (scripts/uxmodel/trace.ts, 510 lines) becomes one function for each check, over a shared
state for the run. The findings, their order and their wording stay the same. The unit tests under
tests/uxmodel compare them, and `pnpm run uxmodel` runs the specs.

What landed: `trace.ts` keeps the types and a 50-line `traceFindings`. The checks are in
`trace_{commands,declared,handlers,invariants,machines}.ts`, and what they share is in `trace_run.ts`. The
old and new functions were run side by side on the 888 traces the unit tests check, and gave the same
findings in the same order each time.

## Stage 10: dead code, and the record

Status: done. An export counts as unused when TypeScript finds no reference to it outside the unused ones.
`seed` is unused too, and keeps no mark because `random`, which it seeds, is in use.

- Delete the files in `scripts/` that nothing imports: `core/{ui_save,safeobservable}.ts`, `platforms/electron/icogen.ts`, `util/graphpack.ts`,
  `simple/setup.ts` and `widgets/ui_colorpicker.ts`.
- Mark the exports of `pc/util/util.ts` that nothing here uses `@deprecated`. They reach apps through
  the `util` namespace, so they stay until a later record removes them.
- Close the migration record, tick `todos.md`, and run everything: unit tests, tracked tests, the
  browser specs, `pnpm run uxmodel` and `pnpm run uxmodel:fixture`.

## Pressure test

Status: done on 2027-01-01, by an agent with fresh context that read the code and ran prototypes in
Chromium. What it changed here:

- Stage 1: a row's guard against a foreign release also swallowed one that began on a submenu row.
- Stage 2: `screen` is merged in and no registry is needed. The typecheck pass does not catch an
  outward import, so the scan does.
- Stage 3: `.length` and `.active` keep having no `dpath`.
- Stage 4: no pointer capture, an explicit `elem`, the keys as they were, and the dialog's title drag added.
- Stage 6: the handler set's type is generic.
- The migration record searches for the deleted modules, `closeOnMouseUp` and `ContextLike`.
