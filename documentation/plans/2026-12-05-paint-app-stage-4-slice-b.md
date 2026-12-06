# Paint app stage 4: what slice B has built

Status: **in progress.** Step 4.5 and the library half of step 4.6 landed on `master` on 2026-12-06. The recorder, the machines and the first run with traces are not built. Date: 2026-12-06.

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

## 3. For the owner

None of these blocks the next step.

- **The hooks cannot be used by an app that runs the prebuilt bundle.** The bundle holds a private copy of the module. One exported name in the `pathux` barrel, holding the eight reader functions, would fix it. That adds public API.
- **`pnpm run test:tracked` is run by nobody unless they know to.** It could join `pnpm run test`, which would double the suite's time, or be named in CLAUDE.md as the check for a change to the tool system.
- **The two macro faults** are behaviour of the library that other applications may rely on.
