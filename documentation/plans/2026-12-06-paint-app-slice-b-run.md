# The first run of slice B on the paint app

The rest of step 4.7 and step 4.8 of [the stage 4 plan](2026-12-05-paint-app-stage-4.md): the
app's own Playwright specs recorded, the rules of step 4.4 and the library's trace rules run on
every trace, and each result sorted. No rule was written for the run.

## What was built

- **The recording switch.** `UXMODEL_RECORD_SPECS=1` records every test of playwright/paint/
  except the recorder's own specs and tests that plant a fault in the recorder. The fixture lives
  in playwright/paint/app.ts, and playwright/paint/spec_traces.ts does the work.
  - A recorded test's own page loads paint/uxmodel/index.html, which is the app with the
    recorder. Each page load is a trace of its own.
  - The schema is read once in each worker, on a page of its own, because the reader drives the
    app through states. Reading it on the test's page broke 13 tests on the first try.
  - A pinned `FAULT` test is recorded, and its trace file says it is one.
  - Pages a test opens with `browser.newPage()` are not recorded. The writes spec and the
    `beforeAll` hooks that read the model open such pages.
  - The traces go to `UXMODEL_SPEC_TRACES`, or to playwright/paint/spec-traces, which git
    ignores.
- **The run.** playwright/paint/uxmodel_trace_run.spec.ts runs in Node when
  `UXMODEL_TRACE_RUN=1` is set, on what an earlier run wrote: 101 spec traces, 45 recorder
  sessions without the planted ones, and the 49 snapshots of step 4.4. It runs `runRules` (the
  house rules, the rules of `Selection`, and the guarantees) with `QuietPressTrace`,
  `RestoringRows`, `DeclaredWrites` and `QuietRefusal`. The conformance checks come with every
  check of a trace.
- **The view.** tests/uxadapter/views/paint.trace_findings.txt is written with `UPDATE_VIEWS=1`
  and compared by the same spec. The counts and the coverage go to run-report.txt beside the
  traces, since they vary between runs.
- **Coverage.** playwright/paint/uxmodel_trace_coverage.ts lists which machine rows, commands,
  keymap entries and controls the traces reached.

## The time

- The paint folder took 376 s with the switch off and 369 to 392 s in six runs with it on, at
  the default worker count. Recording adds no time that the run-to-run spread does not hide.
- The trace run takes about 20 s.

## Library trace rules that could not run

- `slotRestored` comes only from a `Mode` claim, and the app claims no `Mode`. The protocol has one
  slot, and the app keeps the tool of each mode in its own term (`tools.brush` and
  `tools.shapeTool`). `slotRestored("…", tools.mode, "SHAPE", tools.shapeTool)` would be a
  meaningful rule, but instantiating it by hand amounts to writing a rule, which this run does
  not do.
- The other four ran. `QuietPressTrace`, `RestoringRows` and `QuietRefusal` were never decided on
  any input, as the unverified section below explains.

## What the view holds

- 45 distinct `violated` results: 19 `controls-follow-commands`, 16 `every-command-is-visible`, 5
  `conformance.machines`, and one each of `command-writes`, `conformance.writes`,
  `trace.declared-writes`, `has-a-brush` and `min-target`.
- 11 withdrawals that a recorder session asserts, all of them the shape panel's presence after a
  release.
- No model problems.
- Every rule the run applies that was never violated, nor withdrawn where a recorder session
  asserts it. The list comes from the rules applied (the rule set, each claim's protocol check,
  the model's guarantees about its machines and commands, the conformance checks), not from the
  findings that came back, and the spec fails if a finding names a rule outside it. A rule that
  gave no finding in a run reads the same as one decided once.
- The unverified results by rule and kind of reason, without counts. A kind that turns on how fast
  the inputs came ("an input had not settled", "a tool was still running") is stated once in the
  section's header and never on a rule's line.
- run-report.txt beside the traces lists the withdrawals that timing decides. It also counts the
  sessions that decided each rule.
- The view built from each of the builder's three runs of the folder and from the reviewer's 103 spec
  traces (review 53) is the same bytes. The reviewer's traces were checked with the sessions and
  snapshots of two of those runs. An earlier form of the view listed the rules decided in every
  session, and the reviewer's run added three `handler-writes:canvas.shape.*.preview` lines to it.
  A handler gives a finding only from a settled input, those three were decided in 1 of 195
  sessions there and in none of the builder's, and so the heading claimed more than held.
- One line can still change with timing. If inputs 7 and 8 of "releasing Space before the button
  still ends the pan" both settle, the view gains a `violated` line for
  `exclusive-gesture:canvas.paint`, which then leaves the list of rules never violated.

## Why the view leaves timed withdrawals to the report

- The first view listed each withdrawal with its sessions, and two runs differed in about 300
  lines. Every line that differed was a withdrawal whose reason was an input that had not settled.
- An input of a spec settles only if the next input comes after the app is quiet. After a tool
  runs or a notification arrives, the recorder waits for two whole update passes of the screen to
  begin and end, and the passes run from a 150 ms timer, so this is at least 300 ms. It also waits
  for every pending `canRun` answer, notification flush and debounce timer, and for the tools that
  are running. The falloff curve's debounce is 200 ms after any command. The specs drive the app
  faster than that, and how often they beat those waits varies from run to run.
- One run's numbers: in the specs' traces, 775 of 903 inputs had not settled. In the recorder's
  sessions, which wait for the app, 209 of 818 had not. The reviewer counted 676 of 906 in their
  run, waiting on the update passes (369), the falloff debounce (250, 88 on it alone) and a pending
  `canRun` answer (185).
- The falloff debounce is armed by every command of the app. The ops call `api.notifyChange()`
  with no path, which wakes every watcher. The curve widget's watcher has a 200 ms trailing
  debounce, so the app stays unsettled for 200 ms after each command even though the falloff did
  not change. In one run, 393 unsettled inputs of the specs waited on it, 213 of them on it
  alone, and 186 waited on a pending answer.
- A recorder session's withdrawals are kept whole when its spec asserts them
  (playwright/paint/uxmodel_recorder_results.ts). The withdrawals of the specs' traces, and of
  `settle-keys-cutting`, whose test leaves its settling to timing, are listed in run-report.txt
  with their sessions. In the builder's runs they were all `conformance.presence`,
  `conformance.declared-change` and `exclusive-gesture:canvas.paint`.

## A known fault of the recorder, not fixed here

- When a tool run by code starts, its record begins and the record before it closes while that
  tool's `canRun` is still pending. The earlier input then reports the later input's tool as its
  own wait, and is recorded unsettled.
- 108 of the reviewer's 185 inputs that waited on a pending answer named the next input's own tool,
  and 111 of 186 in each of the builder's three runs.
- The fault errs toward doubt: it leaves an input undecided and never decides one wrongly.

## The sort

Violated:

- `command-writes:view.zoom(dir=1)`, `conformance.writes` and `trace.declared-writes` on View >
  Zoom In: true of the app. After an update pass `ctx.canvas` is the last canvas in screen order,
  so the command zooms a canvas the record does not name. Pinned by "FAULT: after an update pass a
  View menu command acts on the last canvas in screen order". The library rule reports the same
  write as the guarantee and the conformance check.
- `conformance.machines` on a second pointer's press and move during a stroke: true of the app.
  Pinned by "FAULT: a second pointer during a stroke starts a second stroke". The move is the same
  fault seen a second time.
- `conformance.machines` on a second pointer's press and release during a pick: true of the app.
  Pinned by "FAULT: a second pointer during a pick drags a second shape".
- `conformance.machines` on a late `other gesture canvas.paint 5` that starts in idle while the
  canvas is still stroking: true of the app. Pinned by "FAULT: a click while the toolstack's lock
  is busy leaves a stroke running with no button held".
- `has-a-brush` in the snapshot of a file with no brushes: true of the app. Pinned in
  tests/uxadapter/views/paint.findings.txt (step 4.4).
- `controls-follow-commands`, 19 results over undo, redo, the layer buttons, Delete Brush, Raise
  and Lower: true of the library. `container.tool` never asks `canRun`, so a tool button is drawn
  enabled while its command refuses. Pinned in paint.findings.txt.
- `every-command-is-visible` for the 6 commands whose one route is a hotkey (the two radius steps
  and the four arrow nudges): true of the app. Pinned in paint.findings.txt.
- `every-command-is-visible` for `toolmode.set` and the four `toolmode.set_shape_tool` commands:
  true of the app. The header's icon buttons write `tools.mode` and `tools.shapeTool` and run no
  command, so each command's one route is its hotkey. Pinned in paint.findings.txt. The buttons are
  a visible route to the same state, only not through the command, so a rule over the routes to a
  state rather than to a command would pass.
- `every-command-is-visible` for `paint.stroke`, `shape.add`, `shape.select` and
  `shape.translate`: the rule is too strong for this app. The rule asks every command for a menu
  row or a button. These four commit a drag on the canvas, and a menu row cannot supply the drag's
  points. The canvas the drag starts on is visible, and so are the mode and tool buttons that
  choose which of them a drag makes.
- `min-target` on the layer name, 17 pixels high: true of the app. Pinned by "FAULT: only the name
  text takes the double-click that renames a layer".

Withdrawn:

- The 11 withdrawals of the shape panel's controls after a release, in three recorder sessions:
  true of the app and honestly withheld. The release closed before the update pass drew the panel,
  and the record says it had not settled. Each is asserted, with this reason, in
  uxmodel_recorder_results.ts.
- `conformance.presence` where timing decides it: honestly withheld. A mode's panels are built on
  the update pass after the mode changes, and the next input of a spec came first.
- `conformance.declared-change` where timing decides it: honestly withheld. A term changed between
  two records because the earlier input had not finished when the later one came.
- `exclusive-gesture:canvas.paint` on `other keyup Space` during a pan, in one canvas spec: withheld
  because the release had not settled. The reviewer settled inputs 7 and 8 of "releasing Space
  before the button still ends the pan" and the checker said `violated`: a taker the trace does not
  name took input 8, the last step of `canvas.paint` before it ended in panning, and
  `canvases[n].spaceDown` changed. Settling input 8 alone leaves it withdrawn.
- The planning session's decision on it: the result is true of what the trace shows, since the canvas's
  own key listener handles the release while the pan runs, and no model can avoid it, because a
  machine row cannot name a key's release. It goes to the task list as a gap of the language. If
  both inputs ever settle in a run, the view gains a `violated` line.

Model problems: none.

## The unverified results

Counts over all 195 sessions of one run, by rule and kind of reason, largest first:

- 1972 `Selection.active-is-selected` and 1972 `Selection.items-exist`, an input had not settled
- 1282 `controls-follow-commands`, the control is not shown in the snapshot
- 986 `has-a-brush` and 986 `selection-on-active-layer`, an input had not settled
- 780 `machines-sound` and 195 `surfaces-declared`, code the model cannot read
- 690 `conformance.presence`, 271 `conformance.writes` and 271 `trace.declared-writes`, an input
  had not settled
- 265 `trace.quiet-refusal`, 135 `conformance.takers`, 50 `conformance.keys` and 11
  `conformance.declared-change`, the trace does not say what took an input
- 146 each of `controls-follow-commands` and `valid-state`, and 49 of each of the four trace
  rules: the evidence is of the other kind (a trace rule on a snapshot, or a snapshot rule on a
  trace)
- 126 `restoring-rows`, 83 `quiet-press`, 30 `declared-change`, 24 `declared-writes` and 18
  `quiet-refusal`: nothing in the trace to test
- 101 `quiet-press`, 25 `restoring-rows`, 25 `conformance.machines`, 6 `quiet-refusal`, 2
  `declared-change` and 1 `exclusive-gesture`: an input had not settled
- 87 `quiet-refusal` and 73 `declared-change`: an input the language has no word for (a test's
  `execTool`, a key's release, a late gesture row)
- 70 `opaque-reads`: an answer pending on one side only
- 15 `conformance.keys`: a modifier alone, which no keymap binds
- 11 `conformance.writes`: a handler or command declares no writes
- 10 `quiet-refusal`: a tool was still running
- 5 `valid-state`: a term the snapshot does not record
- 4 `controls-follow-commands`: an answer pending in the snapshot
- 1 `declared-change`: a term recorded on one side only
- 1 `conformance.writes`: the input names no instance

What would decide the five largest groups:

- The two `Selection` invariants, `has-a-brush` and `selection-on-active-layer`, unsettled: more
  that the recorder could know. Most of these states wait only on the update pass or on the
  falloff debounce, and neither can change `doc.selection`, `doc.layers` or `tools.brushes`. If
  the recorder said which terms a pending wait can still change, an invariant over other terms
  could be decided in that state. The app could also notify the paths a command wrote instead of
  calling `notifyChange()` with no path, which would end the falloff debounce's part.
- `controls-follow-commands` on a control not shown in a snapshot: nothing. Each control is
  compared in the snapshots where it is drawn.

The three library trace rules that were never decided:

- `trace.quiet-press` asks that a press change nothing. Every press on the canvas starts a
  gesture, and the next input (a move) comes before the update pass that the press owes, so no
  press settled. The pass redraws controls and writes no term, so more that the recorder could
  know (which terms a pending pass can change) would decide it.
- `trace.restoring-rows` asks that Escape or a pointer cancel leave the state as it was before the
  gesture. The traces with such a row recorded it unsettled, for the same reason. The same
  knowledge would decide it.
- `trace.quiet-refusal` is undecided mostly because the trace does not say what took an input.
  Canvas moves outside a gesture reach no machine row, and the canvas's `on_keydown` does not call
  `preventDefault` on keys it ignores. A declaration that an idle move over the canvas is taken by
  nothing would decide the moves. The keys need the canvas to say whether it used a key, which is
  more that the recorder could know.

## What the sessions covered

- Machine rows: 45 of 45 reached.
- Commands run by an input (not by a test's code): 25 of 45. Never reached that way:
  - run only from code: `app.new()`, `brush.delete()`, `layer.delete()`, `layer.move(dir=-1)`,
    `paint.export_png()`, `shape.copy()`
  - never run: `app.save_as()`, `brush.add()`, `brush.step_radius(dir=-1)`, `layer.clear()`,
    `layer.move(dir=1)`, `shape.cut()`, `shape.duplicate()`, `shape.order(dir=-1)`,
    `shape.order(dir=1)`, `shape.paste()`, `shape.translate(dx=-1)`, `shape.translate(dy=1)`,
    `toolmode.set_shape_tool(tool='LINE')`, `view.actual_size()`
- Keymap entries: 21 of 30. Never pressed: Key1 (`view.actual_size()`), ctrl+shift+S
  (`app.save_as()`), ctrl+shift+Z (`app.redo()`), `[` (`brush.step_radius(dir=-1)`), Down, Left,
  L, ctrl+C and ctrl+X in shape mode.
- Controls: 29 of 76. Never reached:
  - 21 menu rows. Only View > Zoom In and Edit > Undo (in tool_activity.spec.ts) were clicked, and
    the specs open each menu without choosing
    from it.
  - in the canvas header, Undo
  - in the Layers editor, Clear, Duplicate, Move Up, Move Down and the opacity field
  - in the properties editor, Add Brush, Delete Brush, Raise, Lower, the document's width, height
    and background, the brush's color and falloff, the shape tools' fill and stroke, and the nine
    fields of a selected shape
- A layer row was pressed. The model lists no node for a list's items, so the press is outside the
  list of controls.
- A rule observed over these sessions says nothing about the rows, commands and controls above
  that were never reached.

## A fault of the recorder, fixed

- A tool that a test ran from code just after a key was recorded as the key's command. Three runs
  disagreed on whether `key Escape` in the Edit menu ran `shape.copy()`.
- The recorder gave a tool to the input whose dispatch window was open, and the window closed on a
  `setTimeout(0)`. Chrome runs a DevTools task, such as the test's `page.evaluate`, ahead of that
  timer. In a probe, 13 of 15 such tools landed on the key. A posted message in place of the timer
  did no better.
- A tool with the route `code` now belongs to the input only while the event's `eventPhase` is not
  `NONE`. A new edge test, "a tool a test's code runs at once after a key is the code's, not the
  key's", fails without the fix.

## Faults of the checker

- None found in this run.

## What is not certain

- Whether a tool that an input's handler starts from a microtask, after the event has dispatched,
  is now recorded on its own. None of the 146 tests found one, and the edge specs pass.
- Whether the rule `every-command-is-visible` should exempt gesture commands, or the app should
  waive them. This run calls the rule too strong.
- Whether a reason kind kept on a rule's line could still change with timing. The builder's three runs and
  the reviewer's traces gave the same kinds on every line.
