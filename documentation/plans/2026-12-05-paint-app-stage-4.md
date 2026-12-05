# Paint app stage 4: the UX model on the desktop app

Status: **pressure-tested on 2026-12-05, with the findings folded in. It waits for the owner's decisions in section 4.** Date: 2026-12-05.

- This is the detailed plan that stage 4 of [the integration plan](2026-12-04-paint-app-integration.md) asks for.
- It carries out group C of [the task list](ux-model-lint-tasklist.md) against the paint app, and tasks B6 and B7 with it.
- The language is described in [the language plan](2026-12-03-ux-model-language.md). The checker it runs is on `master` since 2026-12-05 ([the record of the fixes](2026-12-05-ux-model-checker-fixes.md)).
- The app is on the branch `paint-app`, in `paint/`. [The UX review](2026-12-04-paint-app-ux-review.md) holds 46 findings about it that nothing has fixed.
- Section 10 lists what the pressure test changed.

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

## 4. Decisions for the owner

- **O1. Land `paint-app` and `fix-menu-meta-and-meta-key` on `master` before stage 4 starts.** Recommended.
  - Both carry commits in the `scripts/path-controller` submodule, so landing either moves that submodule's default branch, which needs the owner's word.
  - The two submodule commits are siblings, and their changes to `simple_events.ts` do not overlap. The second to land needs a rebase in the submodule and a new gitlink.
  - The owner marked stage 3 done on 2026-12-04, and nothing else holds `paint-app` back.
- **O2. Who does the work.** Recommended: the planning session runs Opus agents in a new worktree, as it did for the checker fixes, and has each step reviewed by an agent that did not see the work. The builder's session stands down, since from stage 4 on whoever works on the app sees the model.
- **O3. Where the code lives (question 6, task C3).** Recommended for this project:
  - `scripts/uxmodel/` stays free of imports from the rest of path.ux, as it is today.
  - The adapter goes in a folder beside it, `scripts/uxadapter/`, and may import the library.
  - Neither is exported from the `pathux` barrel. `package.json`'s `exports` already reaches both through its catch-all.
  - What forgedcc needs is not decided here.
- **O4. Ids (questions 5 and 10, task C6).** Recommended: an id is a scope, a discriminator and a subject, held as three fields from the start, and printed as `scope/kind:subject`. Keyed state stays deferred, and the stage records each place where the app wanted it.
- **O5. A command's id is its toolpath with its arguments.** Recommended. Without it, Move Up and Move Down are one command and no `requires` can describe either. It needs one library change: `container.tool` records the full path in the button's meta record.
- **O6. Additions to the library for the recorder.** Recommended, behind a debug flag: an event when any tool starts and ends (an op that cannot be undone never reaches the toolstack, so nothing shows it ran), a count of `canRun` answers still pending, and a way to ask whether a debounce timer is pending.
- **O7. What changes in the app before the first run.** Recommended: only what makes state visible, and nothing that changes behaviour.
  - Datapaths for the last refusal, the toolstack's position and each canvas's zoom and pan.
  - A term over a hash of a raster layer's pixels, read by the adapter in tests, since `revision` cannot show that a cancel restored anything.
  - An unsaved flag is new behaviour and waits for step 4.10.
- **O8. How far step 4.10 goes.** Recommended: fix every fault that a rule states and the review also has, and every fault that only a rule found. Leave the review's findings about look and layout (U29 to U37 and U41 to U44) for a later pass.

## 5. What is not in this stage

- The mobile shell and a touch rule set. Those are stages 5 to 7.
- Growing the `trace` rule form (B12, questions 33 and 34). A rule that needs it is written as a `custom` rule and counted.
- Growing what a protocol can bind (question 35), and a test for the kind of a member (B5). A claim or a `requires` that needs either is counted and left out.
- An undo step as something the checker knows. The toolstack's position is a term, and a rule reads it like any other.
- NodeEditor selection as a protocol (group D), and anchors for a tour (C17).

## 6. Steps

Each step ends with typecheck, the unit tests, eslint and the app's Playwright specs passing, and with a review by an agent that did not see the work. A step's status is written here when it changes. `check.ts`, `machine_paths.ts` and `trace.ts` are near the 35 KB rule, so a step that adds to one splits it first.

### 4.0 Ground — todo

- [ ] Create the worktree and branch for the stage, from `master` once O1 is settled.
- [ ] Record the baseline: test counts, and the size of `paint/` in lines.
- [ ] Move the review's scripts and screenshots, and the builder's transcripts, from the builder's worktree into the main checkout, as the integration plan says.

### Slice A: keys, controls and snapshots

### 4.1 What the language needs for slice A — todo

- [ ] **A model read from JSON (C12, D5).** A schema and a snapshot each have a typed JSON form, with a reader and a writer. The mock apps are written out and read back, and the checker's findings must not change.
- [ ] **A stage for an area's `on_keydown`** in the key order. The pressure test found that the mock's order already matches path.ux's in the other stages, and that the order is held in one place.
- [ ] **A value that stands for "none".** A term can name the value its host uses for unset, so that -1 in `activeShape` reads as empty.
- [ ] **A command's attributes:** whether it can be undone, and whether it finishes later.
- [ ] **A control that writes its own term (D10).**

### 4.2 The adapter: what the app is — todo

In `scripts/uxadapter/`.

- [ ] **Commands (O5, D9)** from the routes that name them, with their arguments, and from the tool registry for the name and the attributes.
- [ ] **`container.tool` records the full toolpath.** A library change.
- [ ] **Keymaps** from each `KeyMap` and `HotKey`, with the editor that returns them. A hotkey with a callback has no command and is reported (C4).
- [ ] **Menu rows from the menu's data, without opening the menu (B6).** A row that is a function or a built `Menu` element is reported as one the adapter could not read.
- [ ] **Controls over the list of states (D11):** a tool button from its meta record, a bound widget from its datapath, an Area as a scope (C7), and for each its label, tooltip and hotkey text. Ids follow O4.
- [ ] **Controls the builders do not make.** The rows of the Layers list are declared by hand as a family, and the lint of step 4.6 has to find their raw listeners.
- [ ] **Absent controls (B11).** A snapshot marks a control that is not built as absent, which is a different flag from disabled.
- [ ] **State terms (C8)** from datapaths, with the type from the property, and from accessors for what O7 does not give a datapath. A reference is declared by hand, since the data API has no type for one. The stage counts the terms declared by hand.
- [ ] **Kinds.** `Layer` with `RasterLayer` and `VectorLayer` under it, `Shape` with its three, and `Brush`.
- [ ] **A check that the hand-written parts name real things.** A `requires`, a machine or a claim that names a command, a term or a control the app does not have fails the build of the model.

### 4.3 The model of the app, first half — todo

Written by hand in `paint/uxmodel/`.

- [ ] **A `requires` for each `canRun` that can be closed (D4)**, and the terms the host computes for them.
- [ ] **Modes** as two values of one term, with each mode keymap under a condition on it, written by hand.
- [ ] **Protocol claims.** `Selection` by the canvas and by the Layers editor over the one shape selection. `Clipboard` for copy, cut and paste. Whether `Mode` can be claimed at all is a question for the step: its rules speak of commands that enter and leave a mode, and the app's selectors are bound widgets.
- [ ] **Invariants** the app relies on: the selection holds shapes of the active layer only, and the active brush is one of the brushes.

### 4.4 Snapshots, and the first run of slice A — todo

- [ ] **A snapshot:** the value of every term, the flag of every control, the answer of every `canRun` that answers at once, and a pending mark for one that answers later.
- [ ] **Measured sizes (C14)** of the app's controls and of shapes as press targets (question 20).
- [ ] Take snapshots over the list of states, and emit them with the schema.
- [ ] Run the house rules, the claimed protocols' rules and the `enabled` rule, with nothing written from the review (D7). Keep the output as a file in the repository.
- [ ] Sort every finding: a fault of the app, of the model, of the adapter, or of the checker. A fault of the checker gets a probe and goes to the task list.
- [ ] **The stage can stop here.** The pressure test expects this slice to report U1, U2, U6, U9, U11 and U21.

### Slice B: traces

### 4.5 What the language needs for slice B — todo

- [ ] **Editor instances (B7, question 28).** A node id, a bound term and a recorded input each name the instance of the editor they belong to. The mock host gets two instances of one editor. The step first lists what in the checker assumes one instance for each scope.
- [ ] **A trace that marks its gaps (question 36).** A recorded state lists the terms it holds. A recorded input says whether it settled, and what it was waiting on if not. A rule that reads an input that did not settle is `unverified`.
- [ ] **A trace read from JSON.**

### 4.6 The recorder — todo

- [ ] **The library's additions (O6).**
- [ ] **The recorder (C11).** It records each input with the state before and after.
  - An input has ended when every tool it started has ended, no `canRun` answer is pending, the toolstack's lock is free, the notification flush has run and no debounce timer is pending on a declared term. This is question 36's definition with the two cases the pressure test found: a `canRun` that is awaited before the lock is taken, and a modal op that gives the lock back when it starts.
  - An input that does not reach that end within a stated time is recorded as not settled, with what it was waiting on.
  - It never holds an input back. A helper lets a scripted test wait for the end.
  - The instance of an input is the Area of the event's target. For a key it is the Area that path.ux sends the key to.
  - The command an input ran comes from the new tool event, with the route that reached it.
- [ ] **Where the trace goes.** The app holds it in the page, and a Playwright test reads it out and writes the JSON file that the checker reads in Node.
- [ ] **Change notification (C9).** A term bound to a datapath reports its changes through path.ux's own watching. Zoom and pan are never notified, and `revision` is notified only when a stroke ends, so the step records each term that had to be polled.
- [ ] **A debug check of what a `canRun` read**, compared with the terms its `requires` names.
- [ ] **A lint for raw listeners in application code (C15).** The canvas's pointer listeners, the Layers list's click handlers and the window's key-up listener are the known cases.

### 4.7 The model of the app, second half — todo

- [ ] **Machines (C10, D1, D6).** One table for each mode on the canvas, the hooks through which the canvas and the ops report rows, and the facts the host computes for a press: what is under the pointer, and whether a drag passed its threshold.
- [ ] **`shape.pick_drag` rewritten to run from its table.** The cost is recorded: lines before and after, and what the table could not hold.
- [ ] **Sessions to record.** The app's Playwright specs with the recorder on, and new scripted sessions that follow the review's steps for each finding in step 4.9's table. The review's own scripts are not replayed: they hold fixed waits and pixel positions, make no assertion, and ran against an older build.

### 4.8 The first run of slice B — todo

- [ ] Run the rules of step 4.4 again with the traces, and the library's trace rules, with nothing written from the review (D7). Keep the output.
- [ ] Sort every finding as in step 4.4.
- [ ] **The stage can stop here.**

### 4.9 Rules from the review — todo

- [ ] Sort each of the 46 findings into one of five: an existing rule states it, a new rule of an existing kind states it, only a `custom` rule states it, nothing states it, or it is about look and outside what the model describes.
- [ ] Write the rules for the first two groups, and the `custom` rules for the third where one is short.
- [ ] Run again. A rule written from a finding has to report that finding on the app as it is. One that needs state the app does not hold reports that the state is missing.
- [ ] Write the app's desktop rule set as one file, with a reason on every rule and every waiver.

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

### 4.10 Fix the app — todo

- [ ] Make a fix list from the findings that O8 keeps, each with the rule or the review finding that asked for it.
- [ ] **`container.tool` disables its button from `canRun` (C5).** A library change: a trigger for a new check, a state for a pending answer, and a constructed op. It is the fix for U1 and U2.
- [ ] Fix the list in the app. Each change is one commit that names its finding.
- [ ] Run again after each group. A fix that makes a rule pass also has to make the scripted session for that finding come out right.
- [ ] Record each change the app needed only so that it could be described, apart from the fixes.

### 4.11 The record — todo

- [ ] Fill in section 7's table.
- [ ] Write section 8's record as a file of its own.
- [ ] Update the task list: each task in group C, and B6, B7 and B11, with what was done and what was left.
- [ ] Update the language plan where the stage showed a statement to be wrong.

## 7. Acceptance checks

One for each row of the integration plan's table that belongs to the desktop app. A check passes when the thing was done and its result written down, whichever way the result went. The pressure test found five of the first draft's checks unable to fail, and each now compares against something the adapter did not produce.

| The app has                                             | The check                                                                                                                                                                        |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Menus built from data                                   | Every menu row is in the schema with its command and arguments, and no menu was opened to get it. The count matches one taken by opening each menu.                              |
| A brush kept across a mode switch                       | The slot rule holds on a trace that leaves the paint mode and comes back. A test build that resets the brush on the switch makes it `violated`.                                  |
| Raster and vector layers                                | A rule over raster layers and one over vector layers are decided, with no counterexample that is a layer of both kinds.                                                          |
| Two canvas editors on one document                      | A snapshot holds zoom and pan for each. A trace of a view command names the canvas it changed, compared with the canvas the pixels changed on.                                   |
| Paste, whose `canRun` answers later                     | With a clipboard that answers after a delay, the snapshot's pending mark agrees with the menu row's `aria-disabled`. A paste is not recorded as settled before its shapes exist. |
| A stroke that Escape cancels                            | The paint machine is decided by `machines-sound`. A recorded Escape is `observed` to restore the pixel hash, and a test build that skips the restore makes it `violated`.        |
| A stroke that marks the canvas on the press             | `quiet-press` reports the stroke's press row, and D2's two ways out are both tried and compared.                                                                                 |
| Paint mode and shape mode                               | Each mode key pressed in the other mode is recorded as taken by nothing, which tests the conditions written by hand.                                                             |
| Hotkeys in an editor, on the screen and in `on_keydown` | The Space key is in the model through the `on_keydown` stage, and U9 and U11 are reported by a rule.                                                                             |
| Shapes selected in two editors                          | `Selection` is claimed twice over one term. A selection made in the Layers list is recorded as the same change the canvas makes.                                                 |
| Brush settings bound to datapaths                       | Each bound widget is a control with its term. A slider drag is recorded as inputs that change only that term.                                                                    |
| A command on a button, a menu row and a hotkey          | The three routes of Undo, Redo and New Raster Layer are in the schema, and the `enabled` rule compares the three controls on a snapshot.                                         |
| Tools drawn only in their own mode                      | The controls a paint mode snapshot marks absent are the ones a comparison of the two built pages finds only in the shape mode.                                                   |
| The canvas's own pointer listeners                      | The lint reports each raw listener of section 2, and each is covered by a declared surface or listed as not covered.                                                             |
| Shapes as press targets                                 | A shape's measured size is in a snapshot, and `min-target` is decided for it.                                                                                                    |

## 8. What the record holds

A file of its own, `2026-12-05-paint-app-stage-4-record.md`, written in step 4.11.

- **The two counts that answer the question.** Faults the rules found that the review did not have, and review findings that no rule could state, each as a list.
- **The sorting of all 46 findings**, beside what step 4.9 expected.
- **What did not fit the language**, each with the smallest example from the app. Bound widgets (D10), the canvas's choice on a press (D1) and commands with arguments (O5) are the three the plan already expects.
- **Cost.** Lines of adapter, lines of model written by hand, lines the app changed to be described, lines the library changed. Hours of agent time by step. The counts of `requires` closed and left opaque, and of terms declared by hand.
- **Checker faults found on a real app**, each with its probe.
- **What the unreviewed last round of checker fixes got wrong**, if anything showed.
- **What stage 7 should expect** when the rule set is moved to touch.

## 9. Risks

- **Much of the app's state changes with no command.** Every bound widget on a `noUndo` property writes directly. The rules about routes, refusals and enabled controls say nothing about those controls, and they are most of the Properties editor.
- **Nearly half the `canRun` may stay opaque.** A rule over an opaque command is tested on snapshots and traces and proved for no state. The static tier would then say little about this app.
- **The recorder's end of an input may never come.** A watcher with a trailing debounce fires up to 200 ms later, and a clipboard prompt can wait on the user. The stated time limit turns that into an input marked not settled, which the checker reads as `unverified`.
- **The context names the wrong canvas.** A view command from the main menu reaches the canvas whose context was pushed last. The recorder takes the instance from the event, so a trace will show a command changing a canvas other than the one the input went to. That is a real finding, and the plan does not hide it.
- **The checks over a trace were not reviewed after their last fixes.** Steps 4.4 and 4.8 sort each finding by where the fault is, so a wrong claim by the checker is caught there and not passed to the app as a fault.
- **Reading the model from the app can hide a fault.** Where the adapter reads a fact from the record the control itself uses, the two always agree. Each acceptance check compares against something else for that reason.
- **Size.** Instances (4.5) and the recorder (4.6) are each far larger than their lines here. Slice A is the answer to that: it needs neither.

## 10. What the pressure test changed

A fresh agent read the first draft against the app, the library and the checker on 2026-12-05.

- **Commands have arguments.** The draft took a toolpath for a command. O5 and the first tasks of step 4.2 are new.
- **Section 2 described a cleaner app.** Six facts were wrong or missing: controls with raw handlers, bound widgets that write with no command, state with no datapath, a key outside any keymap, five more asynchronous commands, and which canvas the context names.
- **The recorder cannot see when an input ends with what the library offers.** O6 and the wider definition in step 4.6 are new.
- **`revision` never goes back.** The check that a cancel restores it could not pass. O7's pixel hash is new.
- **The draft's D1 did not fit.** A false `when` lets a press fall through, and the app consumes it. The choice of op is made before any op exists. The stroke is on the toolstack from the press. D1 is rewritten.
- **D4 has a count.** The pressure test read every `canRun` and sorted them, and D4 now gives its numbers.
- **The key order is a small change**, and three of the draft's worries about it were unfounded.
- **Controls are not all built at once.** D11 is new.
- **Five acceptance checks could not fail**, and one named a check that does not exist. Section 7 is rewritten.
- **The table in step 4.9** had six rows that depended on something no step built.
- **The review's scripts cannot be replayed.** Step 4.7 writes new sessions.
- **The steps are reordered into two slices**, after the pressure test's smaller first slice. D12 is new.
- **O3's folder** moved beside `scripts/uxmodel/`, to keep that folder free of imports.
