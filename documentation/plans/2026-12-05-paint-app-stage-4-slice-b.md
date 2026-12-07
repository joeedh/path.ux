# Paint app stage 4: what slice B has built

Status: **in progress.** Step 4.5, the library half of step 4.6 and the machines of step 4.7 landed on `master` on 2026-12-06. The recorder landed the same day, and [the first run with traces](2026-12-06-paint-app-slice-b-run.md) has a record of its own. Date: 2026-12-06.

- This file belongs to [the stage 4 plan](2026-12-05-paint-app-stage-4.md). Slice A's results are in [a file of their own](2026-12-05-paint-app-stage-4-slice-a.md).
- [The reviews](2026-12-05-paint-app-stage-4-reviews.md) record what each review found.

## 1. Step 4.5: what the language gained

### Editor instances

- A scope can be declared `instanced`. A term declared `instanceOf` such a scope has one value for each instance, and every other term is shared.
- A snapshot and a trace state list the instances that exist and name the one in use. A recorded input names the instance that was in use when it arrived. A control's record names its instance beside its id, and machine state is kept for each instance.
- A static `proved` holds for any one instance taken alone.
  - One rule needs two instances at once and is `unverified`: a borrowed key or an own-handler binding, where the fallback to other editors is on and a keymap for the same chord reads instance state.
- Evidence is checked once for each instance. A finding that differs between instances names the instance.
- A command run in one instance that changes another instance's term is a `violated` write. The plan suspects this fault in the paint app's view commands.
- Evidence that names no instance for an instanced scope tests nothing, and a cross-instance write it shows is a doubt.
- A key that the fallback hands to an instanced scope is doubted only where more than one instance is open.
- A term defined over instance state belongs to that scope. A model that declares it shared, or defines it over two instanced scopes, has a problem that names both.
- The mock app `diagram_split` has two canvases on one document, in an honest and a dishonest variant.

Which instance each declaration reads, as the header of scripts/uxmodel/instances.ts states it:

| Declaration                                            | Reads                                       |
| ------------------------------------------------------ | ------------------------------------------- |
| A definition                                           | The scope it reads, tested in each instance |
| An invariant                                           | Every instance, each alone                  |
| A command's `requires` and `reads`                     | The instance in use                         |
| `present`, or a family's set, in a scope not instanced | The instance in use                         |
| A keymap's `when`                                      | The instance of the input                   |
| A protocol's slots                                     | Whatever the rules made from them read      |

### A trace that marks its gaps

- An input carries `settled` and `waitingOn`: a tool, an answer, a notification flush or a timer.
- An input has settled when, at its end, nothing that any input started was still running. A host that marks an input by that input's own work alone states something false.
- Whatever reads the state after an input that did not settle is `unverified` and names what the input waited on. The state before that input is still read.
- The input that follows is read for dispatch only. No change across it is attributed, and no invariant is tested on its state.
- A rule written as code may declare `accountsForUnsettled`. Without it, a result that read a state which had not settled becomes `unverified`. The checker records the read itself, and a review found no way around the recording.
- In memory a missing mark means settled. The JSON form requires the mark on every input.

### A trace in JSON

- `traceToJSON` and `traceFromJSON` carry instances, facts, machine steps, `present`, `pending` and the settled mark.
- A trace and its read-back give the same findings on every seeded session of the four mock apps.
- A malformed trace is refused with one error. A review tried 16 malformed forms.

### What did not move

- A model with no instanced scope gives the findings it gave before. A reviewer compared the three older mock apps with `master` over 60 seeds of 300 steps, live and through JSON, after each rewrite of the branch.
- The paint app's golden files did not change.

### What is left open

Each is in [the task list](ux-model-lint-tasklist.md), group J.

- No declaration says that a command writes a term in every instance, as "reset the zoom of every canvas" would. Such a command declares no write to the term today, and nothing holds it to one.
- A command whose answer reads two instanced scopes is not compared, because no record says which pair of instances an answer is for.
- An instance's record has no `pending` of its own.
- Two faults of the diagram mock app are pinned and excused by name in the honest-session test. Escape after a delete during a pick restores a selection of deleted shapes, and a click on a control during a pick runs its tool.

## 2. Step 4.6, the library half

### The hooks

documentation/toolsystem.md, "Watching the tool system", is the reference. The code is scripts/path-controller/toolsys/activity.ts.

- Tracking is off until `setActivityTracking(true)`.
- An event marks the start and the end of every tool: exec, fold, execOrRedo, undo, redo, rerun, a modal tool up to its `modalEnd`, and each child of a macro.
  - The end says ran, refused, threw or cancelled.
  - The event carries the toolpath with its arguments, and the route that reached it: a hotkey, a menu row, a button, a widget write or a call from code.
- `settleState`, `isSettled` and `whenSettled` answer whether anything is still running: open tools, pending `canRun` answers, a pending notification flush or a debounce timer. Each open tool is named with its id and when it started.
- The events do not see `toolCancel`, `rewind` or `replay`, which tool queued another, a `canRun` called directly, a raw listener, or a raw write to the model.

### Tracking off

Other applications run this code, so the reviews spent most of their time here.

- With tracking off each entry point runs the code it ran before the hooks. A reviewer compared every changed function with `master`.
- Three tests hold it there:
  - one pins the microtask count of each entry point at the count `master` has;
  - one runs 61 cases with tracking on and off, and compares what the call returned, the undo stack, the calls each tool's phases saw, and the lock;
  - `pnpm run test:tracked` runs the whole unit suite with tracking on.
- Two costs remain with tracking off: the path watcher keeps a set of its debounced bindings, and a hotkey makes one more function call.
- The first version of the branch added a promise to every `execTool`. The review measured it, and it was removed.

### Faults found in the library

Pinned in tests/toolMacroFaults_pinned.test.ts and not fixed.

- **A macro that never ends.** A modal child whose `modalStart` rejects, or a child that throws after a modal child, leaves `toolstack.modal_running` true for good. The lock is free and later tools run. A recorder reports every later input as not settled, and names the macro.
- **A cancelled modal child does not cancel its macro.** The macro runs its remaining children, and both end as ran.

### Which state notifies its changes (C9)

tests/uxadapter/views/paint.notification.txt has a row for each term.

- Eleven terms are notified by nothing: the four `toolstack` terms, the active layer's locked and visible flags, the two ends of the brush radius, the document's width and height, and whether a save is running.
  - The locked and visible flags are missed even when a bound widget writes them.
- Every other term is notified when a tool or an undo changes it, or when a bound widget writes it.
- A raw write to the model is heard for three terms only: zoom, pan and the last refusal.
- The plan expected zoom and pan to be notified by nothing. Zoom is notified by its tool and by the app's own write, and pan by the app's own write.

### What each `canRun` reads

tests/uxadapter/views/paint.canrun_reads.txt has an entry for each of the 24 closed preconditions.

- No command names a term that its `canRun` does not read.
- 13 read only what their named terms read.
- The other 11 are the shape commands that need a selection. Their `canRun` reads `doc.selectedShapes`, which walks the shapes of every vector layer, where the named term `doc.selection` holds ids alone. A selection id that names no shape would make them refuse while the selection is not empty. Nothing in the app is known to produce such an id.
- The first version of the comparison reported 13 commands as reading an unnamed term. Most of that came from how reads were matched to terms, and the review showed it by reading three ops.

### Raw listeners (C15)

`no-raw-input-listeners` is in buildtools/eslint-rules and runs as a warning on `paint/`.

- 19 listeners: 13 in the Layers list, 5 on the canvas and the Space key-up.
- The five on the canvas wait for the machines of step 4.7.
- Two handlers in the Layers list are described by nothing in the model: the click on a shape row and the click that opens or closes a layer's shapes.

### A fault in the specs of slice A

- `uxmodel_schema` failed about one run in eight on `master`. It counted the controls before the screen's update pass had rebuilt a panel.
- The screen updates its editors in slices from a timer, so no fixed wait is long enough under load. The specs now wait for a whole update pass that began after the change. documentation/debugging.md has the entry.

## 3. Step 4.7: the machines

### What was built

- Two tables: `canvas.paint` in paint/toolmodes/paint_mode.ts and `canvas.shape` in shape_mode.ts. The rows after the press sit beside their ops.
  - Paint mode has the states idle, panning and stroking. Shape mode has idle, panning, creating, picking, moving and boxing.
- The facts of a press: the button, the held Space key, what is under the pointer, Shift, whether the drag passed its threshold, and whether a box hit a shape.
- The canvas and the ops report each row through paint/core/gesture_report.ts. With no listener a report costs one test of a variable.
- playwright/paint/gesture_tables.spec.ts drives 16 sessions that take every row of both tables. For each report it checks that the row exists, leaves the state that canvas's machine was in, has a guard that holds on the facts, and names the command the toolstack ran. Every pointer event and key sent during a gesture is counted against the reports.
- A reviewer ran 23 cases of the pick on both builds, and the app behaves as it did before.

### How the four known strains came out

- **A press the op refuses** has a row of its own that stays in idle and shows the refusal.
- **The stroke** is a row that changes state on the press and runs `paint.stroke`, a command that can be undone.
- **The three shape gestures** run no command on the press and one on release.
- **Space** is stated only as a fact read at the press. The language has no key-up event, so a held key cannot be a state of a machine.

### Faults found in the app

Pinned in playwright/paint/faults_pinned.spec.ts and not fixed.

- **A second pointer starts a second gesture.** The canvas's own `pointerdown` listener starts a run without asking whether one is open. Two strokes ran at once, and two picks ran together and moved a second shape. The library's modal capture holds only the pointer that began the gesture.
- **A click while the toolstack's lock is busy leaves a stroke open.** The press and the release both arrive before the stroke starts, and the stroke then stays modal with no button held.

### What the static rules said

Nothing here was written from the UX review.

- `every-command-is-visible` is `violated` for the four commands that only a gesture runs: `paint.stroke`, `shape.add`, `shape.select` and `shape.translate`. Step 4.8 sorts this, and the rule may be the thing at fault.
- `surfaces-declared` names four raw handlers on the canvas that no surface covers: hover, leave, the wheel zoom and the context menu.
- Two rows of the box selection were `unverified` with "state space too large". The solver multiplied the domains of facts that the row's guard never reads.

### What did not fit

- A precondition over the shape that a pick chose. `shape.select` and `shape.translate` became opaque.
- A press whose outcome is decided across an `await`, which is why the press choice itself cannot run from the table.
- What a handler writes outside any term: pixels and the view.
- The adapter takes no machine declarations and reads no surface. The paint app's UX model page adds the machines after the adapter has read the app, and leaves the surface out of every snapshot with a note.

## 4. What the recorder's first traces asked of the checker

Landed on `master` on 2026-12-06 after three reviews. A recorder for a real app cannot know everything, and the trace format gave it no way to say so. One honest record of a bare Control key gave 1 `violated` and withdrew 51 results.

- **A taker the trace does not name**, `takenBy: "unknown <reason>"`. Every check that reads the taker is `unverified` with the reason.
  - During a gesture the doubt holds only where a row of the machine could have run the command and written what changed.
  - A taker that names something the model does not have is a problem of the trace.
- **An event the language has no input for**, `input: "other <event> <detail>"`: a key release, or a tool started by a timer. A command it names is still held to its `requires` and `writes`, and an invariant is still tested on its states.
  - It may not name an event the language does have an input for, so a key press cannot be relabelled.
- **A tool still running** when the record closed has no outcome, and none is read.
- **A notification names its instance**, as `path@<instance>`.
- **An owner for each instance.** The paint app has one machine for each canvas.
- **A gesture row that fires late** is written where it happened, as `other gesture <machine> <row>`, and held to the table there.
- **A table of states in the JSON form.** A stroke of 500 moves in the mock app went from 595 KB to 65 KB.
- **`exclusive-gesture` is decided for each instance.** Two gestures on two canvases, each with its own pointer, are honest.

### Faults of the checker that the reviews found on `master`

- **The solver answered "no" to a condition that can hold**, whenever two root kinds met in one query. A guarantee came out `proved` that is `violated`. Each mock app has one kind, and no result of the paint app changed with the fix, so nothing that had landed rested on it.
- **A waiver whose finding was withdrawn was reported as stale.**
- **A trace could name a keymap as the taker of a key and name no command**, and nothing was reported.

### What the solver's split changed

- A conjunction is searched as separate groups where the groups share no term and no universe. A reviewer compared it with a brute-force search of its own over 2,000 random conjunctions, and the two never disagreed.
- Two rows of the paint app's box selection are decided where they were `unverified`.

### What is still not checked

- **Who took a pointer press**, where the trace says nothing took it and gives no step.
- **A gesture that starts after the release that would end it.** The trace now shows this truthfully for a click made while the toolstack's lock is busy. No rule reports it, because every input there arrives before the one before it has settled, and the checker reads nothing from an input that did not settle. A rule would need a link from the late step back to the press that caused it.

## 5. Step 4.6: the recorder

Landed on `master` on 2026-12-06 after four reviews. The code is in scripts/uxadapter/ (recorder.ts and the files beside it), and documentation/uxrecorder.md describes it.

### What was built

- **One record for each input**, with the state before and after, the command and its outcome from the tool events, the route, the machine row from the gesture reports, and what was notified.
- **Reading the state does not disturb the app.** A read saves and restores the whole context wrangler. The first version left `ctx.canvas` on the last canvas it had read, which changed where a menu command acted.
- **The recorder says "not known" where it does not know:** who took an input, which canvas is in use, and whether an input has settled.
- **The exact results of every session are asserted**, in playwright/paint/uxmodel_recorder_results.ts, each with a reason.

### What the sessions found

- **A View menu command acts on the wrong canvas.** This is a fault of the library. A screen update pass pushes every area's context in turn and leaves it on the last canvas in screen order, so the menu acts on that canvas and not on the one used last. The checker reports it from the trace as a write the command does not declare, to a term of another canvas.
  - Two earlier probes missed it by coincidence: in each, the canvas used last was the one the pass leaves current.
- **A second pointer starts a second gesture**, reported twice in each session by `conformance.machines`.
- **A press while the toolstack's lock is busy** starts its stroke after the release. The trace shows it truthfully, and no rule reports it.
- **The zoom key on a freshly split canvas** zooms about the corner.
- Each is pinned in playwright/paint/faults_pinned.spec.ts and not fixed.
- **Honest sessions settle.** In the three ordinary sessions, 0 of 13, 0 of 9 and 2 of 5 inputs were unsettled, the two being a paste that waits on the clipboard.
- Every session carries the 16 static `every-command-is-visible` results of slice A and nothing else that is not listed above.

### What it cost in doubt

- Counting a modal tool that waits for input as settled took the "not settled" doubts over all sessions from 3 798 to 468.
- 88 doubts of `trace.quiet-refusal` come from inputs whose taker the recorder does not know.
- Trace sizes with the table of states: 61 KB, 39 KB and 24 KB for the three ordinary sessions, and 212 KB for a stroke of 500 moves, which was 5.6 MB without the table.

### Writes

- Every command declares `writes` except undo, redo, new and open. Undo and redo change whatever their step changed. New and open reset every canvas's view, which a write naming the input's own canvas cannot say.
- A change outside any term is declared as such: the clipboard, pixels, shape corners and files.
- tests/uxadapter/views/paint.writes_unseen.txt lists the declared writes that no driven state changed, so a declaration made wider shows as a difference.

### Faults of the checker that the recorded sessions found

Each was fixed on `master` the same day, after a review.

- **A refused command was charged with a write.** The app writes its last refusal into a declared term. The model now lists the terms a refusal may change (`refusalWrites`).
- **A machine result stated the checker's belief as a fact about the app.** It now states what the trace shows: where this step starts, and where the step before it for that copy ended.
- **`trace.quiet-refusal` matched every input on which no command ran**, including a control edit and typing in a field. It now holds a refused command or an input that nothing took.
- **An instance id that holds a `#` was cut short**, so a change in a canvas during that canvas's own gesture went unreported in the paint app.
- Two decisions of the planning session were wrong and a review reversed them: a refused input held to nothing at all, and a set of possible machine states after a refused step.

### What is still not checked

- Nothing holds a text field or the handler stage of a keymap to what it may change.
- No command can declare a write to every instance, or a write to whatever an undo step changed.

## 6. For the owner

None of these blocks the next step.

- **The hooks cannot be used by an app that runs the prebuilt bundle.** The bundle holds a private copy of the module. One exported name in the `pathux` barrel, holding the eight reader functions, would fix it. That adds public API.
- **`pnpm run test:tracked` is run by nobody unless they know to.** It could join `pnpm run test`, which would double the suite's time, or be named in CLAUDE.md as the check for a change to the tool system.
- **The two macro faults** are behaviour of the library that other applications may rely on.
- **The update pass that leaves the context on the last canvas** is behaviour of the library too. Step 4.10 would fix it, since a rule now states it.
- **Every command of the paint app calls `api.notifyChange()` with no path.** That wakes every watcher, and the falloff curve's 200 ms debounce then holds the app unsettled after each command. No rule states it, so O8 does not put it on step 4.10's list.
- **A key's release during a pan** is handled by the canvas's own listener while the gesture runs. `exclusive-gesture` would report it if the inputs settled, and no model can avoid that until a machine row can name a key's release (J27).
