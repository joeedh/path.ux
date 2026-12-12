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
  - Otherwise the op keeps the result, puts the snapshot back and dispatches
    `curve1d.bspline_commit`. That op's undo restores the snapshot and its exec loads the result.
- **A point added at the press is part of the gesture.** The editor runs the add as `NO_UNDO`, so
  add-then-drag is one step, and one Ctrl+Z removes the point.
- **The commit goes through `BSplineCurve.runTool`,** so it still follows the widget's `toolUndo`.
  With `toolUndo` false it runs as `NO_UNDO`. `runTool` gives every transform op a commit hook that
  routes back through it.
- **On Escape,** the op puts the snapshot back, the added point included, and commits nothing.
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

## Tests

- **Library, in `tests/curveToolUndo.test.ts`:**
  - a press and release with no move leaves no step, in both `toolUndo` positions;
  - a drag leaves exactly one step with `toolUndo` true and none with it false;
  - one undo puts the curve back and a redo moves the point again;
  - add-then-drag is one step, and one undo removes the point;
  - a select leaves no step;
  - Escape after an add removes the point;
  - the existing `on_change` counts `[0, 1, 2, 2]` and the collapse tests still pass.
- **Paint:** the J99 pin is turned into a regression test: one falloff gesture is one Ctrl+Z, and a
  zero-move click on a point leaves no step.
- **Views:** any view the procedure regenerates is updated by it, not by hand.

## Status

- [x] 1. Plan.
- [ ] 2. Library change and its tests (submodule commit, then the gitlink).
- [ ] 3. The J99 regression test, and the views.
- [ ] 4. J99 marked done in the task list.
- [ ] 5. Checks on every commit, and the paint suite at the tip.
