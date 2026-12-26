# The UX model recorder

`scripts/uxadapter/recorder.ts` records a running path.ux app as a trace of the UX model
(`TraceEvent` in scripts/uxmodel/trace.ts). It holds nothing of any one app. The paint app's UX
model page starts it (`window.uxRecorder.start(schema)` in paint/uxmodel/page.ts), and
playwright/paint/uxmodel_recorder.spec.ts drives the sessions.

The rule for a snapshot holds for a trace too. A record may leave a fact out, and must not record
something the app did not show. Where the library cannot say who took an input, the record says so
in an `unknown <reason>` taker rather than naming a guess.

A trace written by the recorder uses the forms scripts/uxmodel/trace_forms.ts describes for a
recorder that cannot know everything:

- `takenBy: "unknown <reason>"`, where the reason says what held the input or why nothing says;
- `input: "other <event> <detail>"`, for a key's release, a tool started outside any input's
  dispatch, and a machine row reported late (`other gesture <machine> <row>`);
- a `notified` term carrying the instance it is about, as in
  `canvases[n].zoom@paint_canvas#11`;
- an `owner` on each instance record.

The paint specs hand the trace to `traceFromJSON` as written, and check it with the house rules
and the library's `QuietRefusal`. They hold each session's `violated` results, withdrawals and
model problems to a table with a reason for each (playwright/paint/uxmodel_recorder_results.ts).

## Turning it on

- `new Recorder(ctx, { model, families, surfaces, timeout, tracker }).start()` turns the tool
  system's tracking on, sets the input tap, and sets the screen's key probe and the note sink. `stop()` removes all of them, reads the state after an input still
  open, and turns tracking off again unless it was on before.
- **The input tap** (scripts/uxadapter/input_tap.ts, imported as `path.ux/uxadapter/input_tap`)
  adds capture listeners on `window` when it is first evaluated. A window runs its capture
  listeners in the order they were added, and the menu wrangler adds its own when FrameManager
  loads. A page that records therefore imports the tap before anything else: paint/uxmodel/page.ts
  does so on its first line. Imported later, the menu wrangler hears a key first, and an Escape
  that closes a menu is read with the menu already shut.
- With no recorder running, the library carries three tests of an unset variable: the screen's
  key probe (scripts/screen/key_probe.ts), the path watcher's notification hook
  (`activityOn` in `notifyPathChange`), and the note sink (scripts/uxadapter/notes.ts).
- `surfaces` are the declared surfaces (`Declarations.surfaces`). A pointer on an element
  their selector matches, or inside one, lands on that surface: the paint app's canvas view is
  `paint_canvas/surface:view`. Without one the recorder uses the model's one surface of the scope,
  and records no pointer input where there is none.

## Recording the paint specs

- `UXMODEL_RECORD_SPECS=1` records the paint app's own Playwright specs. The `test` that
  playwright/paint/app.ts exports carries a fixture that decides for each test, and
  playwright/paint/spec_traces.ts does the rest.
- A recorded test's own page loads paint/uxmodel/index.html, which is the app with the recorder,
  in place of the app's page. Each load saves the trace of the load before it, and the test's end
  saves the last one. The schema is read once in each worker, on a page of its own, because the
  reader drives the app through states.
- The recorder's own specs are not recorded, since they record for themselves. A test whose title
  or group names a planted fault is not recorded either, and neither is a page a test opens besides
  its own. A pinned `FAULT` test is recorded, and its file says so.
- The traces go to `UXMODEL_SPEC_TRACES`, or playwright/paint/spec-traces, which git ignores. Each
  file holds `{ test: { file, title, fault, part }, trace }`.
- `UXMODEL_TRACE_RUN=1` runs playwright/paint/uxmodel_trace_run.spec.ts on what an earlier run
  wrote: these traces, the recorder's sessions (`UXMODEL_TRACES`) and the snapshots
  (`UXMODEL_SNAPSHOTS`). It holds what does not vary with timing to
  tests/uxadapter/views/paint.trace_findings.txt, and writes the counts and the coverage to
  `run-report.txt` beside the traces.
- The same spec runs the paint app's desktop rule set (playwright/paint/uxmodel_rules.ts) over the
  same sources, the sessions of playwright/paint/uxmodel_review_sessions.spec.ts included. Those
  sessions write `review-*.json` and `text.json` to `UXMODEL_TRACES`, and the run holds its view to
  tests/uxadapter/views/paint.review_findings.txt, with `review-report.txt` beside the traces. The
  first view leaves the review's sessions out.

## One record for each input

| Input                          | Recorded as                 | When                                                                                                                                       |
| ------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| A key press                    | `key <chord>`               | each `keydown`, a modifier key and a repeat included                                                                                       |
| A click on a menu row          | `click <popup>/<row key>`   | the `pointerdown`; its moves, its release and its `click` belong to it                                                                     |
| A click on a menu-bar title    | `click menu/open:<popup>`   | the same                                                                                                                                   |
| A click on a tool button       | `click <node>`              | the same                                                                                                                                   |
| A press on a bound widget      | `edit <node>`               | the same                                                                                                                                   |
| A press on a family member     | `click <member node>`       | the same                                                                                                                                   |
| A `click` with no press        | as the rows above           | the `click` itself, as a focused button's Enter or code sends it                                                                           |
| A pointer on a surface         | `pointer <event> <surface>` | each `pointerdown`, `pointermove`, `pointerup`, `pointercancel` and `wheel`; a press held on a surface keeps its surface until the release |
| A key's release                | `other keyup <chord>`       | a `keyup` that does not belong to the key input still open                                                                                 |
| A tool no input's dispatch ran | `other tool <command>`      | the tool's start, when no input's event is being dispatched                                                                                |

A press on anything else (an area's empty chrome, a screen border) is no input of the model and
is not recorded. A press and the `click` it ends are one input: the `click` completes the press
that came before it, and starts an input of its own only when no press did.

A press held on a control stays open until its release: the input does not settle while the
button is down, and `waitingOn` names the release while it is held. A menu row runs its command on
the release, so without this the command would land in no input.

## What each field holds

- **`input`, `scope`.** A key's scope is the open menu's popup, or the editor of
  `screen.sareas.active`, which is where the screen sends keys. A press's scope is the area under
  it, or the popup of the row.
- **`instance`.** A press inside an area of an instanced scope, a pointer event on its surface,
  or a key that the area's own keymap or `on_keydown` took belongs to that area's instance. Every
  other input belongs to the instance in use.
- **The instance in use** is the area of an instanced scope the person last worked in
  (`InUseTracker` in scripts/uxadapter/in_use.ts):
  - a press in it;
  - a wheel event it handled, which its handler shows by calling `preventDefault`;
  - a key its own keymap took, or its `on_keydown` took and prevented.
- A modifier alone, a key the screen's own keymap took, and the pointer passing over an area do
  not move it. Where no area has been used yet, or the one used last is gone, no instance is in
  use and the record names none; the tracker does not fall back to an area used earlier.
- The instance in use is not `ctx.canvas`, which follows the last context pushed. A state's
  `activeInstance` is the instance in use when it was read, so an input that moves the instance
  in use has the old one before it and the new one after it.
- **`takenBy`.**
  - A key is named from what the screen reported through the key probe. A keymap that took it is
    `keymap <id>` under the id the adapter gives it (`#n` included). A key the screen kept from
    the keymaps for a focused text input is `field <node>` when a control of the model holds the
    focus. An area's `on_keydown` is `keymap <scope>.on_keydown` only when the handler called
    `preventDefault`. A modal handler is `machine <id>` once the app has noted an owner. Nothing
    is `nothing`.
  - A press on a control or a menu row is `control <node>`.
  - A press on a family member or on a surface is `unknown …`, since only the app's listeners
    serve it. A pointer input on a surface is `machine <id>` only once the app notes a step or a
    hold for it. While an owner is noted, an input the app noted nothing for stays `unknown …`
    and names the owner.
  - A key held by an open menu, by a modal tool with no owner noted, or by another modal handler
    is `unknown …`, naming the menu or the tool. A key during a gesture whose machine the app
    noted as the owner is `machine <id>`; the paint app's stroke reports such a key held. These are read when the key arrives: from the menu
    stack, `haveModal()` and the tools open. The screen never sees such a key, so the key probe
    reports nothing for it.
  - An area's `on_keydown` that did not `preventDefault` is `unknown …`, since nothing says
    whether it used the key. A key's release is `unknown …` too.
- **`command`, `ran`, `refusal`.**
  - The command is the first tool the input started whose command the model declares
    (`commandId` of the tool event's `command`).
  - A tool belongs to the input whose event was being dispatched when the tool started,
    counting up to the next macrotask. Any other tool (one a timer queued, for example) gets its
    own record (`other tool …`).
  - A tool started by code (route `code`) after the event has finished dispatching gets its own
    record too, even inside that window. The browser runs some tasks ahead of the timer that ends
    the window, a test's `page.evaluate` among them, and a test that pressed a key and then ran a
    tool from code had the tool recorded as the key's.
  - `ran` and `refusal` come from the command tool's end event. A modal tool that has no end
    event yet but waits for input has run its start, so it gives `ran: true`. Any other tool with
    no end event when the state after the input is read leaves `ran: false` with no refusal, the
    input not settled, and the tool named in `waitingOn`.
  - `ran` belongs to a command: with no command it is false, though the input started a tool the
    model does not declare, such as a shape gesture. That tool is kept in the input's note.
  - A bound widget writes its datapath directly, through no tool, so an edit records
    `ran: false` with the term in `notified`.
- **`step`, `facts`.** These hold what the app passed to `noteStep` for the input. With no
  call, a pointer input has no step, which the checker reads as a trace that does not name the
  row.
  - `noteStep(step, facts, cause)` and `noteHeld(machine, cause)` go to the input that
    `cause` (the DOM event) belongs to, not to the latest input. With no `cause`, a note goes to
    the open input. A note whose cause the recorder did not hear goes to `strays`.
  - An app may report a row late: a press is reported once its tool starts, after an awaited
    `canRun` or a busy lock. A note that comes while its input's record is open is part of it.
    A row that comes after the record closed is recorded when it comes, as a record of its own:
    `other gesture <machine> <row>`, with the step, the facts, the instance, and the states
    before and after at that moment. The index of the input that caused it is in the record's
    note (`causedBy`), since the input's spelling has no place for it. A hold that comes late
    changed nothing and is kept in the closed input's note. No closed record is rewritten.
  - A late row can come inside another input's dispatch, as when a key's handler frees the lock
    a press was waiting on. Its record then begins once that dispatch is over, so the input keeps
    the command its handlers ran and what that changed. The owners noted meanwhile wait with it,
    so the record's state before still has the owners the row found.
  - Sometimes no machine noted a press and its tool had not begun when its record closed. Then the
    press is `takenBy: unknown the press started <tool>, whose gesture had not begun …`. It is
    not settled: it waits on that tool.
  - A hold is recorded as `takenBy: machine <id>`, no step, no command and `ran: false`. A second
    note for one input replaces the first, which the input's note keeps in `leftOut`.
  - Each pointer held down is tracked by its id, so the moves and the release of a first pointer
    stay its own while a second pointer presses.
  - The owner is what the app last passed to `noteOwner(machine, instance)`, read into each state
    as it is read. A late step therefore does not move the owner in states read before it came;
    its own record's state after shows the owner it set.
  - Owners are per instance. The paint app's bridge (paint/uxmodel/gesture_notes.ts) tracks each
    run of a machine by the run number its reports carry, and a canvas's machine owns the canvas
    while any run on it is open, so a touch release does not clear the owner of a mouse stroke
    still open on the same canvas. Each state carries the owner on its instance's record, and a
    top-level `owner` only for a machine of no instanced scope.
- **`before`, `after`.** Each state holds every term's value (each instance's own), each
  command's answer, `pending` for an answer still a promise, `present` for each control the model
  gives a presence condition, the instances, the instance in use, the focused field and the
  noted owner. They are read by `readLive` (scripts/uxadapter/snapshot.ts), the synchronous core
  of `readSnapshot`, without measuring sizes.
- **A read leaves the app as it found it.** Answering an instance's commands pushes that area's
  context, and pushing a context moves the context wrangler's last area, which `ctx.canvas` and
  `ctx.activeArea` follow. An update pass does the same for every area in turn, and an open
  popup's context proxy copies the wrangler as it was when the popup opened back onto it.
  `keepingContext` (scripts/uxadapter/area_context.ts) saves the whole wrangler, and which
  wrangler the modal system locks, and restores both. It wraps all of `readLive`, and each of
  the update passes `readSnapshot` runs while it waits for the screen to settle; the frames in
  between are the app's own. playwright/paint/uxmodel_read_unchanged.spec.ts holds both reads to
  that, with a menu or a dropdown open, and with the screen's own passes paused so that a pass a
  read ran would show.
- **`notified`.** These are the terms whose change notifications (`notifyPathChange`, through
  the activity hook `onPathNotify`) arrived while the input was open. A path reaches the terms on
  its subtree and above it, with a member's key read as `[n]`. A term of an instanced scope carries
  the instance after `@` when its key is in the path. A path that names no member gives the plain
  term, which the checker reads as "the trace does not say which instance".
- **`settled`, `waitingOn`.** These are described in the next section.

## When the state after an input is read

An input is settled when nothing any input started is still running. A modal tool that has
finished starting and waits for its next input is not running: the state between two moves of a
stroke is a real state of the app, and the machine's table describes it. Everything else is
running: a tool before its handler has taken the input or after the handler gave it back, a
`canRun` answer, the toolstack's lock, a handler's method that returned a promise, a notification
flush or a debounce. The recorder reads that as `settleState().idle`. Where
the input ran a tool or a notification arrived, the recorder also waits for two of the screen's
update passes, which rebuild the controls a change shows. Without that wait, a control's presence
would be read before the editor redraws it.

The drawing an earlier input started counts too. An input that closes unsettled because the next
input arrived leaves its change undrawn, and the next input inherits the passes it owed: it
settles only once they have run, though it changed nothing itself. A change notified while no
input is open is inherited the same way. Without this, a key pressed just after a release could
settle with the shape's panel not yet built, and the next input would find a state that no input
made.

The state after an input is read at the first of three moments.

1. **It settled.** The recorder polls `settleState()` once a macrotask. It needs two settled reads
   a macrotask apart and the update passes. The input is recorded `settled: true`.
2. **The next input arrived.** The recorder's capture listener on `window` runs before any of the
   app's listeners, reads the state once, and uses that one read as the state after the open input
   and the state before the new one. The read calls getters, `canRun` (directly, so the tool system
   counts nothing), and DOM reads that change no state. The input is recorded settled only if
   `settleState().idle` is true at that moment and no update pass is owed.
3. **The timeout passed** (3 seconds unless the options say otherwise). The input is recorded
   not settled.

An input that has not settled names what it waited on:

- `tool` or `answer`, for a declared command's tool, by the stage it was in;
- `flush`, for the notification flush;
- `timer`, for a debounce (by datapath), the screen's update pass, the toolstack's lock, a
  `canRun` answer of a tool the library does not name, and a tool the model does not declare
  (the form has no other place to name it).

A key is spelled as `normalizeChord` spells a keymap's chord. A key the library's key table has no
name for is spelled as the browser names it (`key F7`).

The recorder holds no input back. It only reads.

## A term that changes between two inputs

Each input's state before it is read when the input arrives, so a change between two inputs shows
as a difference between one input's state after it and the next input's state before it. The
checker reports that as changed outside any input, unless the earlier input had not settled. The
recorder keeps the notifications that arrived while no input was open in `between`; a tool that
starts then is recorded as an `other tool` input.

A key's release is recorded as an `other keyup` input, so the change it makes lands in a record.
In the paint app, releasing Space clears `canvases[n].spaceDown` through the canvas's own window
`keyup` listener, and the record of the release shows that change.

## Sharing state

Two reads that hold the same facts are one object: each read is keyed by `stateKey`, and a read
equal to the last one is replaced by it. An input whose state did not change therefore shares its
state with the inputs around it. `traceToJSON` writes each distinct state once, in its `states`
table, and each input's sides as indexes into it, so the sharing survives the JSON form.

A stroke of 500 pointer moves in the paint app recorded 503 inputs and three distinct states. The
JSON form is 184 KB; written with every state in place it was 5.6 MB.

## What cannot be known

- Whether an area's `on_keydown` used a key it did not `preventDefault`.
- Whether the app's own listeners on a surface or a family member took a pointer.
- Which tool queued another: a tool started from code after the input's dispatch gets its own
  `other tool` record, and is not the input's command.
- Which instance a notification is about, when its path names no member. The term is then
  written plain, with no instance.
- Which machine row a pointer fired, until the app calls `noteStep`. The paint app reports its
  rows through `addGestureListener` (paint/core/gesture_report.ts), and
  paint/uxmodel/gesture_notes.ts passes each report on with its causing event.
- Whether a change seen at the moment the next input arrived came from the open input or from
  something else running then. Such an input is recorded not settled.
- What a tool another input started changed while this input was open. A tool seen running
  during an input that has ended, or has come to wait for input, by the time the input closes
  may have changed the state under it. The input is then recorded not settled, waiting on that
  tool. A press whose stroke starts once a busy lock frees is the case: the stroke's push onto
  the undo stack lands in whichever input is open then.
- Whether a macro left open for good is still doing anything. The two macro faults pinned in
  tests/toolMacroFaults_pinned.test.ts leave a macro open with nothing holding the input, so the
  macro never waits for input, and every input after it is recorded not settled, waiting on the
  macro. The macro has not ended, which is true, but it runs nothing.
