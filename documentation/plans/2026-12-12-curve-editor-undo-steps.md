# Curve editor: one undo step per gesture (J99)

## The fault

- A press on the B-spline curve editor runs two undoable tools, so one gesture leaves two steps.
  - On a point: `curve1d.bspline_select_point`, then the modal `curve1d.transform_bspline`.
  - On empty space: `curve1d.bspline_add_point`, then the transform.
- The transform is pushed when it starts, so a press with no movement leaves a step that changes
  nothing.
- What the user sees with the paint app's switch on: a click on the falloff leaves two steps. The
  first Ctrl+Z shows no change and the second removes the point (J99, pinned in
  `playwright/paint/brush_undo.spec.ts`).
- Code: `BSplineCurve._on_mousedown`, `start_transform` and `runTool`, and `BSplineTransformOp`, all
  in `scripts/path-controller/curve/curve1d_bspline.ts`.

## The change

All of it is in the submodule's `curve/curve1d_bspline.ts`. It follows the modal drag rule in
CLAUDE.md: a gesture op that only previews, then one committed op.

- **Selecting is no step.** `curve1d.bspline_select_point` gets `undoflag: NO_UNDO` in its tooldef,
  like other selection state. Selection still rides along inside a curve step, since a step stores the
  whole curve.
- **The transform previews and commits.**
  - `curve1d.transform_bspline` gets `NO_UNDO` in its tooldef.
  - It keeps the curve as the gesture found it (`gestureStart`). The editor takes that snapshot at the
    press, before the add or the select, and `modalStart` takes one if no snapshot was given.
- **On release:**
  - If the curve equals the snapshot (`Curve1D.equals`: points, degree, interpolation, tangents,
    with selection ignored), nothing is committed.
  - `BSplineCurve.equals` allows 1e-5 per point, so a drag shorter than that keeps its move and
    leaves no step. A pointer cannot make one: a pixel is about 3e-3 of the curve.
  - Otherwise the op keeps the result, puts the snapshot back and dispatches
    `curve1d.bspline_commit`. That op's undo restores the snapshot and its exec loads the result.
- **A point added at the press is part of the gesture.** The editor runs the add as `NO_UNDO`, so
  add-then-drag is one step, and one Ctrl+Z removes the point.
- **The commit goes through `BSplineCurve.runTool`,** so it still follows the widget's `toolUndo`.
  With `toolUndo` false it runs as `NO_UNDO`. `runTool` gives every transform op a commit hook that
  routes back through it.
- **On Escape,** the op puts the snapshot back, the added point included, and commits nothing.
- **The curve object is held.** `modalStart` keeps the curve object the datapath names. If the
  datapath comes to name another object during the drag (New, Open or another active brush), the
  moves stop, a release commits nothing, and Escape puts back only the object the gesture edited.
  Without this, Escape loaded the old curve's snapshot into the new one, and a release pushed a
  commit whose undo did the same.
- **A pointercancel (J92, open) is still handled by nothing.** The drag stays modal and its preview
  stays uncommitted until the next press, which ends the drag as a release would: one commit, or
  none if the curve is as the gesture found it.
- **Unchanged:**
  - The preview's per-move `transform` events, so `on_change` fires during a drag exactly as on
    master (the `[0, 1, 2, 2]` test).
  - The widget's `#syncing` guard against the point collapse.

## What other apps see

The change is in the library, so every app that uses `curve-widget-x` (`Curve1DWidget`) or
`BSplineCurve`'s editor sees it:

- A press on a point that does not move it leaves no undo step. Before, it left two: the select and an
  empty transform.
- A drag of a point leaves one step. Before, it left two, and the first undo appeared to do nothing.
- A click on empty space adds a point as one step. A drag after the click moves the new point within
  the same step. Before, the add and the move were separate steps.
- Escape during a drag that began by adding a point now removes the point too.
- Selection changes alone never reach the undo stack.
- The toolpath `curve1d.transform_bspline` no longer appears on the undo stack. `curve1d.bspline_commit`
  appears instead. Code that looks for the old toolpath in the stack would need updating; none in this
  repo does.
- A drag whose curve is replaced mid-gesture leaves no step and does not touch the new curve.
- The curve generators' check params (`mode_in`, `mode_out`, `mode`, `in_mode`) are 1 or 0 in a new
  curve and after `loadJSON`, as a loaded file and a check already made them.
  - `toJSON` now shows numbers where a new curve showed `true`/`false`.
  - Every reader tests them for truthiness, so no curve's shape changes.
  - Binary files are unchanged: the struct always wrote them as floats.
  - The params' declared type was already `Record<string, number>`.

## Tests

- **Library, in `tests/curveToolUndo.test.ts`:**
  - a press and release with no move leaves no step, in both `toolUndo` positions;
  - a drag leaves exactly one step with `toolUndo` true and none with it false;
  - one undo puts the curve back and a redo moves the point again;
  - add-then-drag is one step, and one undo removes the point;
  - a select leaves no step;
  - Escape after an add removes the point;
  - the existing `on_change` counts `[0, 1, 2, 2]` and the collapse tests still pass;
  - a press through `_on_mousedown` on empty space is one step that one undo removes, and a press
    on a point then a drag is one step;
  - a drag whose datapath comes to name another curve commits nothing at release and leaves the new
    curve alone, and Escape then puts back only the curve it edited.
- **Library, in `tests/curveParams.test.ts`:** a new curve's check params are numbers and survive a
  file; a file lacking one gives the default as a number; `loadJSON` turns booleans into numbers.
- **Paint:** the J99 pin is turned into a regression test: one falloff gesture is one Ctrl+Z, and a
  zero-move click on a point leaves no step.
- **Views:** any view the procedure regenerates is updated by it, not by hand.

## Status

Landed on `master` on 2026-12-12 (`7c228f3e`, submodule `60f6f94`).

- [x] 1. Plan.
- [x] 2. Library change and its tests (submodule commit, then the gitlink).
  - The commit op is not exported, so the pathux barrel keeps its names.
  - The commit op's first run fires no `update` event: the curve and its widgets already show the
    result, and the event made the widget call `on_change` twice more at the release.
  - The paint model sorts `curve1d.bspline_commit` with the other curve tools.
- [x] 3. The J99 regression test, and the views.
  - `brush_undo.spec.ts`: the J99 test, the falloff drag test (one step per drag) and the Escape
    test (Escape takes back the press's add) now check the new behaviour.
  - `uxmodel_review_sessions.spec.ts`: the drag pin is now a regression test of one
    `curve1d.bspline_commit` step that one Ctrl+Z takes back.
  - `uxmodel_acceptance.spec.ts` row 11 now lists the commit as an input of the trace.
  - Views regenerated from a full recording from empty trace folders; none changed.
- [x] 4. J99 and J49 marked done in the task list.
- [x] 5. Checks on every commit, and the paint suite at the tip.
- [x] 6. `tools.brush.falloffText` changed at every Open with no change to the falloff, which a
      recording read as `view.fit()` or a gap changing it, depending on timing.
  - A new curve held its generators' check params as `true`/`false`, where a check and a loaded
    file hold 1/0. Fixed in the library (`curve1d_anim.ts`), with `tests/curveParams.test.ts`.
  - A file keeps the generators' numbers at 32 bits, so the Gaussian's deviation 0.3 came back as
    0.30000001192092896. `falloffText` now gives every number at that precision
    (`paint/model/brush.ts`), with a round-trip test in `tests/paint/file.test.ts`.
- [x] 7. Pressure test: review 75, with fresh context, found these, now folded in.
  - The datapath could come to name another curve object mid-drag. Now guarded (The change, "The
    curve object is held"), with two vitest cases that fail without the guard.
  - `SimpleCurveBase.loadJSON` kept booleans, and no test pinned `loadSTRUCT`'s default line. Both
    are fixed, with tests.
  - The vitest cases never went through the press, so they could not catch a lost `gestureStart` or
    an undoable add at the press. Two cases now press through `_on_mousedown`, and each of those
    mutations fails one.
  - The plan did not state the `equals` tolerance, the generator params change, or how J92 interacts;
    it does now.
  - Acceptance row 11 merged two timer wordings into one; each is now checked whole.
- [x] 8. Landed after checks on every commit, each against its own submodule commit.
