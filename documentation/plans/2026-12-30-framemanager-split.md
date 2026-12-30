# FrameManager: bug fixes, split and cleanup

## Goal

- `scripts/screen/FrameManager.ts` is about 72 KB, twice the 35 KB limit. Split it, and leave the public
  API as it is.
- Fix the bugs a review found first, so that the split moves correct code and changes no behaviour.
- Then remove the causes of those bugs: a global update stack, repeated layout sequences, and an active
  area that is assigned from many places.

## Status

| Stage | What                                       | Status |
| ----- | ------------------------------------------ | ------ |
| 0     | Pressure test of this plan                 | done   |
| 1     | Tests of what the mesh, solver and drop do | done   |
| 2     | Bug fixes, each with a test                | done   |
| 3     | The split                                  | done   |
| 4     | Update pass, layout commit, drop planner   | done   |
| 5     | Docs, and close the migration record       | done   |

## Constraints

- Every commit passes `pnpm run typecheck`, `pnpm run test` and `pnpm run lint:check`.
- No name is added to or removed from the `pathux` barrel.
- `FrameManager.ts`, `FrameManager_mesh.ts`, `FrameManager_ops.ts` and `FrameManager_popup.ts` keep their
  names and exports. Apps import from them by path; fairmotion takes `registerToolStackGetter` from
  `FrameManager_ops`.
- Apps assign `screen.sareas.active` directly (visualnovel does), so it stays an assignable property.
- `scripts/path-controller` is not changed.
- The migration record is `documentation/migrations/2026-12-30-framemanager-split.md`. It opens in the
  first commit of stage 2 and closes in stage 5. This plan has to be in git by then, because the check
  rejects a record that names a missing plan.
- Each stage ends with `pnpm run uxmodel`, the Playwright specs and `pnpm run test:tracked` as well.
- Apps override `regenBorders` (visualnovel), and `on_resize`, `setCSS` and `update` (webgl-app-framework).
  Library code calls these through the screen, so that an override still runs.

## Stage 1: tests of current behaviour

Three unit-test files name any of the mesh, solver or drop methods, and the border-drag test uses a stand-in
screen. The bug fixes change the solver and the drop, so pin these on a real screen in happy-dom:

- `moveBorder` along a line of collinear borders, and at a T-junction.
- `solveAreaConstraints` for minimum and maximum sizes, locked borders and several violations at once.
- `on_resize` scaling, including an old size with a zero axis.
- Each drop of `AreaDragTool`: split left, right, top and bottom, replace, and expand into a neighbour.
- `floatArea` and `replaceArea`.
- `copy`. `tests/fixedLayout/screenSlots.test.ts` already covers a save and load through nstructjs.
- A subclass that overrides `regenBorders`, `on_resize` and `setCSS` hears each of them.

## Stage 2: bug fixes

Line numbers are those of commit `0831f7af`. "Reproduced" means a temporary test showed the fault.

### 2a. Update pass

- **One throwing widget stops the updates of others.** Reproduced: `update()` catches the error outside the
  pass, so the pass is over (`FrameManager.ts:1212`).
  - Catch around each widget's `update()`, report the error, and go on with the walk, the widget's children
    included. Then test whether another pass has begun, as after an update that did not throw.
  - `completeUpdate()` finishes its pass and then throws the first error, so a caller still hears of it.
  - A `DataPathError` stays silent in the timed pass, as now.
  - `ScreenArea.update` updates its children and the pass visits them again, so an error comes twice. Report
    the same message once per pass.

### 2b. Popups

- **Every popup leaves a `pointermove` listener on the screen.** Reproduced: `mousepickWithTimout` is a local
  that is never stored on the popup (`FrameManager_popup.ts:301`), so `stopEvents` skips it. Store it.

### 2c. Active area

- **`sareas.active` still names a tile that was removed.** Reproduced for `removeArea` and `collapseArea`.
  - Add `Screen.setActiveArea(sarea | undefined)`. It blurs the old area, focuses the new one and assigns
    `sareas.active`. A destroyed tile gets no blur call.
  - When the removed tile was the active one, `collapseArea` makes the tile that grew active, and
    `removeArea` leaves none active. Otherwise the active tile stays.
  - `splitArea`, `replaceArea`, `floatArea`, the `mouseover` listener of `ScreenArea` and the `mouseenter` and
    `focus` listeners of `Screen.appendChild` use it. The last two send no focus or blur today, and act during
    a modal, so a later `mouseover` sees no change and the calls are lost.
  - A drop removes the tile and puts it back, so it makes the tile active where it lands.
- **A drop destroys the background tabs of the tile it moves.** `doSplitDrop` calls `removeArea`, which destroys
  the tile, and then `replaceArea` with the same tile (`FrameManager_ops.ts:494`). Remove it without destroying it.
- **The active area follows a plain mouse move one time in ten, at random** (`:239`).
  - Read the tile from the event's `composedPath()`, which is cheap enough for every move.
  - Do nothing while a modal runs, as the `mouseover` listener does.
- **`areaDragTool(sarea)` drags the active area whatever it is given.** Reproduced (`:2693`). Pass `sarea`.

### 2d. Keys

- **A keymap that throws leaves its area on the context stack.** Reproduced (`:1065`). `KeyMap.handle` catches the
  errors of a hotkey's own action, so this takes a throwing `handle` or `getKeyMaps`. Pop in a `finally`, here
  and in `ScreenArea.on_keydown` and `on_keyup`, whose editor handlers nothing catches.
- **A tile with no editor blocks the screen's own keymap.** Reproduced (`:1061`). Skip only the area's keymaps.
- **`getHotKey` matches by prefix** (`:994`), so `app.undo` finds `app.undo_all`.
  - Match when the action is the path, or goes on with a character that cannot be part of a path. A binding
    with arguments, `mesh.extrude(x=1)`, still matches `mesh.extrude`.
  - After the screen's own keymap it asks `sareas.active.keymap`, which nothing assigns. Use the active
    editor's `getKeyMaps()`.
- **`setKeyboardDom(dom)` ignores `dom`** (`:2998`). Listen on it. `stopEvents` removes the listeners from the
  target, and with the options, they were added with.

### 2e. Layout

- **The solver can spend all ten iterations on one tile.** Reproduced (`:2215`): `repeat || check()` skips
  every tile after the first violation. Check them all in each iteration.
- **`checkAreaConstraint` reads the lock of `sidea` for both borders** (`:1889`). Read each side's own.
- **`collapseArea` warns about a locked border and removes the tile anyway.** Reproduced (`:1468`).
  - The tiles along one side can grow into the space when together they cover that side exactly. One tile
    that does so is preferred, in the order of the sides, as now. Several are the fallback; today that case
    leaves a hole.
  - A side is out if the tile or a neighbour locks it, or either has `NO_COLLAPSE`.
  - With a border given: refuse if it is locked. Ignore a border that is not one of the tile's own, which
    `RemoveAreaTool` can pass, since the user picks the tile after the border.
  - With no side to use: remove the tile if it floats, or if nothing borders it on a side that is out and it
    spans the screen in one axis (within a pixel). Otherwise refuse.
  - A refusal goes through `reportRefusal`, as a fixed layout's does, and returns `undefined`.
- **`freeBorder(b)` is called without its tile and frees nothing.** Reproduced (`ScreenArea.ts:1351`): moving a
  docked tile left three stale borders. Pass the tile, and take the tile off the verts it no longer uses.
- **`killScreenVertex` deletes from `_edgemap` in place of `_vertmap`** (`:1648`). Fix it in the same commit as
  `freeBorder`, which makes it reachable.
  - `_vertmap` is keyed by where a vert was made, and verts move. Keep the key on the vert, and delete the
    entry only if it still holds that vert.
  - A floating tile's vert overwrites a docked one's entry at the same place. Leave floating verts out.
- **Escape does not restore a border drag if the mesh was rebuilt during it.** Reproduced: `startVerts` holds
  verts that are gone. Keep each tile's position and size too. If a vert is gone, restore the tiles still on
  the screen from those and rebuild the mesh.
- **`ScreenVert.hash` holds the literal text `": + added_id"`.** Do not make it use the ID. Callers pass the
  corner index, so neighbouring tiles would stop sharing verts. Leave the ID out of the hash, keep the
  signature, and say so in the doc comment.

### 2f. API

- **The promise of `mergeGlobalCSS` never resolves.** Reproduced (`:381`). Resolve it when the rules are merged
  and reject it on an error, which `updateScrollStyling` has to catch.
  - `styleMap.append` throws for ordinary properties in Chromium (`:442`), and `styleMap.set` writes a
    `background-image` list back with no commas. Join the text of the two declaration blocks.
  - `clear()` takes the style tag out of the shadow root, and the merge then retries for ever. Leave the tag in.
- **A window resize calls the `resize` listeners twice, with the new size as the old one.** Reproduced
  (`:821`, `:2390`).
  - `on_resize` copies the old size on entry. `updateSize` sets a private flag that makes `on_resize` settle the
    mesh before it calls the listeners. An argument would be lost in webgl-app-framework's override.
  - Call a copy of the listener list. A sheet that removes itself in its listener makes the next listener miss
    the event, which the second call hides today.
- **`Screen.fromJSON` returns `undefined`** (`:327`), because `loadJSON` returns nothing. Return the screen.

### Gates

- The unit suite, plain and tracked, fails only four markdown tests. They failed before stage 2 as well: the
  installed `mdast-util-to-markdown` is older than the one package.json asks for.
- `pnpm run uxmodel` passes.
- The Playwright specs pass, except three in `playwright/uxmodel/` that need the environment the `uxmodel`
  runner sets. On a machine with 14 GB of memory, run them with `UXMODEL_WORKERS=4`.

### Not changed

- `checkAreaConstraint` ignores `checkOnly`, and `ScreenArea.update` passes it. Honouring it makes some layouts
  settle differently: a lone tile with a maximum width fills the screen and rebuilds the mesh in every pass.
  The doc comment says that the argument has no effect.

## Stage 3: the split

- New modules go in `scripts/screen/frame/`. Each holds free functions that take the screen first. `Screen`
  keeps every field, accessor and method; a moved method becomes a one-line delegate. This is how
  `ui_base.ts` was split.
- The new modules are never `export *`-ed, and `FrameManager.ts` re-exports only what it exports now.
- A new module uses `import type` for `Screen`, so no runtime cycle is added.

| Module             | Takes                                                   | KB   |
| ------------------ | ------------------------------------------------------- | ---- |
| `mesh_build.ts`    | borders, verts, `walkBorderLine`, `moveBorder`          | 9.6  |
| `solver.ts`        | constraints, `snapScreenVerts`, `on_resize`, the bounds | 7.5  |
| `update_pass.ts`   | the update stack and walk                               | 5.6  |
| `keys.ts`          | key dispatch, `getHotKey`, the window's key events      | 6.5  |
| `layout_ops.ts`    | split, collapse, replace, remove, float, adopt          | 10.3 |
| `lifecycle.ts`     | destroy, clear, copy, JSON and STRUCT loading           | 4.8  |
| `global_css.ts`    | `mergeGlobalCSS`, scrollbar styling                     | 3.4  |
| `debug_overlay.ts` | `updateDebugBoxes`                                      | 3.5  |

- A moved function calls other `Screen` methods as `screen.method()`, never the function in the next module.
  Otherwise an app's override is skipped, and no type check shows it.
- `super` calls stay in `Screen`: `loadJSON`, `toJSON`, `update_intern`, `pickElement` and `remove` keep theirs.
- `PATHUX_DISPATCH` in `scripts/uxadapter/read_app.ts` quotes line numbers of `FrameManager.ts`, already stale.
  Name the functions, and regenerate the views with `pnpm run uxmodel --update`.
- Delete about 4 KB of dead code: `moveBorderUnused`, `moveBorderWithoutVerts`, and the comment block at the
  end of the file. The record names the two methods.
- `FrameManager.ts` ends at 33 KB, not the 27 KB first estimated: the fields, the documented delegates and the
  popup methods stay. The sizes above are the measured ones.
- One commit per module. After each, compare the sorted export names of `dist/pathux.js` with a baseline taken
  before stage 3, and check that the `.d.ts` of `FrameManager` changed only by the deleted methods.

### Gates

- Each commit passed the typecheck, the lint and the 99 test files that import `FrameManager.ts`. The last one
  passed the whole unit suite, plain and tracked, but for the four markdown tests named under stage 2.
- `dist/pathux.js` would export the same 647 names. The bundle in the repo was not rebuilt.
- `pnpm run uxmodel` and the Playwright specs pass, but for the three specs named under stage 2.
- The whole Chromium project takes more than ten minutes with six workers. `uxmodel_writes.spec.ts` alone takes
  seven, so start it first or give the run a longer limit.

## Stage 4: causes

- **Update pass.** An `UpdatePass` object per screen replaces the module's `update_stack`, so two screens no
  longer end each other's passes. `_update_gen` stays, since the UX recorder and paint's tests read it.
  The exported `purgeUpdateStack` purges every live screen's pass.
- **Layout commit.** One function does regen, snap, load, bounds and CSS in one order. `removeArea`,
  `replaceArea`, `collapseArea`, `_internalRegenAll` and the `finish` of each tool call it. The tests of stage 1
  decide the order. `removeArea` runs a timed `update()` today and `_internalRegenAll` runs complete ones, so
  the record says which one callers get.
- **Drop planner.** `doSplitDrop` becomes a pure function that names the drop (`replace`, `expand`, `merge`,
  `split`, `none`) and one that applies it.
- **Console output.** Remove the unconditional `console.log` calls, or put them behind a `cconst.DEBUG` flag.

### What was decided

- `purgeUpdateStack` bumps a counter that every pass checks, so no list of the live screens is kept.
- `commitLayout` in `frame/commit.ts` rebuilds the mesh, snaps it, applies the size limits and rebuilds it again,
  since the mesh finds verts by position and the two steps between move them.
- `replaceArea` and `removeArea` keep the timed update and the others the complete one. A complete update throws
  what a widget throws, and `removeArea` can be called from a widget's own update.
- `planDrop` and `applyDrop` are in `frame/drop.ts`. The tests found two more faults there: a drop on a neighbor
  resized the other tiles, and a floating tile left the editor it replaced hidden in the page.
- `Screen._test_save` still logs, since that is all it is for, and so do the messages about errors.

### Gates

- The unit suite, plain and tracked, fails only the four markdown tests named under stage 2. `pnpm run uxmodel` and
  the Playwright specs pass, but for the three specs named there.
- Chromium finishes in nine minutes as three runs against one `pnpm serv 5050`: `uxmodel_writes` with one worker,
  the other `paint/uxmodel_` specs with two, and the rest with three.

Left for a plan of its own: a `ScreenMesh` class with no DOM in it. `ScreenBorder` is both an edge of the mesh and
a custom element, and apps can hold one, so separating them is a larger change.

## Stage 5: finish

- Update documentation/FrameManager.md and documentation/debugging.md.
- Close the migration record.

### What was decided

- FrameManager.md now says where the code is, what each layout call guarantees and what a drop does.
- The record's searches for `setSize`, `setPos` and `setPosSize` ask for a screen in front, and its search for
  `fromJSON` asks for `Screen`. Without that they matched unrelated calls in the apps.
- The four markdown tests named under stage 2 pass with `mdast-util-to-markdown` 2.2.6, which the lock file already
  asks for. The checkout had 2.1.2 installed, and `pnpm install` brings it up to date.

## Pressure test

An agent with fresh context checked the plan against the source and three apps on 2026-12-30.

- It confirmed the diagnoses and the size estimate.
- It showed that four fixes would have caused faults as first written: deleting a vert by its current hash,
  honouring `checkOnly`, calling resize listeners once, and leaving no active tile after a drop.
- It moved the tests ahead of the fixes, and added the override rule, the adapter's line numbers, the extra
  `mergeGlobalCSS` faults and the gates.
- Two of its points were settled differently. `checkOnly` is left alone, and `collapseArea` grows several
  neighbours where it had suggested that as the alternative to a refusal.

Out of scope: `ScreenArea.ts` and `dock_panels.ts` are over 35 KB too. `ScreenArea.ts` has an item in todos.md.
