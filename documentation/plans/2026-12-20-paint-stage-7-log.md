# Paint stage 7: the change log

Each change made in [stage 7](2026-12-20-paint-stage-7-mobile-rules.md), with the finding that asked
for it and what the UX model checker said of the commit.

- What the language could not say is in
  [the language record](2026-12-20-paint-stage-7-unsaid.md).
- "Desktop specs" are uxmodel_schema.spec.ts and uxmodel_snapshots.spec.ts on `chromium`. "Touch
  specs" are uxmodel_touch.spec.ts and, once they exist, uxmodel_touch_sessions.spec.ts and
  uxmodel_two_shells.spec.ts on `Mobile Chrome`.
- An entry names its commit by the commit's subject line, since a commit cannot hold its own hash.

## Counts

Findings in paint.touch-findings.txt, by status, after the entry named.

| After | violated | unverified | waived | proved | observed |
| ----- | -------: | ---------: | -----: | -----: | -------: |
| M26   |       93 |         69 |     12 |    107 |      116 |
| M27   |       39 |         73 |     12 |    155 |      120 |
| M30   |       49 |         73 |     12 |    155 |      199 |
| M31   |       49 |         73 |     12 |    155 |      288 |
| M32   |       49 |         73 |     12 |    155 |      412 |
| M33   |       64 |         73 |     12 |    155 |      486 |
| M34   |       66 |         73 |     12 |    163 |      486 |
| M35   |       67 |         73 |     12 |    163 |      486 |
| M36   |       67 |         73 |     12 |    165 |      486 |
| M37   |       67 |         73 |     12 |    172 |      486 |
| M39   |       65 |         73 |     12 |    174 |      486 |

## Entries

### M0. The baseline

- Finding: none, the step takes a baseline of master 6c5d7f22
- Kind: no change
- Change: none
- Commit: none
- Results:
  - `pnpm run typecheck` and `pnpm run lint:eslint:check` pass. `pnpm run lint:prose` reports 5
    findings, the accepted count.
  - `pnpm run test`: 4309 pass, 1 skipped, 2 fail. Both failures ran past the 5 s limit
    ("curve is disabled, shows the value, and writes nothing" in tests/readOnlyWidgets.test.ts and
    "the table of who notifies whom matches the golden view" in tests/paint/notification.test.ts).
    Each file passes when it runs alone, so load caused them.
  - `pnpm run test:tracked`: 4148 pass, 1 skipped.
  - The paint suite on `Mobile Chrome`: 72 pass.
  - The desktop specs: 2 files, 3 tests, all pass.
  - The recording run: 456 pass, 3 skipped, 70 fail. 69 of them are the expected ones, which load
    `?mobile=1`: marking_menu 8, phone_actions 8, phone_back 5, phone_commands 8, phone_files 1,
    phone_help 1, phone_probes 5, phone_sheets 10, phone_shell 6, phone_tools 9, slider_popup 4,
    tabs 3, help_picker 1.
  - The other failure is "a tool a test's code runs at once after a key is the code's, not the
    key's" in uxmodel_recorder_edges.spec.ts, which reached its 30 s limit. It passes alone, so it
    is a flake under load.
  - The trace run passes. The five desktop views are unchanged.
- Checker: found nothing that the committed views do not hold
- Notes: two runs were thrown away first. They used port 5061, which Chromium refuses as unsafe.

### M1. A recorded run loads the phone's pages

- Finding: the recording run fails every test that loads `?mobile=1`, "a recorded test asked for
  http://localhost:5077/paint/index.html?mobile=1" (M0)
- Kind: checker or adapter change
- Change: the recording branch of `gotoApp` in playwright/paint/spec_traces.ts loads such a page and
  does not record it, since the desktop's schema does not describe the touch shell
- Commit: "Record the paint suite past its phone pages"
- After: 525 pass, 4 skipped, 1 fails; the trace run passes and changes no view
- Checker: the desktop specs found nothing new, nothing changed because of it
- Notes:
  - The one failure was "the desktop shell leaves the history alone" in phone_back.spec.ts, which
    loads `?mobile=0` and was the 69th refused page. The branch was widened to any address that
    names its shell, and phone_back.spec.ts and phone_shell.spec.ts then pass under
    `UXMODEL_RECORD_SPECS=1`.
  - Step 8 records the phone's pages on `Mobile Chrome`.

### M2. The desktop rule set is moved to touch

- Finding: none, the step runs the transformation
- Kind: checker or adapter change
- Change: `paintTouchMoved` in playwright/paint/uxmodel_rules_touch.ts, and a test in
  uxmodel_trace_run.spec.ts that writes paint.touch-transform.txt and paint.touch-before.txt
- Commit: "Move paint's desktop rule set to touch"
- After: 34 rules kept, 2 changed, 2 dropped, 32 handed to a person and 2 added. On the desktop shell
  the moved set has 210 violated findings: 162 on target sizes (81 controls, each reported by two
  rules), 16 on the route waivers, 18 on keys over other editors, 5 on quiet presses, 4 on machines,
  3 on the profile, 1 on the toolbar limit and 1 on the blur brush's color
- Checker: the desktop specs and the two desktop trace views are unchanged, nothing changed because
  of it
- Notes, on "How each desktop rule moves" in the companion file. Its list was right except here:
  - The companion says the paint model declares no guarantees. It declares two invariants,
    `selection-on-active-layer` and `has-a-brush`, and both are kept.
  - `house.machines-sound` finds four handlers dead on touch, which the companion did not predict:
    `pan.move` and `pan.restore` in each canvas machine need the middle button or Space. Two fingers
    pan on touch, which no row can say (N1 in the language record). Step 9 judges them.
  - The library's `TOUCH` profile assumes facts of its own, `Pointer.button` and `Pointer.mods`. The
    checker compares facts by identity, so the profile said nothing of paint's `pointer.button`.
    `paintTouch` states the same assumptions about paint's facts (N13 in the language record).
  - The `profile:touch` findings come from desktop traces, which press the middle button and hold
    Space and Shift. No touch trace should have them.
  - Select All and Select None pass on the desktop, since the menu bar holds a row for each.
  - tests/paint/notification.test.ts ran past the 5 s limit in the unit run, and passes when run
    alone, as in M0.

### M3. house.min-target is dropped for touch

- Finding: `changed: house.min-target: the smallest target grows from 20 to 44` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: dropped (O1); `paint.target-size` asks the same 44 px
- Commit: "Settle what the move to touch hands to a person"
- After, for M3 to M23, which are one commit:
  - paint.touch-transform.txt lists 21 settlements, and 20 judgements where it had 32
  - paint.touch-before.txt loses the 12 findings on renewed waivers
  - the desktop rule run: 524 pass, 4 are skipped and 2 fail. One failure is the stale view below.
    The other is "a tool a test's code runs at once after a key" in uxmodel_recorder_edges.spec.ts,
    which passes alone, as in M0
- Checker, for M3 to M23: no desktop finding is new or gone. paint.findings.txt,
  paint.review_findings.txt and paint.trace_findings.txt each change in 12 waived lines, which now
  carry the renewed reasons. The plan expected no change there. The renewed waivers hold one reason
  for both shells, so the change is intended
- Notes: The move made the two rules identical. paint.touch-before.txt lists 81 controls under each.

### M4. house.select-all-key stays, as consistent-via

- Finding: `judgement: house.select-all-key: one key in every editor becomes one kind of route in every editor, which asks for less` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O5)
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: `touch.select-all-same-place` joins it in step 7.

### M5. house.select-none-key stays, as consistent-via

- Finding: `judgement: house.select-none-key: one key in every editor becomes one kind of route in every editor, which asks for less` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O5)
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: As M4.

### M6. paint.tool-keys-over-properties is dropped for touch

- Finding: `judgement: paint.tool-keys-over-properties: asked for a hotkey and nothing else; any pointer route now counts` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: dropped (O4); it is about where the pointer rests while a key is pressed
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: It had 8 of the findings in paint.touch-before.txt.

### M7. paint.tool-keys-over-menu-bar is dropped for touch

- Finding: `judgement: paint.tool-keys-over-menu-bar: asked for a hotkey and nothing else; any pointer route now counts` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: dropped (O4), as M6
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: It had 8 findings.

### M8. paint.canvas-keys-over-layers is dropped for touch

- Finding: `judgement: paint.canvas-keys-over-layers: asked for a hotkey and nothing else; any pointer route now counts` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: dropped (O4), as M6
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: It had 2 findings.

### M9. paint.distinct-names stays

- Finding: `judgement: paint.distinct-names: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O6), over the texts of the touch shell's controls
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: It sees a control only through its meta tag, so it is partial until step 6.

### M10. paint.hotkey-text is dropped for touch

- Finding: `judgement: paint.hotkey-text: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: dropped (O6); a command's row need not show its key
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: none

### M11. paint.tooltip-names-hotkey is dropped for touch

- Finding: `judgement: paint.tooltip-names-hotkey: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: dropped (O6); a tooltip needs hover
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: `touch.help-everywhere` takes its place in step 7.

### M12. paint.bound-keys-held is dropped for touch

- Finding: `judgement: paint.bound-keys-held: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: dropped (O6); it is about keys alone
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: none

### M13. paint.typed-value-steps stays

- Finding: `judgement: paint.typed-value-steps: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O6), fed by the touch sessions that type a value
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: It reads key events by design. N3 in the language record covers a soft keyboard's nameless keys.

### M14. paint.blur-hides-color stays

- Finding: `judgement: paint.blur-hides-color: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O6)
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: Its one finding on the desktop is also in paint.review_findings.txt. The phone reading gets a state with a blur brush in step 4.

### M15. paint.refusal-text stays

- Finding: `judgement: paint.refusal-text: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O6), as written
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: Its code reads the refusal terms and the text the app shows, and no key event or hover.

### M16. paint.selection-steps stays

- Finding: `judgement: paint.selection-steps: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O6), as written
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: Its code reads the selection and the undo stack, and no key event or hover.

### M17. paint.brush-settings-undo-alike stays

- Finding: `judgement: paint.brush-settings-undo-alike: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O6), as written
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: Its code reads the brush terms and the undo stack, and no key event or hover.

### M18. paint.removals-undoable stays

- Finding: `judgement: paint.removals-undoable: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O6), as written
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: Its code reads the commands' declared undo, and no key event or hover.

### M19. paint.new-brush-copies-the-active stays

- Finding: `judgement: paint.new-brush-copies-the-active: checked in code, so the transformation cannot read what it asks` (paint.touch-transform.txt)
- Kind: rule settlement
- Change: kept (O6), as written
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: Its code reads the brush terms before and after `brush.add`, and no key event or hover.

### M20. touch.quiet-press is left out

- Finding: `touch.quiet-press | input n (pointer down paint_canvas/surface:view) | the press changed toolstack.cur, toolstack.length` (paint.touch-before.txt)
- Kind: rule settlement
- Change: left out (O3); `paint.quiet-press.start` and `.away` stay, as D2 of stage 4 decided
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: `touch.press-restores-on-cancel` joins them in step 7.

### M21. touch.toolbar-fits counts the bars that are always drawn

- Finding: `touch.toolbar-fits | paint_layers | holds 7 control(s) with the role tool-button, and 5 fit` (paint.touch-before.txt)
- Kind: rule settlement
- Change: replaced (O2) by a custom rule of the same id, which counts each header scope in each snapshot
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: The library's `max-controls` names no scope and counts over every state (N11).

### M22. Twelve route waivers are renewed for both shells

- Finding: `house.every-command-is-visible | paint.stroke | needs a route by menu or button; has gesture; a waiver judged for desktop input names it, and needs a new judgement for touch input` (paint.touch-before.txt), and eleven like it
- Kind: waiver
- Change: renewed (O7): `ROUTE_WAIVERS` gives the four gestures and the eight bound values `profiles: ["desktop", "touch"]` and a reason that names the control in each shell
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: The transform hands over 20 rules and waivers now, where it handed over 32.

### M23. The four nudge waivers lapse on touch

- Finding: `house.every-command-is-visible | shape.translate(dx=1) | needs a route by menu or button; has none, and 2 route(s) that never work with touch input; a waiver judged for desktop input names it, and needs a new judgement for touch input` (paint.touch-before.txt), and three like it
- Kind: waiver
- Change: lapsed (O7), which needs no code; More gives each nudge a button
- Commit: "Settle what the move to touch hands to a person"
- After: as M3, in one commit
- Checker: as M3
- Notes: The desktop keeps the four waivers. The findings stay in paint.touch-before.txt, whose controls are the desktop's.

### M24. The adapter reads bars, sheets, popups and openers

- Finding: none of a rule. The adapter reads editors in areas, and the touch shell draws most of its controls elsewhere: a popup sits in the page's body, and a sheet's head sits beside its editor
- Kind: checker or adapter change
- Change:
  - `Declarations.shell` names which editors are bars or sheets, which elements hold controls of their own (scripts/uxadapter/parts.ts), and which elements pass a press on to the control inside
  - a meta tag of the type `opens`, `closes` or `resizes` is read as a control that opens a scope (`openerRead` in controls.ts)
  - a row of a command sheet or a menu, and a check with `path == value`, are read as controls
  - an editor hidden with its area, as a closed sheet is, is not read in that state
  - a control the app hid on a page that is not open no longer counts as present in that state. It is still left out of a snapshot, as before
- Commit: "The UX adapter reads the parts of a touch shell"
- After: tests/uxadapter/parts.test.ts and one test in tests/uxadapter/controls.test.ts pin these. The whole unit suite passes (4318). The last change of the list came after that run, and tests/uxadapter passes with it (137)
- Checker: desktop: 3 pass and no view changes. Its first run failed on the last change of the list, which then dropped hidden controls from the snapshot too; the change was narrowed
- Notes: N14 of the language record

### M25. The touch shell is described in the model

- Finding: none of a rule. Until now the model read the desktop's four states and named no scope of the touch shell
- Kind: model description
- Change:
  - paint/uxmodel/phone_states.ts puts the touch shell through 16 states, two of them after a sheet or a popup has closed again
  - paint/uxmodel/declarations_phone.ts names the top bar, the main bar, the context row, the picker, More, the command sheet and the question, with the terms that say when each control is present
  - `readPaintModel` picks the list and the declarations by the shell that runs
  - paint/uxmodel/index.html has the viewport tag that paint/index.html has. Without it a phone laid the page out 980 px wide, so its sizes were no phone's sizes
- Commit: "Describe the touch shell in the UX model"
- After: the reader takes the touch shell's model, and the desktop's is as it was
- Checker: desktop: 3 pass and no view changes. Touch: its spec arrives in step 5
- Notes, each a decision the plan asked for:
  - **A sheet does appear in `openScopes`.** With the Properties sheet open, a snapshot lists `paint_properties` there, and `phone.sheet` holds "properties". The picker, More, the command sheet and the question appear only in `openScopes`. So step 8 can ask the trace for open scopes and needs no term of the app
  - **`phone.sheet` stays read-only and unbound.** A bound tile would write the name of a sheet through the data API, and a press on the open sheet's tile has to close it, which is no value of the property. The tiles get an opener's meta tag in step 6 instead
  - **tests/paint/notification.test.ts keeps its stand-in.** A real `PhoneMainBar` opens its sheets on a real screen, and the Properties sheet's tab bar draws on a 2D canvas while it is built (scripts/widgets/tabs/bar_draw.ts). The unit tests' DOM has no such canvas, so the build throws
  - The question before Open is not a state, because no term tells it from the question before New (N15)
  - **The desktop rule run at the end of step 4:** 524 pass, 4 are skipped and 2 fail. Both pass alone, twice each: the test of M0's flake, and "doc.layers[id].opacity: a drag follows the slider at each move" in typed_values.spec.ts, which logged "pop_ctx_area called in error" once under load
  - Its trace run then found one line more in paint.review_findings.txt: brush settings "changed in the gap before this input". The trace was the files.spec.ts test whose own code sets a brush's fields between two tools, and a slow machine put that write after the first tool had settled. files.spec.ts was recorded again alone, and the trace run then passed with every view unchanged

### M26. The touch rules are measured, and the starting score is taken

- Finding: none, the step takes the score of the shell as built and as step 4 described it
- Kind: model description
- Change:
  - playwright/paint/uxmodel_touch.spec.ts reads the touch shell on `Mobile Chrome` at 393 x 727, and again at 360 x 640 for the rules about sizes, spacing and clipped text (O10). It runs the settled rules of step 3 in each of the 16 states
  - paint/uxmodel/touch_measure.ts measures what no fact of the model holds: where each control is, the part of it a scroller shows, what lies over its centre and which text it cuts
  - three views: paint.touch-schema.txt, paint.touch-sizes.txt and paint.touch-findings.txt
- Commit: "Measure the touch rules on the touch shell"
- After: the starting score is 93 violated, 69 unverified, 12 waived, 107 proved and 116 observed:
  - 29 `house.every-command-is-visible`, 9 `paint.shape-commands-in-menus`, 4 `Selection.*.route`, 2 `house.select-*-key` and 5 `well-formed`. All 49 have one cause: no control is known to open the sheets, the picker, More or the command sheet, so nothing in them can be reached
  - 31 `paint.target-size`, from controls of 21 to 40 px
  - 8 `paint.distinct-names`, where two commands show one help text
  - 4 `house.machines-sound`, since a finger has no way to the pan rows of the two canvas machines
  - 1 `paint.blur-hides-color`, which the desktop has too (U32)
- Checker: desktop: 3 pass and no view changes. Touch: the score above
- Notes:
  - **Tool buttons for O2.** The most in one state: 4 in the context row, 2 in the main bar, none in the top bar. The two rows of the bottom bar are two scopes, so each is counted alone. Together they show 6 while a shape is selected
  - The 360 x 640 reading is the same test after `setViewportSize`, where the plan has a separate describe. Both readings need the same schema, and a second test would read it again
  - The first reading measured nothing. The reader's page had no viewport tag (M25), and `body` clips its overflow at a height of 0, which was taken for a clipping box. Every control then counted as scrolled away, and the rules were silent. The spec now fails unless a press reaches each control of the first state

### M27. The controls that open and close the sheets say so

- Finding: none, the step describes the shell. It answers the 49 findings of M26 whose cause was that no control was known to open anything
- Kind: model description
- Change:
  - paint/editors/phone/opener.ts puts a meta tag on each control that opens, closes or resizes a sheet or a popup. The tag names the scope it acts on. Nothing the user sees changes
  - the two short menus of the Layers sheet's bar, Add and More, are scopes of their own, with a state each. They were not in the plan's list of parts
  - the declarations name the tiles of the Layers bar and the choices of the tool picker as places that pass a press on to their button, so their sizes are those of the tile
- Commit: "Say what each control of the touch shell opens"
- After: 93 violated findings become 39. Every one of the 49 is gone, and 5 tiles and 6 choices measured at 28 px now measure the 48 to 72 px that take a press. The menu rows of the two new states measure 25 px, which adds 4 `paint.target-size` findings
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes:
  - The form the menu bar's openers have would not fit, since its reader takes only a menu's own tag. The tag here is a `UXToolMeta` of the app's own, whose act is "opens", "closes" or "resizes", and the reader of M24 takes any such tag. The library needed no change
  - Openers per bar: 3 in the main bar, 2 in the Layers bar, 1 each in the context row, More and the top bar. An opener has its own role, so it is not one of O2's 5 tool buttons
  - **The desktop rule run at the end of step 5:** 524 pass, 5 are skipped and 2 fail. One is M0's flake. The other is typed_values.spec.ts's drag test again, with "pop_ctx_area called in error" and this time on another field. Recorded alone, the drag tests pass 39 times out of 39. Both runs shared the machine with other work. The trace run passes with every view unchanged
  - The phone specs, help_picker, marking_menu, tabs and slider_popup: 69 pass

### M28. A write between two inputs is counted as timing

- Finding: the trace run at the end of steps 4 and 6 added a line to paint.review_findings.txt, `paint.brush-settings-undo-alike | other: type, radius, strength changed in the gap before this input`, with no change to the desktop shell
- Kind: checker or adapter change
- Change: playwright/paint/uxmodel_trace_view.ts names that reason, "something changed between two inputs", and counts it among the reasons that turn on timing, which the report holds and the view leaves out
- Commit: "Leave a write between two inputs out of the trace views"
- After: the trace run over the traces of step 6, which hold the case, passes. In paint.review_findings.txt and paint.trace_findings.txt only the header line that lists these reasons changed
- Checker: desktop: 3 pass and no view changes. Touch: nothing new
- Notes:
  - The trace is that of files.spec.ts, whose own code sets a brush's fields between two tools. The write belongs to the input before it, or to none, by how fast that input settled
  - The rule's result does not change. It is still unverified there
  - **The desktop rule run at the end of step 6:** 525 pass, 5 are skipped and 1 fails, which is M0's flake. The drag test of M27 passes, and this time nothing else ran beside it. The trace run found the line above and nothing else
  - One gate run served this commit and the next

### M29. The barrel exports the help picker's lookup

- Finding: none. Rule `touch.help-everywhere` has to ask what the help picker would show at a point, and nothing exported said so (O16)
- Kind: library fix
- Change: scripts/pathux.ts exports `pickDescribed` and `helpText` from scripts/screen/tooltip_viewer.ts, and the barrel's fixture names them
- Commit: "Export the help picker's lookup"
- After: the names of the built dist/pathux.js, compared with those of the commit before it, gain exactly these two
- Checker: desktop: 3 pass and no view changes. Touch: nothing new
- Notes: the full gate ran: 4317 tests pass, 1 is skipped, and 1 failed until the fixture was regenerated (tests/barrelSurface.test.ts, which holds the barrel to its list)

### M30. Rule `touch.target-spacing`

- Finding: none, the step adds the rule
- Kind: checker or adapter change
- Change: playwright/paint/uxmodel_rules_touch_custom.ts holds the first rule over what the page measured, with its unit tests in tests/paint/touch_rules.test.ts. A target under 44 px needs a circle of 44 px round its centre that no other target enters
- Commit: "Rule: room around a small target"
- After: 10 findings, all of them from targets that are too small: the 4 menu rows of the Layers bar, and 6 controls of the Properties sheet
- Checker: desktop: 3 pass and no view changes. Touch: the 10 above
- Notes:
  - The unit tests of the touch rules are in tests/paint/ and not in tests/uxmodel/, since the rules are the paint app's
  - The plan's wording was kept, with one addition. Only the part of a control that its scroller shows can crowd another, and a popup does not crowd what it lies over

### M31. Rule `touch.reached-at-centre`

- Finding: none, the step adds the rule
- Kind: checker or adapter change
- Change: a press at the centre of each control has to land on it. A control scrolled out of view, or outside an open popup, is not asked for
- Commit: "Rule: a press at a control's centre reaches it"
- After: no violated finding, and 89 results observed. The bars and the open sheet cover no control
- Checker: desktop: 3 pass and no view changes. Touch: nothing violated by the new rule
- Notes: two unit test files reached their 5 s limit, notification.test.ts and raw_listeners.test.ts. Each passes when it runs alone, so load caused them

### M32. Rule `touch.names-not-clipped`

- Finding: none, the step adds the rule
- Kind: checker or adapter change
- Change: No text of a drawn control needs more width than it has. The width is measured on each element that cuts its own text
- Commit: "Rule: no control's text is cut short"
- After: no violated finding, and 124 results observed, at 393 px and at 360 px
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes:
  - notification.test.ts reached its 5 s limit twice while other programs on the machine were building, and then passed alone
  - The states hold no long name of the user's own, such as a layer's. Such a name may be cut, which the rule would report if a state had one

### M33. Rule `touch.help-everywhere`

- Finding: none, the step adds the rule
- Kind: checker or adapter change
- Change: The help picker finds text at the centre of each control and at the middle of its label
- Commit: "Rule: the help picker answers on every control"
- After: 15 findings and 74 results observed. The canvas, the two parts of a layer's row, the rows of the Layers bar's two menus, and the choices of the tool picker show no help
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes:
  - The rule asks the picker's own lookup at each point. It does not ask whether the picker can be started there, since its button is behind an open popup. The picker's touch probe is a test of its own (help_picker.spec.ts)

### M34. Rule `touch.chrome-follows-owner`

- Finding: none, the step adds the rule
- Kind: checker or adapter change
- Change: After a sheet or a popup closes, each scope draws the borders, tabs and docks it drew before
- Commit: "Rule: chrome goes with what it belongs to"
- After: 2 findings and 8 results proved. After the Layers sheet closes, and after everything closes, the reader counts 14 screen borders where it counted 10
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes:
  - The 4 extra borders are the sheet's own. The library hides them with `visibility: hidden` (tests/sheetBorders.test.ts), and the reader's count asks `checkVisibility()`, which does not look at that. Step 9 corrects the count

### M35. Rule `touch.canvas-pick-slop`

- Finding: none, the step adds the rule
- Kind: checker or adapter change
- Change: The area that takes a press on each shape is at least 44 px across
- Commit: "Rule: a shape's target is a finger wide"
- After: 1 finding. The small shape of the shape states takes a press across 36.25 px at the state's zoom. The other shapes are over 44 px wide by themselves
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes:
  - The plan expected 12 px, which is the target of a thin line. No state holds one, and the width a line gets follows from the same tolerance
  - notification.test.ts reached its 5 s limit under load and passed alone

### M36. Rule `touch.select-all-same-place`

- Finding: none, the step adds the rule
- Kind: checker or adapter change
- Change: Select All and Select None are routed in a bar, sheet or popup that both editors claiming the selection share
- Commit: "Rule: Select All is found in one place"
- After: no violated finding and 2 results proved. Both commands are in the command sheet and in More, and neither place is one editor's own
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes:
  - This settles the conflict the plan was afraid of. The rule and the limit of 5 tool buttons (O2) are both met, since the two places are popups of command rows and no bar needs another button
  - Two test files reached their 5 s limit under load, notification.test.ts and raw_listeners.test.ts, and passed alone

### M37. Rule `touch.press-restores-on-cancel`

- Finding: none, the step adds the rule
- Kind: checker or adapter change
- Change: A canvas press whose row changes state leads to a machine state with a cancel row that restores
- Commit: "Rule: a cancelled press puts back what it changed"
- After: no violated finding and 7 results proved, one for each state a press leads to after it has changed something
- Checker: desktop: 3 pass and no view changes. Touch: as above
- Notes:
  - This is the rule that took the place of `touch.quiet-press`, which the move proposed and D2 rules out
  - Step 7 ends at 67 violated findings: 39 from the settled rules and 28 from the 8 new ones. Two of the 8, `touch.target-spacing` and `touch.help-everywhere`, gave 25 of the 28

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
