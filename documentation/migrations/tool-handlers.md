```json
{
  "name"    : "tool-handlers",
  "plan"    : "documentation/plans/tool-handlers.md",
  "status"  : "open",
  "surfaces": ["api", "modules", "behaviour"],
  "searches": [
    "is_modal",
    "\\bmodalStart\\b",
    "\\bmodalEnd\\b",
    "modal_ctx",
    "modalRunning",
    "modal_running",
    "makeTempLine",
    "makeTempText",
    "resetTempGeom",
    "getOverdraw",
    "drawlines",
    "ModalCTX",
    "ModalContextCls",
    "_on_cancel",
    "_pointerId",
    "_pointerType",
    "_extraPointerIds",
    "toolCancel",
    "has_modal",
    "\\bcurtool\\b",
    "\\bToolMacro\\b",
    "ToolOp\\.onTick",
    "start_modal|end_modal",
    "toolModalStart",
    "ToolBase\\b",
    "AsyncGateOp",
    "\\bDataPathSetOp\\b",
    "\\b(NodeMoveModal|BoxSelectModal|LinkDragModal)Op\\b",
    "\\b(SliderRuler|SliderTrack|MarkingMenu|BSplineTransform|ImageResize|ImageMove)Op\\b",
    "\\b(AreaResize|Split|RemoveArea|AreaDrag|AreaMoveAttach)Tool\\b",
    "\\bToolTipViewer\\b",
    "handOver",
    "claimSecondTouch",
    "PinchViewOp",
    "PanZoomPanOp",
    "\\b(on_?)?(pointer|mouse|touch)(move|up|down|cancel)\\(",
    "\\bon_?(keydown|tick|cancel)\\(",
    "\\bon_extrapointer"
  ],
  "shims"   : []
}
```

# Tool handlers

Input events for a gesture, such as a drag, no longer go to the `ToolOp` that runs it. The op names a
`ToolHandler` class in its `tooldef()`, and the handler receives them. This record is open. Ops with
`is_modal` still work, except inside a `ToolMacro`, and a later part of the same plan removes them.

## Barrel delta

Filled in when the record closes. New names are in [additions.md](additions.md).

## Module delta

Filled in when the record closes.

## What changed

**A gesture's events go to a handler.** The op keeps its inputs, `undoPre`, `exec` and `undo`. The `on_*`
methods and the pointers into the app move to a `ToolHandler`, which writes the op's `inputs` and calls
`apply()`. That runs `op.reexec(ctx)`, which is `exec(ctx)` unless the op overrides it.

```ts
// OLD
class MoveOp extends ToolOp<{ offset: Vec2Property }, {}> {
  static tooldef() {
    return {
      toolpath: "app.move",
      is_modal: true,
      inputs  : { offset: new Vec2Property() },
      outputs : {},
    };
  }
  on_pointermove(e: PointerEvent) {
    this.inputs.offset.setValue(offsetOf(e));
    this.exec(this.modal_ctx!);
  }
  on_pointerup() {
    this.modalEnd(false);
  }
}

// NEW
class MoveOp extends ToolOp<{ offset: Vec2Property }, {}> {
  static tooldef() {
    return {
      toolpath: "app.move",
      modal   : MoveHandler,
      inputs  : { offset: new Vec2Property() },
      outputs : {},
    };
  }
}
class MoveHandler extends ToolHandler<MoveOp> {
  on_pointermove(e: PointerEvent) {
    this.inputs.offset.setValue(offsetOf(e));
    this.apply();
  }
  on_pointerup() {
    this.end();
  }
}
```

**`execTool` takes a fourth argument.** `{ handler }` runs the gesture with a handler you made,
`{ pointers }` starts it with pointers that are already down, and `{ modal: false }` runs the op once from
its inputs. For an op with a handler, `{ modal: false }` replaces `op.is_modal = false`.

**`ToolStack.handOver` takes the next gesture's handler.** `handOver(ctx, from, next, pointers)` is now
`handOver(ctx, from, next, handler, pointers)`. `from` may be a handler or an op with `is_modal`. Pass
`undefined` as `handler` when `next` is an op with `is_modal`.

**The library's pinch and pan are handlers.** `new PinchViewOp(host, pointers)` is now
`new PinchViewOp()` with `new PinchViewHandler(host)`, and `new PanZoomPanOp(panzoom, event)` is
`new PanZoomPanOp()` with `new PanZoomPanHandler(panzoom, event)`. `PinchViewOp.start` and
`PinchViewOp.claimSecondTouch` are called as before.

**The library's other gestures are handlers too.** The constructor arguments and the fields an app
could set move from the op to a handler beside it. The op takes no arguments.

| Before                                     | After                                                                |
| ------------------------------------------ | -------------------------------------------------------------------- |
| `new NodeMoveModalOp(frames, e, view)`     | `new NodeMoveModalOp()`, `new NodeMoveModalHandler(frames, e, view)` |
| `new BoxSelectModalOp(view, e)`            | `new BoxSelectModalOp()`, `new BoxSelectModalHandler(view, e)`       |
| `new LinkDragModalOp(view, e)`             | `new LinkDragModalOp()`, `new LinkDragModalHandler(view, e)`         |
| `new SliderRulerOp(host, e)`               | `new SliderRulerOp()`, `new SliderRulerHandler(host, e)`             |
| `new SliderTrackOp(host, e)`               | `new SliderTrackOp()`, `new SliderTrackHandler(host, e)`             |
| `new MarkingMenuOp(menu, e, rules)`        | `new MarkingMenuOp()`, `new MarkingMenuHandler(menu, e, rules)`      |
| `new ImageResizeOp(widget, e)`             | `new ImageResizeOp()`, `new ImageResizeHandler(widget, e)`           |
| `new ImageMoveOp(widget, e)`               | `new ImageMoveOp()`, `new ImageMoveHandler(widget, e)`               |
| `BSplineTransformOp.gestureStart, .commit` | the same fields of `BSplineTransformHandler`                         |

Start one with `execTool(ctx, op, e, { handler })`. Without a handler of your own, those that need a
press refuse to start. An app that only presses the library's widgets has nothing to change.

**The screen's tools have no op.** `ToolBase` in `scripts/screen/FrameManager_ops.ts` is now
`ScreenTool`, a `ToolHandler` with no op. It applies to an app that extends it or starts
`AreaResizeTool`, `SplitTool`, `RemoveAreaTool`, `AreaDragTool`, `AreaMoveAttachTool` or
`ToolTipViewer` itself. The methods of `Screen` that start them are called as before.

- `tool.start(elem, pointerId)` is `tool.start(ctx, { elem, pointers })`, and `tool.start()` is
  `tool.start(ctx)`. `toolModalStart` is gone; override `start`.
- `tool.finish()` is `tool.end()`, and `tool.cancel()` is `tool.end(true)`.
- A subclass puts its changes back in `restore()`, and does its work after the input is given back in
  `finish(cancelled)`.
- `_finished` and `modaldata` are gone. Read `tool.ended` and `tool.running`. `SplitTool.done` and
  `RemoveAreaTool.done` were booleans; `done` is now a promise.
- They have no `tooldef()`, so they have no toolpath such as `screen.area.split`. None was registered.

**`AsyncGateOp` is `AsyncGateHandler`.** `new AsyncGateOp().init(delegate, label, message, cb)` followed
by `modalStart(ctx)` is now `new AsyncGateHandler().run(ctx, delegate, label, message, cb)`, which
answers with what `cb` returned.

**`DataPathSetOp` is not modal.** The write of a bound widget (`app.prop_set`) runs as any op with no
gesture does.

- `execPre` and `execPost` run for it, and `onExecError` receives the phase `exec` where it received
  `modalStart`.
- It no longer takes the input for the length of the write, so `modalstack` and
  `toolstack.modal_running` do not change. Its tool-activity events carry `modal: false`.
- A subclass that overrides `modalStart` overrides `exec` instead. The op keeps the locked context
  that `undoPre` receives, so a subclass that overrides `undoPre` calls `super.undoPre(ctx)`.
- A write that throws no longer saves its inputs as defaults.

**A `ToolMacro` runs the gestures of members that have a handler.** `add` throws for a member with
`is_modal`, so convert the op before you update. A macro is still started with
`execTool(ctx, macro, event)`.

- `ToolMacro.modalStart`, `has_modal` and `curtool` are gone. `toolstack.gestureOf(member)` is the
  handler of the member whose gesture is running, and `toolstack.gestureOf(macro).done` settles when the
  whole macro has ended.
- `gestureOf(macro).end(true)` cancels the macro and undoes every member that ran, unless the macro has
  `NO_UNDO`.
- `macro.ranTools` lists the members that ran.

**`IToolStack` has a new member**, `gestureOf(op)`. A class that implements the interface without extending
`ToolStack` adds it.

## Mechanical rewrites

- None so far.

## Semantic changes

These apply to an op with a handler. An op with `is_modal` behaves as before.

- An op that did something else in `exec` while `modalRunning` was true does it in `reexec`. After the
  gesture, the model must be as one `exec` over the final inputs would leave it.
- `toolstack.gestureOf(op)` answers whether the op's gesture is running. `op.modalRunning` is not set.
- A cancelled gesture does not save its inputs as defaults.
- A gesture that ends without ever calling `apply()` leaves no undo entry.
- A throw from `apply()` after the start cancels the gesture and undoes the op. `onExecError` hears it with
  the new phase `reexec`, or `finish` for one from the op's `finish`.
- All of a handler's `start` runs inside the toolstack's lock, so `start` may not await a call on the
  toolstack.

These apply to a `ToolMacro` that has a member with a gesture:

- Every member runs inside the toolstack's lock, so none may await a call on the toolstack. This was so
  only for a macro with no modal member.
- Cancelling a member's gesture undoes that member and ends the macro. The members after it do not run,
  where they used to. The members before it stay as the macro's undo entry, or the macro leaves the
  stack if there were none.
- Undo, redo and a rerun cover only the members that ran. The last-tool panel leaves out the inputs of
  the others, and those inputs are not saved as defaults.
- A macro inside another ends both when a gesture in it is cancelled.
- A member that throws ends the macro. The members that ran before it stay as its undo entry.
  `execTool` rejects if the throw came before the first gesture had started. The macro used to stay
  running for good after some of these throws, with `toolstack.modal_running` true.
- If another op was pushed during a member's gesture, the macro ends after that gesture.
- In tool-activity events, a cancelled member ends as `cancelled`, where it ended as `ran`.
- `onGestureStart` and `onGestureEnd` are called for the macro and for each member's gesture.

## Save files

Nothing about a gesture is saved, so files load as before. That includes which members of a macro ran: a
macro loaded from a file undoes and redoes all of its members.

## Compatibility

No shims.

## Validation

Filled in when the record closes.
