# Paint app stage 4: the UX model on the desktop app

Status: **draft, not pressure-tested.** Date: 2026-12-05.

- This is the detailed plan that stage 4 of [the integration plan](2026-12-04-paint-app-integration.md) asks for.
- It carries out group C of [the task list](ux-model-lint-tasklist.md) against the paint app, and tasks B6 and B7 with it.
- The language is described in [the language plan](2026-12-03-ux-model-language.md). The checker it runs is on `master` since 2026-12-05 ([the record of the fixes](2026-12-05-ux-model-checker-fixes.md)).
- The app is on the branch `paint-app`, in `paint/`. [The UX review](2026-12-04-paint-app-ux-review.md) holds 46 findings about it that nothing has fixed.

## 1. What the stage has to answer

- **Can the app be described?** Every command, key, control, piece of state and gesture of the desktop app is in a model that the checker reads, with a list of what did not fit.
- **Does the description stay true?** The model comes from the running app where it can, and a check fails when a part written by hand stops matching the app.
- **Are the rules worth having?** Each of the 46 review findings is sorted by whether a rule states it, and each fault the rules find is sorted by whether the review had it.
- **What does it cost?** Lines of model, changes the app needed before it could be described, and changes the library needed.

The stage is done when section 7's table is filled in and section 8's record is written. A rule set that passes is not the aim: an answer of "this cannot be stated" is a result.

## 2. What the stage starts from

Facts about the app that the plan rests on. Each was read from the branch at `cbdc321a`.

- **Commands.** Every command is a `ToolOp` with a toolpath. Every hotkey and every menu row names a toolpath string, and every button is built by `container.tool`. No hotkey uses a callback.
- **Two controls bypass commands.** The mode selector and the shape tool selector are `prop("tools.mode")` and `prop("tools.shapeTool")` widgets. They write the enum, and `toolmode.set` is not what a click runs.
- **Refusal.** Menu rows grey out from `canRun`. Buttons never do: a refused click writes to the canvas status line. `shape.paste` answers `canRun` with a promise.
- **State.** One document holds the layers, the active layer, the shape selection and the active shape. `ToolSettings` holds the mode, the shape tool, the brushes and the active brush. Each canvas editor holds its own zoom and pan. All of it has datapaths.
- **Kinds.** `Layer` has the sub-classes `RasterLayer` and `VectorLayer`. `Shape` has three.
- **Gestures.** Five modal ops: `paint.stroke`, `view.pan`, `shape.create`, `shape.pick_drag` and `shape.box_select`. The canvas has raw pointer listeners that pick one and run it with `execTool(ctx, op, event)`. The three shape gestures change nothing until release and then run a separate command that can be undone. The stroke is itself the command that can be undone.
- **The press of a stroke changes state.** It places a dab, which raises `doc.layers[id].revision`.
- **Modes.** The paint mode and the shape mode each give a keymap, a pointer handler and a part of the header. The other mode's controls are removed from the page, not disabled. The mode's keymap is live over the canvas and the Layers editor, and not over Properties.
- **Instances.** Two canvas editors can show one document. `ctx.canvas` is the canvas the pointer was over last, and `push_ctx_active` is not used.

## 3. Decisions the plan makes

Each is the planning session's choice and can be overruled.

- **D1. A modal op that a press starts is the machine, and is not a command its press row runs.**
  - The op's `canRun` is the machine's `when`. The press row carries no command.
  - A shape gesture's release row carries the command it commits, which is what the app does.
  - The stroke has no separate commit. Its machine is the whole of `paint.stroke`, its press row has a handler that writes `revision`, and its Escape row has `restores`.
  - A modal op that a key or a button starts has a start row on that command, as decided on 2026-12-05 (question 37). The app has none today.
- **D2. The stroke is expected to break `quiet-press`, and that is recorded as a result.** The rule says a press alone changes nothing. A paint stroke marks the canvas on the press by design. The stage records the finding, then tries the two ways out and says which reads better: a waiver with its reason, or a narrower rule that allows a press whose machine can restore it.
- **D3. The model is read from the app wherever the app already holds the fact.** Commands, keys, menu rows, buttons and datapaths are read. A closed `requires` predicate, a machine table and a protocol claim are written by hand, each beside the code it describes.
- **D4. A closed `requires` is added beside each op's `canRun`, and `canRun` stays.** The checker compares the two on every snapshot and every recorded input. `shape.paste` stays opaque, since its answer comes from the clipboard.
- **D5. The checker runs in Node on files the app emits.** The app writes a schema, snapshots and traces as JSON. This is the typed JSON form that the prototype did not build (C12). The mock host keeps building its model in memory.
- **D6. Machine tables are declared and recorded first, and one op is rewritten to run from its table.** Each modal op reports the row it takes through a small hook. `shape.pick_drag` is then rewritten so that the table drives it, to measure what that costs. The others stay as they are.
- **D7. The first run uses rules written without the review.** The house rules and the library's protocol rules are run as they are, and the result is kept. Only then are rules written from the review. This is what lets the stage say which faults each side found alone.
- **D8. B6 and B7 are done here, against the app.** The owner chose on 2026-12-05 to stop work on the mock. Menu rows are read from the app's menu data, and editor instances are added to the language in step 4.1 because the adapter needs them.

## 4. Decisions for the owner

- **O1. Land `paint-app` and `fix-menu-meta-and-meta-key` on `master` before stage 4 starts.** Recommended.
  - Both carry commits in the `scripts/path-controller` submodule, so landing either moves that submodule's default branch, which needs the owner's word.
  - Stage 4 builds on both. Without the landing it works on a third branch over two unlanded ones, and both touch `simple_events.ts`.
  - The owner marked stage 3 done on 2026-12-04, and nothing else holds `paint-app` back.
- **O2. Who does the work.** Recommended: the planning session runs Opus agents in a new worktree, as it did for the checker fixes, and reviews each step with an agent that did not see the work. The builder's session stands down, since from stage 4 on whoever works on the app sees the model.
- **O3. Where the code lives (question 6, task C3).** Recommended for this project:
  - `scripts/uxmodel/` stays free of imports from the rest of path.ux.
  - A new `scripts/uxmodel/pathux/` holds the adapter and may import the library.
  - Neither is exported from the `pathux` barrel. `package.json` gets an `exports` entry for each, as it has for the ESLint rules.
  - What forgedcc needs is not decided here.
- **O4. Ids (questions 5 and 10, task C6).** Recommended: an id is a scope, a discriminator and a subject, held as three fields from the start, and printed as `scope/kind:subject`. The mock already prints that form. Keyed state stays deferred, and the stage records each place where the app wanted it.
- **O5. How far step 4.7 goes.** Recommended: fix every fault that a rule states and the review also has, and every fault that only a rule found. Leave the review's findings about look and layout (U29 to U37 and U41 to U44) for a later pass, since no rule is expected to state them.

## 5. What is not in this stage

- The mobile shell and a touch rule set. Those are stages 5 to 7.
- Growing the `trace` rule form (B12, questions 33 and 34). A rule that needs it is written as a `custom` rule and counted.
- Growing what a protocol can bind (question 35). A claim that needs it is counted and left out.
- NodeEditor selection as a protocol (group D).
- Sizes on anything but the app's own controls, and anchors for a tour (C17).

## 6. Steps

Each step ends with typecheck, the unit tests, eslint and the app's Playwright specs passing, and with a review by an agent that did not see the work. A step's status is written here when it changes.

### 4.0 Ground — todo

- [ ] Create the worktree and branch for the stage, from `master` once O1 is settled.
- [ ] Record the baseline: test counts, and the size of `paint/` in lines.
- [ ] Move the review's scripts and screenshots, and the builder's transcripts, from the builder's worktree into the main checkout, as the integration plan says.

### 4.1 What the language needs first — todo

Small changes to `scripts/uxmodel`, each tried on the mock before the adapter uses it.

- [ ] **Editor instances (B7, question 28).** A node id, a bound state term and a recorded input each name the instance of the editor they belong to. The mock host gets two instances of one editor. A rule can say "this instance" and "every instance".
- [ ] **A trace that marks its gaps (question 36).** A recorded state lists the terms it holds. A recorded input says whether it settled, and what it was waiting on if not. A rule that reads an input that did not settle is `unverified`.
- [ ] **The key order as data (C16).** The checker's order for a key is the mock host's today. The host gives the order as a list of stages, and the key checks follow it. Where the app's order cannot be written as such a list, the key rules for that scope are `unverified` and say why.
- [ ] **A model read from JSON (C12, D5).** A schema, a snapshot and a trace each have a typed JSON form, with a reader and a writer. The mock apps are written out and read back, and the checker's findings must not change.
- [ ] **A command's attributes.** A command says whether it can be undone. The review's findings on undo need it (U27, U28).

### 4.2 The adapter: what the app is — todo

In `scripts/uxmodel/pathux/`. Everything here is read from the app with no input sent to it.

- [ ] **Commands** from the tool registry: the toolpath, the name, whether it is modal, whether it can be undone, and whether it has a `canRun`.
- [ ] **Keymaps** from each `KeyMap` and `HotKey`, with the scope each belongs to. A hotkey with a callback has no command and is reported (C4).
- [ ] **Menu rows from the menu's data, without opening the menu (B6).** A row that is a function or a built `Menu` element is reported as one the adapter could not read.
- [ ] **Controls** from what the builders leave: a tool button from its `StdUXMeta` record, a bound widget from its datapath, an Area as a scope (C7). Ids follow O4.
- [ ] **A control that is absent** as against one that is disabled (B11). The app removes the other mode's controls, so the snapshot has to say that a control is not there.
- [ ] **State terms from datapaths (C8).** The type of a term comes from its property: a number, a flag, an enum, a reference, a list. Where the data API has no type for it, the term is declared by hand, and the stage counts those.
- [ ] **Kinds.** `Layer` with `RasterLayer` and `VectorLayer` under it, `Shape` with its three, and `Brush`.
- [ ] **A check that the hand-written parts name real things.** A `requires`, a machine or a claim that names a command, a term or a control the app does not have fails the build of the model.

### 4.3 The adapter: what the app does — todo

- [ ] **A snapshot.** The value of every term for every instance, the flag of every control, the answer of every `canRun` that answers at once, and a pending mark for one that answers later.
- [ ] **Measured sizes (C14)** of the app's controls and of shapes as press targets, for the `min-target` rule (question 20).
- [ ] **The recorder (C11).** It records each input with the state before and after.
  - The end of an input is when the toolstack's lock is free, the notification flush has run and no debounce timer is pending on a declared term.
  - An input that does not reach that end within a stated time is recorded as not settled, with what it was waiting on.
  - It never holds an input back. A helper lets a scripted test wait for the end.
  - The instance of an input is the Area of the event's target. For a key it is the Area that path.ux sends the key to.
  - The command an input ran is taken from the toolstack, with the route that reached it: a key, a button, a menu row or a gesture.
- [ ] **Change notification (C9).** A term bound to a datapath reports its changes through path.ux's own watching. A debug check lists the paths a `canRun` read, and compares them with the terms its `requires` names.
- [ ] **A lint for raw listeners in application code (C15).** The canvas's own pointer listeners are the known case. The lint says where a listener is not covered by a declared surface.

### 4.4 The model of the app — todo

Written by hand in `paint/uxmodel/`, beside the code.

- [ ] **A `requires` for each op that has a `canRun` (D4).** The stage counts those that could not be closed, and why.
- [ ] **Machines (C10, D1, D6).** A table for each of the five modal ops, a hook through which an op reports the row it takes, and the surface that lists them in the order the canvas tries them.
- [ ] **`shape.pick_drag` rewritten to run from its table.** The cost is recorded: lines before and after, and what the table could not hold.
- [ ] **Modes.** The paint mode and the shape mode as two values of one term, each with its keymap and its machines under a condition on that term.
- [ ] **Protocol claims.** `Selection` by the canvas and by the Layers editor over the one shape selection. `Mode` for the two modes, with the active brush as the slot that is kept. `Clipboard` for copy, cut and paste.
- [ ] **Invariants** that the app relies on: the selection holds shapes of the active layer only, and the active brush is one of the brushes.

### 4.5 The first run — todo

- [ ] Emit the schema, a set of snapshots and a set of traces. The traces come from the app's Playwright specs and from the review's scripts `s01` to `s26`, replayed with the recorder on.
- [ ] Run the house rules and the claimed protocols' rules, with nothing written from the review (D7). Keep the output as a file in the repository.
- [ ] Sort every finding: a fault of the app, a fault of the model, a fault of the adapter, or a fault of the checker. A fault of the checker gets a probe and goes to the task list.
- [ ] Review of the step, by an agent that has not read the UX review.

### 4.6 Rules from the review — todo

- [ ] Sort each of the 46 findings into one of five: an existing rule states it, a new rule of an existing kind states it, only a `custom` rule states it, nothing states it, or it is about look and outside what the model describes.
- [ ] Write the rules for the first two groups, and the `custom` rules for the third where one is short.
- [ ] Run again. A rule written from a finding has to report that finding on the app as it is. One that does not is a fault of the rule or of the model.
- [ ] Write the app's desktop rule set as one file, with a reason on every rule and every waiver.

What the planning session expects, to be checked against what happens:

| Findings                                                    | Expected                                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| U1, U2: a button looks enabled while its menu row is greyed | The `enabled` rule on a snapshot, comparing each control with the command |
| U6: Raise and Lower have one route                          | A `route` rule                                                            |
| U9 to U11: where a hotkey works                             | Key rules for each scope, once the key order is data                      |
| U12: a refusal stays after it stops being true              | A `trace` rule with `ensures`                                             |
| U13, U21: a command acts on what the mode does not show     | A rule that forbids a command being enabled under a condition             |
| U24: steps that change nothing fill the undo stack          | A `trace` rule                                                            |
| U38: New discards unsaved work                              | An `enabled` rule, if the app declares an unsaved flag                    |
| U18, U25, U26, U27, U28                                     | Not stated by the `trace` form (B12); `custom`, or nothing                |
| U15: a mode switch shows a broken frame                     | Nothing: it happens between an input and the state after it               |
| U3 to U5, U7, U45: labels, tooltips and hotkey text         | A new rule over the text of controls, if the adapter reads the text       |
| U29 to U37, U41 to U44: look and layout                     | Outside the model, apart from `min-target` for cramped buttons            |

### 4.7 Fix the app — todo

- [ ] Make a fix list from the findings that O5 keeps, each with the rule or the review finding that asked for it.
- [ ] **`container.tool` disables its button from `canRun` (C5).** This is a library change: a trigger for a new check, a state for a pending answer, and a constructed op. It is the fix for U1 and U2.
- [ ] Fix the list in the app. Each change is one commit that names its finding.
- [ ] Run again after each group. A fix that makes a rule pass also has to make the review's script for that finding come out right.
- [ ] Record each change the app needed only so that it could be described, apart from the fixes.

### 4.8 The record — todo

- [ ] Fill in section 7's table.
- [ ] Write section 8's record as a file of its own.
- [ ] Update the task list: each task in group C, and B6, B7 and B11, with what was done and what was left.
- [ ] Update the language plan where the stage showed a statement to be wrong.

## 7. Acceptance checks

One for each row of the integration plan's table that belongs to the desktop app. A check passes when the thing was done and its result written down, whichever way the result went.

| The app has                                             | The check                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Menus built from data                                   | Every menu row is in the schema with its command, and no menu was opened to get it. The count matches a count taken by opening each menu.  |
| A brush kept across a mode switch                       | The `Mode` claim's slot rule is `observed` on a trace that leaves the paint mode and comes back. Breaking it by hand makes it `violated`.  |
| Raster and vector layers                                | A rule over raster layers and one over vector layers are decided with no counterexample that is a layer of both kinds.                     |
| Two canvas editors on one document                      | A snapshot holds zoom and pan for each. A trace of a view command names the canvas it changed, and the other canvas's terms are unchanged. |
| Paste, whose `canRun` answers later                     | A snapshot taken before the answer marks it pending. A trace of a paste is recorded as settled, with the state after it.                   |
| A stroke that Escape cancels                            | The stroke's table is `proved` by `machines-sound`. A recorded Escape is `observed` to restore `revision` and the pixels' declared state.  |
| A stroke that marks the canvas on the press             | `quiet-press` reports the stroke's press row, and D2's two ways out are both tried and compared.                                           |
| Paint mode and shape mode                               | Each mode's keys are live only in its mode, by the key rules, and each mode's machines are listed under its condition.                     |
| Hotkeys in an editor, on the screen and in `on_keydown` | The app's key order is given as data, and the three review findings about where a key works (U9 to U11) are reported by a rule.            |
| Shapes selected in two editors                          | `Selection` is claimed twice over one store, and `duplicate selection stores` does not fire for it.                                        |
| Brush settings bound to datapaths                       | Each bound widget is a node with its term. A slider drag is recorded as inputs that change only that term.                                 |
| A command on a button, a menu row and a hotkey          | The three routes of Undo, Redo and New Raster Layer are in the schema, and the `enabled` rule compares all three controls on a snapshot.   |
| Tools drawn only in their own mode                      | A snapshot in the paint mode marks the shape tools absent, and no rule reads them as disabled.                                             |
| The canvas's own pointer listeners                      | The lint reports each raw listener, and each is covered by a declared surface or listed as not covered.                                    |
| Shapes as press targets                                 | A shape's measured size is in a snapshot, and `min-target` is decided for it.                                                              |

## 8. What the record holds

A file of its own, `2026-12-05-paint-app-stage-4-record.md`, written in step 4.8.

- **The two counts that answer the question.** Faults the rules found that the review did not have, and review findings that no rule could state, each as a list.
- **The sorting of all 46 findings**, beside what step 4.6 expected.
- **What did not fit the language**, each with the smallest example from the app.
- **Cost.** Lines of adapter, lines of model written by hand, lines the app changed to be described, lines the library changed. Hours of agent time by step.
- **Checker faults found on a real app**, each with its probe.
- **What the unreviewed last round of checker fixes got wrong**, if anything showed.
- **What stage 7 should expect** when the rule set is moved to touch.

## 9. Risks

- **The key order may not be data.** path.ux decides who gets a key from the pointer's position, a modal op, a focused field and a draggable element under the pointer. If that does not fit a list of stages, the key rules give `unverified`, and three review findings stay unstated.
- **The recorder's end of an input may never come.** A watcher with a trailing debounce fires up to 200 ms later, and a clipboard prompt can wait on the user. The stated time limit turns that into an input marked not settled, which the checker reads as `unverified`. Many such inputs would leave the trace tier saying little.
- **The context names the wrong canvas.** A view command from the main menu reaches the canvas the pointer was over last. The recorder takes the instance from the event and not from the context, so a trace will show a command changing a canvas other than the one the input went to. That is a real finding, and the plan does not hide it.
- **The checks over a trace were not reviewed after their last fixes.** Step 4.5 sorts each finding by where the fault is, so a wrong claim by the checker is caught there and not passed to the app as a fault.
- **Reading the model from the app can hide a fault.** If the adapter reads a button's command from the same record the button uses, the two always agree. The acceptance check for menus compares against a count taken another way for that reason, and step 4.2's last task checks the hand-written parts against the app.
- **Size.** Steps 4.1 to 4.3 are library work of several days each. The order lets the stage stop after 4.5 with the first question answered, and after 4.6 with the second.
