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
- [x] **W2. A file saved by the second fault of W1 did not open.** Fixed.
  - Reading its tool stack threw `Unknown struct type` after the old project was already closed.
  - Such a file now opens without its tool stack, and a warning says that the undo history was left out.
    This covers any tool stack that cannot be read. The error itself goes to the console.
  - A replay of the tools from the start reloads the file, and no longer reads the tool stack in it.
  - Test: `tests/integration/saved_tool_stack.test.ts`.
- [x] **W3. Tools that were loaded with a project cannot be undone.** Fixed.
  - Every loaded tool was affected, not only sculpting strokes. A file holds a tool's inputs but not its
    undo data. Undo of a loaded stroke moved the stack back a step and left the mesh as it was. Undo of
    the material and selection tools threw a `TypeError`.
  - Redo of a loaded stroke did nothing. The same went for the mesh tools that redo from the mesh log.
  - Fix: `AppToolStack` refuses undo and rerun of a loaded tool, with a reason, until the tool has run
    again. Redo runs the tool, and it can be undone after that.
  - A second fault: a stroke that ran again was mirrored by the current symmetry setting, not by the one
    it was made with. Fixed in its own commit.
  - Test: `tests/integration/loaded_tool_undo.test.ts`.
- [x] **W4. Turning an addon on did not bring its classes back in the same session.** Fixed. When a file with
      unknown classes is opened, `registerMissingStructGlobally` gives nstructjs a stand-in for each
      one. nstructjs then ignored the real class when the addon registered it, until the app restarted.
  - Turning an addon off had the opposite problem. If the open project used the addon's data, or one of its
    editors was open, the project could no longer be saved.
  - The app now saves the project in memory, changes the addon and loads the copy. Installing and
    uninstalling an addon do the same.
  - The plan is `documentation/plans/2026-12-28-1700-addon-toggle-with-open-project.md` in
    `webgl-app-framework`.
  - Test: `tests/integration/addon_toggle.test.ts`.
- [x] **W5. Redo in the Edit menu runs undo.** Fixed. `scripts/editors/menu/MainMenu.js` called
      `toolstack.undo()` for both items.
- [x] **W6. The generated data path catalogue was out of date.** Fixed with `pnpm gen:paths`. It lacked the
      `image.load` paths and the `width` of `leafmesh.bevel_verts`, `litemesh.bevel_verts` and
      `litemesh.inset_region`.
- [x] **W7. The sharp brush doubled its displacement on every dab.** Fixed, in `sculptcore`. The test
      "draw-sharp displacement stays bounded" failed because of it.
  - It happened in strokes that run on the CPU with accumulate off, which is the default for this brush.
    Eight dabs in one place pushed the surface 64 times as far as the draw brush does.
  - The brush moves each vertex twice per dab. The second move added the whole stroke so far again.
  - The test also had a limit from before the brush pushed outward. It now allows half a radius per dab.
  - Tests: `sculptcore/tests/test_brush_nonaccum.cc` and `tests/integration/sculptcore_brushes.test.ts`.
- [x] **W8. `pnpm lint` did not pass.** Fixed.
  - `lint:eslint` needed `tsx`, which was never a dependency. It now runs under `node`, which can run
    TypeScript itself.
  - The six ESLint errors were formatting, in three files.
  - The 85 comments that the prose check reported are reworded. No code changed.
- [x] **W9. Smaller known faults.** Fixed.
  - The typecheck had 3 BigInt errors (TS2737) in the `wasiLoader.ts` of `sculptcore`.
  - `@litestl/tests` failed because the generated `test_binding_system.path.txt` was missing. The file is
    there now, and the tests pass.
  - The loop cut preview ignored the object's position, rotation and scale.
  - The circle and path selection tools did not save what the pointer did, so redo of a loaded one selected
    nothing. The circle selection of a LeafMesh had the same fault. These tools now keep it in their inputs.
  - A stroke that ran again used the current setting for backface culling, when its brush shares that
    setting with the toolmode. The stroke now keeps the setting in its own copy of the brush.
  - A tool loaded from a file that was saved before the tool gained an input now gets that input's default.
  - Test: `tests/integration/gesture_replay.test.ts`.
- [x] **W10. Mesh tools crash after another mesh was edited.** Fixed, in `sculptcore`.
  - `litemesh.subdivide` threw `memory access out of bounds` when mesh tools had run in the project that was
    open before. It also happened inside one project, for example after adding a second cube. Both
    backends crashed.
  - Cause: the app has one mesh log for all meshes. The log marks which elements it has saved in a
    column of the mesh. It kept using the column of the first mesh that was edited, also after that mesh
    was freed.
  - Fix: the log moves to the column of the mesh being edited.
  - Tests: `sculptcore/tests/test_meshlog_mesh_switch.cc` and
    `tests/integration/mesh_log_second_mesh.test.ts`.
- [x] **W11. The mesh log keeps the steps of a closed project in memory** until the app exits. Fixed.
  - The log of a mesh with about 200,000 vertices held 625 MB.
  - Fix: resetting the tool stack clears the undo data that addons keep outside their tools. An addon
    registers that data with `api.registerUndoStorage`. The `litemesh` addon replaces its log with an
    empty one.
  - Test: `tests/integration/mesh_log_reset.test.ts`.
- [x] **W12. Four native engine tests failed in `sculptcore`.** Fixed. The faults were in the tests.
  - The tests need the WGSL kernels, which a default build does not have. They now skip their GPU parts in
    such a build. CI does not build these tests.
  - `test_live_stroke` no longer reached the crash it guards against, and it returned success when a check
    failed. Both are fixed.
  - The CPU and GPU comparison in `test_bsmooth` moved no vertices, so it could not fail. It now does move
    them, and the two match.
  - All 209 engine tests pass, both in a default build and in one with the GPU kernels.
- [x] **W13. Some tools do not free their mesh log step when the undo memory limit drops them.**
  - `ReorderLocalityOp` had no `onUndoDestroy`. It now frees its step.
  - `ToolMacro` in path.ux did not pass `onUndoDestroy` on to its members, so the steps of an extrude
    macro stayed. It now does. See the migration record `macro-undo-destroy`.
  - Tests: `tests/toolMacroGesture.test.ts` in path.ux and
    `tests/integration/sculptcore_undomem.test.ts` in the app.
- [x] **W14. The process grows by about 45 MB each time a project is opened.** Each opened project kept the
      one before it in memory, with its screen, scene, mesh and editors.
  - The scene's message bus subscription held the scene. It now holds it through a `WeakRef`.
  - The message bus logged dead subscriber objects, which the browser console keeps alive. It now logs
    only their event names.
  - path.ux did not destroy the widgets of editors in background tabs when a screen closed. See the
    migration record `background-editor-teardown`.
  - Tests: `tests/screenarea_destroy.test.ts` in path.ux and
    `tests/integration/project_open_leak.test.ts` in the app.
  - The first project opened stays in memory. It does not add up over further openings.
- [x] **W15. Two faults around opening a file.**
  - File → New did not reset the tool stack when no startup file was saved, so undo ran old steps on the
    new scene. It now resets the stack and frees the old document.
  - A GPU stroke that was still finishing when a file was opened wrote to a mesh that was freed, which
    crashed the native build. Freeing the mesh or the mesh log now cancels the stroke.
  - Tests: `tests/integration/file_new.test.ts` and `tests/integration/gpu_stroke_open_file.test.ts`.
- [x] **W16. A tool could run on a mesh while a GPU stroke on it was still finishing.**
  - Subdivide or a second stroke, run right after a stroke, lost the first stroke and its undo step. The
    native build crashed.
  - The stroke now holds the tool stack until it has finished, so later tools, undo and redo wait.
  - A press during that wait keeps its pointer events, so a quick drag still makes its stroke.
  - Test: `tests/integration/gpu_stroke_then_tool.test.ts`.
- [x] **W17. A quick orbit, pan or zoom right after a GPU stroke stayed active after the release.**
  - The pointer lifted before the tool stack was free, so the view tool never heard the release.
  - The app's tool stack now keeps the pointer's events from the press on, and replays them when the drag
    starts. Strokes use the same code.
  - Test: `tests/integration/gpu_stroke_then_tool.test.ts`.
- [x] **W18. Backface culling and the view-normal mask did nothing in strokes that run on the CPU.** This was
      a fault in `sculptcore`, and it affected the wasm and the native build.
  - The mask reads the vertex normals through `ctx.m`, and `CommandExecutor::execProgram` never set it. All
    CPU strokes in the app go through that function. It sets `ctx.m` now.
  - Strokes behave differently by default, because new brushes have the view-normal mask on: they fade out
    where the surface turns edge-on to the view. Grab, snake hook and similar brushes have the mask off.
  - Tests: `test_automask_view_normal` in `sculptcore` runs a brush program too, and
    `tests/integration/gesture_replay.test.ts` checks which vertices a culled stroke moves.
- [x] **W19. Other tools that did not redo well after their project was opened again.** Fixed. These were the
      faults:
  - Marking seams and sharp edges interactively kept the marked path outside the tool's inputs, so redo
    marked nothing.
  - Box select and click select saved screen coordinates, so redo depended on the current view and selection
    mode. The same was true of loop select, poly group select and assigning a material by poly group.
  - The lines that the seam tool draws over a marked path ignored the object's position, rotation and scale.
  - Saving a mesh can renumber its elements. Path select and the LeafMesh circle select saved element
    numbers since W9, so their redo could select the wrong elements.
  - The tools now save positions in the object's space, or the view they picked in, and never rely on element
    numbers alone. In a project that was saved before this fix, redoing one of them does nothing.
  - Tests: `tests/integration/gesture_replay.test.ts` runs 19 gestures, saves a mesh whose elements get
    renumbered, and redoes them from another view.
- [x] **W20. `pnpm test` in the app failed on a launch timeout.** An app test that started while path.ux's own
      suite was still running could miss the 120 s launch limit.
  - The app tests now start after the tests of the other packages (`turbo.json`). A full run without the
    cache passes. It takes about 15 minutes, up from 13 and a half.
- [x] **W21. `pnpm test` in the app could report an old pass.** Turbo keeps the result of a test run and repeats
      it while the package's files are the same. The app's source is outside the two test packages, so a change
      to it did not run their tests again.
  - The cache is off for the unit tests and the app tests (`turbo.json`), so they run every time. The other
    packages still use it.
- [x] **W22. A click in a LeafMesh selected only what was within 1 pixel of it.** Fixed.
  - Click select and hover passed 1 to `findNearest` as its last argument, which is a radius in pixels. Both
    use the default of 25 now.
  - Test: `tests/integration/gesture_replay.test.ts`.
- [x] **W23. A click on a LeafMesh face or edge had to be near its middle.** Fixed.
  - A click selects the face under the pointer. An edge counts over its whole length.
  - Vertices and edges that a surface hides are not selected. Before, one on the far side of the mesh could
    win. The box and circle tools still reach through the mesh.
  - The hover highlight follows the same rules.
  - Tests: `tests/unit/leafmesh/pick_geom.test.ts` and `tests/integration/gesture_replay.test.ts`.
- [x] **W24. Undoing a dynamic topology stroke could crash after a tool that undoes by reloading.** Fixed in
      stage 2 of the W4 plan. The reload renumbered the mesh, and the mesh log finds elements by their
      numbers. The copies that undo makes now keep the numbers.
  - Test: `tests/integration/undo_reload.test.ts`, and `tests/test_undo_reload.cc` in `sculptcore`.
- [x] **W25. Undoing a vertex move failed after a tool that undoes by reloading.** Fixed in stage 2 of the W4
      plan. The undo data held the mesh object that the reload replaced.
  - Test: `tests/integration/undo_reload.test.ts`.
- [x] **W26. Turning `litemesh` off and on loaded a second engine.** Fixed. New strokes did nothing after it.
  - Test: `tests/integration/litemesh_toggle.test.ts`.
- [x] **W27. Undoing a second dynamic topology stroke left some vertices in the wrong place.** Fixed. After
      two strokes next to each other on `litemesh-cube` and one undo, about 18 of 21,651 vertices did not
      return to where the first stroke left them. They were off by about 0.05 units.
  - First cause: a stroke changes the topology on some of its dabs only. The other dabs left the undo log's
    topology record open, so a later dab wrote positions from the middle of the stroke into a record that
    undo applies last. Every dab now closes its record.
  - Second cause: collapsing an edge moved the vertex that stays before the undo log had stored its
    position. The log now stores it first.
  - Both fixes are in `sculptcore`.
  - Tests: `sculptcore/tests/test_dyntopo_spaced_undo.cc`, and `tests/integration/undo_reload.test.ts`, which
    now checks the first undo after two strokes.
- [x] **W28. Undoing a UV edit did nothing after a stroke was made and undone.** Fixed. On a LiteMesh with
      UVs, a run of `uveditor.reset_uvs`, a stroke with dynamic topology on and two undos left the UVs as
      they were and showed no error.
  - Cause: UV undo refuses a mesh whose `topoStamp` has changed. Undoing the stroke did not bring the old
    stamp back.
  - Fix, in `sculptcore`: each step of the mesh log notes the stamp before and after it, and undo and redo
    give the mesh the matching one. The extrude, split, subdivide, loop cut, inset and bevel tools and the
    reorder of the layout do the same. An edit made after an undo still gets a stamp of its own.
  - If the mesh was changed outside the log, the old stamps stay invalid, so UV undo still refuses it.
  - Tests: `sculptcore/tests/test_undo_reload.cc` and `tests/integration/undo_reload.test.ts`.
- [x] **W29. Generating UVs on a mesh that had a dynamic topology stroke could crash or hang the app.**
      Fixed. Such a stroke leaves gaps in the element numbers, so some numbers are higher than the element
      count. The UV code made its arrays as long as the count and wrote past their ends.
  - Other functions of `Mesh` made the same mistake and are fixed too. Marking a seam along a path could
    fail or write past its arrays. Face groups, material slots, vertex colors and the bounding box missed
    the elements with high numbers.
  - Tests: `sculptcore/tests/test_freed_elems.cc`, and `tests/integration/undo_reload.test.ts`, which now
    generates UVs after its strokes.
- [x] **W30. The GPU brush gave wrong results after a dynamic topology stroke.** Fixed. The Kelvinlet
      brush uses the GPU by default, and its buffers were as long as the vertex count. After such a stroke
      some vertex numbers are higher than the count, and those vertices had no place in the buffers. In a
      test the result differed from the CPU brush by up to 0.41 units.
  - The buffers now have room for the highest vertex number in use.
  - The app's own check of the GPU result ignored values that were not numbers, so it reported no fault.
    It now counts them as errors.
  - The debug dump and the debug program's GPU stroke made the same mistake and are fixed too.
  - Tests: `sculptcore/tests/test_gpu_brush_seam.cc` and
    `tests/integration/sculptcore_gpu_brush.test.ts`, each with a mesh that has gaps in its numbers.
- [x] **W31. Saving a project while an addon was off could damage data from another version of that addon.**
      Fixed. The saved data could not be read when the addon was on, and loading stopped with "Offset is
      outside the bounds of the DataView".
  - A file has one layout for each struct name. The data of an addon that is off is saved as it was read, but
    the layout came from the version of the addon that the app has.
  - Such data now has its own layouts in the file, if they differ. Other files do not change. An older build
    ignores the new record and reads the data as it did before.
  - Tool modes had a related fault. If two files came from different versions of an addon, the second was
    saved with the layout of the first and lost the fields that the first did not have. The same fix
    covers nodes, sockets and tools, but the test has only a tool mode.
  - Files that were already damaged are not repaired.
  - Test: `tests/integration/addon_toggle.test.ts`.

## path.ux

- [x] **P1. Seven library browser tests failed.** Fixed. The faults were in the tests.
  - Six in `playwright/richtext/forms.spec.ts` expected a form to save answers that its schema refuses. Since
    `b9ba8c46` such answers stay in the draft. The tests now check that, and that they save once they are
    valid.
  - The image resize test in `playwright/richtext/markdown.spec.ts` used `myicon2.png`, a file that was never
    in the repo, so it measured the alt text. The test page now supplies a 16 px icon.
  - Checked in Chromium only. Playwright's Firefox is not installed on this machine.
- [x] **P2. Two paint browser tests failed in some runs.** Fixed. They had separate causes.
  - `playwright/paint/canvas_in_use.spec.ts:62` found a fault in the library. An area stayed active for good
    if the screen's update pass had paused in it and a complete update followed, as it does when an area is
    closed. See `documentation/migrations/paused-pass-context.md`.
  - `playwright/paint/uxmodel_recorder_edges.spec.ts:259` timed out on a busy machine, because the test
    copied each tool's undo data out of the page.
  - With both fixes, each test passed 12 of 12 runs with 8 workers. Before, they failed 1 and 2 of 6.
- [x] **P3. `pnpm run uxmodel --traces` had 2 failures in 551 tests.** All 551 pass with the fixes for P2. The
      old logs did not name the failures, so it is likely but not certain that they were the tests of P2.
- [x] **P4. Some unit tests reached their 5 s limit in a full run.** Fixed in `vitest.config.ts`. The default
      limits are now 30 s for a test and 60 s for a hook.
  - The tests take 0.5 to 2 s alone, and several times that when every core is busy. With two full runs at
    once, the slowest that has no limit of its own took 13.5 s.
  - About a third of the time in the widget tests goes to `happy-dom`, which copies every style property of
    an element each time one is set. This was measured with version 20.14.0.
  - Seen most often: `tests/paint/raw_listeners.test.ts` and `tests/readOnlyWidgets.test.ts`.
  - Seen sometimes: `tests/nodeeditor_edit.test.ts`, `tests/nodeeditor_lazy.test.ts`, and the stress
    and crash tests under `tests/uxmodel/`.
- [x] **P5. Two samples of `tests/richtext/markdownSyntax.test.ts` failed inside `webgl-app-framework`.**
      Fixed by moving path.ux to `mdast-util-to-markdown` 2.2.6 and updating the samples and the guide. The
      record is `documentation/migrations/markdown-bold-italic.md`.
  - The old version lost or changed marks in 402 of 6,000 random paragraphs with bold and italic text. The
    new one kept them all.
  - The app gets the fix when it next updates path.ux and installs.
  - That app installs 2.1.3, which writes text that is both bold and italic as `**_both_**`. path.ux had
    2.1.2, which writes `***both***`.
- [x] **P6. A Constant curve had no valid value at 1.** Fixed, in `path-controller`.
  - `SplineTemplates.CONSTANT` has two points at x = 1, and `BSplineCurve.evaluate` divided by the
    distance between them. Any curve of two points at one x had the same fault.
  - In `webgl-app-framework`, a brush whose strength or radius had a Constant pressure curve did nothing
    when used with a mouse, because a mouse has a pressure of exactly 1. The mesh stayed valid.
  - Test: `tests/curveBSpline.test.ts`.

## `visualnovel`

- [x] **V1. Git still listed four worktrees whose folders were gone**: `visualnovel-deleting-things`,
      `visualnovel-gemini-cache`, `visualnovel-git-editor` and `visualnovel-multiple-windows`. Fixed.
      `git worktree prune` cleared the records. The branches are still there.
