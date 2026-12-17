# A cancelled touch commits nothing

Split out of [stage 5](2026-12-17-paint-app-stage-5.md) (its decision D3) at the owner's request,
and pressure-tested on its own.

Status: **pressure-tested and decided 2026-12-17.** The owner answered Q1 to Q4 the same day. The pressure
test rewrote the fault: it is mostly a modal left stuck, not a cancel treated as a release.

Implemented 2026-12-17 on branch `touch-cancel`. Stages 1 to 5 are done, and one part of item 3
is left for the owner (stage 2).

## The rule

A browser cancels a touch when it takes the gesture over: a scroll it decides to run, a system
gesture, an incoming call. Chrome sends `pointercancel` for a takeover, and `touchcancel` far less
often. Pointer capture can also be lost without either.

**A cancelled pointer ends what it started at once, commits nothing, and puts back what the drag
previewed.** The owner approved the rule on 2026-12-17.

## What happens today

### Class A: the modal stays up, and the next input commits

- In non-pointer mode `pushModalLight` binds a pointer key only when the handler set handles it
  (scripts/path-controller/util/simple_events.ts:637-639), so a native `pointercancel` is never
  heard by a set without `on_pointercancel`. A `touchcancel` lands in a blocking `mouseup`
  handler (:626-652) unless the set has `on_mouseup`.
- Sets that drag through `on_pointerup` with neither handler therefore stay modal after a cancel.
  The next press or release commits wherever it lands:
  - NumSlider's drag (ui_numsliders.ts:783-886): its next `on_pointerdown` calls `cancel(false)`.
  - NumSliderSimpleBase (:1476-1505)
  - every screen tool (FrameManager_ops.ts). AreaResizeTool keeps a stale `start_mpos` and jumps.
  - dock panels (dock_panels.ts:1354, 1406, 1803): a dock drop lands at the next tap.
  - ui_dialog (:92)
- Screen tools all run in non-pointer mode: SplitTool, RemoveAreaTool and AreaDragTool override
  `toolModalStart(ctx?)` and drop `elem` and `pointerId` (FrameManager_ops.ts:348, 472, 1024).
  AreaMoveAttachTool inherits that, losing AreaDocker's pointer id (AreaDocker.ts:202).
  AreaResizeTool and ToolTipViewer are started with none. So the `on_pointercancel ??
on_pointerup` fallback at :101-108 never runs.
- `UIBase.pushModal` passes `undefined, undefined` to `pushPointerModal` (ui_base_modal.ts:57), so a
  widget's pointer id (ui_button.ts:104) never reaches pointer mode.
- When `setPointerCapture` fails, a pointer-mode op falls back to non-pointer mode
  (simple_events.ts:711-748), and joins this class.
- The dock panel header arm (dock_panels.ts:1435-1475) has no `pointercancel` handler, so its
  listeners and capture stay on the title.

### Class B: the cancel commits

- **IconButton** (ui_widgets.ts:700-703): `on_touchcancel` calls `on_mouseup`, which runs
  `onclick()`. A cancelled touch clicks the button.
- **Colour picker hue and sat/val fields** (ui_colorpicker2.ts:333-356, 556-587, 608-652): the write
  happens live, and `on_touchcancel` only pops the modal, so it keeps the value.
- **DragBox** (dragbox.ts:68): the box stays where it was dragged.
- **NumSlider arrow press** (ui_numsliders.ts:701-702): `pointercancel` is wired to release, with
  the comment "a cancelled press ends like a released one".
- **ModalTabMove** (ui_tabs.ts:525-527): tabs swap live, and `on_pointercancel` calls `finish()`.
- **ListBox resize** (ui_listbox.ts:411): `on_pointercancel` keeps the size. Escape restores it.
- **PanZoomPanOp** (ui_panzoom.ts:319): `on_pointercancel` finishes. It has no Escape at all.
- A handler set with `on_mouseup` in non-pointer mode gets `touchcancel` as a mouse-up
  (`make_default_touchhandler`, simple_events.ts:511-587).
- `singleMouseEvent` (simple_events.ts:114-120), a public export, sends `touchcancel` as `mouseup`.
- Outside a modal, UIBase re-sends `touchcancel` as a mouse-up with button 2 (ui_base_init.ts:172-178),
  and every UIBase ancestor re-dispatches it. No listener acting on `button === 2` was found.
- **Check** (ui_widgets.ts:163-167) toggles and writes on `pointerdown`, so a touch that becomes a
  scroll has already toggled it.
- `DomEventTypes.on_touchcancel` is spelled `"touchcanel"` (events.ts:119).

### What already works

An op started from a press runs in pointer mode (`ToolOp.modalStart` → `pushPointerModal`,
toolop.ts:993-1019). A native `pointercancel` reaches `on_pointercancel`, and paint's ops restore.
`playwright/paint/gesture_tables.spec.ts:247-269`, tests/curveToolUndo.test.ts:384-411,
tests/paint/shapes.test.ts:607 and tests/paint/stroke.test.ts:136 pin this. No test pins any
behaviour this plan removes.

## Design

1. **Every modal hears the cancel.** `pushModalLight`, in both modes, binds `pointercancel` and
   `touchcancel` for every handler set, and treats lost capture as a cancel when the modal is
   still live and its pointer had no `pointerup` or `pointercancel` first.
   - The three are folded into one idempotent cancel per modal state, so a handler runs once for
     `pointercancel` then `touchcancel`, or `pointercancel` then lost capture.
   - The cancel goes to the head of the modal stack only. A lower modal hears it when it becomes
     the head, so `popModalLight` is never called out of order (:768-775).
2. **What a cancel calls.**
   - A ToolOp: its `on_pointercancel` if it has one, otherwise `modalEnd(true)`.
   - `modalEnd(true)` ends the modal with nothing committed. It restores only what `_on_cancel`
     undoes: an undoable op whose preview is its own exec. A `NO_UNDO` op (every gesture op, the
     screen tools, PanZoomPanOp) returns early (toolstack.ts:563), so **each op that previews must
     restore in its own cancel path**, as paint's ViewPanOp does (view_ops.ts:305-313).
   - A widget modal: the widget's new optional `on_cancel()`, which puts back the value or position
     from the press and ends the modal. Where a widget has a restore path already, `on_cancel` calls
     it: NumSlider's `cancel(true)`, NumSliderSimpleBase's `end(true)`, ListBox's Escape path.
   - A handler set with neither: the modal is popped and nothing is called (Q1).
   - Never `on_mouseup` or `on_pointerup`.
3. **Pointer ids reach pointer mode.** `UIBase.pushModal` passes its pointer id, and the screen
   tools' `toolModalStart` overrides keep `elem` and `pointerId`. The dead `??` fallback goes.
4. **Snapshots where none exist.** The hue and sat/val fields keep the `hsva` from the press.
   AreaResizeTool keeps the vertex positions, AreaMoveAttachTool `start_pos`, ModalTabMove the tab
   order, the dock frame drag and DragBox their style positions. Escape uses the same restore, since
   today it does not restore in most of these either.
5. **Class B fixes.** IconButton's cancel no longer clicks. The arrow press cancels. PanZoomPanOp
   restores on cancel and gains Escape. `singleMouseEvent` and UIBase's out-of-modal re-send stop
   turning `touchcancel` into `mouseup`. `"touchcanel"` is fixed.
6. **Real-time widgets and undo.** `InteractiveModel.endInteractive(cancelled)`
   (ui_base_datapath.ts:143-149) already lets the widget write the start value back inside the
   drag, and the model may revert the whole drag or keep it as a step that changes nothing. A
   real-time Escape today leaves one such step (2026-12-13-widget-undo-runs.md:35). A cancel does
   the same unless Q2 says otherwise.

## Questions for the owner

- **Q1. Decided: yes.** A modal whose handler set has no cancel path is popped with nothing
  called, rather than left stuck or released.
- **Q2. Decided: yes.** A cancelled real-time widget drag also removes its no-op undo step,
  through the model's revert, so a widget's cancel and a ToolOp's leave the stack alike.
- **Q3. Decided: a pressed state, and the toggle on release.** The owner rejected a splash
  effect. On a press the check box draws its pressed (down) box, and the mark does not change.
  A cancel, which is what a touch that becomes a scroll sends, returns the box to normal with
  nothing written. Release over the box toggles it and writes the value.
  - Every pointer works this way, the mouse included, as a button does: the press shows the down
    state, and the release confirms only while the pointer is still over the box.
- **Q4. Decided: approved as a set.** IconButton no longer clicks on a cancelled touch; the arrow
  press, tab moves, ListBox resize, dock drags and screen drags restore; Escape restores where it
  did not; PanZoomPanOp gains Escape; Check's toggle moves to release for every pointer (Q3).

## Stages

On branch `touch-cancel`, with a branch of the same name in the path-controller submodule.

### 1. Inventory — done

- Every caller of `pushModal`, `pushModalLight` and `pushPointerModal` in scripts/ and paint/: its
  mode, what it previews, what it commits on release, whether it restores on Escape, and how it
  will restore on a cancel. Classes A and B above are the starting list.
- Written into this plan. It decides which sets need `on_pointercancel` and which `on_cancel`.

#### The inventory

P is pointer mode and N is non-pointer mode. "Escape" says what Escape does today.

The modal owners:

- A ToolOp started from a press runs in P, and otherwise in N. ToolOp gains a default `on_cancel`
  that calls `modalEnd(true)`, so an op with its own `on_pointercancel` keeps it.
- The screen tools build their handler set by hand in `ToolBase.toolModalStart`. ToolBase gains
  `on_cancel`, which calls the tool's `cancel()`.
- `UIBase.pushModal` gives a set with no cancel handler one that calls the widget's `popModal`. A
  pop done by simple_events alone would leave `_modaldata` set, and `modalRunning` true.

The entries:

| Entry                                   | Mode                        | Preview          | Release              | Escape                | Cancel                                       |
| --------------------------------------- | --------------------------- | ---------------- | -------------------- | --------------------- | -------------------------------------------- |
| NumSlider drag                          | N                           | value            | commits              | restores              | `cancel(true)`                               |
| NumSlider arrow press                   | no modal                    | the press writes | ends the drag        | none                  | restores the press value                     |
| NumSliderSimpleBase                     | N                           | value            | commits              | restores              | `end(true)`                                  |
| HueField, SatValField (mouse and touch) | N                           | value            | keeps                | keeps                 | Escape and cancel restore the press's `hsva` |
| Check                                   | no modal                    | toggles on press | nothing              | blurs                 | Q3: toggles on release instead               |
| IconButton                              | N                           | pressed look     | touch release clicks | ends                  | ends with no click                           |
| Button                                  | N                           | pressed look     | touch release clicks | ends                  | ends and draws the button released           |
| TextBox editing                         | N                           | none             | none                 | commits or reverts    | ignored, since a finished click started it   |
| ListBox resize                          | N                           | size             | keeps                | restores              | the Escape path                              |
| DragBox                                 | N                           | position         | keeps                | keeps                 | Escape and cancel restore                    |
| Popup title drag (ui_dialog)            | N                           | position         | keeps                | restores              | `finish(false)`                              |
| ModalTabMove                            | P from a press              | tab order        | keeps                | keeps                 | Escape and cancel restore the order          |
| Dock panel drag                         | N                           | ghost and zones  | docks or floats      | cleans up             | `finish(false)`                              |
| Dock frame drag                         | N                           | frame position   | drops on a zone      | keeps the move        | Escape and cancel restore                    |
| Dock grip drag                          | N                           | region size      | keeps                | restores              | `finish(false)`                              |
| Dock header arm                         | no modal                    | none             | releases             | none                  | `pointercancel` and lost capture release     |
| AreaResizeTool                          | N                           | borders          | commits              | commits               | Escape and cancel restore the verts          |
| SplitTool, RemoveAreaTool               | N                           | overlay          | commit on a press    | cancels               | `cancel()`                                   |
| AreaDragTool                            | N                           | boxes            | drops on a box       | ends                  | `cancel()` ends with no drop                 |
| AreaMoveAttachTool                      | P once it keeps its pointer | area position    | drops                | keeps the move        | Escape and cancel restore `start_pos`        |
| ToolTipViewer                           | N                           | tooltip          | per its rules        | ends                  | ends                                         |
| PanZoomPanOp                            | P                           | pan              | keeps                | ends, keeping the pan | Escape and cancel restore the transform      |
| Node editor gesture ops                 | P                           | yes              | commit               | restore               | already restore on `on_pointercancel`        |
| BSplineTransformOp                      | P                           | curve            | commits              | restores              | already restores                             |
| ImageResizeOp, ImageMoveOp              | P                           | yes              | commit               | restore               | already restore                              |
| AsyncGateOp                             | N                           | none             | none                 | ignored               | ignored, since it is an input lock           |
| DataPathSetOp                           | ends inside `modalStart`    | none             | none                 | none                  | cannot be cancelled                          |
| paint's stroke, shape and view ops      | P                           | yes              | commit               | restore               | already restore on `on_pointercancel`        |

Outside the modal stack:

- `singleMouseEvent` gets a `cancel` type fed by `pointercancel` and `touchcancel`.
  DoubleClickHandler listens to it, so a cancelled touch cannot fire its hold-to-double-click.
- The menu wrangler has its own `pointercancel` handler and needs nothing.

### 2. The modal layer — done, except one part of item 3

- Design items 1, 2 and 3, and the `"touchcanel"` spelling, in the submodule and in
  ui_base_modal.ts and FrameManager_ops.ts.
- Unit tests (happy-dom):
  - per class A set: a cancel ends the modal, and a following tap commits nothing
  - a cancel handler runs once for `pointercancel` then `touchcancel`, and for `pointercancel`
    then lost capture
  - a widget modal stacked over a tool modal: the head cancels first, with no out-of-order pop

What was done:

- The tests are in tests/touchCancel/modal.test.ts. Eight of the twelve fail without the change.
  The other four pin guards the change adds: another pointer's cancel, a pen's modal against a
  palm's `touchcancel`, and the lost capture that follows a release.
- In pointer mode a `pointercancel` counts only for the modal's own pointer. A `touchcancel` is
  ignored once the modal's pointer is known not to be a touch, so a palm cannot end a pen stroke.
- The cancel events are left to propagate, since other listeners may hold state for the pointer.
- singleMouseEvent's `touchcancel` and UIBase's out-of-modal re-send went in this stage too.
- ToolTipViewer moved to scripts/screen/tooltip_viewer.ts, in a commit of its own, to keep
  FrameManager_ops.ts under 35 KB.

Left for the owner:

- `UIBase.pushModal` still does not pass the pointer id. Passing it puts Button's press in
  pointer mode, and a captured pointer's `click` fires on the capturing element. A mouse
  released off a button would then click it, which no decided item covers. Button hears a cancel
  in non-pointer mode anyway, so the cancel does not depend on this.

### 3. Widgets — done

- Design items 4 and 5 for widgets, and 6.
- Unit tests per widget: drag, cancel, and the value is back where it started, with at most the
  drag's one step that changes nothing (none if Q2 is yes).
- Re-run tests/widgetUndoRuns.test.ts and tests/numslider_interactive.test.ts.

What was done:

- Each widget in the inventory got the cancel path its row names. The tests are in
  tests/touchCancel/widgets.test.ts, and all fourteen fail without the change.
- The arrow press now listens for its release and its cancel whether or not a model heard of the
  press, since a cancel must take the arrow's write back either way.
- Check toggles on the release over the widget for every pointer (Q3). The press captures the
  pointer, so a release off the widget reaches it and does nothing. The widgetUndoRuns test that
  pressed a check now presses and releases it.
- Q2 needed no new code. A cancel ends the drag through `endPathInteractive(true)`, and a model
  that reverts takes the step back, as the model tests show. On the plain data API there is no
  model to revert, so a cancelled realtime drag leaves the one step that changes nothing, as
  Escape does.

### 4. The screen, dock panels and the pan-zoom container — done

- Design items 4 and 5 for the screen tools, dock panels and PanZoomPanOp.
- Unit tests: each screen tool and dock drag cancelled mid-drag leaves the layout as it was;
  PanZoomPanOp restores on a cancel and on Escape.

What was done:

- AreaResizeTool keeps the screen's verts, size and position from the press. AreaMoveAttachTool
  puts `start_pos` back. Both restore on Escape as well, where Escape used to keep the drag.
- AreaMoveAttachTool started from a tab detach now runs in pointer mode, on document.body.
- The dock frame drag keeps the frame's position. The panel drag and the grip drag call their
  existing `finish(false)`. The header arm disarms on `pointercancel` and on lost capture.
- PanZoomPanOp keeps the view from the press and gains Escape. Enter and Space still end the pan.
- The tests are in tests/touchCancel/screen.test.ts. Seven of the eight fail without the change.
  The split test passes on stage 2 alone, since SplitTool's `cancel()` already split nothing.
- A cancelled AreaMoveAttachTool leaves the area floating, because the float happened before the
  tool started.

### 5. Record — done

- Correct the stale claims: the stage 4 record (2026-12-05-paint-app-stage-4-record.md:207),
  2026-12-04-paint-app-library-notes.md:178 and the integration plan (:135).
- List the faults in section 9 of the paint implementation plan, and add a debugging.md entry for
  the stuck modal.

## Done when

- Typecheck, tests and lint pass at every commit, in path.ux and in the submodule.
- The paint suite passes unchanged.
- Every inventory entry ends on a cancel with nothing committed and its preview put back, or is
  listed with a reason.
