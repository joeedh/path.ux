# Paint app: the rules from the UX review (step 4.9)

This is the record of step 4.9 of [stage 4](2026-12-05-paint-app-stage-4.md). It sorts the 46 findings of the [UX review](2026-12-04-paint-app-ux-review.md) by what can state them, and says what the rules written from them reported when they ran on the app as it is. Date: 2026-12-06.

The app did not change, and neither did `scripts/uxmodel/` or `scripts/uxadapter/`. The adapter already emits every fact the rules needed: the text each control shows comes from `side.text` of `readPaintModel()`.

## Where things are

- `playwright/paint/uxmodel_rules.ts` is the app's desktop rule set, `paintDesktopRules(model, text)`, with a reason on every rule. `FROM_REVIEW` maps each rule written from a finding to its findings.
- `playwright/paint/uxmodel_rules_custom.ts` holds the `custom` rules.
- `playwright/paint/uxmodel_review_sessions.spec.ts` holds the scripted sessions, one or more per finding that a trace or a snapshot can show. Each follows the review's steps and waits for the app to settle after every input, a press included. `uxmodel_review_session.ts` holds their helpers.
- `playwright/paint/uxmodel_review_static.spec.ts` pins the findings that the model alone, or one sized snapshot, reports.
- `tests/uxadapter/views/paint.review_findings.txt` is the kept view of the run with the new rule set. `playwright/paint/uxmodel_trace_view.ts` builds it the way the first view is built, and `uxmodel_trace_run.spec.ts` now runs both.

The rule set lives under `playwright/paint/` and not under `paint/`, because `paint/` has a package.json of its own that is not ESM, so Playwright cannot import TypeScript from it.

## 1. The sort

| Group                          | Count | Findings                                                        |
| ------------------------------ | ----: | --------------------------------------------------------------- |
| An existing rule states it     |     2 | U1, U2                                                          |
| A new rule of an existing kind |     7 | U6, U9, U11, U12, U21, U38, U43                                 |
| Only a `custom` rule           |    12 | U3, U4, U5, U7, U10, U14, U24, U25, U27, U28, U32, U46          |
| Nothing states it              |    12 | U8, U13, U15, U18, U19, U20, U22, U23, U26, U39, U40, U45       |
| It is about look               |    13 | U16, U17, U29, U30, U31, U33, U34, U35, U36, U37, U41, U42, U44 |

Every finding with a rule has a test named `FAULT U<n>` that asserts the rule reports it today. The step that fixes one flips its test.

| Finding | Plan expected                         | Rule, and what it reported                                                                                                                                                                                                                             |
| ------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U1      | `enabled` on a snapshot               | The existing `house.controls-follow-commands` reports the header's undo and redo buttons drawn enabled while they refuse.                                                                                                                              |
| U2      | `enabled` on a snapshot               | The same rule reports Delete, Up and Down in Layers.                                                                                                                                                                                                   |
| U3      | `custom` over text                    | `paint.distinct-names` reports the "Move Layer" label and the shared tooltip of Up and Down.                                                                                                                                                           |
| U4      | `custom` over text                    | `paint.distinct-names` reports two View rows called "Zoom", and `paint.hotkey-text` reports "Key1".                                                                                                                                                    |
| U5      | `custom` over text                    | `paint.hotkey-text` reports a text in a style most texts do not use: "Key1", and "Ctrl + Shift+Z" and the like, which join their parts both ways. Either style passes when it is used throughout.                                                      |
| U6      | `route`                               | `paint.shape-commands-in-menus` reports that Raise and Lower have no menu row.                                                                                                                                                                         |
| U7      | `custom` over text                    | `paint.tooltip-names-hotkey` reports the six mode and tool buttons.                                                                                                                                                                                    |
| U9      | key rules per scope                   | `paint.tool-keys-over-properties` and `paint.tool-keys-over-menu-bar` report eight keys each. In the sessions no key of the list ran a command over either.                                                                                            |
| U10     | nothing                               | `paint.bound-keys-held` reads the taker of each key that some keymap binds. Over Properties and the menu bar it reports Ctrl+A and Ctrl+D, which a handler saw and did not prevent.                                                                    |
| U11     | key rules per scope                   | `paint.canvas-keys-over-layers` reports six keys. Over Layers the session ran R, S, Ctrl+A, Alt+A and Ctrl+D, and the other seven keys did nothing.                                                                                                    |
| U12     | `trace` with `ensures`                | `paint.refusal-clears` reports the refusal kept after a stroke's press, the Vector button, the V key and Ctrl+Z.                                                                                                                                       |
| U14     | not in the table                      | `paint.refusal-text` reports "Nothing to undo", which has no full stop. The jump of the message is look.                                                                                                                                               |
| U21     | `enabled` with a condition            | Five `paint.paint-mode-hides-shape-edits:<cmd>` rules report Cut, Copy, Duplicate, Delete and Select All enabled in paint mode. The session ran Edit > Delete there.                                                                                   |
| U24     | `custom` (B12)                        | `paint.selection-steps` reports shape picks, Ctrl+A, Alt+A and layer-row clicks. It does not judge a click on a selected shape or an eye toggle, because neither changed a term.                                                                       |
| U25     | `custom` or nothing                   | `paint.typed-value-steps` reports four undo steps for typing "50" into X1.                                                                                                                                                                             |
| U27     | a rule over bound widgets, or nothing | `paint.brush-settings-undo-alike`, a `custom` rule over the trace, reports that the falloff left an undo step and the radius did not.                                                                                                                  |
| U28     | `custom` or nothing                   | `paint.removals-undoable` reports `brush.delete()`. New is left to U38's rule.                                                                                                                                                                         |
| U32     | look                                  | `paint.blur-hides-color`, a `custom` rule over a snapshot, reports the Color control shown while the active brush is a blur brush.                                                                                                                     |
| U38     | missing state                         | `paint.new-keeps-unsaved-work` is unverified with "the app holds no doc.unsaved". Once the term exists, the same function returns a `trace` rule.                                                                                                      |
| U43     | `min-target`                          | `paint.target-size` (24 px, WCAG 2.5.8) reports the Up button at 20.58 px, the row toggles at 20 px and the name at 17 px.                                                                                                                             |
| U46     | not in the table                      | `paint.new-brush-copies-the-active`, a `custom` rule over the trace, reports type, radius and strength changed by New. It also needs the new brush made active, a term that must change (B12), so that it cannot pass by leaving the old brush active. |

Each finding that nothing states, with its reason:

- U8: the model does not describe the area and tab system.
- U13: the shape tools are selectors over `tools.shapeTool`, not commands, so `enabled` cannot say they should look unavailable on a raster layer. An `enabled` rule on `toolmode.set_shape_tool(...)` could state the hotkeys' half, but the buttons run no command.
- U15: the broken frame comes between an input and the state after it, and the trace holds only the settled states.
- U18: the status line's pointer position is not a term.
- U19: the selection term is right during the drag; only the marks drawn on the canvas are stale.
- U20: a page text selection is not a term.
- U22: where a pasted shape lands is not a term.
- U23: the counter behind names is not a term, and the rule would be about wording.
- U26: the trace does not mark a key repeat, so 21 nudges from one held key cannot be told from 21 presses.
- U39: the window title is not a term, and the app holds no unsaved flag (see U38).
- U40: the save picker's options are not a term.
- U45: whether "Take back the last change" is unusual is a judgment.

The plan expected a different result for six findings:

- U1 and U2 are reported by an existing rule rather than a new `enabled` rule.
- U10 has a `custom` rule over the trace's takers, where the plan expected nothing. The rule rests on the recorder's wording of a taker, "saw the key and did not prevent it".
- U27 has a `custom` rule over the trace rather than a rule over bound widgets.
- U32 has a `custom` rule over a snapshot rather than being look.
- U45 has no rule rather than a `custom` one.

U14 and U46 were not in the plan's table.

## The fixes the rules choose

Where the review allows more than one fix, a rule states one of them, and its reason says which. A fix the rule did not choose would still fail it:

- U11: the rule chose that the canvas keys work over Layers. Making R and S stop there too would be a learnable rule as well, and would still fail it.
- U12: the rule chose that a command that runs clears the refusal. A refusal tied to the moment it happened would still fail it.
- U21: the rule chose that the commands are refused in paint mode. Showing the selection in paint mode would still fail it. The rule is decided statically against the declared `requires`, so a fix has to change `canRun` and the declaration together; conformance reports either one changed alone.
- U28: the rule accepts undo, and not a question before the removal.
- U38: `keeps: all` would also fail an app that asks and is told yes, unless the reset the user agrees to is a command of its own.

The reviewer's scratch fix of U12 showed what step 4.10 has to deal with. Once a command that runs clears the refusal, every command writes `lastRefusal`. Then `command-writes`, `conformance.writes`, `trace.declared-writes` and `paint.quiet-press.away` all report that write until it is declared.

## 2. D2: the stroke's press

With a session that waits after the press, the library's `trace.quiet-press` reports both presses of a stroke: `input 1 (pointer down paint_canvas/surface:view) | toolstack.cur, toolstack.length, toolstack.canUndo changed`. It also reports the refused press of U13's session, because a refusal writes `lastRefusal`.

Two ways out were tried in the D2 session:

- A waiver on `trace.quiet-press` names one subject, and a trace subject carries an input number. It excused the press it named and no other. On every other source the waiver was stale, and stale is reported as `violated`. A waiver cannot excuse a kind of press.
- The rule set narrows the rule by where the press leaves its machine. `paint.quiet-press.start` keeps everything except `lastRefusal` at a press that leaves its machine in the start state. `paint.quiet-press.away` keeps everything except what the command declares at a press that starts a gesture, and `trace.restoring-rows` holds the restoring row to putting everything back. Both held at both presses, and at U13's refused press.

The narrower rule reads better. It says why a press may write, it holds across every trace, and it does not need a waiver per input. The rule set uses it.

## 3. The doubts of unsettled inputs

Every input of every scripted session settled, which `finishSession` asserts, apart from two inputs of U27's falloff curve drag. Those are `edit paint_properties/prop:tools.brush.falloff` and `other tool curve1d.bspline_add_point`. They were waiting on "the tool curve1d.bspline_add_point, which the model does not declare", which the curve widget starts from code, and on "the release of the press, still held". At those inputs `Selection.*`, `selection-on-active-layer`, `has-a-brush`, `conformance.declared-change`, `conformance.opaque-reads` and `paint.tool-kept-by-shape-mode` stay unverified. No waiting session left `handler-writes:*`, `exclusive-gesture:*` or `conformance.watched` unverified.

## 4. What the rules found that the review did not have (11)

- True of the app: Raster and Vector in Layers share the tooltip "Add a layer above the active one".
- True of the app: Raise and Lower share the tooltip "Raise or lower the selected shapes by one place".
- True of the app: the Raster layer button's tooltip does not name Ctrl+Shift+N.
- True of the app at 24 px: the four Stroke and Fill checkboxes and the brush name field are under the target size. The 20 px of the house rule passes them.
- True of the app: over Layers, the canvas keys that do nothing there (B, ], V, =, -, Home and 1) are also let through to the browser. U11 has them as keys that do not work.
- True of the library: one drag of a falloff curve point leaves two undo steps, `curve1d.bspline_add_point` and then `curve1d.transform_bspline`. The first Ctrl+Z takes back only the move, and a second one restores the samples. The reviewer's probe found it, and a `FAULT` test in the review sessions pins it.
- A limit of the adapter: `side.writeMode` says the falloff curve is not undoable, while the U27 trace shows Ctrl+Z undoing it. The trace is right. The adapter takes `undoable: false` from the property's `.noUndo()` (`build_controls.ts`) and never sees the widget's own tools, so the app's declaration is not at fault.
- Rule too strong, in the library: `trace.quiet-press` reports a refused press for writing its refusal (section 2).
- Rule too strong, fixed: `paint.removals-undoable` reported `app.new()`. The review's answer for New is a question before discarding, which U38's rule states, so New is left out.
- Rule too strong, fixed: `paint.selection-steps` reported a pick that also moved a shape, because a shape's place is not a term. It now skips strokes, translations, undo and redo.
- Rule too strong, fixed: `paint.selection-steps` counted every `activeLayer.*` term as selection, so locking or hiding the active layer, an undo step that changes only `activeLayer.locked` or `.visible`, read as a selection step. Those terms now count as selection only where `doc.activeLayer` changed at the same input. A session that locks and hides the active layer pins it.

## 5. What the review has that no rule states (27)

- The 12 findings that nothing states and the 13 about look, listed in section 1.
- U14's jumping message, which is look.
- U24's click on a selected shape and its eye toggle, which change no term.

The most telling are U26, because the trace has no word for a key repeat, U15, because the trace sees only settled states, and U13, because a selector is not a command.

## 6. What the language could not state

- State that must change at an input (B12): U24, U25, U27 and U46 are `custom` rules.
- A comparison across inputs or across controls: U25 and U27 are `custom` rules.
- The text a control shows: U3, U4, U5, U7 and U14 are `custom` rules over `side.text`.
- A property's undo behaviour: U28 is a `custom` rule over each command's `undoable`.
- A waiver for a kind of trace subject: a waiver names one input of one trace (section 2).
- A selector that should look unavailable: U13.
- A taker: only a `custom` rule reads it (U10).
- Whether a control is shown for a value of a term: U32 is a `custom` rule over a snapshot.
- A key repeat and an intermediate frame: U26 and U15.
- A slot's mark across an undo (review 59). For a slot `slotRestored` is told the mode owns (`own`), any undo or redo between leaving the mode and returning leaves the next entry uncompared.
- What `own` misses (review 60). An owned slot's declared write outside the mode ends the comparison, so a fault at the next entry goes unseen in that session; an app that resets the brush on entering paint read `observed` with one entry uncompared.
  - Keeping the comparison would take a new mark at the state after the outside write in place of no mark. That is not built.
- An undone pick behind a shared slot (review 59). An app may remember a tool for each mode behind one shared slot, with a pick as an undo step. Undoing the pick in another mode makes the return differ from the mark, and the default form reports it.
