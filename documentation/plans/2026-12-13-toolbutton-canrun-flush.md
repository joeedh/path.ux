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
- **No flush-driven re-check while the button's toolstack runs a modal tool (review finding 4).**
  - The paint app notifies on every dab and every shape move. With the gen global, each notified
    flush would otherwise build an op through `createTool` and ask `canRun` for every live button,
    at 60 Hz instead of the update pass's 7 Hz.
  - While `toolstack.modal_running` is true the flush leaves the button to `update()`. The modal
    tool's end calls `touch()`, which wakes every button on that stack once the drag is over.
  - A settle read cannot fall in the gap, because an open modal tool is itself unsettled.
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
    connected. A dropped button enlists again at its next `update()` once it is back in the tree.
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
  - rAF does not run in a hidden or minimized window, so `whenSettled` there now times out after a
    tool runs, where before it did so only after a watched notification.
  - A connected button in a collapsed panel or under `display: none` is now asked at the flush, as
    it already was at the update pass.

## Files

- scripts/path-controller/controller/notify_gen.ts: the wake.
- scripts/path-controller/controller/pathwatch.ts: install `scheduleFlush` as the scheduler; run
  the wake from `flushPathNotifications`.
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
3. [ ] Paint Playwright suite at the tip; views regenerated if a kept view changes.
4. [ ] J84 and this plan's status updated.
5. [ ] Per-commit checks: typecheck, test, lint:eslint:check, lint:prose.
