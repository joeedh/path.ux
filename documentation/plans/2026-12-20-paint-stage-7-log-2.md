# Paint stage 7: the change log, part two

The entries from M38 on. [The first part](2026-12-20-paint-stage-7-log.md) says what an entry holds, and
has the counts after each.

## Entries

### M38. A trace says which scopes are open

- Finding: none. Rule `touch.scroll-runs-nothing` has to know whether an input opened a sheet or a popup, and a trace did not say (O9)
- Kind: checker or adapter change
- Change:
  - `TraceState` in scripts/uxmodel/trace.ts has an optional `openScopes`, which the JSON form writes and reads back, and which the reader refuses where it names a scope the model lacks
  - the recorder fills it from the snapshot it already takes, and two states that differ only in it are two states
  - `changedScopes` in scripts/uxmodel/trace_values.ts says what opened and closed between two states
- Commit: "A trace state holds the open scopes"
- After: 4 unit tests in tests/uxadapter/traceOpenScopes.test.ts pass
- Checker: desktop: 3 pass and no view changes. Touch: nothing new
- Notes:
  - Full gate: 4337 pass, 1 is skipped, and 4 reached the 5 s limit while other programs on the machine were building. The 4 are in nodeeditor_lazy.test.ts, readOnlyWidgets.test.ts and notification.test.ts, and each file passes alone. One gate run served this commit and the next
  - **The desktop rule run at the end of step 7:** 522 pass, 5 are skipped and 4 fail: M0's flake, the drag test of M27, a 30 s limit in phone_actions.spec.ts, and a review session with an input that had not settled. All four pass when they run alone. The trace run then found one line more, a typed value whose step the trace could not place. It was gone once faults_pinned.spec.ts and typed_value_steps.spec.ts were recorded again alone. So no failure is a change of the shell, and all five desktop views are unchanged

### M39. A screen border that only sheets own is not counted as drawn

- Finding: `touch.chrome-follows-owner`, 2 findings: 14 screen borders after the Layers sheet closed, where there were 10 before it opened
- Kind: checker or adapter change
- Change: `borderDrawn` in scripts/uxadapter/controls.ts also asks that the border's computed `visibility` is not "hidden", which is how the library hides the borders of a closed sheet. Both counts of borders use it
- Commit: "Count only the screen borders that are drawn"
- After: both findings are proved. 67 violated findings become 65
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes: this is a fix of step 9 made in step 8, since it needs the same full gate as the commit before it

### M40. Touch sessions, and the rule that a scroll runs nothing

- Finding: none, the step adds the sessions and the rule
- Kind: checker or adapter change
- Change:
  - playwright/paint/uxmodel_touch_sessions.spec.ts plays 17 sessions of real touches through CDP and records each. Six gestures are finished, and the same six lose their finger: a stroke, a new shape, a shape moved, a box, the marking menu and a slider's ruler. The others are a pinch, a pinch that loses its fingers, a second finger during a stroke, a typed radius, and taps that are refused
  - after each session the spec compares the undo stack, the tool, the radius, the shapes and the selection with what they were
  - in each phone state it also puts a finger on every control inside a scroller, drags it 40 px and lifts. `touch.scroll-runs-nothing` asks that this runs, changes and opens nothing
  - the view is paint.touch-trace-findings.txt. `runView` takes the evidence and the rule set of a run, so that both shells use it
- Commit: "Record touch sessions, and ask that a scroll runs nothing"
- After:
  - the new rule holds for the 24 controls that scroll and were in view, in the four states that have them. M55 adds the ones out of view
  - every gesture that loses its finger leaves the app as it was, and `trace.restoring-rows` agrees in the 4 sessions whose machine row it can judge
  - the second finger during a stroke leaves no stroke
  - the only violated results are 4 `house.machines-sound` and 8 `paint.distinct-names`, which the snapshots gave already
- Checker: desktop: 3 pass and no view changes. Touch: 2 pass, as above
- Notes:
  - The profile's own assumption, that a press is a left press with no modifier, is a rule on a trace, so the list of rules applied names it (`profile:touch`)
  - `paint.typed-value-steps` decides nothing here. The radius is typed into the slider's panel, which is not a part the model describes, so the recorder names no field for the keys (N16)
  - `paint.quiet-press.start` and `.away` decide nothing either, since a gesture's moves follow its press before the app settles. The recorded phone specs are asked next (M41)
  - The log was over 35 KB, so its entries from M38 on moved to this file

### M41. A control that opens a sheet may say what it changes

- Finding: `conformance.declared-change`, when the phone specs were first recorded: a press on a sheet's tile changes phone.sheet, and the tile was said to write nothing
- Kind: checker or adapter change
- Change: `Declarations.controlWrites` in scripts/uxadapter takes an opener as well as a bound control. It was refused before, since an opener was built with an empty list of writes
- Commit: "An opener may declare what it changes"
- After: M42 declares it for the five controls that open or close a sheet
- Checker: desktop: 3 pass and no view changes. Touch: nothing changes by this alone
- Notes: full gate: 4341 pass and 1 is skipped. One gate run served this commit and the next

### M42. The recorded phone specs under the touch rules

- Finding, in the first run over the 70 recordings:
  - the five controls that open or close a sheet were said to write nothing, and phone.sheet changed
  - phone_commands.spec.ts set `tools.mode` from code, which no input accounts for
  - `paint.brush-settings-undo-alike`: a radius typed into the slider's panel left no undo step
  - `conformance.presence`: the Properties sheet's fields are not there when the sheet has just opened. This is a fault of the shell, which M43 repairs
- Kind: model description, rule settlement and checker or adapter change
- Change:
  - with `UXMODEL_RECORD_SPECS=1`, playwright/paint/spec_traces.ts records the specs of the Mobile Chrome project too, and uxmodel_touch_trace_run.spec.ts judges them. The view is paint.touch-trace-run.txt
  - the five controls declare phone.sheet
  - the spec chooses the mode with `toolmode.set`, which a recording can name
  - on touch, `paint.brush-settings-undo-alike` leaves a change open when it came with a key that no control of the model took (`panelMayJoinSteps`). The panel makes one step of a drag, a press of a button and a typed number, so the typed number joined the step of the drag. slider_popup.spec.ts holds that one undo takes all three back
- Commit: "Judge the recorded phone specs by the touch rules"
- After: 27 violated results are the presence findings of M43, 4 are the pan rows and 8 are repeated texts that step 9 answers
- Checker: desktop: 3 pass and no view changes. Touch: the schema view has the five writes, and the transform view has the new settlement
- Notes:
  - The plan gave each project a folder of its own. The phone's recordings are in spec-traces/phone, and the desktop's stay in spec-traces, so that the desktop's commands and notes hold as they are
  - A page that reloads ends its recording, so the specs that save and open again are recorded up to there
  - `paint.quiet-press.start` and `.away` decide nothing on touch in the sessions or in the recordings. They need a press that the app settles before the release, and a finger's session moves on within the same frames. The spec of the sessions covers what they ask for with its cancelled gestures
  - `paint.typed-value-steps` is decided in one recording
  - **The desktop rule run at the end of step 8:** 525 pass, 7 are skipped and 1 fails, and one desktop view changes. Both came from this commit's first form, which was corrected before it was kept:
    - the undo rule left such a change open on the desktop too, which made four decided results open. It is the touch set's own now
    - phone_back.spec.ts loads the desktop shell on a phone's screen, and the recorder's page started the touch shell there. A page whose address names its shell is not recorded on the desktop, as before
    - after both corrections the 5 tests of phone_back.spec.ts pass, and the trace run passes with every desktop view unchanged

### M43. A sheet shows its settings in the frame it opens in

- Finding: `conformance.presence`, 27 violated results in paint.touch-trace-run.txt: each field of the Properties sheet is absent just after the sheet opens, while the model says it is there
- Kind: shell change
- Change: `PhoneSheets.show` in paint/editors/phone/sheets.ts updates the sheet's editor as it opens. An editor builds its fields in its update pass, and a hidden sheet gets none, so an empty panel stood there until the next pass. A probe saw it empty for about 50 ms
- Commit: "Fill a sheet in the frame it opens in"
- After: no presence finding is left in the recorded phone specs. A new test in phone_sheets.spec.ts counts the fields in the same frame as the press
- Checker: desktop: 3 pass and no view changes. Touch: no view but the trace run's changes
- Notes:
  - Specs: phone_sheets, phone_actions and phone_back pass, and so do the 73 recorded ones
  - "two check boxes select two shapes" failed in 2 of 9 runs at first, and in none of 30 before the change. The spec pressed the second box while the list was still building its rows again for the first. It waits for the next update pass now, and passes 34 of 34
  - notification.test.ts reached its 5 s limit and passes alone

### M44. A command's row may have its own help text

- Finding: `paint.distinct-names`, 8 findings: "Move the active layer up or down" is the help of both Up and Down, and so on. Two commands that run one tool share the tool's description
- Kind: library fix
- Change: `CommandInfo` in scripts/menu/command_row.ts takes a `description`, which stands in for the tool's own and which the search looks in. A command sheet that gives none is as before, so no other app changes
- Commit: "A command sheet's row may have its own help text"
- After: M45 uses it
- Checker: desktop: 3 pass and no view changes. Touch: nothing changes by this alone
- Notes: full gate: 4341 pass, 1 is skipped, and nodeeditor_lazy.test.ts reached its limit and passes alone. One gate run served this commit and the next

### M45. Two commands of one tool no longer share a help text

- Finding: `paint.distinct-names`, 8 findings, in the command list, the Layers sheet's bar and the More popup of the context row
- Kind: shell change
- Change: `CommandLook` in paint/core/commands.ts has a `description` for the ten commands that share a tool with another, such as "Move the active layer up". The command list, the layer bar and the More popup show it. The desktop's menus keep the tool's text, since a menu's row stands beside its pair
- Commit: "Help texts that tell Up from Down"
- After: the 8 findings are proved, in the snapshots, the sessions and the recorded specs. 65 violated findings become 57
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes: the 73 recorded phone specs pass

### M46. A finger's reach around a shape

- Finding: `touch.canvas-pick-slop`: a small rectangle takes a press across 36 px, and 44 are asked. The rectangle itself is 24 px high on the screen, so a thin line would have 12
- Kind: shell change
- Change: `PICK_TOLERANCE` in the canvas editor becomes `PickTolerance` in paint/core/theme.ts: 6 px, and 22 px on a phone (O17). The reader's probe looks 40 px beyond a shape's edge in place of 20, since 22 is more than it covered
- Commit: "A finger picks a shape from 22 px away"
- After: the rectangle takes a press across 68 px, and a thin line would take 44. No state holds a line, so the rule has not measured one
- Checker: desktop: 3 pass and no view changes, and the pin of 12 px holds. Touch: 57 violated findings become 56
- Notes:
  - Specs: shapes.spec.ts on the desktop, phone_actions, phone_tools and the 73 recorded phone specs pass
  - The press picks the topmost shape within reach, so of two shapes closer than 22 px the top one wins on a phone. The Layers sheet picks any shape by its row

### M47. A check box may take a press beyond its box

- Finding: `paint.target-size` and `touch.target-spacing` on Fill, Stroke and Undo brush changes: the part of a check box that takes a press is 22 px high
- Kind: library fix
- Change: the checkbox theme record has a key `HitSize`, the least height and width of the part that takes a press. It is 0 by default, which leaves every other app as it is
- Commit: "A check box may take a press beyond its box"
- After: M48 sets it
- Checker: desktop: 3 pass and no view changes. Touch: nothing changes by this alone
- Notes: full gate: 4343 pass, 1 is skipped, and raw_listeners.test.ts reached its limit and passes alone. tests/checkHitSize.test.ts holds the default and the size. One gate run served this commit and the next

### M48. Every control of the phone is 44 px

- Finding: `paint.target-size`, 26 findings, and `touch.target-spacing`, 10. The sheets show the desktop's own editors, whose buttons were 28 px high, colours 32, check boxes 22, lists 24 and menu rows 25
- Kind: shell change
- Change: `_mobile` values in paint/core/theme.ts, so the desktop keeps its sizes:
  - a button is 40 px high, 44 with its border, and has 12 px beside its text, so that "Add" and "Up" are wide enough
  - a colour, a list and a text box are 44 px high, and a check box takes a press on 44 px
  - a menu's rows have 14 px above and below their text, which makes them 48 px high like the rows of the command list, in the same 15 px text
  - the colours of the context row go from 40 to 44 px
- Commit: "44 px for every control of the sheets"
- After: `paint.target-size` holds for every control at both sizes, and `touch.target-spacing` for each one in view. M55 asks it of the rest. 56 violated findings become 20
- Checker: desktop: 3 pass and no view changes. Touch: as above, and the sizes view has the new sizes
- Notes:
  - The 73 recorded phone specs pass. One of them builds a column of menu buttons and drags the eighth, which now lies below the column's box, so it drags the fifth
  - paint/documentation/design.md asks for 44 px in "The phone", so no part of the design changes

### M49. A blur brush shows no Color on a phone

- Finding: `paint.blur-hides-color`, 1 finding: Color stands among the settings of a blur brush, which has no use for one (U32)
- Kind: shell change and model description
- Change:
  - the context row leaves out the colour of a blur brush, and so does the Properties sheet
  - the theme's `BlurBrushColor` tells the shells apart, true on the desktop and false on a phone. The desktop keeps the control, and the owner is asked about it at the end of the stage (O8 of stage 4). M59 has the answer
  - the phone's declarations say that both controls are there in paint mode with a brush that is not a blur brush
- Commit: "A blur brush shows no Color on a phone"
- After: the rule is held in the state with a blur brush. 20 violated findings become 19
- Checker: desktop: 3 pass and no view changes. Touch: as above, and the schema view has the new condition
- Notes: the 38 brush tests on the desktop and the 73 recorded phone specs pass

### M50. The help picker answers on everything

- Finding: `touch.help-everywhere`, 15 findings: the canvas, the rows and names of the Layers list, the choices of the tool picker, and the rows of the menus that Add and More open
- Kind: shell change
- Change:
  - a tool mode says what a finger does on the canvas (`ToolModeDef.help`), and the canvas shows it on a phone. The theme's `CanvasHelp` is false on the desktop, where a tooltip over the picture would be in the way
  - a layer's row says that a tap makes it active and a double tap renames it, and a shape's row that a tap selects it. Both are on a phone only
  - each choice of the picker says what the mode or the tool does, on the tile and on its word
  - a menu's rows get their command's help. A menu of the library puts a refusal on such a row and no description, and the picker asks the innermost element under the finger, so the parts of a row let the finger through to the row
- Commit: "The help picker answers on every control of the phone"
- After: 19 violated findings become 4, and those are the pan rows. The rule had asked only the controls in view, and M55 asks the rest
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes: the layer tests on the desktop and the 73 recorded phone specs pass, with help_picker and phone_help among them

### M51. The triangle that folds a layer's shapes is a finger wide

- Finding: none. The triangle in a layer's row was 20 px wide. It is no control the model holds, so no rule saw it, and it was found by reading layer_list.ts for M50
- Kind: shell change
- Change: the triangle takes the theme's `ToggleHit`, 44 px on a phone, as the eye, the lock and the check box of a row already did
- Commit: "The triangle in a layer's row is a finger wide"
- After: no view changes
- Checker: desktop: 3 pass and no view changes. Touch: nothing found, and nothing changes
- Notes: the reader finds controls by their command, datapath or opener. The parts of a list's rows have none, which N9 of the language record covers

### M52. A panel's title takes a press over 44 px, and a list's name is not cut

- Finding: none from the rules. Both were seen in the screenshots of the finished sheets
  - the titles New Shape and Rectangle 3 in the Properties sheet were 20 px high, and only the triangle and the words folded the panel. The reader counts a panel's title among the parts of the screen and gives it no node, so no size rule reads it
  - the Type list, 44 px high since M48, painted its light field narrower than its text. The library makes that field narrower than the box by the box's height
- Kind: shell change
- Change:
  - the title of both panels is 44 px high on a phone, and a press anywhere in it folds the panel (the theme's `TitlePressHeight`, 0 on the desktop)
  - the list has no light field on a phone (`dropTextBG_mobile`)
- Commit: "A panel's title is a finger high on a phone"
- After: no view changes. A new test in phone_sheets.spec.ts presses the title at its right end and above its triangle
- Checker: desktop: 3 pass and no view changes. Touch: nothing found, and nothing changes
- Notes: a first form made the list as wide as its column. The sizes view then showed the falloff curve at 256 px in one state and 376 px in another, since a list of that kind can hold its column at the first width it sees. That form was dropped

### M53. The pan rows are waived for touch

- Finding: `house.machines-sound`, 4 findings: no row that does `pan.move` or `pan.restore` can fire with touch input, on each of the two canvas machines
- Kind: waiver
- Change: `TOUCH_WAIVERS` in playwright/paint/uxmodel_rules_touch.ts accepts the four, for the touch profile only. The rows pan with the middle button or with Space. A finger has neither, and two fingers move the view instead, which no row can state (N1). pinch.spec.ts holds that route
- Commit: "Waive the pan rows for touch"
- After: no touch view has a violated finding
- Checker: desktop: 3 pass and no view changes. Touch: 4 findings move from violated to waived in each of the three views, and the schema view lists the waivers
- Notes:
  - The desktop rule run at the end of step 9: 528 tests pass, 7 are skipped and none fails. The trace run passes and no desktop view changes
  - The 74 recorded phone specs pass, and so does the touch trace run

### M54. One model describes both shells, with two exceptions

- Finding: none. Step 10 asks whether one model serves the desktop shell and the touch shell
- Kind: checker or adapter change
- Change: uxmodel_two_shells.spec.ts reads the model from both shells in one run and compares them. It also compares the touch model's routes with paint/editors/phone/routes.ts
- Commit: "Compare the models of the two shells"
- After: the answer is **partial**, a yes with two exceptions
  - Equal in both shells: terms and their types, kinds, machines and their rows, keymaps, and the `Selection` claims
  - Equal but for two: the commands. `paint.discard_and_new()` and `paint.keep_unsaved()` are in the touch model alone. Both shells register the two commands and ask the question that runs them. The states the desktop is read in never open that question, so its model has no route to them (F23, and N15 of the language record). M25 described the question for the touch shell
  - Different, as the plan allows: scopes, nodes, families and surfaces
- Evidence for the other conditions:
  - One module, paint/uxmodel/declarations.ts, describes both shells, with declarations_phone.ts for the touch shell's own parts. No command, term or machine is declared twice
  - The desktop rules pass on the desktop reading: the desktop rule run after M53 has no failure and changes no view
  - The touch rules pass on the phone reading: no touch view has a violated finding since M53
  - The recorded desktop specs and the recorded phone specs both conform to the same machine tables
- Checker: desktop: 3 pass and no view changes. Touch: nothing found, and nothing changes
- Notes:
  - No fix that the touch rules asked for broke a desktop rule
  - The four pan rows are in both models. On touch they are waived, since a finger cannot do them (M53)
  - `sameShape` compares terms by identity, which two schemas read from JSON never share, so the spec compares with node's `isDeepStrictEqual`

### M55. Controls that are scrolled out of view are measured too

- Finding: none from the checker. The review of step 12 found that `touch.target-spacing`, `touch.help-everywhere` and `touch.reached-at-centre` skip a control that is scrolled out of view, and that 38 of the 124 drawn controls were out of view in every state. Nothing in the view said so. M48 had raised that number by 3, since taller fields pushed others down
- Kind: checker or adapter change
- Change:
  - measureTouch scrolls to each control that is out of view, measures what is then in view, and puts the scroller back. The three rules read those parts too
  - uxmodel_touch.spec.ts fails where a drawn control takes no press in any state
  - the scroll sessions scroll to a control that is out of view before they put a finger on it
- Commit: "Measure the controls that are scrolled out of view"
- After: each of the three rules covers all 124 controls, and all of them hold, at 360×640 too where the rule is asked there. `touch.scroll-runs-nothing` holds for 45 controls in place of 24. The shell needed no change
- Checker: desktop: 3 pass and no view changes. Touch: 114 observed results more, and none violated
- Notes: the full gate: 4345 tests pass and 1 is skipped, and the 74 recorded phone specs pass. uxmodel_touch_sessions.spec.ts takes 4 minutes in place of 3, of the 8 it may

### M56. The undo rule leaves open only what went into a text box outside the model

- Finding: none from the checker. The review of step 12 found that M42's change to `paint.brush-settings-undo-alike` left open any change by a key whose taker was unknown, and that the settlement named O6, which does not cover it
- Kind: rule settlement
- Change:
  - a change is left open only where the key went into a text box no control of the model names, or is the Return after such a key. The Return has left the box by the time the recorder looks
  - two unit tests in tests/paint/brush_undo_rule.test.ts hold both sides
  - the settlement names its log entries in place of O6. The owner is asked to confirm it at the end of the stage
- Commit: "Narrow what the undo rule leaves open on touch"
- After: one result stays open for this reason, the radius typed into the slider's panel, and no result becomes violated
- Checker: desktop: 3 pass and no view changes but the settlement's line in paint.touch-transform.txt, which the desktop's trace run writes. Touch: nothing changes
- Notes: a first form left the Return out, and the recorded phone specs then had one violated result

### M57. Sessions for the trace rules that no touch trace had decided

- Finding: none from the checker. The plan asks that each trace rule of the touch set is decided by a touch trace or has an entry that says why not, and the review of step 12 found five with neither
- Kind: checker or adapter change
- Change: four sessions more, which wait until the app has settled before the next input
  - each mode is chosen in the picker, left and chosen again
  - a finger is held on the canvas before it lifts, once where paint mode can paint and once where it is refused
  - a tap on Undo with nothing to undo
- Commit: "Sessions for the trace rules no touch trace decided"
- After: `paint.brush-kept-by-paint-mode`, `paint.tool-kept-by-shape-mode`, `paint.quiet-press.start` and `paint.quiet-press.away` are decided and hold. That replaces what M40 and M42 say of the last two. `paint.refusal-clears` and `trace.declared-writes` were decided already
- Checker: desktop: 3 pass and no view changes. Touch: nothing found, and nothing changes
- Notes: `trace.quiet-refusal` stays open. It asks about an input that was refused or that nothing took. Without keys, a refusal on a phone is a control that is disabled, and the recorder does not say what took a tap on one. The spec itself compares the app before and after the tap on Undo, and nothing changed

### M58. The records

- Finding: none
- Kind: records
- Change:
  - section 9 of the implementation plan names the commit of each of the stage's three library changes
  - documentation/debugging_touch.md has six new entries, for the faults that took more than one try
  - todos.md has what was found and not done
- Commit: "Records of stage 7"
- After: no code changes
- Checker: desktop: 3 pass and no view changes. Touch: nothing found, and nothing changes
- Notes:
  - **The 73 unverified results of the touch findings view**, which the plan asks to be explained:
    - 57 are `house.controls-follow-commands` for a control that a state does not show, and 2 are the same rule for Paste, whose availability is still being asked for. The rule compares a drawn control with its command
    - 4 are `house.machines-sound`, for `shape.select` and `shape.translate`, whose availability is decided in code the model cannot read. The desktop has the same four
    - 1 is `house.surfaces-declared`, for four pointer handlers of the library that the model cannot read
    - 9 are rules over recorded inputs, which this spec has none of. The sessions and the recorded phone specs decide them (M57)
  - A fresh reader compared the log with the commits. M55 to M57 answer what it found, and its corrections to the text of M27, M35, M40, M46, M48 to M50 and of the language record are in M55's commit
  - The desktop rule run at the end of step 10: 528 pass, 9 are skipped, and no view changes
  - The last desktop rule run: 526 pass, 9 are skipped and 2 fail, uxmodel_recorder_edges.spec.ts:259 at its 30 s limit and uxmodel_review_sessions.spec.ts:162 with an input that had not settled. Both files pass when recorded alone, 38 of 38. The trace run passes, and the only view that changed is the line of M56 in paint.touch-transform.txt
  - `pnpm run test:tracked`: 4184 pass and 1 is skipped
  - The hashes in section 9 are of this branch. A rebase changes them, and they are then filled in again

### M59. A blur brush shows no Color on the desktop either

- Finding: `paint.blur-hides-color`, which the desktop still had (U32). The owner decided on 2026-12-21, after the stage had landed, that the desktop follows the phone
- Kind: shell change and model description
- Change:
  - the theme's `BlurBrushColor` of M49 is gone, and both shells leave Color out of a blur brush's settings
  - the condition for the Properties sheet's Color moves from the phone's declarations to the shared ones
  - the session that pinned U32 as a fault now holds the rule
  - the schema spec's inputs give Color a draw brush
- Commit: "A blur brush shows no Color on the desktop"
- After: `paint.review_findings.txt` has no violated result for the rule
- Notes: the owner confirmed two other questions of the stage on the same day:
  - the limit of 5 tool buttons counts the context row and the main bar each alone, as M26 and the rule do
  - a number typed into a slider's floating panel joins the panel's one undo step, which M56's settlement leaves open for the checker
