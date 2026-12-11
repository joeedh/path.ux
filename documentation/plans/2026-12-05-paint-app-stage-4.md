# Paint app stage 4: the UX model on the desktop app

Status: **done on 2026-12-09.** Pressure-tested on 2026-12-05, and the owner decided section 4 the same day. Steps 4.0 to 4.4 are done, which is slice A. Slice B's steps 4.5 to 4.9 are done too. Steps 4.10 and 4.11 are done too, so the stage is done. The owner decided the open items on 2026-12-10, and [the record](2026-12-05-paint-app-stage-4-record.md) says in its last section what followed. Date: 2026-12-05.

- This is the detailed plan that stage 4 of [the integration plan](2026-12-04-paint-app-integration.md) asks for.
- It carries out group C of [the task list](ux-model-lint-tasklist.md) against the paint app, and tasks B6 and B7 with it.
- The language is described in [the language plan](2026-12-03-ux-model-language.md). The checker it runs is on `master` since 2026-12-05 ([the record of the fixes](2026-12-05-ux-model-checker-fixes.md)).
- The app is on the branch `paint-app`, in `paint/`. [The UX review](2026-12-04-paint-app-ux-review.md) holds 46 findings about it that nothing has fixed.
- [What the pressure test changed](2026-12-05-paint-app-stage-4-pressure-test.md) is a file of its own.
- Sections 7 to 9 are in [the acceptance checks](2026-12-05-paint-app-stage-4-checks.md), and [the reviews](2026-12-05-paint-app-stage-4-reviews.md) have a record of their own.
- [What slice A found](2026-12-05-paint-app-stage-4-slice-a.md) holds the results of steps 4.2 to 4.4.
- [What slice B has built](2026-12-05-paint-app-stage-4-slice-b.md) holds the results of steps 4.5 to 4.7, and [the first run of slice B](2026-12-06-paint-app-slice-b-run.md) those of step 4.8.
- [The rules from the review](2026-12-06-paint-app-review-rules.md) holds the results of step 4.9.

## 1. What the stage has to answer

- **Can the app be described?** Every command, key, control, piece of state and gesture of the desktop app is in a model that the checker reads, with a list of what did not fit.
- **Does the description stay true?** The model comes from the running app where it can, and a check fails when a part written by hand stops matching the app.
- **Are the rules worth having?** Each of the 46 review findings is sorted by whether a rule states it, and each fault the rules find is sorted by whether the review had it.
- **What does it cost?** Lines of model, changes the app needed before it could be described, and changes the library needed.

The stage is done when section 7's table is filled in and section 8's record is written. A rule set that passes is not the aim: an answer of "this cannot be stated" is a result.

## 2. What the stage starts from

Facts about the app at `cbdc321a`. The pressure test checked each against the code and corrected six.

- **Commands.** Every hotkey and every menu row names a toolpath string, and no hotkey uses a callback. **A toolpath carries arguments**: `layer.move(dir=1)` and `layer.move(dir=-1)` are two commands of one `ToolOp` class, and so are Raster and Vector, and Raise and Lower. The record a tool button leaves holds the class's toolpath with the arguments stripped.
- **Not every control is a tool button.** The rows of the Layers list have raw `click` and `dblclick` handlers that run `layer.set_active`, a selection op and direct writes for visible, locked and the name.
- **Bound widgets write state with no command of the app.** A widget on a `noUndo` property calls `api.setValue` directly. That covers the mode selector, the shape tool selector, every brush setting and the style of a new shape. A widget on a property that can be undone runs the library's own `app.prop_set`.
- **Refusal.** Menu rows grey out from `canRun`. Buttons never do: a refused click writes to the canvas status line. A hotkey that matches is consumed even when its command refuses.
- **Asynchronous commands.** `shape.paste` answers `canRun` with a promise. Copy, cut, export, save and open also finish later.
- **State.** One document holds the layers, the active layer, the shape selection and the active shape. `ToolSettings` holds the mode, the shape tool, the brushes and the active brush. Most of it has datapaths.
- **State with no datapath:** the last refusal shown in the status line, the canvas's flag for a held Space key, the Layers list's closed and renaming flags, the toolstack's position, and the zoom and pan of any canvas but the one `ctx.canvas` names.
- **Kinds.** `Layer` has the sub-classes `RasterLayer` and `VectorLayer`. `Shape` has three. The data API has no type for a reference, and `activeShape` holds -1 for none.
- **Gestures.** Five modal ops: `paint.stroke`, `view.pan`, `shape.create`, `shape.pick_drag` and `shape.box_select`. **The canvas chooses among them on the press, before any op exists**, from the button, the held Space key, the shape tool and what is under the pointer. A press that the chosen op's `canRun` refuses is still consumed, and shows the refusal.
  - The three shape gestures change nothing until release and then run a separate command that can be undone.
  - The stroke is itself the command that can be undone, and the toolstack holds it from the press.
- **The press of a stroke changes state.** It places a dab, which raises `doc.layers[id].revision`. A cancel restores the pixels and raises `revision` again, so `revision` never returns to an earlier value.
- **Keys outside a keymap.** Space is handled in the canvas's `on_keydown` and a key-up listener on the window.
- **Modes.** The paint mode and the shape mode each give a keymap, a pointer handler and a part of the header. The other mode's controls are not built at all, and the shape panel is built when a shape first becomes active. The mode's keymap is live over the canvas and the Layers editor, and not over Properties.
- **Instances.** Two canvas editors can show one document. `ctx.canvas` is the canvas whose context was pushed last, which is not always the one the pointer is over.

## 3. Decisions the plan makes

Each is the planning session's choice and can be overruled.

- **D1. One machine describes the canvas's choice on a press and the modal op that the press starts.**
  - Each mode has one machine on the canvas. Its press rows hold the conditions the canvas tests: the button, the held Space key, the tool, and what is under the pointer as a fact the host computes.
  - A row's `canRun` is part of its guard. A press that is refused is a row of its own, which stays in the start state and writes the refusal.
  - The canvas reports the press row. The op it starts reports each later row.
  - **A modal op that only previews is not a command.** `view.pan` and the three shape gestures are rows of the machine. A shape gesture's release row carries the command it commits.
  - **The stroke is a command on its press row**, because the op is on the toolstack from the press. This is what the app does, and D2 follows from it.
  - A modal op that a key or a button starts has a start row on that command (question 37). The app has none today.
- **D2. The stroke is expected to break `quiet-press`, and that is recorded as a result.** The rule says a press alone changes nothing, and a paint stroke marks the canvas on the press by design. The stage records the finding, then tries two ways out and says which reads better: a waiver with its reason, or a narrower rule that allows a press whose machine can restore it.
- **D3. The model is read from the app wherever the app already holds the fact.** Commands, keys, menu rows, tool buttons and datapaths are read. A closed `requires`, a machine table, a keymap's mode condition and a protocol claim are written by hand, each beside the code it describes, and a trace checks each against what the app does.
- **D4. A closed `requires` is added beside a `canRun` where one can be written, and `canRun` stays.** The checker compares the two on every snapshot and every recorded input. Of the 26 `canRun` in the app, the pressure test expects 2 to close over datapaths as they are, 12 to close with terms the host computes (the kind of the active layer, whether it is locked, whether it is the top one), and 11 to stay opaque because they read an op's own inputs or `ctx.canvas`. Paste is opaque. The stage records the real counts.
- **D5. The checker runs in Node on files the app emits.** The app writes a schema, snapshots and traces as JSON, in the typed form the prototype did not build (C12). The mock host keeps building its model in memory.
- **D6. Tables are declared and recorded first, and one op is rewritten to run from its table.** `shape.pick_drag` is rewritten so that the table drives it, to measure what that costs. The others stay as they are.
- **D7. The first run of each slice uses rules written without the review.** The house rules and the library's protocol rules are run as they are, and the result is kept. Only then are rules written from the review. This is what lets the stage say which faults each side found alone.
- **D8. B6 and B7 are done here, against the app.** The owner chose on 2026-12-05 to stop work on the mock.
- **D9. A command of the model is one the app can reach.** The model lists a toolpath that a key, a menu row, a button or a machine row names. A tool the library registers and no route reaches (the graph, rich text, curve and list box ops) is listed as registered and left out of every rule.
- **D10. A bound widget is a control that writes its own term.** It has no command. A rule about routes to a command does not cover it, and the stage records each review finding that this leaves out. `conformance.declared-change` holds it to changing only the term it is bound to.
- **D11. A snapshot is not a schema of controls.** Controls that are built only in some state are collected over a stated list of states: each mode, with and without an active shape, with and without a second canvas. Commands, keys and menu rows are read with no input.
- **D12. Two slices.** Slice A needs no recorder, no instances and no machines, and answers the first question of section 1 for keys and controls. Slice B adds the trace. The stage can stop after either.

## 4. What the owner decided

The owner decided all eight on 2026-12-05, each as the plan recommended.

- **O1. `paint-app` and `fix-menu-meta-and-meta-key` are landed on `master`,** by rebase and fast-forward on 2026-12-05, and `master` of `scripts/path-controller` moved with them. Nothing is pushed.
- **O2. Who does the work.** The planning session runs Opus agents in a new worktree, and has each step reviewed by an agent that did not see the work. The builder's session stands down.
- **O3. Where the code lives (question 6, task C3).**
  - `scripts/uxmodel/` stays free of imports from the rest of path.ux.
  - The adapter goes in a folder beside it, `scripts/uxadapter/`, and may import the library.
  - Neither is exported from the `pathux` barrel. `package.json`'s `exports` already reaches both through its catch-all.
  - What forgedcc needs is not decided.
- **O4. Ids (questions 5 and 10, task C6).** An id is a scope, a discriminator and a subject, held as three fields from the start, and printed as `scope/kind:subject`. Keyed state stays deferred, and the stage records each place where the app wanted it.
- **O5. A command's id is its toolpath with its arguments.** `container.tool` records the full path in the button's meta record.
- **O6. The library gains hooks for the recorder,** behind a debug flag: an event when any tool starts and ends, a count of `canRun` answers still pending, and a way to ask whether a debounce timer is pending.
- **O7. Before the first run the app changes only in what makes state visible.**
  - Datapaths for the last refusal, the toolstack's position and each canvas's zoom and pan.
  - A term over a hash of a raster layer's pixels, read by the adapter in tests, since `revision` cannot show that a cancel restored anything.
  - An unsaved flag is new behaviour and waits for step 4.10.
  - Done 2026-12-05, reviewed by a fresh agent, and landed on `master`. The new paths are `lastRefusal`, `toolstack.cur`, `toolstack.length`, `canvases[areaId].{zoom,panX,panY,spaceDown}` and `layersEditors[areaId].renaming`. The hash is `rasterPixelHash` in paint/model/layer.ts.
  - `toolstack.*` and the membership of the two lists are not notified and have to be polled.
  - The toolstack drops its oldest steps when it passes its memory limit, so `cur` and `length` can fall in a long run.
  - The review found that a restored `_area_id` did not move the id generator, so an editor made after a file was opened could get an id that a loaded editor held. Fixed in the library, with a test.
- **O8. Step 4.10 fixes** every fault that a rule states and the review also has, and every fault that only a rule found. The review's findings about look and layout (U29 to U37 and U41 to U44) wait for a later pass.

## 5. What is not in this stage

- The mobile shell and a touch rule set. Those are stages 5 to 7.
- Growing the `trace` rule form (B12, questions 33 and 34). A rule that needs it is written as a `custom` rule and counted.
- Growing what a protocol can bind (question 35), and a test for the kind of a member (B5). A claim or a `requires` that needs either is counted and left out.
- An undo step as something the checker knows. The toolstack's position is a term, and a rule reads it like any other.
- NodeEditor selection as a protocol (group D), and anchors for a tour (C17).

## 6. Steps

Each step ends with typecheck, the unit tests, eslint and the app's Playwright specs passing, and with a review by an agent that did not see the work. A step's status is written here when it changes. `check.ts`, `machine_paths.ts` and `trace.ts` are near the 35 KB rule, so a step that adds to one splits it first.

### 4.0 Ground — done 2026-12-05

- [x] Both branches landed (O1). `master` passes typecheck, eslint and 1823 unit tests in 149 files.
- [x] The two UX model probes that pinned the library's old behaviour now expect the fixed one.
- [x] The review's scripts and screenshots, and the builder's transcripts, are copied to `paint/artifacts/` in the main checkout. The folder is ignored by git.
- [x] The worktree for the stage is ../path.ux-uxmodel-paint, on the branch `uxmodel-paint-app`.
- Baseline: `paint/` holds about 7,000 lines of TypeScript, `tests/paint/` 7 files, `playwright/paint/` 8 specs.

### Slice A: keys, controls and snapshots — done 2026-12-06

Steps 4.1 to 4.4 are in [a file of their own](2026-12-05-paint-app-stage-4-steps-a.md), each with its status.

### Slice B: traces

### 4.5 What the language needs for slice B — done 2026-12-06

Landed on `master` after three reviews. [The slice B record](2026-12-05-paint-app-stage-4-slice-b.md) says what was built.

- [x] **Editor instances (B7, question 28).** A scope can be declared `instanced`, and a term can belong to such a scope. Evidence lists the instances and names the one an input arrived in. The mock app `diagram_split` has two canvases on one document.
- [x] **A trace that marks its gaps (question 36).** An input carries `settled` and what it waited on. Whatever reads the state after an input that did not settle is `unverified`.
- [x] **A trace read from JSON**, with the same findings live and read back.

### 4.6 The recorder — done 2026-12-06

Landed on `master` after four reviews. [The slice B record](2026-12-05-paint-app-stage-4-slice-b.md) says what was built and what it found, and documentation/uxrecorder.md describes the recorder.

- [x] **The library's additions (O6)**, landed after two reviews. With tracking off the tool system runs the code it ran before, and three tests hold it to that.
- [x] **The recorder (C11).** It records each input with the state before and after, and never holds an input back.
  - An input has settled when nothing that any input started is still running: no tool, no pending `canRun` answer, no held lock, no notification flush, no debounce timer on a declared term, and no screen update pass that an earlier change still needs.
  - A modal tool that has started and is waiting for its next input is not running. Without that, no state inside a gesture was ever tested.
  - The instance of an input is the canvas in use: the one that last took a press, a wheel event or a key of its own. Where the recorder cannot say, the record names no instance.
  - A gesture row reported after its input's record closed is a record of its own, written where it happened.
- [x] **Where the trace goes.** The app holds it in the page, a Playwright test reads it out as JSON, and the checker reads it in Node. Each recorded session asserts the exact list of `violated` results and withdrawals, each with its reason.
- [x] **Every command but four declares what it writes**, and a spec holds each declaration to what the command changed in 23 driven states.
- [x] **Change notification (C9).** tests/uxadapter/views/paint.notification.txt lists each term with the kinds of write a watcher hears. Eleven terms are notified by nothing. The plan expected zoom and pan among them, and both are notified.
- [x] **A debug check of what a `canRun` read.** Of 24 closed preconditions, 13 read only what their named terms read.
- [x] **A lint for raw listeners in application code (C15)**, `no-raw-input-listeners`. It reports 19 listeners in `paint/`.

### 4.7 The model of the app, second half — done 2026-12-06

- [x] **Machines (C10, D1, D6)**, landed 2026-12-06 after two reviews. One table for each mode sits beside the code that chooses on a press, and the model's machines are built from the tables. The canvas and the five ops report each row they take through paint/core/gesture_report.ts.
  - The press row is reported by the op and not by the canvas, because the canvas cannot know the answer of `canRun` without asking twice.
  - A spec drives every row of both tables and checks each report against the table.
- [x] **`shape.pick_drag` rewritten to run from its table.** The class grew from 64 lines to about 139, and its table of 40 lines is shared with the model. The pointer filter, the facts, the preview and the building of each command stayed as code.
- [x] **Sessions to record.** The app's Playwright specs with the recorder on, and new scripted sessions that follow the review's steps for each finding in step 4.9's table. The review's own scripts are not replayed: they hold fixed waits and pixel positions, make no assertion, and ran against an older build.
  - [x] Recorded with step 4.6, owing nothing to the UX review: three ordinary sessions, a stroke of 500 moves, a second pointer during a gesture, a click while the toolstack's lock is busy, and a View menu command after work in the other canvas.
  - [x] The app's own specs, recorded with `UXMODEL_RECORD_SPECS=1`: 101 traces, one for each page a test loads. Recording adds no time that the spread between runs does not hide.
  - [x] The scripted sessions that follow the review's steps, written with step 4.9 because D7 keeps the review from every step before it. Each waits for the app after every input, a press included.

### 4.8 The first run of slice B — done 2026-12-06

Landed on `master` after one review. [The record of the run](2026-12-06-paint-app-slice-b-run.md) holds the sort, the counts and what the sessions covered.

- [x] **The run.** The rules of step 4.4, four of the library's trace rules and the conformance checks, over 101 traces of the app's specs, 45 recorder sessions and the 49 snapshots. The output that does not vary with timing is kept as tests/uxadapter/views/paint.trace_findings.txt.
  - `slotRestored` did not run. It comes only from a `Mode` claim, which the app cannot make (J10).
- [x] **The sort.** 45 distinct `violated` results, no model problem and no fault of the checker.
  - Every `violated` from a trace is one of the faults pinned with step 4.6. The rest are the static and snapshot results of step 4.4. The app's own specs added none outside their pinned `FAULT` tests.
  - Of the 16 `every-command-is-visible` results, the 4 on gesture commands are sorted as the rule being too strong (J30).
- **The specs outrun the app.** 775 of 903 inputs of the specs had not settled when the next one came, so most rules over a trace were left undecided there. The recorder's own sessions left 209 of 818.
  - `trace.quiet-press`, `trace.restoring-rows` and `trace.quiet-refusal` were decided on no input at all.
  - Every command of the app wakes every watcher, which holds the app unsettled for 200 ms after it.
- **The sessions reached** all 45 machine rows, 25 of 45 commands by an input, 21 of 30 keymap entries and 29 of 76 controls. A rule observed over them says nothing about the rest.
- **One fault of the recorder** was found and fixed: a tool that a test's code ran just after a key was recorded as the key's command.
- [x] **The stage can stop here.** It goes on to step 4.9.

### 4.9 Rules from the review — done 2026-12-06

Landed on `master` after one review. [The record](2026-12-06-paint-app-review-rules.md) holds the sort beside the table below, the rules, and what they reported.

- [x] **The sort of the 46 findings:** an existing rule states 2, a new rule of an existing kind 7, only a `custom` rule 12, nothing 12, and 13 are about look.
- [x] **The rules**, with the `custom` ones beside them, and a scripted session for each finding that a snapshot or a trace can show.
- [x] **The run.** Each of the 21 findings with a rule is reported on the app as it is, and pinned by a test named `FAULT U<n>` that the fix will flip. U38's rule reports that the app holds no unsaved flag.
  - The rules found 11 things the review did not have: 5 true of the app, 1 of the library, 1 limit of the adapter and 4 rules that were too strong, 3 of them fixed.
  - Several rules state one of the fixes the review allows. Each rule's reason names the fix it chose.
- [x] **The rule set** is one file, playwright/paint/uxmodel_rules.ts, with a reason on every rule. It sits outside `paint/` because Playwright cannot import TypeScript from that package.
- [x] **D2.** `quiet-press` reports the stroke's press once a session waits after it. A waiver excuses one input of one trace and no other, so the rule set narrows the rule instead: a press may write its refusal, or what its command declares where a later row can restore it.

What the planning session expects, corrected by the pressure test, to be checked against what happens:

| Findings                                                    | Expected                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| U1, U2: a button looks enabled while its menu row is greyed | The `enabled` rule on a snapshot. U1 needs the toolstack's position as a term (O7)                     |
| U6: Raise and Lower have one route                          | A `route` rule, once the shape panel is in the list of states (D11)                                    |
| U9, U11: where a hotkey works                               | The key rules for each scope                                                                           |
| U10: a key reaches the browser                              | Nothing: the model does not hold what the browser does with a key                                      |
| U12: a refusal stays after it stops being true              | A `trace` rule with `ensures`, once the last refusal is a term (O7)                                    |
| U13, U21: the mode and what a command acts on               | U21 by a rule that forbids a command being enabled under a condition. U13's selectors are not commands |
| U24: steps that change nothing fill the undo stack          | `custom`: it needs state that must change at an input, which the `trace` form cannot say (B12)         |
| U38: New discards unsaved work                              | The app holds no unsaved flag, so the rule reports missing state until step 4.10 adds one              |
| U18, U25, U26, U28                                          | Not stated by the `trace` form (B12); `custom`, or nothing                                             |
| U27: some brush settings can be undone and others not       | It is about properties and not commands. A rule over bound widgets (D10), or nothing                   |
| U15: a mode switch shows a broken frame                     | Nothing: it happens between an input and the state after it                                            |
| U3 to U5, U7, U45: labels, tooltips and hotkey text         | `custom` rules over the text that step 4.2 reads                                                       |
| U29 to U37, U41 to U44: look and layout                     | Outside the model, apart from `min-target` for cramped buttons                                         |

### 4.10 Fix the app — done, except F19

[The fix list](2026-12-06-paint-app-fix-list.md) holds each fix, its group and what is left out. Each group lands as a branch of its own after a review.

- [x] **The fix list**, pressure-tested by a fresh agent before any code changed. The test found four fixes resting on things the library does not provide, and two that conflicted with the gesture tables.
  - Left out by O8: the 13 findings about look, with U32 and U43 among them though a rule states each, and the 12 that nothing states.
  - Left to the owner: every library fault but C5, and U27, whose better fix is in the library's curve widget.
- [x] **`container.tool` disables its button from `canRun` (C5)**, landed 2026-12-06 after two reviews. It is the fix for U1 and U2, and `controls-follow-commands` went from 19 results to none.
  - The button asks again when a datapath notification or the toolstack has moved, and at every update while it is held disabled, so that it cannot stay dead.
  - It is on by default. `Container.toolButtonsFollowCanRun` turns it off for an application, and `followCanRun` for one call. A tool with no `canRun` of its own is never asked, and a call with its own `createCb` follows only when it says so.
  - The first review found that it broke `update.after` on every tool button, and that the library's own Save button stayed disabled after a save.
- [x] Fix the list in the app. Each change is one commit that names its finding. F19 (U27) is not built: it waits for the owner's choice (J53).
  - [x] Group 1, with C5: a file with no layers or no brushes is repaired as it loads, and says so.
  - [x] Groups 2 and 4, landed 2026-12-07: the status line, and names, menus and commands. Results marked `violated` went from 130 to 85 in the view of the review's rules, and from 26 to 10 in the view of the first run.
    - A refusal is cleared at the start of every attempt, through a toolstack class of the app's own. No library change was needed.
    - The mode buttons name their keys. The builder's library change for it was taken out after the review, and the app sets those tooltips itself.
    - The six shape commands are refused in paint mode. Their reason shows only as the tooltip of a disabled menu row.
    - 16 commands whose route is a gesture, a key or another control are waived from `every-command-is-visible`, each with its reason.
  - [x] Group 3, landed 2026-12-07: the keys and the canvas in use. `violated` went from 85 to 29 and from 10 to 7.
    - The tool keys work over every area, and a key the app binds no longer reaches the browser anywhere.
    - A menu command acts on the canvas last used, while that canvas is shown.
    - The language gained two things for it: a key binding that takes its key and runs nothing, and a condition on one binding. The review of them found a wrong `proved`, which was fixed before landing.
    - 8 more waivers: a binding that only holds a key back is dead wherever an area's own binding takes that key first.
  - [x] Group 5, landed 2026-12-08: the undo steps. `violated` went from 29 to 18 in the view of the review's rules, and stayed at 7 in the view of the first run.
    - Selecting is not an undo step, and undo and redo put back the selection an edit began with.
    - Clear Layer refuses an empty layer. Adding and deleting a brush are undo steps, and New copies the active brush.
    - A typed number is one undo step, on seven fields. The helper for it leans on three internals of the library's number field (J63).
    - A fault no list had: a drag on a shape's number field applied only its first move. A review found it, and the app's change callback was at fault.
    - The language gained three things: an input pattern that picks what declares a write of a term, a form of `slotRestored` for a slot one mode owns, and a result of a custom rule that says it could not tell.
  - [x] Group 6, landed 2026-12-09: New and Open ask before they throw away unsaved work.
    - The planned flag was too narrow. A stroke, a shape drag, a selection and a brush setting would each have gone unnoticed.
    - The view is not protected: pan, zoom and the layout do not count as unsaved work, though a save writes them.
    - Save does not clear the flag, because the library gives no signal that a save has finished (J68). New asks again after a Save, and the question is worded so that it stays true. The hook landed on 2026-12-10, and a Save now clears the flag.
    - The model cannot state the question (J69). Five tools are pinned as adapter issues.
    - `violated` went from 18 to 20 and from 7 to 9. The two new results in each view come from a new session with a second pointer, the fault that group 7 fixes.
  - [x] Groups 7 and 8, landed 2026-12-09 on one branch, because group 8 is one fix. `violated` went from 20 to 11 and from 9 to 1.
    - A press on a canvas starts nothing while a gesture runs on any canvas, while the toolstack's lock is held, or while the question before New or Open is up. The model says it with a fact of the press, and a probe in the app reads that fact its own way so that the two can disagree.
    - A second pointer's press, moves and release change nothing, and the first gesture ends as it would alone.
    - The whole layer row takes the double-click that renames a layer, and a press outside the name field ends the rename.
    - Pinned and not fixed: a Save and an Open's load hold no lock, so a press during either still starts a stroke (J72; a press during a load is dropped since 2026-12-10), and a wheel over another canvas during a gesture still zooms it (J73).
    - The 11 results left are the review's findings about look, which wait for a later pass, and U27, which waited for the owner and now has [its own plan](2026-12-10-paint-app-brush-undo-setting.md).
- [x] Run again after each group. A fix that makes a rule pass also has to make the scripted session for that finding come out right. The views were built twice after each group and compared.
- [x] Record each change the app needed only so that it could be described, apart from the fixes. They are in the fix list, under that heading.

### 4.11 The record — done 2026-12-09

- [x] Carry out the parts of section 7's checks that were never done. A reading of the stage's documents found five rows with a part not done and four done in part. Landed after three reviews.
  - [The results](2026-12-09-paint-app-acceptance-results.md) hold each check with its test.
  - One check found a fault of the checker: `conformance.declared-change` passed a change that nothing declared. It now leaves a doubt.
- [x] Fill in section 7's table. Six checks came out as written, and nine differ.
- [x] Write section 8's record as a file of its own: [the record](2026-12-05-paint-app-stage-4-record.md).
- [x] Update the task list: each task in group C, and B6, B7 and B11, with what was done and what was left.
- [x] Update the language plan where the stage showed a statement to be wrong. Sixteen statements were corrected, and the core was split in two to make room.

## 7 to 9. Acceptance checks, the record, and risks

These three sections are in [a file of their own](2026-12-05-paint-app-stage-4-checks.md), with their numbers kept.
