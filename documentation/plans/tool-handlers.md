# Tool handlers

A modal tool today is one object with two jobs. It is a headless `ToolOp` (inputs, `exec`, `undo`),
and it is an event handler that rewrites the op's inputs and runs it again. This plan separates
them. `ToolOp` goes headless, and a new class, `ToolHandler`, receives the events. A handler may be
bound to an op or have none. A macro's modal steps become a handler that starts its members'
handlers in turn.

Depends on [`migration-records.md`](migration-records.md) stages 1 to 3: stage 1 here opens a
record, and stage 6 runs `migration plan`. Lands after
[`property-categories.md`](property-categories.md) has closed its record, since one structural
record is open at a time and both plans edit `toolop.ts`.

Reworked on 2026-12-23 against `b18da7de`. § Review against the code lists what changed from the
version of 2026-09-19. In this plan `pc` stands for `scripts/path-controller`.

## Context

### The modal core

- `ToolOp` (`pc/toolsys/toolop.ts`) extends `events.EventHandler`. `modalStart` pushes the op itself
  onto the event modal stack, through `pushPointerModal` when it has a pointer id and `pushModal`
  when it has none.
- Every `ToolOp` carries modal-only state: `is_modal`, `modal_ctx`, `modalRunning`, the `ModalCTX`
  generic parameter, `_pointerId`, `_pointerType`, `_extraPointerIds`, `_overdraw`, `drawlines`,
  `makeTempLine`, `resetTempGeom`, `getOverdraw`, `_promise`, `_accept`, `_reject`, `_on_cancel`,
  default `on_keydown`, `on_cancel` and `on_tick` methods, `pushModal` and `popModal` stubs that
  throw, and an unused `toolCancel`. A module-level `modalstack` serves the static `ToolOp.onTick`.
- `ToolStack._execTool` pushes the op (unless `NO_UNDO`), runs `undoPre`, and branches on the
  instance's `is_modal`. The modal branch installs `_on_cancel`, copies the pointer id and type from
  the event and calls `modalStart` inside the lock, without awaiting the promise it returns. The
  lock is released as soon as `modalStart` returns, so a gesture can commit another tool before it
  ends.
  - `execTool` therefore resolves when the gesture has started, not when it ends.
  - A synchronous throw from `modalStart` is reported to `onExecError`, rolls the push back and
    rejects `execTool`. Paint uses this to refuse a stroke.
  - A cancel queues an undo. It runs only if the op is still at the head, and it restores the redo
    entries that the push displaced.
- `modalEnd` always calls `saveDefaultInputs`, including for a cancelled gesture.
- `ToolStack.handOver` cancels one modal op and starts another with the same pointers. It waits for
  the cancel's undo and handles a finger that lifts in between.
- `ToolStack.modal_running` is the live flag. `ToolStack.modalRunning` is a number that is only ever
  set to 0. `modal_running` is one boolean, so an inner gesture that ends clears it while an outer
  one still runs.
- `pushModalLight` (`pc/util/simple_events.ts`) looks each event name up as `k`, `on` + k and `on_`
  - k, and tests whether the method exists.
  * An existing handler makes it call `preventDefault` and `stopPropagation`, so a base class that
    defined empty `on_*` methods would swallow events.
  * A cancelled pointer goes to `on_pointercancel`, then `on_touchcancel`, then `on_cancel`.
  * It also reads `letTouchScroll` and the `on_extrapointer*` callbacks (`extra_pointers.ts`).
- Tool-activity tracking (`pc/toolsys/activity.ts`) reports each tool's start, stage and end,
  whether it is modal, and which tool holds the input. The UX recorder and `whenSettled` depend on
  it.
- `ToolMacro.modalStart` runs its headless members inline and chains each later step on the previous
  modal member's promise.
  - Its members' steps run without the toolstack's lock.
  - Cancelling a modal member does not stop the macro, and the remaining members run.
  - `undo` reverses every member and `redo` runs every member, whether or not they ran the first
    time.
  - Two faults leave a macro running for good (`documentation/toolsystem.md` § A macro that never
    ends, pinned by `tests/toolMacroFaults_pinned.test.ts`).
- Nothing modal is serialized. `ToolOp.STRUCT` holds inputs and outputs, and `ToolMacro.STRUCT` adds
  `tools` and `connectLinks`.

### The modal ops there are

- **One bound, undoable gesture in this repository**: `StrokeOp` (`paint/ops/stroke.ts`).
  - It draws incrementally. Each move appends to `inputs.points` and places dabs for the new points
    only.
  - `exec` runs the whole stroke at once, and only tests use it. `redo` restores tiles.
  - It places the first dab from `modalStart`, which is also where it refuses.
- **Previews with a toolpath and `NO_UNDO`**, which commit through a second op:
  - Library: `gesture_ops.ts` (three), `PanZoomPanOp`, `PinchViewOp`, `markdown_image.ts` (two),
    `BSplineTransformOp` (`curve1d_bspline_ops.ts`), `SliderRulerOp` and `SliderTrackOp`
    (`numslider/ops.ts`), `MarkingMenuOp`.
  - Paint: `ViewPanOp`, `CornerDragOp`, and `CreateShapeOp`, `PickDragOp` and `BoxSelectOp` with
    their bases in `shape_gestures.ts`.
- **Tools that never touch the toolstack**: the four modal tools in `FrameManager_ops.ts` and
  `ToolTipViewer`, which start through `ToolBase` and `toolModalStart`; and `AsyncGateOp`
  (`delegate.ts`), an input lock that `nodegraphview.ts` starts by calling `modalStart` itself.
- **Not a gesture**: `DataPathSetOp` (`controller_ops.ts`) is `is_modal` with a `modalStart` that
  runs `exec` and ends at once.
- Hotkeys and scripts start tools with no event, by toolpath. `ViewPanOp` is one that supports it.

### What reads a gesture's toolpath or its op

- Paint's `NOT_EDITS` (`paint/core/toolstack.ts`) lists `panzoom.pinch`, `numslider.ruler`,
  `numslider.track` and `ui.marking_menu` by toolpath. The view commands are marked by a static on
  the op class.
- Paint's `toolSorts` (`paint/uxmodel/declarations.ts`) names every gesture's toolpath and says why
  it is registered.
- Tool-activity events and the recorder name the running gesture by toolpath.
- `canRun` belongs to the op class. Some implementations read the instance: `ViewPanOp` reads
  `host`, `PickDragOp` reads `shape` and `CornerDragOp` reads `target`.
- `markEdits` (`paint/core/toolstack.ts`) replaces `exec`, `modalStart` and `modalEnd` on each op
  instance, so that a withdrawn gesture puts back the document's edited flag.
- `paint/uxmodel/gesture_probe.ts` replaces `StrokeOp.prototype.modalStart`, `on_pointermove` and
  `on_keydown`, and `BoxSelectOp.prototype.releaseFacts`, to plant faults.

### Consumers

- webgl-app-framework (checked at `ce62982e`) has 13 files with `is_modal: true` outside vendored
  copies, 7 of them under `addons/`. Its shapes are the ones this plan has to serve:
  - `TranslateOp` writes one input and calls `exec`, which computes from cached start data, so
    running it again needs no undo. When the proportional radius changes, `updateTransData` puts the
    points back, rebuilds the start data and calls `undoPre` again. The op's drawing code reads the
    same data.
  - The sculpt and paint strokes are incremental, as `StrokeOp` is.
  - The litemesh and leafmesh extrude tools build a macro of a geometry op and a `TranslateOp`. They
    depend on the geometry op surviving a cancelled grab.
  - `exec` bodies branch on `modalRunning` to tell a gesture's re-run from a headless run.
  - `editor_base.ts` calls `ToolOp.onTick()`, and `autosave.ts` reads `toolstack.modal_running`.
- fairmotion and noise_fractal_stuff are pinned to a path.ux from before `toolstack.ts` existed.
  Their move to this version is a larger job that this plan does not cover. visualnovel has no modal
  tools.

## Goals

- `ToolOp` holds no event state and no pointers to app state.
- One class receives gesture events, whether or not an op or an undo entry stands behind it.
- An op can be driven by a gesture, a hotkey, a macro or a test through the same inputs.
- A cancelled or failed macro step leaves an undo entry that matches what ran.

## Non-goals

- Widget modals that are not tools, such as the ones in `ui_textbox.ts`, `ui_listbox.ts`,
  `dragbox.ts`, `dock_panels.ts` and `ModalTabMove`. They keep using `events.EventHandler` and
  `pushModal`, which stay.
- Toolmodes. The library gets no base class for them: paint has its own layer, and
  webgl-app-framework does not need one (the owner, 2026-12-23).
- Changing the node editor's DOM listeners.
- The race in which a quick tap lifts before the gesture starts. `MarkingMenuOp` and the slider ops
  handle it with `liftedEarly`, which moves to their handlers unchanged.
- Compatibility shims.

## Decisions

Decisions kept from the first version:

- `ToolOp` holds no event state and no pointers to app state, ever.
- A handler changes the model only by writing its op's `inputs` and calling `apply()`. It may read
  the op's public state, which webgl's transform handlers need for drawing. The toolstack tells the
  op when the gesture ended, through an optional `finish(ctx, cancelled)`.
- `apply()` defaults to `exec` alone. An op that needs something else for a repeated run overrides
  `reexec(ctx)`.
- `op.handlerClass()` decides whether a tool starts a gesture. It is an instance method that returns
  `tooldef().modal` by default. An event being present does not decide it, because hotkeys start
  gestures with no event.
- A gesture bound to an op on the undo stack may not commit another tool. An op-less gesture or one
  whose op is `NO_UNDO` may.
- Cancelling a modal member of a macro reverses that member and ends the macro there. The members
  that ran before it stay applied, as one undo entry.
- The temp geometry (`makeTempLine`, `makeTempText`, the overdraw) moves to a path.ux mixin. The
  rest lives in path-controller.

Decisions changed or added by the rework:

- **A gesture that has a toolpath keeps a `ToolOp`.** The first version turned every library preview
  into an op-less handler. That would drop its toolpath, and § What reads a gesture's toolpath or
  its op lists what needs one. Each preview becomes a small `NO_UNDO` op (toolpath, `uiname`,
  `canRun`, `modal`) and a handler with the gesture's code.
- **Op-less handlers start themselves.** The tools that never touch the toolstack have no toolpath
  that anything reads, and some run where there is no toolstack. `handler.start(ctx, …)` starts one,
  so the toolstack gets no `startHandler`.
- **`apply()` is synchronous when the toolstack is free.** A stroke must show its dab in the frame
  of the move that made it, and existing tests read the model straight after a move.
- **`start` runs inside the lock and is awaited there**, so that a refusal still rolls the push back
  and rejects `execTool`. Today only the synchronous part of `modalStart` runs inside it.
- **A cancelled gesture does not save its inputs as defaults.**

## Design

### `ToolOp`

- Loses the `EventHandler` base, every modal member listed in § The modal core, the `ModalCTX`
  parameter and the module-level `modalstack`.
- `tooldef().is_modal` becomes `tooldef().modal?: ToolHandlerClass`. `toolop.ts` imports the handler
  type with `import type` only, so the two modules form no runtime cycle.
- Gains three methods:
  - `handlerClass()` returns the handler class to start, or `undefined` for a headless op.
  - `reexec(ctx)` defaults to `exec(ctx)`.
  - `finish?(ctx, cancelled)` cleans up or completes the op when a gesture ends. It may return a
    promise, which holds the lock until it settles.
- **The contract of `reexec`**: make the model match the current inputs, given that earlier values
  of the inputs may already have been applied in this gesture. After `finish(ctx, false)`, the model
  is the same as one `exec` over the final inputs would give. The three known shapes meet it like
  this:
  - An op that computes from cached start data uses the default. `TranslateOp` overrides `reexec`
    for one case: when the proportional radius differs from the one it last ran with, it puts the
    points back, rebuilds the start data and takes its undo snapshot again before it runs.
  - An incremental op, such as `StrokeOp`, overrides `reexec` to begin once and then place the
    points not yet placed. Its `exec` begins, places every point and finishes. Its `finish`
    completes the undo tiles when the gesture was not cancelled.
  - An op that must reverse its partial effect first overrides `reexec` to undo and then run.
- `reexec` and `finish` receive the gesture's unlocked context, as gesture re-runs do now. `undoPre`
  receives the locked one.

### `ToolHandler`

```ts
interface GestureStart {
  event?: PointerEvent;
  /** The pointers the gesture holds; the first is its own. Overrides `event`. */
  pointers?: HandedPointer[];
  /** The element that captures the pointer. Defaults to the screen. */
  elem?: Element;
}

interface GestureResult {
  cancelled: boolean;
  error?: unknown;
}

class ToolHandler<
  Op extends ToolOpAny | undefined = undefined,
  CTX extends ContextLike = ContextLike,
>
  extends events.EventHandler
{
  ctx: CTX | undefined; // set from start to end
  op: Op;
  readonly running: boolean; // from start until the last ending step
  readonly cancelled: boolean;
  readonly done: Promise<GestureResult>; // never rejects
  ownPointer: { id: number; type: string } | undefined;
  extraPointerIds: number[];

  get inputs(): NonNullable<Op>["inputs"]; // throws without an op
  start(ctx: CTX, how?: GestureStart): void | Promise<void>;
  apply(): void; // throws without an op
  end(cancelled?: boolean): void;

  on_keydown(e: KeyboardEvent): void; // Enter and Space end, Escape cancels
  on_cancel(e?: Event): void; // ends as cancelled
}
```

- It lives in a new module, `pc/toolsys/toolhandler.ts`. `toolop.ts` and `toolstack.ts` are 34 KB
  and 31 KB, close to the 35 KB limit, so the code that starts and ends a gesture for the toolstack
  goes in a second new module that the barrel does not export.
- **The other `on_*` methods are declared as optional types only**, by interface merging, along with
  `ExtraPointerHandlers` and `letTouchScroll`. The base class defines no empty methods, because
  `pushModalLight` treats a defined method as one that consumes the event.
- An `on_*` method may return a promise, which tracking counts as it does now. Any other return
  value is ignored, except that `on_extrapointerdown` returns `true` to claim a pointer.
- **`start`** in the base class sets `running`, pushes the handler on the event modal stack and
  captures the pointers. A subclass does its checks before calling `super.start` and its first
  `apply()` after. `StrokeOp`'s handler, for example, asks whether the stroke is refused before
  `super.start`, so that a refusal comes before the press is reported and the input is taken.
- **`end`** may be overridden. It gives the input back at once, and § The toolstack lists the steps
  that follow. A second call does nothing. A call from within `start` is allowed, and `end(true)`
  before `super.start` is how a handler declines to start without an error.
- The handler's pointer fields must not have names that start with `pointer`. When a capture fails,
  `pushModalLight` renames every such key of the handler to `mouse…` and clears the original.
- `onTick` is a static on `ToolHandler` that calls `on_tick` on every running handler that has one.
  It replaces `ToolOp.onTick`.
- **App pointers live on the handler.** `ctx` is dropped after the last ending step. A handler that
  runs a command after `end` returns keeps its own reference first, as `shape_gestures.ts` does now.
  A subclass clears its own app pointers in its `end`, which is the rule that `toolop.ts` states for
  ops today.
- **A handler class can be constructed with no arguments**, since a hotkey starts a gesture by
  toolpath. Its `start` then finds the host through `ctx`, or refuses by throwing.
- A handler that needs its host passed in is built by the caller and given in the options (§ The
  toolstack).
- A handler commits another tool with `ctx.toolstack.execTool`, before it calls `end(false)`, as the
  previews do now. Nothing stops a gesture bound to an op on the undo stack from doing so, but its
  cancel then finds another op at the head and only warns, as today.

### The toolstack

- `execTool(ctx, op, event?, options?)` with `options: { handler?, pointers?, modal? }`. The first
  three parameters are unchanged, so existing calls still compile.
  - `modal: false` runs the op headless. It replaces the `op.is_modal = false` that tests and webgl
    write.
  - `handler` is a constructed handler to use in place of `new (op.handlerClass())()`. Passing one
    for an op with no handler class throws.
- **The lock can be claimed synchronously.** `locked` alone does not say that the toolstack is free,
  because a waiter owns the next turn before it sets the label. Free means `!locked` and
  `lockQueueLength === 0`. An internal `claim(label)` succeeds only then, and sets `_lockTail`, the
  label and the activity lock count together. If the work it covers returns no promise, the claim is
  released before anything else can run. If it returns one, the claim holds until that settles.
- **Starting**: push the op unless `NO_UNDO`, run `undoPre`, make the handler and set its `op`, call
  `onGestureStart`, then await `handler.start` with the gesture's unlocked context. All of this is
  inside the lock. `execTool` resolves when `start` has finished.
  - If `start` throws, the toolstack gives the input back if it was taken, reports the error to
    `onExecError` with the phase `modalStart`, rolls the push back, calls `onGestureEnd` as
    cancelled and rejects.
  - If `start` declined, the push is rolled back, `onGestureEnd` is called as cancelled and
    `execTool` resolves.
  - An `end` from inside `start` queues its ending steps behind `execTool`'s region, unless they
    need no lock.
  - `start` may not await a toolstack call, which would wait on the lock it is inside. The same goes
    for a macro's members up to its first gesture.
- **`apply()`** asks the toolstack to run `op.reexec(ctx)`.
  - Inside `start` it runs at once under the lock that `execTool` holds, which then also waits for a
    promise it returns.
  - Otherwise it runs at once if the lock can be claimed. A claim for `apply` does not move
    `revision`, so `canRun` buttons are not asked again on every move.
  - If the lock cannot be claimed, the op is marked as due, and `reexec` runs once when the lock is
    free. Later `apply()` calls before then add nothing, since the inputs already hold the newest
    values.
  - A throw inside `start` passes to `start`'s caller. A later throw is reported to `onExecError`
    and ends the gesture as cancelled, with the error in `done`. Today such a throw goes to the
    console and the gesture continues with a half-applied change.
  - If the undo entry is no longer at the head, `reexec` is skipped with a warning, so that it
    cannot change the model underneath a newer step.
- **Ending** has two parts. `end` gives the input back and records `cancelled`. Then the ending
  steps run in one region: at once if the lock can be claimed, and queued under the lock if not. The
  steps for a `NO_UNDO` op with no `apply` due need no lock and always run at once, so a preview
  that has just dispatched its commit does not wait for it.
  - Until the last step the handler is still `running`, and `gestureOf` still returns it. An input
    that `finish` or a due `reexec` writes therefore does not make the last-tool panel rerun the op.
  - Steps when not cancelled: run a due `apply`; `finish(ctx, false)`; `saveDefaultInputs`; clear
    `__memsize`; report the activity end; `touch()`. If `apply` never ran, the entry is popped and
    the redo entries it displaced are restored, provided it is still at the head, because its undo
    step would do nothing.
  - Steps when cancelled: drop a due `apply`; `finish(ctx, true)`; report the activity end; undo and
    pop the entry and restore the redo entries, only if it is still at the head. A `NO_UNDO` op has
    nothing undone, so its handler puts its own preview back.
  - A throw from a due `apply` or from `finish(ctx, false)` switches to the cancelled steps, and the
    activity event ends as `threw`. A throw from `finish(ctx, true)` is reported and the undo still
    runs.
  - `onGestureEnd` is called and `done` settles after the last step, the cancel's undo included.
- **Two overridable hooks** replace paint's patching of op instances: `onGestureStart(op, handler)`
  and `onGestureEnd(op, handler, cancelled)`. The second is called once for every call of the first.
  During the cancel's undo, `gestureOf(op).cancelled` is true, which is how paint's patched `undo`
  knows not to count that undo as an edit.
- **State**: the toolstack keeps the handlers it started, innermost last. `activeHandler` is the
  last of them, and `gestureOf(op)` returns the running handler of one op. They replace
  `modal_running` and `ToolOp.modalRunning`. `reset()` forgets the running handlers and does not end
  them, as now. Op-less handlers do not appear, as their ops did not set `modal_running`.
  - `ui_lasttool.ts` uses `gestureOf(tool)`. Asking `activeHandler` there would be wrong, because
    dragging a slider in that panel is itself a gesture.
- `handOver(ctx, from, next, handler, pointers)`: `from` is the running handler, `next` the op to
  start and `handler` the handler for it. The rest is as today. It answers false if a finger lifted
  before `handler` had the pointers, and otherwise `handler.running`. `claimSecondTouch`, in the
  library and in paint, takes a handler in place of an op.

### Tool activity

- An event's `modal` is true when a handler will be started: the op has a handler class and
  `options.modal` is not false.
- `toolHoldsInput` is called when a bound handler takes and gives back the input,
  `toolStage(id, "modal")` when its handler is made, and `toolEnd` or `toolThrew` as one of the
  ending steps, before a cancel's undo, as today.
- A pending asynchronous `reexec` keeps `whenSettled` waiting.
- A cancelled macro member is reported as `cancelled`. Today it is reported as `ran`.
- `commandFacts` (`scripts/uxadapter/commands.ts`) reads `tooldef().modal`.
- `DataPathSetOp` runs headless, so `app.prop_set` events carry `modal: false`.

### Macros

- `ToolMacro.handlerClass()` returns `MacroHandler` if any member has a handler class. The generated
  type class (`_getTypeClass`) sets `modal` by the same rule, where it reads only the first member
  now.
- **`MacroHandler` takes no input itself.** Its `start` does not call `super.start`, and only sets
  `running`. If it captured the pointer as well, the end of a member's gesture would release that
  capture and cancel the macro.
- **`MacroHandler.start`** calls `loadDefaults(false)`, runs headless members up to the first one
  with a handler class, runs that member's `undoPre` and starts its handler. It awaits each step,
  inside the lock that `execTool` holds. Members' handlers start with no pointer of their own and
  hear every pointer, as today, because the press may have lifted while an earlier member ran.
- `gestureOf(macro)` returns the `MacroHandler`, `gestureOf(member)` the member's handler, and
  `activeHandler` the member's handler while one runs.
- When a member's gesture ends uncancelled, the macro makes the member's connections and runs the
  following steps in a protected region of the toolstack, up to the next member with a handler or
  the end.
- When a member's gesture is cancelled, the toolstack calls the member's `finish(ctx, true)` and
  then its `undo`, unless it is `NO_UNDO`. The macro ends there and is not cancelled itself.
- A member's handler applies, finishes and undoes through the member op, and the macro is the entry
  on the undo stack. The toolstack's head check uses the macro.
- **The macro counts the members that ran.** `undo`, `redo`, `rerun` and `replay` cover only those
  members. If none ran, the entry is popped. A gesture member that ended uncancelled counts as run
  even if it never applied, such as a pick that only sets up the next member. The rule that pops an
  entry that never applied is not used for macros. The count is not saved, since `STRUCT` output
  does not change; a macro loaded from a file runs in full, as now.
- The last-tool panel leaves out the inputs of members that did not run, since a rerun skips them.
- **A member that throws ends the macro.** `done` carries the error and the activity event ends as
  `threw`. Members that ran before it stay on the stack as the macro's entry, and a throw during
  `start` still rejects `execTool`. This fixes both faults that `toolMacroFaults_pinned.test.ts`
  pins, and the test then asserts the fixed behaviour.
- A headless macro whose member throws is unchanged: the toolstack drops it.
- `ToolMacro.modalStart`, `has_modal` and `curtool` go.

### Converting an op

- `is_modal: true` becomes `modal: XHandler`.
- The `on_*` methods, the `modalStart` and `modalEnd` overrides and the app pointers move to
  `XHandler`. It writes `this.inputs` and calls `this.apply()`. `modal_ctx` becomes the handler's
  `ctx`.
- The part of `exec` that ran only when `modalRunning` was true becomes `reexec`, and op-side
  cleanup in `modalEnd` becomes `finish`.
- Instance data that `canRun` reads becomes an input marked `ignoreLastValue()`, such as the shape
  ids of `PickDragOp` and `CornerDragOp`. App pointers that it reads are looked up through `ctx`,
  such as `ViewPanOp`'s host through `ctx.canvas`.
- A tool with no toolpath that anything reads becomes an op-less handler. One whose caller needs a
  result keeps it in a field, since `done` carries only how the gesture ended. `AsyncGateOp` is one.
- A headless run that sets `modal_ctx` on the op, as webgl's sculpt op does in two places, uses the
  context that `exec` receives.

### Migration record

- `documentation/migrations/tool-handlers.md`. Surfaces: `api`, `modules` and `behaviour`. `struct`
  is not one, because nothing modal was ever serialized. New names go in `additions.md` by the rule
  in `migration-records.md`.
- `behaviour` entries:
  - `reexec` replaces the `modalRunning` branch in `exec`.
  - A tool with no handler class cannot be started as a gesture.
  - A cancelled gesture no longer saves its inputs as defaults.
  - A gesture that ends without ever applying leaves no undo entry.
  - A throw from a re-run cancels the gesture.
  - A macro's members run inside the toolstack's lock when it has a modal member too, so they may
    not await a toolstack call.
  - Cancelling a macro member ends the macro, and undo and redo cover only the members that ran.
  - `DataPathSetOp` runs headless, so `execPre` and `execPost` run for it and a throw is reported
    with the phase `exec`.
- Searches: `is_modal`, `\bmodalStart\b`, `\bmodalEnd\b`, `modal_ctx`, `modalRunning`,
  `modal_running`, `makeTempLine`, `makeTempText`, `resetTempGeom`, `getOverdraw`, `drawlines`,
  `ModalCTX`, `ModalContextCls`, `_on_cancel`, `_pointerId`, `_pointerType`, `_extraPointerIds`,
  `toolCancel`, `has_modal`, `ToolOp\.onTick`, `start_modal|end_modal`, `toolModalStart`,
  `ToolBase\b`, `handOver`, `claimSecondTouch`, and inside a class that extends `ToolOp`:
  `\b(on_?)?(pointer|mouse|touch)(move|up|down|cancel)\(`, `\bon_?(keydown|tick|cancel)\(` and
  `\bon_extrapointer`.

### Reverting

- Stages 1 to 3 keep `is_modal` and `modalStart` working for ops, so each can be reverted while the
  later ones have not landed. Stage 3 ends support for old-form modal members inside a macro. Stage
  4 removes the old form.
- The rule for `apply()` is the hardest to change once consumers have written to it. Running `exec`
  alone is what existing gestures do. Undoing first by default would make an incremental op repeat
  the whole stroke on every move.

## Stages

- Each stage is a path-controller commit and the path.ux commit that bumps and adapts to it. Both
  pass `typecheck`, `test`, `test:tracked` and `lint:check`.
- A stage that touches paint also passes `pnpm run uxmodel` and `playwright/paint`. Whoever does it
  reads the UX model guide first.
- Tests that use a changed surface are updated in the stage that changes it.

1. **The handler and its first users.** Opens the record.
   - `BSplineTransformOp.finish(cancel)` is renamed first, since it does not fit the new
     `ToolOp.finish`.
   - `ToolHandler`; `handlerClass`, `reexec` and `finish` on `ToolOp`; the start options, `apply`,
     `activeHandler`, `gestureOf`, the two hooks and the new `handOver` on the toolstack; tool
     activity for handlers; the temp-geometry mixin in path.ux.
   - `_execTool` asks `handlerClass()` first and falls back to the instance's `is_modal`. The fourth
     parameter is added to `IToolStack.execTool` too. `modal_running` covers both kinds until
     stage 4. `handOver` and `claimSecondTouch` accept either kind until then.
   - `ToolMacro.add` refuses a member with a handler class until stage 3. No macro in this
     repository has a modal member outside the tests.
   - Converted: `StrokeOp`, the bound incremental case; `PinchViewOp`, for `pointers` and
     `handOver`; `PanZoomPanOp`, the plain preview.
   - Paint's `markEdits` uses the hooks for a handler gesture. The `exec` it patches must not count
     a mark when it runs as part of the op's own gesture, or a withdrawn gesture would not put the
     flag back. The `StrokeOp` faults that `gesture_probe.ts` plants move to the handler. Three of
     them delay the start, and will hold the lock while they wait.
   - What `StrokeOp` needs with it: `runTool` and `runGesture` in `canvas_editor.ts` and `GestureOp`
     in `toolmode.ts` accept a handler beside the op, `paint_mode.ts` sets `host` and `press` on the
     handler, `buildtools/paint-desktop-files.mjs` and the tests that set `is_modal = false` pass
     `{ modal: false }`.
   - `ui_lasttool.ts` asks `gestureOf(tool)` as well as `tool.modalRunning`.
   - New tests use small ops for what no op here has: a re-run computed from start data, an override
     that undoes first, a `reexec` that returns a promise, one that throws, an `apply` while the
     lock is held followed by an end and by a cancel, an end and a hand-over while a `reexec` is
     pending, a `finish` that writes an input, one that throws, a `start` that declines, and a
     gesture that never applies.
2. **The remaining gestures.**
   - Library previews: `gesture_ops.ts`, `markdown_image.ts`, `BSplineTransformOp`, the slider ops
     and `MarkingMenuOp`. `numslider/panel.ts` and `marking_menu.ts` set `liftedEarly` on the
     handler, and read `handler.running` to decide it. `MarkingMenuOp`'s private `start` field needs
     another name on its handler.
   - Op-less: `AsyncGateOp`, `ToolTipViewer` and the `FrameManager_ops.ts` tools. `ToolBase` and
     `toolModalStart` go.
   - Paint: `ViewPanOp`, `CornerDragOp` and the `shape_gestures.ts` ops.
   - `DataPathSetOp` headless, in a commit of its own. `modalStart` keeps a locked context in
     `__ctx`, which `foldFrom`, `undoPre`, `undo` and `exec` read. `undoPre` keeps the locked
     context it receives there instead, since `foldOrExec` passes `foldFrom` an unlocked one.
     `pnpm run uxmodel --traces` runs after it.
3. **Macros.** `MacroHandler`, the count of members that ran, and `_getTypeClass`; `modalStart`,
   `has_modal` and `curtool` removed; `toolMacroFaults_pinned.test.ts` asserts the fixed behaviour;
   the modal members in it, `toolActivitySweep.test.ts` and `toolActivityTicks.test.ts` converted;
   `ui_lasttool.ts` leaves out members that did not run; `toolsystem.md` § A macro that never ends
   removed.
4. **`ToolOp` headless.** The modal members, the `EventHandler` base, `is_modal`, `ModalCTX`,
   `ModalContextCls`, `modalRunning` and `modal_running` removed.
   - Readers moved: `tool_can_run.ts`, `ui_lasttool.ts`, `ui_panzoom.ts`, `numslider/ops.ts`,
     `marking_menu.ts` and `uxadapter/commands.ts`; paint's `appstate.ts`, `canvas_editor.ts` and
     `gesture_probe.ts`. `ToolOpIface` in `controller_base.ts` loses `is_modal`.
   - Tests that call `modalStart`, `modalEnd` or `_on_cancel`, or set `is_modal`, are rewritten. The
     search list of the record finds them.
   - The barrel fixture is regenerated.
5. **Documentation.**
   - `toolsystem.md`: the sample at the top, § Modal tools, § A second pointer, the slider drags and
     the sections on watching.
   - Root `CLAUDE.md` § Modal drag gestures, which also cites `toolsys.ts` for a rule that is in
     `toolop.ts`, and `paint/CLAUDE.md` rule 3. `documentation/uxrecorder.md` where it names
     `modalStart`.
6. **Close the record; acceptance.** The record's prose is written for a consumer, and
   `migration check` passes. Acceptance is webgl-app-framework converting its transform ops and one
   sculpt stroke through `migration plan`, once its pin has reached this plan's base through the
   earlier records.

## Status

- [x] Plan written
- [x] First version pressure-tested; findings folded in below
- [x] Reworked against `b18da7de` (2026-12-23)
- [x] Rework pressure-tested; findings folded in below
- [x] Stage 1: the handler and its first users (2026-12-25)
  - `ToolExecPhase` gained `reexec` and `finish`, because the stack undoes the op after either
    throws, which it does not do for the phase `exec`.
  - The starting and ending steps are in `pc/toolsys/gesture.ts`, and the mixin is `TempGeometry` in
    `scripts/util/temp_geometry.ts`.
  - Until stage 4, `handOver` takes `undefined` as `handler` when `next` is an op with `is_modal`.
- [x] Stage 2: the remaining gestures (2026-12-25)
  - [x] The library's previews, the screen tools and paint's gestures (2026-12-25)
    - `ToolBase` became `ScreenTool`, and the tools keep their names. `AsyncGateOp` became
      `AsyncGateHandler`, whose `run` answers with the callback's result.
    - `ToolHandler` gained `ended`, for a gesture that is ended before it can start.
    - The release of a curve drag runs `reexec` itself before it compares and commits, since an
      `apply` may still wait for the toolstack.
    - Of the instance data `canRun` reads, only the shape ids became inputs. The corner pressed and
      the type of a new shape stay on the handlers.
  - [x] `DataPathSetOp` headless (2026-12-25)
- [x] Stage 3: macros (2026-12-25)
  - `MacroHandler` is in `pc/toolsys/macrohandler.ts` and is not exported.
  - The steps after a member's gesture run under the same hold of the lock as its ending steps, so that a
    tool queued meanwhile runs after them. The macro ends after the gesture if something was pushed
    during it.
  - `end(true)` on the macro's own handler undoes every member that ran. `end()` ends the member whose
    gesture is running, and the macro goes on.
  - The inputs of members that did not run are not saved as defaults.
  - `ToolMacro.add` throws for a member with `is_modal`, which would otherwise run without its gesture.
  - A cancelled member whose undo threw still counts as run, so that the macro's undo covers it. An undo
    during a member's gesture covers that member as well.
  - A cancel in a macro that is a member of another ends both, which this plan did not settle.
  - Reviewed with fresh context; the findings are fixed.
- [x] Stage 4: `ToolOp` headless (2026-12-25)
  - The type parameters are `ToolOp<Inputs, Outputs, CTX>`, `ToolMacro<CTX>` and
    `ToolStack<ContextCls, Op>`.
  - `handOver` and `claimSecondTouch` take only a handler as `from`, and `ToolMacro.add` no longer checks
    for `is_modal`.
  - A leftover `is_modal: true` is ignored, so the op runs once from its inputs. The record says so.
  - The barrel fixture did not change, since every name removed was a member or a type parameter.
  - The `ToolExecPhase` named `modalStart` stays, for a throw from a handler's `start`.
  - Paint's `markEdits` no longer patches `modalStart` and `modalEnd`; `onGestureStart` and
    `onGestureEnd` do that work.
  - Reviewed with fresh context; the findings, all in tests, comments and the record, are fixed.
- [x] Stage 5: documentation (2026-12-25)
  - `toolsystem.md` § Modal tools describes the handler, `apply`, how a gesture ends and what a test
    waits for. The sample at the top compiles against the library.
  - `container.md`, `context.md` and `simple.md` named modal tools as well, and are corrected.
  - Checked against the code with fresh context. That found a fault from stage 1: a re-run that `start`
    asked for and did not wait for lost its error, or lost the re-run queued behind it. Both are fixed, with
    tests.
- [x] Stage 6: record closed; acceptance (2026-12-26)
  - The trial is on the branch `tool-handlers` of webgl-app-framework. Its three transform ops, its sculpt
    stroke and the code they share are converted.
  - A probe with real pointer and key events gives the same meshes as before the change for every finished
    drag. A press that never touches the mesh no longer leaves an undo entry, and Escape during an
    extrude now ends the gesture, where it threw before.
  - The branch cannot replace the app's `master` yet. Its other drag tools still set `is_modal`, so they have
    no gesture there and nine of its files do not typecheck.
  - The trial found gaps in the record, which are filled in. Most are cases the compiler accepts, such as an
    override of `execTool` that drops the new argument.
  - `ToolStartOptions` is exported, since such an override needs it.
  - The closed record was checked against the code with fresh context, and the findings are fixed.

## Review against the code

A review on 2026-12-23 found that the version of 2026-09-19 no longer matched the code. What
changed:

1. `BSplineTransformOp`, the first bound user in stage 1, had become a `NO_UNDO` preview. `StrokeOp`
   takes its place. It is incremental, so `reexec` now has a stated contract that covers it.
2. The handler had no equivalent for `on_cancel`, the extra pointers, `handOver` or
   `letTouchScroll`. All four are in the design.
3. Tool-activity tracking was not mentioned. § Tool activity covers it, and each stage runs
   `test:tracked`.
4. The list of ops predated paint and the touch widgets, and `example/` is gone. § The modal ops
   there are and the stages list the current ones.
5. The first version said that `execTool` resolves when the gesture ends and that `start` runs after
   the lock is released. The code does the opposite on both, and paint's refusals depend on it.
6. `end` dropped a queued `apply` in both cases, which would lose the last move of a gesture that
   was not cancelled. It now runs it.
7. Making the library's previews op-less would have removed toolpaths that paint, the UX model and
   the recorder read.
8. `MacroHandler` relied on `finish(ctx, true)` to reverse a cancelled member, which it does not do.
   The toolstack now calls the member's `undo`.

## Pressure test of the rework

A fresh-context review checked the rework against the code on 2026-12-23. What each finding changed:

1. The end of a gesture had no defined state: `finish` could make the last-tool panel rerun the op,
   a throw had nowhere to go, and a cancel could run in the middle of a pending `reexec`. The ending
   steps are now listed in order, run in one region, and leave the handler `running` until the last.
2. The rule that pops an entry that never applied would have popped every macro, and a
   `MacroHandler` that captured the pointer would have cancelled itself. Macros are exempt from the
   first and take no input. How members get pointers and what `gestureOf` answers for them is
   stated.
3. Only the synchronous part of `modalStart` runs in the lock today. The plan said all of it did.
   The new restriction on `start` and on macro members is a `behaviour` entry.
4. `locked` does not show a waiter that owns the next turn, and nothing could claim the lock
   synchronously. `claim` is added.
5. The transform ops did not fit a handler limited to `inputs` and `apply()`. A handler may read its
   op, and `TranslateOp` overrides `reexec` for the radius change.
6. A stroke's refusal would have come after the press was reported. Its handler checks first.
7. A withdrawn gesture would have left paint's edited flag set, because the cancel's undo counted as
   an edit. `gestureOf(op).cancelled` is readable during that undo.
8. A failed pointer capture would have erased fields named `pointerId` and `pointerType`. They are
   now `ownPointer`.
9. Stage 1 left out the callers that start a stroke, `ui_lasttool.ts`, a build script and a name
   clash in `BSplineTransformOp`. Stage 3 left out two tests, and stage 2 the two places that set
   `liftedEarly`.
10. Smaller facts: the count of consumer files under `addons/`, the capture element, a promise from
    `finish`, `IToolStack` and `ToolOpIface`, the context `DataPathSetOp` keeps, `CornerDragOp`'s
    `canRun`, a `start` that declines, the result of `AsyncGateOp`, `reset()`, and commands that run
    after `end`.

## Pressure test of the first version

Some of the fixes named here were replaced by the rework, as the section above says.

A fresh-context review returned fifteen findings. What each changed:

1. Undo-then-exec as the `apply()` default: every existing re-run is exec-alone over
   cached start data, `undoPre` is re-run mid-gesture in the flagship case, and undo-first
   makes incremental ops O(N²). Fixed: exec-only default, `reexec` opt-in, premise
   sentence removed.
2. The plan's premise described none of path.ux's own modal ops, which are op-less
   `NO_UNDO` previews; `FrameManager_ops.ts` never touches the toolstack. Fixed: four
   kinds of handler, `startHandler`, `BSplineTransformOp` as the first bound user, and
   every in-library op placed.
3. `apply()` under `protect` from inside `start` deadlocks; per-move regions queue
   unboundedly; a queued apply outlives `end`. Fixed: `start` after lock release,
   latest-wins apply, generation stamp at `end`.
4. Cancel undid the head by index while the plan let a pushed gesture commit another
   tool. Fixed: undo by identity; a bound, pushed handler may not commit.
5. Macro cancel: `ToolMacro.undo` reverses unexecuted members, today's cancel continues
   the macro, `tooldef()` cannot know a macro's modality, `loadDefaults` needed a home,
   and a member's `reapply` would fail the head check. Fixed: per-member cancel that
   ends the macro, executed-count undo, `handlerClass()` per instance, `loadDefaults` in
   `MacroHandler.start`, `reapply` taking the op explicitly.
6. Stage 4 broke unlisted callers: `ToolOp.onTick`, `ui_lasttool.ts`, `autosave.ts`,
   webgl's non-modal `modal_ctx` writes, the lock test, two `example/` ops. Fixed: listed,
   `activeHandler` and `toolstack.onTick()` added.
7. Searches missed the un-prefixed handler names `pushModalLight` resolves. Fixed.
8. `DataPathSetOp` is not a gesture; `BSplineTransformOp` undoes twice and is a
   no-capture modal; webgl passes the event to one view tool of four. Fixed: headless, a
   `behaviour` entry, and cited.
9. "`delegate.ts` becomes a toolmode" misread a data seam as an input layer, and
   `void`-returning `on_*` cannot say "consumed". Fixed: stage 5 reduced to the interface
   and docs; `boolean | void` returns.
10. Record ordering against `property-categories.md` and the `struct` surface were
    undecided. Fixed: lands after that record closes; not `struct`, with **Save files**
    saying so.
11. Stage 1's branch and `ToolMacro.add` needed spelling out; the `modalRunning` branch
    in `exec` needed a named replacement. Fixed.
12. Line numbers, counts, `ToolOpBase` (does not exist; `ToolOpAny`), the pre-split pins
    of two consumers, the `CLAUDE.md` citation. Fixed.
13. A pushed gesture that never applied, and op-side cleanup at end. Fixed: popped;
    `finish(ctx, cancelled)`.
14. `ui_lasttool.ts`'s guard depended on the lock. Fixed: `activeHandler`.
15. One-way doors. Added as Cost to undo; the `apply()` direction argument is what
    decided finding 1.
