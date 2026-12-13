# Tool buttons re-ask `canRun` when notifications flush (J84)

Branch `toolbutton-canrun-flush`, in path.ux and in its submodule scripts/path-controller.

## The fault

- `Container.tool` attaches `followCanRun` (scripts/core/utils/tool_can_run.ts) to each tool
  button whose command has a `canRun` of its own.
- `followCanRun` asks `canRun` only from the button's `update()`. The screen's update pass runs
  from a 150 ms `setInterval` (FrameManager.listen), so after an undo the Redo button can stay
  disabled for up to 150 ms.
- `whenSettled` (scripts/path-controller/toolsys/activity.ts) waits for open tools, pending
  `canRun` answers, held locks, a scheduled notification flush and running debounce timers. It
  does not wait for the update pass. A settled state therefore says nothing about these buttons.
- playwright/paint/tool_activity.spec.ts clicked Redo after an undo while the button was still
  disabled. Commit `00699c83` made that test wait for an enabled control, and it keeps that wait.

## What moves a button's inputs

- The button's gate in `check()` compares three things with what it saw last: the notification
  gen (`getPathNotifyGen`), the toolstack object on the context, and `toolstack.revision`.
- The gen moves in `notifyPathChange` alone, through `bumpPathNotifyGen` in notify_gen.ts.
- `toolstack.revision` moves in `ToolStack.touch()`. The lock's `finally` calls it for every lock
  holder, including the read-only `head` getter and calls that were refused or changed nothing.
  `reset`, a load and a modal tool's end call it directly.
- An undo or redo does not always notify. A `DataPathSetOp` undo notifies through `setValue`, but
  an app's op whose `undo` writes the model directly notifies nothing unless it says so. (The
  paint app's layer ops do notify, through `notifyLayers`.) The revision is then the only input
  that moves, so the re-check has to hear `touch()` as well as the gen.
- `notifyPathChange` schedules a flush only when it marks a watcher. A notification that nobody
  watches bumps the gen and schedules nothing, so the re-check cannot ride on the existing
  schedule alone.
- A swap of the context's toolstack moves nothing that can be heard. It stays with the
  `update()` path, as today.

## Design

- **One wake signal in notify_gen.ts.** That module sits in the submodule and the `pathux` barrel
  does not re-export it. It gains a small wake for whatever follows the gen and the revision:
  - `noteFollowedInputMoved()` is called by `bumpPathNotifyGen` and by `ToolStack.touch()`. If a
    follower is installed and wants waking, it sets a pending flag once and asks the scheduler for
    a flush.
  - `setFollowerWake(wake)` installs the follower side: a `wanted()` test and a `run()`. Only
    tool_can_run.ts installs one.
  - `setFollowerFlushScheduler(schedule)` installs the scheduler. pathwatch.ts installs its own
    `scheduleFlush`, so the wake shares the one coalesced rAF flush the watchers use.
  - `runFollowerWake()` clears the pending flag and calls `run()` once. `flushPathNotifications`
    calls it from a `finally` after it drains the dirty watchers, so a watcher's `onChange` that
    throws cannot leave the flag set and the wake dead (review finding 2).
  - A move made while `run()` is executing is ignored. A `canRun` or a `makeOp` that writes
    through `setValue` therefore cannot loop the flush or schedule one flush after another
    (review finding 3). The button's gate still sees the move at its next check.
- **A late answer is handled per button (review 78 point 1, review 79 points 1 and 2).**
  - The fault: a `canRun` that notifies after an `await` lands after `run()` has returned. Its
    notification woke the flush, which asked again, and so on. A probe saw 1031 asks over 20
    flushes, and `whenSettled` never settled.
  - The first fix (review 78) held the wake for everyone while any late answer was out. Review 79
    showed that one slow `canRun` then stopped the wake for every button, and one that never
    answered stopped it for the rest of the session. The moves it dropped were never asked about
    again. It also left the same `canRun` asked twice per update pass, for good, when update()
    started it. With that design put back, 14 of the 37 tests fail, because a hold that is never
    released carries over from one test into the next.
  - What the branch does now, in tool_can_run.ts:
    - The flush does not ask a button whose late answer is out. Other buttons are not affected.
    - When the answer lands, the button checks whether its inputs moved since it asked. If they
      did, it owes one more ask and wakes the flush (or waits for update(), if it is not in the
      document). Nothing that moved is dropped.
    - A move that comes while that one extra answer is out is taken as the `canRun`'s own write,
      and the button marks it seen. This applies on both paths, the flush and update(). So a
      `canRun` that notifies is asked twice per real change, then not again.
  - The cost is that a real move made while the extra answer is out is taken as the `canRun`'s
    own and is not asked about until the next move. A second real move inside one `canRun`'s
    await is rare, and the plan accepts it.
  - A button whose `canRun` never answers is not asked at the flush again. update() may still ask
    it again after a move, as before, and its ticket drops the older answer.
  - Without a scheduler (pathwatch not loaded) the wake falls back to a microtask. The activity
    probe does not see that case. In practice pathwatch is always loaded, through
    controller_abstract.ts and controller_ops.ts.
- **`head` no longer moves the revision (review finding 1).** `protect` takes a flag saying
  whether the holder may change the stack, and `head` passes false.
  - Without this, a `canRun` that reads `head` would move the revision in the microtasks after
    each flush, and the wake would re-ask it every frame forever. `whenSettled` would then never
    settle. tests/toolstackCanRun.test.ts supports a `canRun` that reads `head`.
  - `revision` is documented as moving when the stack may have changed, which a `head` read never
    does, so no reader loses anything.
- **No flush-driven re-check while a modal runs (review finding 4, review 78 point 3).**
  - The paint app notifies on every dab and every shape move. With the gen global, each notified
    flush would otherwise build an op through `createTool` and ask `canRun` for every live button,
    at 60 Hz instead of the update pass's 7 Hz.
  - While `toolstack.modal_running` is true the flush leaves the button to `update()`. The modal
    tool's end calls `touch()`, which wakes every button on that stack once the drag is over.
  - A settle read cannot fall in the gap, because an open modal tool is itself unsettled.
  - Widget drags (number slider, colour picker, curve) do not run a toolstack modal. They take
    the input with the widget's `pushModal` and write through `setPathValue` at every move. So
    `run()` also returns at once while `haveModal()` (simple_events.ts) is true, and
    `popModalLight` asks for a wake when the modal stack empties. A move made during the drag
    stays recorded in each gate, so that wake asks every button whose inputs moved.
  - A settle read during a widget drag can see a button that has not answered for the drag's
    writes. The drag's end asks it, and `update()` still runs during the drag.
  - Measured in paint, dragging the active brush's radius for about 4.6 s with 120 pointer
    moves; 45 tool classes have a `canRun` of their own. Asks counted on every class's `canRun`:

    | Build                         | Undo brush changes off | on         |
    | ----------------------------- | ---------------------- | ---------- |
    | master (asks at `update()`)   | 120 asks, 27/s         | 120, 26/s  |
    | this branch, no widget skip   | 730 asks, 157/s        | 699, 152/s |
    | this branch, with widget skip | 128 asks, 27/s         | 114, 24/s  |

    The frame time stayed at 16.67 ms mean, 16.8 ms worst, in all six runs: the page holds 60
    frames a second either way, so the cost shows as asks rather than frames.
- **Settling covers it with no change to activity.ts.** The wake schedules through
  `scheduleFlush`, so `flushScheduled` is true from the move until the flush runs, and the
  activity probe already reports it. The re-check then runs inside the flush:
  - a synchronous answer lands in the same flush;
  - an asynchronous answer goes through `toolopRefusal`, which counts it as a pending `canRun`
    while tracking is on, so `whenSettled` waits for it too.
  - `ToolStack.protect` calls `touch()` before it gives back its lock, so a settle read never
    falls into a gap between the lock and the flush.
- **The follower registry in tool_can_run.ts.**
  - A module-level `Set<WeakRef<UIBase>>` of live followers, and a `WeakMap` from a button to its
    re-check function. The registry holds no button strongly.
  - A button enlists itself from its `update()` check while it `isConnected`. Enlisting is
    idempotent, through a `WeakMap` from button to its `WeakRef`.
  - `run()` walks the set and drops each ref whose button was collected or is no longer
    connected.
  - `UIBase.connectedCallback` calls `followerConnected`, which enlists a following button again
    when it is put back in the document and asks for a wake (review 78, point 2). Tabs and area
    swaps move buttons out and back. A custom element's callbacks are read from its class when
    it is defined, so the hook has to live on `UIBase`. A subclass that overrides
    `connectedCallback` without calling `super` loses it and falls back to `update()`; no tool
    button class does.
  - A `FinalizationRegistry` drops refs of buttons collected between flushes, as pathwatch does
    for its watchers.
  - `wanted()` is true while the set is not empty, so an app with no following button schedules
    no extra flush.
- **The gate stays the guard.** `check()` takes where it was called from.
  - From the flush, it asks `canRun` only when the gen, the stack or the revision moved. A button
    held disabled is not asked again from the flush unless something moved.
  - From `update()`, it keeps today's rule, including asking again at each update while the button
    is held disabled. That is the fallback for a write that notifies nobody.
  - A flush costs one gate comparison per live button, plus an op build and a `canRun` call for
    each button whose inputs moved. The revision is per stack, so a `touch()` asks only the buttons
    on that stack. The gen is global, because a button cannot say which paths its `canRun` reads,
    so a notification asks every live button. That is the same set of asks the update pass makes
    today; the flush makes them once per frame with a move instead of once per 150 ms.
- **What is not changed.**
  - `whenSettled`, `settleState` and the probe keep their shape.
  - No name is added to the `pathux` barrel: notify_gen.ts is not re-exported, and the registry
    stays unexported inside tool_can_run.ts.
  - The 150 ms update pass and the `update()` path are untouched.
- **Behaviour another app can see.**
  - Once one following button is live, every `touch()` and every notification schedules a flush,
    so a settle read waits one more frame than before after any lock release, a `head` read
    aside.
  - rAF does not run in a hidden or minimized window, including an Electron or NW.js window in
    the background. While a flush waited for a frame there, `flushScheduled` stayed set, and
    `whenSettled`, `isSettled`, `settled` and `idle` (with its `quiet` part) all read unsettled
    (review 78, point 4). So `scheduleFlush` now runs the flush from a `setTimeout` while
    `document.hidden`, and a `visibilitychange` to hidden starts that timer for a flush already
    waiting on a frame. Whichever callback comes first runs the flush; the other does nothing.
    This applies to every path watcher's flush, not only to the buttons: a hidden window now
    delivers watcher changes from a timer, which a browser may slow to once a second.
  - A connected button in a collapsed panel or under `display: none` is now asked at the flush, as
    it already was at the update pass.

## Files

- scripts/path-controller/controller/notify_gen.ts: the wake.
- scripts/path-controller/controller/pathwatch.ts: install `scheduleFlush` as the scheduler; run
  the wake from `flushPathNotifications`; the hidden-window timer.
- scripts/path-controller/util/simple_events.ts: `popModalLight` asks for a wake when the modal
  stack empties.
- scripts/core/ui_base.ts: `connectedCallback` calls `followerConnected`.
- scripts/path-controller/toolsys/toolstack.ts: `touch()` calls `noteFollowedInputMoved()`;
  `protect` takes a flag and `head` does not touch.
- scripts/core/utils/tool_can_run.ts: the registry, the flush-side check and the doc comment.
- tests/toolButtonCanRun.test.ts: the new tests.
- documentation/container.md: one line on when a following button asks.
- documentation/plans/ux-model-lint-tasklist-stage4.md: J84.

## Tests (vitest, tests/toolButtonCanRun.test.ts)

Each new test mounts its container in `document.body`, so the button is connected. `afterEach`
empties `document.body` and flushes, so the module-global registry carries no button from one test
into the next.

- Redo enables within the same flush: after `await stack.undo()` a following Redo-like button
  (`NeedsHistoryTool` reversed: may run only with a step to redo) is enabled by
  `flushPathNotifications()` alone, with no `update()`.
- An undo by an op that notifies nothing still reaches the button, through the revision.
- A notification nobody watches still re-checks the button at the flush.
- No re-check when nothing moved: a flush with no gen or revision move asks no `canRun`, including
  for a button held disabled.
- One flush after many moves asks each button once.
- An asynchronous `canRun` is covered by settling: with tracking on, after an undo
  `whenSettled()` resolves only after the late answer has landed on the button.
- Removed buttons are released: a button taken out of the DOM is dropped from the registry at the
  next flush and is not asked again. An internal count (`followerCount`, exported from
  tool_can_run.ts, which no barrel re-exports) lets the test see the registry.
- The `update()` fallback still works: a button never connected (as in the existing tests) still
  follows through `update()`, and a held-disabled button still asks at every `update()`.
- A `canRun` that reads `stack.head` settles: `whenSettled` resolves settled, and it is asked a
  bounded number of times.
- A watcher whose `onChange` throws during a flush does not stop later wakes.
- A `canRun` that notifies during the flush does not loop: one flush asks it once.
- While the toolstack runs a modal tool, a notification asks no button at the flush; the modal
  end asks each once.
- Added after review 78:
  - A `canRun` that notifies after an `await` is asked once over 20 flushes.
  - A real `is_modal` op that ends by resolving, and one that ends by rejecting: the flush asks
    nothing while it runs, and asks the button once after its end.
  - A widget modal (`pushModalLight`) keeps the flush off, and `popModalLight` asks once.
  - A button removed, pruned and put back follows an undo with no `update()`.
  - A hidden window, with `requestAnimationFrame` stubbed to never run, still settles, with the
    button's answer in place.
- Added after review 79:
  - A `canRun` that notifies after an `await` is asked twice per change, from the flush and from
    update().
  - A `canRun` that never answers on one button does not stop a Redo button at the flush.
  - A slow `canRun` is not asked while its answer is out, and is asked once more when it lands
    after an undo.
  - A window hidden while a flush waits on a frame flushes from a timer.
- Mutation check: with the wake call taken out of `flushPathNotifications`, the new tests fail.

## Workarounds this makes redundant

- playwright/paint/tool_activity.spec.ts `clickTool` polls for an enabled control (`00699c83`).
  With the fix, a settled state already includes the button's answer, so the poll should find
  it enabled at once. The wait stays, as asked; only its J84 comment changes.
- No other paint test or app code waits for an update pass to read a button's enabled state.

## Pressure test

A fresh agent (opus) tried to falsify the first draft against the source. Its findings, and what
the plan does with each:

- A `canRun` reading `head` would loop the flush forever, since every lock holder touched the
  revision. Folded in: `head` no longer touches.
- The pending flag could stick after a watcher threw. Folded in: the wake runs from a `finally`.
- A `canRun` or `makeOp` that notifies could loop the flush. Folded in: moves during `run()` are
  ignored, and the wake runs once per flush.
- The cost statement was misleading, since the gen is global and paint notifies per dab. Folded
  in: the cost is stated plainly, and modal tools skip the flush-driven check.
- Hidden windows, one more frame per settle, and hidden-but-connected buttons. Documented under
  "Behaviour another app can see".
- Two wrong statements (every lock holder touches; paint layer ops do notify). Corrected.
- Confirmed: the microtask order between `countCanRun` and the button's answer, the absence of
  import cycles, the barrel (no `export *` reaches notify_gen.ts or tool_can_run.ts), and that the
  mutation check would fail the async test.
- Test gaps (registry isolation, `head`, a throwing watcher, a notifying `canRun`). Added.

## Review 78

A second review of the built branch confirmed five points. What the branch does with each:

1. An async `canRun` that notifies after an `await` looped the flush. Fixed by a global hold on
   late answers, which review 79 replaced (see Design).
2. A button taken out and put back stayed stale until its next `update()`. Fixed through
   `UIBase.connectedCallback`.
3. Widget drags asked every button at each frame. Fixed by skipping the flush while
   `haveModal()`, and measured (table under Design).
4. A hidden window read unsettled until it was shown. Fixed by a timer while `document.hidden`.
5. Test gaps. A real modal op (both endings), the async notify and the reconnect are tested.

## Review 79

A third review found no blocking faults and asked for five changes:

1. The global hold let one slow or stuck `canRun` stop the wake for every button, and dropped
   the moves it ignored. Replaced by per-button handling (Design). Tested with a `canRun` that
   never answers beside a Redo button, and with a slow `canRun` that lands after an undo.
2. A `canRun` that notifies after an `await`, started from update(), was asked twice per update
   pass for good. Bounded on both paths, and tested from update().
3. A leaked modal stops the flush wake for good. Recorded under Known limits; no code change.
4. The `visibilitychange` path had no test. Added: a window hidden while a flush waits on a frame
   flushes from a timer.
5. Plan notes on `connectedCallback` and on watchers firing in hidden windows. Added under Known
   limits.

## Known limits

- A modal that is never popped leaves `haveModal()` true. The flush then asks no button until it
  is popped, and buttons follow only through update(). Input is already broken in that state.
- The hook on `UIBase.connectedCallback` needs every subclass that overrides `connectedCallback`
  to call `super.connectedCallback()`. One that does not keeps its buttons stale after a remove
  and re-add until their next update(). No tool button class overrides it today.
- Hidden windows now flush on timers, so path watchers fire and widgets update while the window
  is hidden, where before they waited until it was shown.
- During a widget drag a settled read can show a button that has not answered for the drag's
  writes. The drag's end and update() ask it.
- A swap of the context's toolstack moves nothing the wake hears, so it still reaches buttons
  only through update().

## Stages

1. [x] Plan, pressure-tested, committed.
2. [x] Library change and vitest tests, one commit (submodule first on its own branch, then the
       gitlink). Mutation check run.
   - Eleven new tests in tests/toolButtonCanRun.test.ts, all 27 passing. `StepTool` notifies
     nothing, so the Redo test also covers an undo heard through the revision alone.
   - Reverting the whole fix fails 9 of the 11 new tests. The two that pass are the
     never-connected fallback and the "nothing moved" test, which hold with or without it.
   - Each guard was also reverted on its own, and each fails its own test: no wake in the flush
     (10 fail), `head` touching again, no guard while the wake runs, no modal skip, no `finally`,
     no pruning of disconnected buttons, and a flush that asks a held-disabled button.
   - After reviews 78 and 79 the file has 37 tests, all passing. Each later guard was reverted
     on its own and fails its own test: the reconnect hook, the skip during a widget modal, the
     wake at the modal's end, the hidden-window timer, the `visibilitychange` timer, the skip
     during a toolstack modal, the flush skipping a button whose answer is out, the one more ask
     when an answer lands after a move, and the follow-up answer that marks its own move seen.
3. [x] Paint Playwright suite at the tip; views regenerated if a kept view changes.
   - The first run reported 8 failures, but it had tested the wrong build. A server from the main
     checkout already held port 5050, and Playwright reused it, so the run loaded that checkout's
     stale bundle. Those 8 failures (brush_undo.spec.ts J85, J86, J98 and J87, and four others)
     say nothing about this branch.
   - Port 5061, the next choice, cannot be used: Chrome refuses it as an unsafe port
     (`ERR_UNSAFE_PORT`, since 5061 is SIP over TLS). The runs below use `PLAYWRIGHT_PORT=5071`,
     which makes Playwright start its own `pnpm serv` from the worktree.
   - Before review 78, against the worktree's own build: 445 passed, 3 skipped, none failed.
   - After review 78, at the tip and against the worktree's own build: 445 passed, 3 skipped, none
     failed. No kept view under tests/uxadapter/views changed, so none was regenerated.
   - After review 79, at the tip and against the worktree's own build: 445 passed, 3 skipped,
     none failed. No kept view changed.
4. [x] J84 and this plan's status updated.
5. [x] Per-commit checks: typecheck, test, lint:eslint:check, lint:prose.
