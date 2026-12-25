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
    "ToolOp\\.onTick",
    "start_modal|end_modal",
    "toolModalStart",
    "ToolBase\\b",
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
`is_modal` still work, and a later part of the same plan removes them.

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
- A `ToolMacro` refuses a member with a handler for now.

## Save files

Nothing about a gesture is saved, so files load as before.

## Compatibility

No shims.

## Validation

Filled in when the record closes.
