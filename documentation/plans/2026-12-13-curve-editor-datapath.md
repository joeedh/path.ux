# Curve editors: datapath writes, modal gestures, and no upward imports

## Why

- **Upward imports.** path-controller's curve modules import path.ux UI types. The submodule is
  meant to sit below path.ux and not know about it.
  - `curve1d_base.ts` imports `Container` as a value. `curve1d_bspline.ts` imports it from the
    whole `../../pathux` barrel.
  - `curve1d_basic.ts` imports `Container` and `TextBox`.
  - `curve1d_anim.ts` imports `Container`, `Check` and `IconCheck`.
  - All of them are used only by `makeGUI`/`killGUI` and the canvas handlers.
- **J87.** Six routes of the curve editor write the curve in place, so none of them can be an undo
  step. They are the Degree slider, the Interpolating check, the curve type list and the other
  types' parameters, the X and Delete keys, and the zoom, range and clip controls.
  - The widget loads its private copy into the model's own curve and hands that object back
    (ui_curvewidget.ts:61-68).
  - The widget also forces `useDataPathUndo = false` (ui_curvewidget.ts:44, :232), so that
    write-back is a direct `setValue` and never a step.
- **J92.** A pointercancel during a point drag is handled by nothing, so the drag stays modal
  until the next release.
- **J93.** Escape during a point drag never resets the curve's `fastmode`.
- **J94.** curve1d_bspline.ts is 62 KB against the 35 KB rule.
- **J48 is narrowed, not closed.** The six routes become datapath writes, so their undoability
  comes from the property and the widget's `toolUndo`. The gesture commit is still a curve tool
  the widget runs, and undoability that depends on a setting is J88, which stays open.

## Owner's decisions

The owner approved D1 to D7 on 2026-12-13, with these notes:

- The owner noted for D1 that zoom does not have to be undoable.
- For D4 the owner suggested a local context that holds only the curve, to be investigated
  first. Section 7 records the investigation, and the plan now uses that local context.
- For D6 the owner noted that copy-on-write semantics apply to almost all tool properties, so a
  whole-curve write is correct.
- The owner accepted the break in the GUI members of the built-in curve types.

- **D1. Zoom is view state.** The widget holds the zoom, seeded from the curve's `uiZoom` when
  it first binds, and never writes it back. Zoom is no undo step and does not change the curve.
  - The widget holds it rather than the editor, so it survives an editor rebuild.
  - `uiZoom` stays in `Curve1D`'s STRUCT and in `toJSON`, for file compatibility. Since nothing
    writes it any more, it cannot change paint's `falloffText`, which includes it
    (paint/model/brush.ts:100, curve1d.ts:298-300). The `falloffText` replacer needs no change.
  - Zoom is no longer saved with the curve. Zooming one widget no longer zooms another widget
    bound to the same curve.
- **D2. Range and clip are document data and are undoable.** `clipToRange` clamps the input in
  `evaluate` (curve1d.ts:408, :422), so it changes the curve's output.
- **D3. A step is made only if the enclosing curve property allows undo and the widget's
  `toolUndo` is true.** A write below `st.curve1d("quiet").noUndo()` is never a step.
- **D4. An unbound widget binds to a local context that holds only its own curve** (section 7).
  Its writes leave no undo history. Its public contract is unchanged: `value` (get and set),
  `getValue`/`setValue`, and `on_change`.
- **D5. `on_change` keeps today's counts.** It fires synchronously at each change the widget
  sees in its curve: each move of a drag, and each datapath write. The drag test's counts stay
  `[0, 1, 2, 2]`. Every call passes `widget.value`, which is now the bound curve itself, not a
  copy.
- **D6. `widget.value = curve` on a bound widget writes the whole curve through its datapath**,
  as one write under D3. Today it loads only the widget's private copy, which then writes back.
- **D7. X and Delete keep their meaning:** they delete the point under the pointer.
  `curve1d.bspline_delete_point` gains an optional `point` input for this. Without it, the op
  deletes the selected points, as its button does today.

## Design

### 1. Datapath structs for curves (path-controller)

A new module, `curve/curve1d_api.ts`, maps the curve classes onto `DataStruct`s. It is data only
and imports nothing from path.ux.

- **`Curve1D`:**
  - `generatorType` is an enum whose values are indices into `CurveConstructors`, with each
    type's `name` as its key. `makeGenEnum`'s values are typeName strings
    (curve1d_utils.ts:15), which the enum machinery's number handling (`values[...]`, the bit
    tests) does not expect. A custom get/set reads the active generator's index and calls
    `setGenerator`. The getter rebuilds the items if a curve type was registered after the api
    was built.
  - `xRange` and `yRange` are vec2, and `clipToRange` is a bool.
  - `uiZoom` is not mapped (D1).
  - `active` is a `dynamicStruct`. The resolver reads `obj[dpath.path]` literally
    (controller.ts:1381), so a path of `"generators.active"` would read `undefined`. `Curve1D`
    gains an `active` getter instead. Every generator struct is listed in `validStructs`, so the
    walkers see them.
- **`BSplineCurve`:** `interpolating` is a bool, and `deg` is an int from 1 to 7.
- **`EquationCurve`:** `equation` is a string.
- **`GuassianCurve`:** `height`, `offset` and `deviation` are floats.
- **The `SimpleCurveBase` curves (ease, bounce, elastic, random):** one struct per class, built
  from its `define().params`. A check param is a bool path over a value stored as 1 or 0, using a
  custom get/set, since J99 made those params numbers.
- **Recompute and rounding live on the datapath, not in class setters.** The target is ES2022, so
  declared fields such as `deg: number` are own properties that would hide a prototype setter.
  - Each path's custom set (or its `on("change")`) does what the old widget callback did:
    `updateKnots`, `update`, `regen_basis` and `redraw` for the B-spline, and `update` and
    `redraw` for the others.
  - `deg`'s set rounds, because a slider drag writes unrounded values even with
    `decimalPlaces(0)` (J101).
  - A write through the api and an undo of it then have the same effect as the old callback.
- **Points are not mapped.** The gesture ops write them, and no control edits a point by number.
- **No curve path is read-only.** Since J97, `setPathValue` ignores an edit of a `READ_ONLY`
  property, so marking one would silently drop the edit.

### 2. Resolving a path through a curve property

- `brush.falloff` stays a `CURVE` leaf, so `Curve1DProperty`, its `equals` and every existing
  binding are unchanged.
- **The resolver gains one rule.** When a path continues past a `CURVE` property with a dot, it
  hops into the struct the api mapped for `Curve1D`, with the curve object as the base. So
  `brush.falloff.active.deg` resolves to the B-spline's `deg` on the brush's curve.
- **The resolve result gains fields for the enclosing curve:** its `DataPath`, the object that
  holds it, and its path. Today the result records nothing about it (controller.ts:1651-1660).
  Sections 3 and 5 read these fields.
- **The enclosing property's `NO_UNDO` reaches the widget.** Today only `Container.prop` reads
  `NO_UNDO`, at build time (container_prop.ts:54), and `DataPathSetOp` never does. So:
  - `Container.prop` reads `NO_UNDO` from the result's enclosing property as well as from the
    sub-property itself. The structs are shared across the api, so the flag is never written onto
    a sub-property, where it would leak to every curve.
  - The plan first proposed a per-resolution copy of the sub-property. The check in
    `Container.prop` does the same job without copying.
- **Each api registers the curve structs lazily**, the first time it resolves through a curve
  property. That keeps the rule that a `DataAPI` owns every struct it maps, without asking every
  app to call a define function. `defineCurve1DAPI(api)` is also exported.
- **`gen:paths`.** The walker stops at a property (datapath-walker.mjs:124-133), so it learns the
  curve hop too. It walks into every curve property, through `api.propertyStruct`, because such
  paths resolve at runtime whether or not the app called `defineCurve1DAPI`.
- **Mass set.** A member whose active generator is of another type has no such sub-path, and is
  skipped (controller.ts:1166-1175), as any mass set skips a member that does not resolve.
- **A known limit.** An undo of `<curve>.active.deg` resolves the path at undo time. If the type
  was changed by something that left no step (`toolUndo` off, a `noUndo` curve, or a brush
  loaded over it), the path no longer resolves. `DataPathSetOp.undo` then logs an error and does
  nothing (controller_ops.ts:318-323). A test holds that it does not throw.

### 3. Change notification

- **A write below a curve path fires the curve path's own `on("change")` callbacks** as well as
  the sub-path's. Today `api.setValue` fires only the leaf's (controller_abstract.ts:433-435,
  500-507), so this is new code, using the result fields of section 2.
  - paint's `falloffText` alias hangs off `falloff`'s change callback (paint/model/brush.ts:150).
  - paint makes a write by id (`tools.brushes[id].<field>`) notify `tools.brush.<field>` from the
    same callback (e233fe39). So a write to `tools.brushes[id].falloff.active.deg` notifies
    `tools.brush.falloff`, which pathwatch alone would not (compare J95).
- **`DataPathSetOp.undo` notifies for every type.** Its ENUM/FLAG branch bypasses `setValue` and
  never calls `notifyPathChange` (controller_ops.ts:285-316). `generatorType` is an enum, so its
  undo would miss the alias, the `update` event and the watchers. That branch gains the same
  notification and change callbacks the other branches get.
- pathwatch already wakes the watchers of every ancestor path (pathwatch.ts:166-220), so a widget
  watching `falloff` is woken by a write to `falloff.active.deg`.
- Writes through the api fire the curve's `update` event, as the ops' `execPost` does today.
  These events now fire at every frame of a slider drag (section 4 handles the cost).

### 4. Editors move to path.ux

- A new directory, `scripts/widgets/curve1d/`, holds:
  - `CurveEditor`, the base class, with `build(container, binding)` and `destroy()`. `binding`
    carries the curve's datapath, the ctx to write through and the widget's `toolUndo` getter.
  - `BSplineCurveEditor`, which owns the canvas interaction and the template strip.
  - `EquationCurveEditor`, `GuassianCurveEditor`, and `ParamCurveEditor`, which serves every
    `SimpleCurveBase` curve from its `define().params`.
  - `registerCurveEditor(typeName, cls)` and `getCurveEditor(typeName)`.
- **The widget keys its editor on the active generator's `type`.** Today it compares generator
  objects (ui_curvewidget.ts:547), and `Curve1D.load` replaces every generator that has no
  `load()` method (only `BSplineCurve` has one), so it rebuilds after every load.
- **The editor is rebuilt only when the type changes**, or when `toolUndo` changes. Today the
  curve's `update` event rebuilds it (ui_curvewidget.ts:194-203), and section 3 makes every write
  fire `update`, so a Degree drag would rebuild the slider under the pointer at each frame. The
  bound controls follow the data through their own path watchers.
- **UI state moves from the curve to the editor.** The curve's `uidata` held the canvas, the draw
  transform, the datapath and the press position. Because it lived on a data object that
  `Curve1D.load` replaces, `_on_mousedown` had to restore it after an `update` event rebuilt the
  GUI. The editor owns that state now, and the workaround goes.
- **Backwards compatibility.** `CurveTypeData.makeGUI` and `killGUI` stay, marked `@deprecated`,
  with `container: unknown`. The widget uses a registered editor first. A consumer's curve type
  with no registered editor still gets its own `makeGUI`. A subclass that declares
  `container: Container` still compiles, because method parameters are checked bivariantly.
- **Template icons stay where they are.** `SplineTemplateIcons`, `makeSplineTemplateIcons` and
  `initSplineTemplates` draw on a plain canvas and import nothing from path.ux. If they moved to
  path.ux, both export chains would `export *` the name, and the barrel would silently drop the
  ambiguous export.

### 5. Every control writes through a datapath

- Each control is `container.prop(<curve path>.<member>)`:
  - the type list is `.generatorType`;
  - the Range panel's check and sliders are `.clipToRange`, `.xRange[0]` and so on;
  - each editor binds `.active.<member>`.
- Zoom in and zoom out change the widget's own zoom and redraw (D1).
- **Undo.** Each write is a `DataPathSetOp`, a step only under D3.
  - The widget's children inherit its `useDataPathUndo = false` (ui_base_dom.ts:316), so the
    editor sets `useDataPathUndo` on its containers explicitly, from `toolUndo` and the curve
    property's `NO_UNDO`.
  - `Container.prop` decides at build time, so a bound control reads `toolUndo` when it is built.
    J99's gesture ops still read it at each run. Since a change of `toolUndo` rebuilds the editor
    (section 4), both agree. paint already rebuilds its fields when the switch changes
    (paint_mode.ts:144-148).
- **The widget writes the whole curve nowhere any more**, except for D6. Its private `_value`
  copy, `#syncing`, the `select`/`transform` event mirroring, and the write-back in
  `_value._on_change` all go. The editor reads and draws the bound curve.
- **`on_change` (D5).** The widget listens to the bound curve's `transform` event, which fires
  once per move (bspline:739), and to its own path watcher for writes. It does not assign the
  curve's `_on_change`, which is one slot per curve (curve1d.ts:259), so two widgets on one curve
  would overwrite each other. The release adds no call, because the commit op fires no event at
  its first run (bspline:504-508).
- A `mass_set_path` on the widget is joined with each sub-path, as `Container` does for its own
  children.
- **Layout.** The Interpolating check stays the first check box inside the widget. Both J87 pins
  find it as the first `CHECK-X` (brush_undo.spec.ts:590, uxmodel_review_sessions.spec.ts:494).

### 6. Gestures and keys

- A pointerdown on the canvas decides what the press does and spawns the modal op with
  `ctx.toolstack.execTool(ctx, op, event)`, as CLAUDE.md's modal drag rule asks.
- **J99's commit design stays as it landed** (7c228f3e, submodule 60f6f94):
  - the select is `NO_UNDO`, and an add at the press is `NO_UNDO` inside the gesture;
  - a press with no move commits nothing;
  - the release dispatches one `curve1d.bspline_commit` for a curve it changed;
  - Escape puts back the curve as the press found it;
  - the guard for a curve replaced mid-drag stays.
- **Hover is editor state.** Today `do_highlight` sets `points.highlight` on the curve, and the
  STRUCT saves it as `highlightPoint` (bspline:972). Without the private copy that would write
  the model's curve on hover, change `Curve1DProperty.equals` and reach the file. The editor
  keeps the hovered point's id itself, and draws it.
- Hover stays a pointermove listener, marked `// raw-listener:` with its reason.
- The mouse and touch listeners are replaced by pointer events. The `WrappedMouseEvent` shim goes.
- X and Delete run `curve1d.bspline_delete_point` from the editor's keymap, with the hovered
  point as its `point` input (D7). Today they call `points.remove` directly.
- `BSplineTransformOp` gains `on_pointercancel`, which ends the drag as Escape does (J92). Its
  `modalEnd` resets the curve's `fastmode` (J93).

### 7. An unbound widget

A curve widget with no `datapath` has no path in the app's api. It binds its editor to a local
context that holds only its own curve (D4). The editor then has one code path for bound and
unbound widgets.

- **`LocalCurveContext`** is a small class in `scripts/widgets/curve1d/`. Its module is imported
  by the widget but not re-exported, so the class does not reach the `pathux` barrel. Its
  members:
  - `curve` is the widget's own curve;
  - `api` is one `DataAPI` shared by every local context. It maps `LocalCurveContext` with
    `curve1d("curve")` as its root, and gets the curve structs as any api does. It is built
    lazily, once, with `updateToolSysAPI`, so `curve1d.*` toolpaths resolve. One api for all
    unbound widgets avoids building a tool-defaults tree for each widget;
  - `toolstack` is a `ToolStack` of the context's own;
  - `screen` is a getter that returns the host ctx's screen. It serves tooltips, copy and paste,
    and a modal op's pointer capture (ui_base_tooltips.ts:132,157, ui_base_modal.ts:203,
    toolop.ts:1009);
  - `toLocked()` returns the context itself;
  - `state` is an empty object.
- **No history.** An unbound widget's `toolUndo` is false, so its controls'
  `useDataPathUndo` is false and its gesture ops run `NO_UNDO`. Its toolstack therefore never
  holds an op (toolstack.ts:498-511). A local undo history would be unreachable, since Ctrl+Z
  goes to the app's toolstack.
- **The ctx cascade.**
  - `setCtx` overwrites the ctx of every child widget (ui_base_props.ts:129-135).
  - The screen's walk sets a widget's ctx only where it is the old ctx or undefined
    (FrameManager.ts:283-291). That walk skips the editor's subtree, but it reaches the curve
    widget itself, whose `setCtx` would then overwrite the subtree.
  - So `Curve1DWidget` overrides `set ctx`. It passes the host ctx to its own rows and the local
    context to the editor's container.
- **Path watchers.** pathwatch keys its watchers by path string across all apis
  (pathwatch.ts:62), so a write to `curve.active.deg` in one local context also wakes the
  watchers of every other unbound widget. Each one re-reads its own curve, finds no change and
  does nothing. The cost is a wake, not a wrong value. A test holds that two unbound widgets do
  not disturb each other.
- `widget.value = curve` loads into the local curve. `on_change` fires as D5 says.

**Investigation (2026-12-13).** The local context costs about as much as the alternative, and is
more robust:

- **The proxy over the host ctx that this plan first proposed is fragile.**
  - The toolstack runs every op with `ctx.toLocked()` (toolstack.ts:513).
  - A host's `toLocked` may build a new locked ctx from the host's own class or overlays
    (context.ts:220, contextProxy.ts), which drops a proxy's `api`.
  - The curve ops would then resolve `dataPath` against the app's api, and fail.
- **A local context has no such dependency.** Its `toLocked` is its own, and it borrows only
  `screen` from the host.
- **The context is small.** tests/curveToolUndo.test.ts already builds an equivalent one
  (`Ctx`, `buildAPI`) in about 30 lines.
- **Each of the two options must fix the ctx cascade.** The override of `set ctx` is the same
  work in both.
- **Direct writes with no path, the other alternative, would give every editor two modes.**
  That is the duplication this plan removes.

### 8. The uxmodel adapter

- **The editor's inner controls are not controls of the model.** The adapter treats every part of
  a bound widget as part of that widget (controls.ts:118-152), and records a press inside it as
  the falloff control (recorder_target.ts:47-60). So the paint model still sees one control,
  `prop:tools.brushes[n].falloff`.
- **Its writes are already declared.** `text("falloff")` (paint/uxmodel/declarations.ts:166-178)
  says the control writes nothing that has a term, moves `tools.brush.falloffText`, and moves
  the undo stack. It is looked up by the node's id (build_controls.ts:89), so the sub-paths need
  no adapter change and `presenceConditions` keeps its list. A presence condition naming a node
  the app does not build would fail the build (build_state.ts:78-82).
- **Check in the recording that each inner write is charged to the falloff control.** If a test
  shows one is not, the fix goes into the recorder's targeting, not into new nodes.
- The schema and review views are regenerated by their procedure, never by hand.

### 9. File layout

- path-controller's `curve/`:
  - `curve1d_bspline.ts` keeps the data, the math and the template icons;
  - `curve1d_bspline_ops.ts` gets the tool ops. `curve1d_all.ts` re-exports it, so the ops'
    names stay in the barrel (`Curve1dBSplineOpBase`, the reset, template, delete, select and
    add ops, and `BSplineTransformOp`);
  - `curve1d_api.ts` gets the structs of section 1.
- path.ux's `scripts/widgets/curve1d/` gets the editors of section 4.
- After the move, two imports under `scripts/path-controller/` still leave the submodule, and both
  are outside this plan: `controller/controller_abstract.ts`'s type import of `Screen`, and
  `toolsys/toolprop.ts`'s re-export of `isNumber` from `../../core/units`.

## What other apps see

- Each of J87's routes, except zoom, becomes one undo step when the curve property allows undo
  and the widget's `toolUndo` is true. Otherwise it is none. On the stack these steps are
  datapath sets, as for any bound control, not curve tools.
- Zoom is no undo step, is no longer saved with the curve, and is per widget (D1).
- The editor's controls follow the library's undo policy for widgets, because they are built
  with `container.prop`. The owner decided that policy on 2026-12-13
  ([widget undo runs](2026-12-13-widget-undo-runs.md), branch `uxmodel-undo-runs`). Each discrete
  action is its own step, so each arrow click on Degree is one step. A continuous drag is one
  step. An app can opt into merging. Until that branch lands, two arrow clicks fold into one step
  (J85).
- Curve paths below a curve property now resolve, for example `brush.falloff.active.deg`.
- A curve property's `on("change")` and the curve's `update` event now fire on every sub-path
  write, so at every frame of a slider drag.
- `on_change` passes the live bound curve, not a copy (D5).
- `widget.value = curve` on a bound widget writes through the datapath (D6).
- X and Delete still delete the point under the pointer, now through the delete op (D7).
- `CurveTypeData.makeGUI`/`killGUI` are deprecated. A custom curve type keeps working through
  them until it registers an editor.
- **The built-in curve types lose their GUI members.** Their `makeGUI`/`killGUI` become the base
  class's empty methods, so a consumer that calls them directly gets nothing. `BSplineCurve` loses
  `uidata`, `runTool`, `boundCurve`, `hasGUI`, the `_on_mouse*` and `on_touch*` handlers.
  `CurveTypeData`'s `UIDATA` type parameter and `BaseUiData` are deprecated. These names are
  public through the barrel.
- A pointercancel ends a point drag. Escape and pointercancel leave `fastmode` off.
- Hover no longer marks a point on the curve itself, so the saved `highlightPoint` is always -1
  from a widget.

## Tests

- **Library (vitest):**
  - every sub-path resolves, reads and writes, and a write recomputes the curve the way the old
    callback did. `deg` is rounded after a slider drag, not only after a typed value (J101);
  - `generatorType` reads and writes as a string enum, through the dropdown and through
    `DataPathSetOp`;
  - each J87 route but zoom leaves one step with undo allowed and `toolUndo` true, and none with
    either off. One undo puts the curve back and a redo repeats the write. Both halves of D3 are
    held, with `quiet` in tests/curveToolUndo.test.ts;
  - an undo and a redo of a type change bring back the previous generator with its parameters,
    and notify the curve path and its change callbacks;
  - an undo whose sub-path no longer resolves does not throw;
  - a sub-path write fires the curve path's change callback and wakes a watcher of the curve
    path. The `NO_UNDO` copy does not leak to another curve in the same api;
  - the curve structs are registered once per api, and two apis do not share one;
  - a Degree drag does not rebuild the editor;
  - hover does not change the curve or its `equals`;
  - an unbound widget's controls and gestures write its local curve, and leave nothing on either
    toolstack. Its editor keeps the local context after the host ctx is set again, through the
    widget and through the screen's walk. Two unbound widgets do not disturb each other;
  - pointercancel and Escape end the drag with `fastmode` off. X and Delete delete the hovered
    point;
  - the barrel's sorted `Object.keys()` of dist/pathux.js, diffed against a baseline taken before
    the work, gains only `CurveEditor`, the editor classes, `registerCurveEditor`,
    `getCurveEditor` and `defineCurve1DAPI`, and loses none.
- **tests/curveToolUndo.test.ts is mostly rewritten.** Most of it drives `BSplineCurve.runTool`,
  `_on_mousedown` and `uidata` directly (lines 55-59, 85-138, 248-279), and those move to the
  editor. Every case keeps its claim: the press-path cases, the mid-drag replacement guard, the
  Escape restore, and the `[0, 1, 2, 2]` counts (D5).
- **Paint (vitest):** tests/paint/held_value.test.ts, replaced_commit.test.ts and unsaved.test.ts
  pass. `PaintToolStack`'s `sameValue`, `refuseIfReplaced` and `markEdits` do not depend on the
  path, so a sub-path write goes through them as any field write does. A write to
  `tools.brushes[id].falloff.active.deg` notifies `tools.brush.falloff`.
- **Paint (Playwright):**
  - the FAULT J87 pins in playwright/paint/brush_undo.spec.ts:571 and
    playwright/paint/uxmodel_review_sessions.spec.ts:482 become regression tests. The J87
    `violated` line in tests/uxadapter/views/paint.review_findings.txt:13-14 goes when the views
    are regenerated;
  - the J99 tests and the falloff drag tests pass unchanged;
  - one step per arrow click on Degree is tested once the widget undo runs branch has landed
    (done: tests/curveWidget.test.ts, two arrow keys on Degree);
  - no test expects a value typed past `deg`'s range to be cleared at Enter (J102);
  - the type list is a popup row, which J90 reports as a change outside any input. It stays out
    of the recorded sessions, as uxmodel_schema.spec.ts already does for one driver, until J90
    is fixed. The rule is not weakened for it.
- **Views:** regenerated from a full recording from empty trace folders, with 4 workers and with
  1. `git diff tests/uxadapter/views` shows only the expected changes. A stale kept view hid a
     real fault last time.

## Out of scope

Noticed while reading the B-spline code on master, and not run or tested:

- `basis()` clamps the spline parameter to [0, 1], and `regen_hermite` samples only [0, 1], so
  points outside that x range may evaluate wrongly although the Range panel allows -10 to 10.
- `BSplineCache.get()` calls `regen_hermite()` without `solve_interpolating()`, so a cached table
  for an interpolating curve may be unsolved.

Also outside it: J85 and J86 (on branch `uxmodel-undo-runs`), J88, J90, J101's general fix in
the slider, J102, and the two upward imports named in section 9.

## Reviews

### pathux-uxmodel-designer (2026-12-13)

Folded in above:

- zoom split from range and clip, and how `falloffText` is protected (D1, D2);
- the enclosing property's `noUndo` carried down (D3, section 2);
- the alias notification for writes by id (section 3);
- an unbound widget's unchanged public contract (D4, D5);
- the traps: J90, J97, J101, J102, the type change's undo, PaintToolStack's checks, J99's
  guards, views from empty folders, and the barrel diff;
- the owner's J85/J86 policy, decided later the same day, which makes each arrow click one step.
  That work is on branch `uxmodel-undo-runs` (C:\dev\path.ux-uxmodel-paint-b). It stays out of
  `curve/` and ui_curvewidget.ts, so the two branches touch different files.

The review's adapter proposal (a walk from a sub-path up to its term, and new presence nodes)
was taken out after the pressure test. The adapter never sees the inner controls, and the
existing declaration already covers them (section 8).

### Pressure test by a fresh agent (2026-12-13)

Fifteen findings, each checked against the code and folded in:

- **Blockers:**
  - the adapter change above;
  - the private root, whose ctx the cascade would overwrite, and which assumed a toolstack mode
    that does not exist. Section 7 first became a ctx proxy. After the owner's D4 note, it became
    a local context, because a host's `toLocked` can drop a proxy's `api`.
- **Resolver and notification:**
  - `active` cannot be a dynamicStruct onto a dotted path;
  - the resolve result has no enclosing-curve fields;
  - `DataPathSetOp` never reads `NO_UNDO`;
  - the enum branch of its undo skips notification;
  - `gen:paths` stops at a property.
- **Data:**
  - class-field setters are hidden under ES2022;
  - hover wrote a saved field.
- **Widget:**
  - the `on_change` source;
  - the shared `_on_change` slot;
  - the editor rebuilding at each `update`;
  - the editor keyed on generator objects;
  - `useDataPathUndo` inherited as false.
- **Barrel:**
  - the ops module must be re-exported;
  - the template icons must not move.
- **The undo of a sub-path** after an unrecorded type change.
- **Missing from "What other apps see":** the GUI members lost, the events at every frame, the
  live curve in `on_change`, zoom not saved, `value =` on a bound widget, and the meaning of X
  and Delete.
- **Tests:** the size of the rewrite of tests/curveToolUndo.test.ts, and the pins' `CHECK-X`
  selector.

## Status

- [x] 1. Plan written, reviewed by pathux-uxmodel-designer, and pressure-tested by a fresh agent.
- [x] 2. The owner approves D1 to D7 (2026-12-13). D4 changed to a local context after
      investigation.
- [x] 3. Curve structs, the resolver rule, flag carry-down, change callbacks and the enum undo
      notification, with tests (submodule commit, then the gitlink).
  - The hook is general: `registerPropertyStruct(propType, build)` in
    controller/property_structs.ts, with `DataAPI.propertyStruct(type)` building and caching
    per api. Neither the registry nor `fireEnclosingChange` reaches the barrel.
  - The barrel gains `defineCurve1DAPI` and the type `EnclosingProperty`, the new
    `ResolvePathResult.enclosing` field's type (tests/fixtures/barrel-surface.json).
  - Each path recomputes in a custom setter rather than a change callback, because
    `DataPathSetOp.create` copies a property's change callbacks onto its own copy and fires them
    before the write.
  - `DataPathSetOp.undo` now sends a whole enum or flag value through `setValue`. Before, it wrote
    the field directly, which skipped a custom setter and notified no watcher. A bit or item of
    one still takes the direct route, and now notifies too.
  - tests/curveDatapath.test.ts, 16 cases.
- [x] 4. The bspline split and the ops module (submodule).
  - The ops are in curve/curve1d_bspline_ops.ts, which curve1d_all.ts re-exports.
  - `SplineTemplates`, `RecalcFlags` and the interfaces the curve and its tools share are in
    curve/curve1d_bspline_shared.ts, which nothing re-exports. bspline re-exports
    `SplineTemplates` under its old name, so the barrel is unchanged.
  - The ops import the curve classes as types only, so the two modules have no runtime cycle.
  - curve1d_bspline.ts is 48 KB after this stage. It falls under 35 KB when stage 5 moves the
    GUI code out.
- [x] 5. Editors in path.ux, the widget rewrite, the unbound widget, and the deprecated fallbacks.
  - scripts/widgets/curve1d/ holds curve_editor.ts (`CurveEditor`, `CurveEditorBinding`, the
    registry), bspline_editor.ts, param_editors.ts and local_context.ts. The barrel gains the
    seven names the tests section lists, and the types `CurveEditorBinding` and
    `CurveEditorClass`. `LocalCurveContext` and the fallback editor for `makeGUI` stay out of it.
  - The widget's new members are `bound`, `curveCtx`, `curvePath`, `writesUndo`, `editor` and
    `zoomBy`. It loses `dropbox`, `_value`, `checkCurve1dEvents`, `updateGenUI`, `_lastGen`,
    `_gen_type`, `_on_change` and `_on_draw`. Its path watch no longer waits 200 ms, because a
    write rebuilds nothing unless the type changed.
  - `on_change` fires when the curve's JSON differs from the last one reported. The curve's
    `transform` and `update` events and the path watch all report, so no change is reported
    twice.
  - The editor draws the points, so `BSplineCurve.draw` draws nothing of its own.
    `addFromMouse` no longer sets `points.highlight`.
  - The deprecated base `hasGUI` returns whether `uidata` is set. Before, it threw.
  - Only the two imports that section 9 names still leave the submodule. curve1d_bspline.ts is
    33 KB.
  - tests/curveToolUndo.test.ts drives a `BSplineCurveEditor` in place of the curve, and keeps
    every claim. tests/curveWidget.test.ts holds the widget's cases, 27 of them.
- [x] 6. Gestures, hover, keys, J92 and J93 (done with stage 5).
  - `startDrag` returns the drag tool, which the tests drive.
  - The drag's scale now includes the dpi. Before, a drag on a screen with a dpi of 2 moved a
    point half as far as the pointer.
  - A shift press on a point now toggles its selection. Before, the editor toggled the flag
    before it read it, so the select tool undid the toggle.
  - X and Delete never reached the old editor, because its canvas could not take focus. A press
    now focuses the canvas, which is kept out of the tab order. A key with no point under the
    pointer is left to the app.
  - The curve tools notify the curve's path after a change: at `execPost`, at undo, at the
    commit's first run and at a cancel. Before, a watcher saw their changes only by polling.
- [x] 7. Paint: the J87 pins become regression tests, inner writes are checked to be charged to
      the falloff control, and the views are regenerated.
  - Both FAULT J87 pins are regression tests. The session pin holds that the Interpolating check
    is charged to `prop:tools.brushes[n].falloff`, with one undo step and no violation.
  - **A layout regression, fixed.** Paint's panels pass `FORCE_PROP_LABELS` down, and each bound
    control inside the widget gained a label. The panel widened by 81 pixels, which moved U27's
    press on the radius field onto its text box. The widget's body now sets `NO_PROP_LABELS`,
    and every control has the size and position it had before (documentation/debugging.md).
  - **Acceptance row 11 now settles.** The editor starts the curve tools inside the press's
    dispatch, so the falloff drag is one input taken by the falloff control, and
    `declared-change` is `observed`. The pin that held "still does not settle" now holds that.
  - **The falloff control declares `lastRefusal`.** Its press runs curve tools, and every tool
    attempt clears the status line's refusal (paint/uxmodel/declarations.ts). Undeclared, U27-off
    reported it as a `violated` `declared-change`.
  - Nine Playwright tests fail at the stage 4 commit as well, so they are not this plan's: one in
    tool_activity.spec.ts, six in richtext/forms.spec.ts, one in richtext/markdown.spec.ts and one
    in theme_vars.spec.ts. The tool_activity test passes with 1 worker, so it fails only under
    load.
  - **Views.** Regenerated from a full recording into empty trace folders with 4 workers, then
    checked by a second recording with 1 worker. Two views changed: paint.review_findings.txt lost
    the J87 session's `violated` line, and paint.schema.txt lists `lastRefusal` among the falloff
    control's writes.
- [x] 8. J87, J92, J93 and J94 marked done in the task list, J48 marked narrowed, and the stage 4
      record updated.
  - The stage 4 record is the task list's own entries; the brush undo plan's two mentions of the
    J87 pin say it is fixed. Acceptance row 11's record says the falloff drag now settles.
- [x] 9. Checks on every commit, review by a fresh agent, and landing.
  - **Review (fresh agent).** Four findings were fixed, each with a test that fails without the
    fix:
    - A bound widget whose path stopped resolving reported its own default curve to `on_change`.
      It now reports nothing until the path resolves again.
    - The resolver stepped into the curve struct when the curve property held nothing, and every
      control's getter then threw. It now steps in only when there is a value.
    - A widget built with `Container.curve1d` on a `noUndo` curve left steps for its sliders and
      tools, because only `Container.prop` folded `noUndo` into `toolUndo`. `writesUndo` now reads
      the property's flag itself.
    - The curve tools woke the curve's watchers but never fired the property's `change`
      callbacks, which a datapath write does. `notifyPropertyChanged` (property_structs.ts) now
      does both, at each tool's exec and undo.
  - Two findings were not acted on:
    - `widget.value = curve` on an unbound widget calls `on_change` once. Master did the same,
      through `Curve1D.load`'s `_on_change`, so this is not a change.
    - A removed widget stays in its curve's listener list until the curve's next event. That is
      bounded, and the listener checks it is dead before it runs.
  - controller.ts was 54 KB on master and grows by the resolver's step. The struct cache moved to
    property_structs.ts, and splitting the file is a todo.
  - The review fixes were folded into the commits they repair, in both repos. Each of the five
    parent commits passes typecheck, eslint and vitest, and prose lint fails only on the four
    files that fail on master. Landed by fast-forward on 2026-12-13, the submodule first.
  - The Degree arrow-key test was added after `uxmodel-undo-runs` landed. It fails with
    `mergeConsecutiveEdits` on.
  - The curve widget's 200 ms path debounce had been holding `whenSettled` past the screen's next
    update pass. Without it, tool_activity.spec.ts clicked Redo before its button re-enabled,
    every run (J84). The test now waits for the button to be enabled.
