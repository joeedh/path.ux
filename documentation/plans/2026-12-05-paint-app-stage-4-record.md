# Paint app stage 4: the record

- This is section 8 of [the stage 4 plan](2026-12-05-paint-app-stage-4.md): what putting the UX model on the desktop paint app showed.
- The stage's question was whether a model of the app and a set of rules find the faults that a person reviewing the app finds, and whether they find others.
- Each number below names the document that holds its detail. The abbreviations U, F and J are a finding of [the review](2026-12-04-paint-app-ux-review.md), a fix of [the fix list](2026-12-06-paint-app-fix-list.md) and an item of [the stage's task list](ux-model-lint-tasklist-stage4.md).

## 1. The answer in short

- The review has 46 findings. A rule states 21 of them and no rule states 25.
- The rules reported 7 faults that neither the review nor anyone on the stage had, and 4 more that the plan or a reviewer of the stage had first.
- Step 4.10 fixed 18 of the 21, U38 among them only in part. Of the 11 it fixed 9 and half of a tenth, whose other half lies in the library. The eleventh is about size, and waits with the review's findings about look. Each fix flipped the test that had pinned its fault.
- The language could say little about what the app looks like, and nothing about what happens between two settled states. Twelve of the 21 findings rest on a `custom` rule alone, which is code and not a statement of the language.
- The checker was wrong on a real app many times. Reviewers' probes found most of the wrong results and the runs on the app found several. The builder's own tests found few.
- All 15 acceptance checks have a written result. Six came out as the plan wrote them, and section 10 says how the other nine differ.

## 2. Faults the rules found that the review did not have

Seven were reported by a rule before anyone knew of them:

| The fault                                                              | The rule                     | Where it lies | Fixed by       |
| ---------------------------------------------------------------------- | ---------------------------- | ------------- | -------------- |
| Five more buttons never look unavailable, beside the five of U1 and U2 | `controls-follow-commands`   | the library   | F1 (C5)        |
| The layer name's target is 17 pixels high                              | `min-target`                 | the app       | F26            |
| Raster and Vector share a tooltip                                      | `paint.distinct-names`       | the app       | F11            |
| Raise and Lower share a tooltip                                        | `paint.distinct-names`       | the app       | F11            |
| The Raster layer button's tooltip does not name its hotkey             | `paint.tooltip-names-hotkey` | the app       | F11            |
| Four checkboxes and the brush name are under 24 pixels                 | `paint.target-size`          | the app       | waits, with O8 |
| Over Layers, canvas keys that do nothing there reach the browser       | `paint.bound-keys-held`      | the app       | F7             |

Four were known first, and a rule reported each once a state or a session held the case:

- **A View menu command acts on the last canvas, not the one in use.** The plan's list of risks expected it, from reading the library. `conformance.writes` then reported it on a recorded session. F8 fixed the app's half, and the library's half stays pinned.
- **A file with no brushes loads, and a command's `canRun` then throws.** The reviewer of step 4.3 found it, and the invariant `has-a-brush` reported it in step 4.4. F2 fixed it.
- **A second pointer starts a second gesture.** Review 1 of step 4.7 found it, and then `conformance.machines` reported it. F24 and F25 fixed it.
- **A click while the toolstack is busy leaves a stroke running after its release.** Review 2 of step 4.7 found it, and then `conformance.machines` reported it on a late row. F24 and F25 fixed it.

Found during the stage with no rule, and so outside the count:

- One drag of a falloff curve point leaves two undo steps (a reviewer's probe; J49). Step 4.9's record lists it among the 11 things the rules found, though a probe found it.
- A drag on a shape's number field applied only its first move (review 60; F27).
- A zoom key on a new canvas zooms about its corner.
- Clear Layer on an empty layer, and Select All with everything selected, each left an undo step (found while building; F17).
- A click on the canvas left a layer's rename field open (found while building F26).
- The opacity field left four undo steps for one typed value (review 61).

The same step's rules were wrong four times: one rule of the library is too strong (`trace.quiet-press`, J43), and three of the app's own rules were too strong and were corrected. Section 7 has the checker's own faults.

## 3. Review findings that no rule could state

Twenty-five of the 46:

- **Thirteen are about look**: U16, U17, U29 to U31, U33 to U37, U41, U42 and U44. The model holds a control's size and whether it is shown, and nothing else it looks like.
- **Twelve have nothing to rest on:**
  - U8: the area and tab system is not described.
  - U13: a selector is not a command, so nothing says it should look unavailable.
  - U15: the fault is a frame between an input and the settled state, and a trace holds settled states.
  - U18: where the pointer is, is no term.
  - U19: the selection is right, and only its marks on the canvas are stale.
  - U20: the page's text selection is no term.
  - U22: where a paste lands is no term.
  - U23: the wording of a generated name.
  - U26: the trace has no mark for a key repeat.
  - U39: the window's title is no term.
  - U40: the options of a file picker are no term.
  - U45: whether a phrase is unusual is a judgment.
- Parts of two findings that do have a rule are also unstated: U14's message that jumps, and U24's click on a selected shape, which changes no term.

## 4. The sort beside what was expected

[Step 4.9's record](2026-12-06-paint-app-review-rules.md) holds the whole table, with the plan's expectation beside each finding.

| The sort                       | Findings                                               | After step 4.10                                                      |
| ------------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------- |
| An existing rule states it     | U1, U2                                                 | both fixed (F1)                                                      |
| A new rule of an existing kind | U6, U9, U11, U12, U21, U38, U43                        | six fixed; U43 waits with the findings about look                    |
| Only a `custom` rule           | U3, U4, U5, U7, U10, U14, U24, U25, U27, U28, U32, U46 | ten fixed; U27 waits for the owner (F19), U32 (O8), fixed in stage 7 |
| Nothing states it              | the 12 of section 3                                    | not in step 4.10                                                     |
| It is about look               | the 13 of section 3                                    | wait for a later pass (O8)                                           |

- **Where the plan expected otherwise:**
  - U1 and U2 were reported by a rule the library already had, and needed no new one.
  - U10 has a `custom` rule, where the plan expected nothing. It rests on the recorder's wording of who took a key.
  - U27 has a `custom` rule over a trace, not a rule over bound widgets.
  - U32 has a `custom` rule over a snapshot, though it is about look.
  - U45 has no rule, where the plan expected a `custom` one.
  - U14 and U46 were not in the plan's table.
- **U38 is fixed in part, and is counted among the fixed.** New and Open ask before discarding. After a Save, New still asks, because the library tells the app nothing when a save has written (J68).
- **What is left `violated` on `master`**: 11 results in the review's view, which are U27, U32, and nine results over eight targets of 19 to 22 pixels against the rules' 20 and 24. The first run's view has 1, one of those targets.

## 5. What did not fit the language

The three the plan expected:

- **Bound widgets (D10).** A widget bound to a datapath writes a term with no command. The mode selector writes the term that `toolmode.set` writes, a slider sets any radius where `brush.step_radius` steps it, and a drag commits `shape.translate` with any offset. So twelve commands counted as having only a hotkey. F14 waives those 12 results, and 4 more for commands that only a gesture runs. The rules about routes, refusals and enabled controls say nothing about most of the Properties editor.
- **The canvas's choice on a press (D1).** The canvas cannot know a command's answer without asking twice, and one answer comes after an `await`. So the tool reports the row it took, and the table does not run the choice. Only `shape.pick_drag` runs from its table. The model and the app can therefore disagree, and `conformance.machines` is what finds it.
- **Commands with arguments (O5).** Ids that carry their arguments worked for menus, buttons and keys. They do not fit a drag that commits `shape.translate` with any offset, or a slider that sets any radius where `brush.step_radius` steps it.

What could not be stated at all, each with its smallest example:

- **Keyed state.** The opacity control of `doc.layers[n]` cannot say what it writes. Nine controls and 30 terms are left out.
- **A value with no state type.** Colours, vectors and curves: six controls.
- **One member of a family.** A press on the active layer's row runs nothing, and the family has one answer for all its rows (J14).
- **A tab page or a collapsed panel as a scope.** The Document tab's controls are left out of snapshots (J17).
- **A press target that is no node.** A shape is picked within 6 pixels, a target of 12, and `min-target` cannot be asked about it (J16).
- **A size that changes with state.** One size is declared for each control.
- **A precondition known in part.** Paste refuses at once on the layer, and later on the clipboard (J8).
- **An order between terms.** `toolstack.cur` is never above `toolstack.length` (J11).
- **A precondition over what a gesture picked.** `shape.select` and `shape.translate` stay opaque (J28).
- **What a handler writes outside any term.** A stroke's pixels and a canvas's view. A cancel that leaves a painted layer's pixels changed is therefore seen by no rule (J77).
- **A key's release, and a held key as a machine's state.** Space released during a pan (J27).
- **A gesture that starts after the release that ends it** (J32).
- **A command that writes whatever undo changed.** Undo, Redo, New and Open declare no writes (J35). Nor can a command declare that it writes in every instance (J19).
- **A mode with a slot for each mode.** The app keeps a tool for each mode, so it cannot claim `Mode` (J10).
- **A popup the app opens, and a command that only another command runs.** The question before New and Open has no scope, and five tools are pinned as unsorted (J69). Nothing in the model says a menu is open either.
- **A waiver for a kind of trace subject.** A waiver names one input of one trace (J42).
- **What a pending wait can still change.** 5,916 invariant results were undecided for that reason in the first run (J37).

Stated only through a `custom` rule:

- State that must change at an input: U24, U25, U27 and U46 (B12).
- A comparison across inputs or across controls: U25 and U27.
- The text a control shows: U3, U4, U5, U7 and U14.
- Whether a property's change can be undone: U28.
- Who took an input: U10.
- Whether a control is shown for a value of a term: U32.
- `paint.typed-value-steps` (U25) took three designs. The planning session specified it wrongly twice, once failing an honest session and once blind to the fault. That is a cost of `custom` rules: nothing checks one but the sessions written for it.

Stated after the language or the adapter changed during the stage:

- **Step 4.1:** the JSON forms of a schema and a snapshot, a handler stage in a key chain, a value for none, `undoable` and `asynchronous` on a command, `writes` on a node, ids of three fields, presence beside disabled, and three conformance checks.
- **Step 4.5:** scopes with instances, inputs that have not settled and what they wait on, and the JSON form of a trace.
- **Steps 4.6 to 4.8:** a taker that is unknown with a reason, inputs that are neither key nor pointer, late gesture rows, a refused command's declared write, and a doubt left by each check that could not read an input.
- **Step 4.10:**
  - `inert` and `when` on a key binding, with the adapter's `inertKeys` and `screenKeysWhen` (F5 to F7).
  - `EventPattern.writes`, which picks the inputs whose taker declares a write of a term.
  - The `own` form of `slotRestored`, for a slot that one mode owns. It does not see a reset at the first entry after a declared write outside the mode (J61).
  - `CustomResult.undecided`, by which a `custom` rule that could not tell is `unverified`.
  - The adapter's `controlSideWrites`, for a term that every writing control also changes.

## 6. Cost

Lines, counted on `master` at the end of the stage over tracked `.ts`, `.mjs` and `.js` files:

| What                                                                                  |  Lines |
| ------------------------------------------------------------------------------------- | -----: |
| The adapter, `scripts/uxadapter/`                                                     |  5,950 |
| The language and checker, `scripts/uxmodel/`, for scale                               | 18,413 |
| The model written by hand, `paint/uxmodel/`                                           |  1,626 |
| The app's rules, two files under `playwright/paint/`                                  |    896 |
| Sessions, specs and helpers of the model under `playwright/paint/`, without the rules |  7,737 |
| Tests of the adapter                                                                  |  2,580 |
| Tests of the language                                                                 | 27,277 |
| The app itself, `paint/`, with its model; it was about 7,000 before the stage         | 11,446 |

- **Lines the app changed only to be described, before step 4.10:** 1,710 added and 129 removed, in six commits. The largest is the gesture tables with the report hook and the rewrite of `shape.pick_drag`, at 987. During step 4.10 such changes are inside the fix commits and were not counted apart; the fix list names them.
- **Lines the library changed** outside the language and the adapter: 337 added in the parent in six commits, and 985 in `scripts/path-controller`.
  - Most of it is the recorder's hooks behind a debug flag (O6): `toolsys/activity.ts` and `toolsys/read_recorder.ts`.
  - One change is a fix to behaviour: C5, by which a tool button follows `canRun` (F1).
  - The others are a tool's full path in its meta tag (O5), an id generator moved past a restored area id, a key probe for the recorder, and two `exports` entries.
- **`requires`:** 45 commands. 26 have a `requires`, and 7 are opaque: paste, `shape.select`, `shape.translate` and four view commands. Slice A closed 24 of 29, against the plan's risk that nearly half would stay opaque.
  - Of the 24 closed, 13 read only the terms they name. The other 11 read more, which the debug comparison shows and no rule holds against them.
- **Terms:** 41. Slice A had 35, of which 22 were read from datapaths, 13 computed by the host, and 3 typed by hand as references.
- **Declared by hand** in `paint/uxmodel/declarations.ts`: 8 kinds, 4 families of the Layers list, 2 keymap conditions, the inert keys, the instance list, the invariants and the claims.
- **Agent time was not recorded by step.** The session's notifications give a partial figure:
  - The agent that built the app's side from step 4.3 on ran for about 53 hours, in 87 runs.
  - The agent that built step 4.1's language changes ran for about 5.
  - A review ran for between 6 and 40 minutes, where its time was recorded. Of the six rounds of fixes in step 4.10, four needed more than one review.
- **Checking** each commit takes about 4 minutes, and the app's Playwright suite about 6. Recording costs the suite nothing that can be measured: 376 seconds off, and 369 to 392 on.

## 7. Checker faults found on a real app

[The reviews document](2026-12-05-paint-app-stage-4-reviews.md) holds most of them, each with the probe that found it. The ones a run found are in the records of [slice A](2026-12-05-paint-app-stage-4-slice-a.md), [slice B](2026-12-05-paint-app-stage-4-slice-b.md) and [the first run of slice B](2026-12-06-paint-app-slice-b-run.md). By where they were:

- **Already on `master` before the stage**, in code that no step had touched:
  - A model problem withdrew nothing.
  - Evidence that broke a declared type left a proof standing.
  - A waiver whose finding was withdrawn was reported as stale, a wrong `violated`.
  - The solver answered "no" where two root kinds met, a wrong `proved`.
- **In the language changes of step 4.1 and its follow-up:** five wrong results on honest input in the JSON forms and the value for none; four withdrawals on a well-formed app; four wrong `proved` through presence; two wrong `violated`.
- **In the adapter (step 4.2):** six false statements about the app, among them 37 tools called unreachable and the mode keymaps taken as always live.
- **In the hand-written model (step 4.3):** two false invariants, and claims that failed the checker's own rules.
- **In the first run (step 4.4), found by the run itself:** a Layers row was never found in a set of numeric ids, a value the snapshot left out was called a violation, and the `enabled` rule never read a control for a command with a closed `requires`. That last is why `controls-follow-commands` exists, and its review found three wrong `violated`.
- **In the snapshots of step 4.4:** a rule that the run generated stated something false about a command that answers later, and gave six false violations on paste.
- **In instances (step 4.5):** one instance's answers overwrote another's, and a caution hid a true violation.
- **In the recorder (step 4.6):** an input marked settled before an earlier change was drawn gave 11 false `violated`, and reading state changed the app's state.
- **In the checker, found by the recorded sessions of step 4.6:** a refused command was charged with a write, a machine result stated the checker's belief as a fact, `trace.quiet-refusal` matched every input that ran no command, and an instance id that holds a `#` was cut short, which hid a real change.
- **In step 4.8:** a tool run by test code was recorded as a key's, which two runs that disagreed showed. A check that could not read an input left no doubt, and `exclusive-gesture` gave an `observed` that the trace contradicted (J39).
- **In step 4.10:** an inert binding left out of `consistent-chords` gave a wrong `proved` on the diagram app. The kept views left out waived results and called a rule never violated (J56). `slotRestored` failed a correct app after an undone brush change, and its first repair hid the fault the rule exists for (J61, J62).
- **In step 4.11:** `conformance.declared-change` said `observed`, "no state changed undeclared", where a control that declares no writes had changed an unrelated term. It was silent in the same way for a field, a keymap with no command, a focus move and a machine row with nothing declared. Each now leaves a doubt. The acceptance check for slider drags found it, through a reviewer's planted drag.

What that says about the work:

- The builder's own tests found few of these. A reviewer with no sight of the work, told to make the checker lie, found most, and runs on the real app found nine.
- Tests that passed with the code they covered taken out turned up in the reviews of groups 1 and 6, and tests that asked too little in group 5. In step 4.10 each new test was run against the code with its fix taken out.
- A kept view of results reads the same whether a rule was decided once or in every session, so a view cannot show that a rule was decided (J59).

## 8. The last round of checker fixes

- The plan's risk list said the checks over a trace were not reviewed after their last fixes. [The record of those fixes](2026-12-05-ux-model-checker-fixes.md) names three things that might be wrong.
- No finding of the stage was tied to any of the three.
- The stage did find faults in code older than itself (section 7), two of them in what a trace or a waiver decides. Which round of fixes made each was not traced.

## 9. What stage 7 should expect

- **A second pointer's press is dropped.** Since F24, a press while a gesture runs starts nothing. A pinch (or a second finger that ends a stroke) needs the machines to say what a second pointer does, and no event of the language names a gesture of two fingers.
- **The recorder does not follow a held pointer.** Its moves and release read as inputs that nothing took, so they are `unverified` (J74). A touch session will hold many of them.
- **The library maps touch onto mouse handlers during a modal.** A `touchcancel` used to arrive as a mouse-up. Corrected 2026-12-17: paint's ops run in pointer mode and always heard `pointercancel`, so a stroke was not committed. The fault was a modal without a cancel handler, which stayed up after a cancel so that the next input committed. The touch-cancel plan (2026-12-17-touch-cancel.md) fixed it: every modal now hears a cancel, and a `touchcancel` is never a mouse-up.
- **Sizes.** The house rule asks 20 pixels and the app's rule 24. Eight targets fail one or both today. A shape's press target is 12 pixels and in no rule (J16). Sizes are bounding boxes measured at one window size, and one size is declared for each control.
- **Hotkeys are no route on touch.** F14's 16 waivers excuse commands that have only a hotkey or a gesture. A waiver carried to touch excuses nothing until it is judged again.
- **Twelve commands have no control** because a bound widget does their work (D10), and a rule about routes sees them as having a hotkey alone.
- **A wheel over a second canvas during a gesture** still zooms it (J73), and a Save or an Open's load holds no lock (J72), so a press during either still starts a gesture.
- **Timing.** Presence was withdrawn when the update pass lagged, and a watcher with a trailing debounce settles up to 200 ms late. A slower device will show more inputs that have not settled.

## 10. The acceptance checks

[The results](2026-12-09-paint-app-acceptance-results.md) hold each of the 15 checks of section 7 with the test behind it. Until step 4.11 five had a part that was never carried out, and four more were done only in part.

- **As the plan wrote them:** menus from data, the late paste, the stroke's press, the three stages of hotkeys, the tools drawn in one mode, and the brush kept across a mode switch.
- **Done, with a result that differs from the check's wording:**
  - **Mode keys in the other mode.** A binding that runs nothing takes each key, since F5 and F7. The check expected that nothing would take it.
  - **Selection in two editors.** The Layers list and the canvas make the same change. The click in Layers is no input of the model, because a shape's row is not described (J78).
  - **A slider drag.** It is one input, and it changes what its control declares. A control on keyed state declares nothing, so its drag is `unverified`.
  - **Raw listeners.** 17 today: 5 covered by a declaration, and 12 listed as not covered, each with its reason.
  - **Raster and vector layers.** Both rules are `proved` over a term the host computes, and not over the two kinds.
- **Not done as written:**
  - **The pixel hash at a cancelled stroke.** Pixels are no term. A term for them was tried: the honest app gave no finding, and a planted cancel that skips the restore was `violated`. It was taken out because one read took 15 to 32 ms in the page. The same hash takes about 2 ms in node, and why the page is slower was not found.
    - With the terms there are, the planted skip is `violated` only where the cancel empties the layer.
  - **Two canvases** were compared by zoom, and not by pixels.
  - **A command's three routes** were compared on two controls, since a hotkey is no control.
  - **A shape's target size** is measured and in no rule (J16).
- **A slot that one mode owns.** A planted reset of the brush on the way back into paint mode is `violated`. After an undo that wrote the brush in the other mode, the same reset is `unverified`, and it is `violated` again at the next leave and return (J61).

## 11. After the record

The sections above describe the stage as it ended on 2026-12-09 and are not rewritten. The owner decided the open items on 2026-12-10.

- **The two library hooks landed** (J68, J72): `AppState.fileSaved` and `AppState.fileLoading`.
  - A Save clears the unsaved flag, but only when nothing changed between the save's snapshot and its write. New and Open then ask nothing. This fixes U38 in full, which section 4 counts as fixed in part.
  - A press while an Open's file loads is dropped. A press during a Save is still taken, because the picture is already serialized by then and the flag stays set.
- **Dropped presses (J75):** the app tells the user nothing. Nothing was built.
- **A checker fault found on the way (J82).** A Save or an Open finishes after the file dialog is answered. Where a later input had settled before that, `conformance.declared-change` reported the late write as `violated`, though the model declares both commands as finishing later. The right result is `unverified`. It is pinned as a known fault and not fixed.
- **U27 (F19)** is a user setting, off by default, with [its own plan](2026-12-10-paint-app-brush-undo-setting.md). It landed on 2026-12-11.
  - Its reviews found a fault `master` already had: a drag of one falloff point sent every other point to (0,0). The curve widget is fixed.
  - Faults of the library and the checker that it met are pinned and listed as J85 to J102 in the task list. The owner chose to fix J99 in the library: each curve gesture leaves one undo step, and a select or a move of nothing leaves none. It landed on 2026-12-12 (`7c228f3e`, submodule `60f6f94`) after review 75, with [its own plan](2026-12-12-curve-editor-undo-steps.md). The owner then chose that each discrete action on a widget is its own undo step by default, with merging an app's opt-in. That fixed J85, J86 and J98 in the library ([its plan](2026-12-13-widget-undo-runs.md)), landed on 2026-12-13 (`9e73469d`) after reviews 76 and 77.
  - On the way, `tools.brush.falloffText` was found changing at every save and Open with no edit, which made a kept view fail a fresh recording. A new curve held generator check params as `true`/`false` where a file holds 1/0, and the file keeps numbers at 32 bits. Both are fixed, the first in the library.
- **Unattributed changes (J76)**, decided by the owner on 2026-12-11 and landed that day.
  - Each input a `keeps` rule cannot attribute is an `unverified` finding of its own, also beside a `violated`.
  - What took an input with no command is read three ways: known writes, known to write nothing, and unknown. A change at an unknown taker is `unverified`.
  - The paint views gained one line, "the input names no instance", for four zoom inputs on one canvas. J96 records that one instance makes them decidable.
- **A fault found on the way (J97), fixed in the library.** A digit typed into the read-only width or height field marked the picture unsaved. By the owner's choice the fix is in the library: an edit of a read-only property builds no step and throws nothing. The adapter declares that a display writes nothing. Landed on 2026-12-12 (`91641fc7`) after review 74.
- **Two flaky browser tests** were found and are flaky on the stage's last commit too: the lock test of F25, since fixed, and one of tool_activity.spec.ts (J84).
