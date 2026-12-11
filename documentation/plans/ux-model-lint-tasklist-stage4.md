# UX model: what stage 4 of the paint app left open

- This is section J of [the task list](ux-model-lint-tasklist.md), moved here on 2026-12-06 to keep that file under its size limit. The numbers are kept.

## J. What stage 4 of the paint app left open in the checker

Found while steps 4.1 to 4.3 of [the stage 4 plan](2026-12-05-paint-app-stage-4.md) were built and reviewed. Each of J1 to J3 has a test that pins what happens today.

- [ ] J1. A rule's reads are recorded once for the rule. Evidence against one declaration then withdraws every result of that rule, including one that never read it. Recording reads for each result would also have to keep protecting presence and `requires`, which this coarseness does today.
- [ ] J2. A machine on a surface inside a popup whose opener is conditional is doubted even where row, opener and `requires` can hold together. A popup that no opener can show gets a doubt, where a route through it is `violated`.
- [ ] J3. The touch mock app breaks its own `items-exist` invariant in sessions of 200 steps, by a delete during a press.
- [ ] J4. A rule for a control that is present only where its command is refused. Route rules do not read `requires`, so such a control counts as a route.
- [ ] J5. `relevantTo` never picks an invariant that names no term, such as `never`.
- [ ] J6. A slot's type still refuses an optional where a plain value is asked, and a kind where its parent kind is asked.
- [ ] J7. A conflict between two declarations of one family is still reported as "appears twice", and not as a local problem that names both values.
- [ ] J8. A `requires` that is only a necessary condition. Paste refuses at once on the layer and answers later on the clipboard, and only the first half can be stated.
- [ ] J9. A `Clipboard` protocol in the library. It exists only in the notes mock app, and it has no cut action.
- [ ] J10. `Mode` has one slot for the tool of every mode. The paint app keeps each mode's tool in a term of its own.
- [ ] J11. An ordering between two terms in a predicate, such as `toolstack.cur` below `toolstack.length`.
- [ ] J12. Text in `emit.ts` for invariants and guarantees, so that a golden view shows them.
- [x] J13. There is no reader for a trace in JSON. Step 4.5 of the stage 4 plan built it.
- [ ] J14. An answer for one member of a family's command. The smallest form is a map on `CommandState` from member id to an answer. `controls-follow-commands` is `unverified` for every member without it, and `checkEnabled` still compares a member with the rule's expected answer.
- [ ] J15. A way to say that a visible control makes a command's change in a more general form: a bound widget that writes the term a command writes, or a gesture that commits the command with other arguments. Twelve of the paint app's commands count as having only a hotkey for want of it.
- [ ] J16. A size in a snapshot, and a press target that is not a node. The model holds one declared size, and a shape on a canvas has none.
- [ ] J17. A tab page and a collapsed panel are not scopes, and no term says which is open.
- [ ] J18. `sameType` prints a ref member written as a number and as text alike, so a condition reads "contains 1 or contains 1".

- [ ] J19. A declaration for a command that writes a term in every instance. The smallest form is a list of instance terms on the command, beside `writes`.
- [ ] J20. A command whose answer reads two instanced scopes is not compared with the evidence, because no record says which pair of instances an answer is for.
- [ ] J21. An instance's record has no `pending` of its own.
- [ ] J22. The diagram mock app restores a selection of deleted shapes when Escape follows a delete during a pick, and the restore can throw. It also runs a control's tool during a pick. Both are pinned.
- [ ] J23. Owner's decision: one exported name for the tool activity hooks, so that an app running the prebuilt bundle can use them.
- [ ] J24. Owner's decision: where `pnpm run test:tracked` runs.
- [ ] J25. Two faults of the tool system, pinned in tests/toolMacroFaults_pinned.test.ts: a macro that never ends, and a cancelled modal child that does not cancel its macro.

- [x] J26. The solver multiplies the domains of every term in a conjunction, with no split into groups that share no term. Two rows of the paint app's box selection are undecided for that reason. Done 2026-12-06.
- [ ] J27. A key-up event, and a held key as the state of a machine. The paint app's Space key is a fact read at the press, and its release is an event the language has no input for. The canvas clears the fact at the release while the pan runs, which `exclusive-gesture` reports once the inputs settle, and no row can own it.
- [ ] J28. A precondition over the thing a gesture picked.
- [x] J29. The adapter takes no machine declarations and reads no surface into a snapshot. Done 2026-12-06.
- [ ] J30. `every-command-is-visible` does not count a gesture as a route. The assumptions it listed under `given` without reading them are gone.

- [ ] J31. Nothing checks who took a pointer press where the trace says nothing took it and gives no step, even where a row of the table always matches. The facts a guard needs are optional in JSON, so only a row with no guard could be decided without them.
- [ ] J32. A gesture that starts after the release that would end it. A rule needs a link from a late step back to the input that caused it.

- [ ] J33. Nothing holds a text field or the handler stage of a keymap to what it may change. In the mock apps' sessions 2 963 field inputs fall in that gap.
- [ ] J34. An instance id that holds an `@` is refused by the JSON trace reader, and two copy keys can collide where a node id holds a `#`.
- [ ] J35. A command whose writes are whatever an undo step changed cannot declare them.
- [ ] J36. `trace.quiet-refusal` is in no shipped rule set. With it added, the mock apps give nothing `violated`.

Found by the first run of slice B ([its record](2026-12-06-paint-app-slice-b-run.md)):

- [ ] J37. A record cannot say which terms a pending wait may still change. An unsettled input then leaves every invariant undecided: 5 916 results in one run, most waiting on a redraw or a debounce that writes no term.
- [ ] J38. The recorder closes a record while the `canRun` of the next tool, run by code, is still pending, and reports that tool as the earlier input's own wait. It errs toward doubt.
- [x] J39. An input that a check read and could not decide left neither a count nor a doubt, in `handler-writes`, `declared-change`, `opaque-reads`, `watched` and `exclusive-gesture`. A rule could vanish from the results with timing. Each now leaves a doubt. Done 2026-12-06.
- [ ] J40. A recording of the app's specs that waits for the app after each input. As they are, the specs outrun it: 775 of 903 inputs had not settled.
- [ ] J41. A rule over the routes to a state and not to a command. The paint app's mode buttons write the mode with no command, so `every-command-is-visible` reports the mode commands.

Found by step 4.9 ([its record](2026-12-06-paint-app-review-rules.md)):

- [ ] J42. A waiver for a kind of trace subject. A waiver names one subject, a trace subject carries its input number, and a waiver that matches nothing in another trace is reported as stale.
- [ ] J43. The library's `trace.quiet-press` reports a refused press for writing its refusal. It should allow the model's `refusalWrites` there.
- [ ] J44. State that must change at an input, and a comparison across inputs or across controls (B12). Five of the paint app's rules are `custom` for that reason.
- [ ] J45. A rule kind over the text a control shows. Six of the paint app's rules read the adapter's side table of labels, tooltips and hotkey text.
- [ ] J46. A rule kind that reads who took an input. The trace says a handler saw a key and did not prevent it, and only a `custom` rule over the recorder's wording can report it.
- [ ] J47. A trace does not mark a key repeat, so one held key cannot be told from many presses.
- [ ] J48. The adapter reads whether a control's change can be undone from the property alone, and never sees a tool that the widget runs itself. It calls the falloff curve not undoable.
- [ ] J49. One drag of a point in the library's curve widget leaves two undo steps. Pinned in the paint app's review sessions.

Found by step 4.10 ([the fix list](2026-12-06-paint-app-fix-list.md)):

- [ ] J50. What is left of a tool button that follows `canRun`. After `clearAspectCallbacks(button)` the follow stops for good. A late answer that never settles keeps a held button disabled. Notifications that come faster than a late `canRun` answers discard every answer.
- [ ] J51. Owner's decision: a `button-x` runs its `onclick` on a mouse click while it is disabled. Only a tool button that follows `canRun` drops the click.
- [x] J52. Owner's decision: `saveAppFile` sets and clears `saveRunning` and notifies nobody. Answered by J68: a save that writes now calls `AppState.fileSaved`.
- [x] J53. Owner's decision: U27. Either the curve widget honours `noUndo` and no brush setting can be undone, or every brush setting can. Decided on 2026-12-10: it is a user setting, in [its own plan](2026-12-10-paint-app-brush-undo-setting.md).
- [ ] J54. Owner's decision: an icon enum's button ignores its item's description, because `checkenum` looks it up by an index that is never a number. A fix has to use the description only where one was given: `EnumProperty` fills every missing one with a name made from the key.
- [ ] J55. Owner's decision: a refusal's text stays on the paint app's status line after a control edit that runs no command. No rule decides it, because the trace records such an edit as running nothing.
- [x] J56. The kept views of a trace run left waived results out, and listed a waived rule as never violated. Fixed with the second group of fixes. A waived result of the trace tier is still left out, because whether it appears can turn on which inputs settled.
- [ ] J57. `no-dead-bindings` reports a binding of the screen keymap as dead over each area whose own binding takes the key first, though the binding still takes the key over the other areas. A keymap that several chains reach should be reported once, and only when no chain can reach the binding. The paint app waives 8 results until then.
- [ ] J58. The paint app's canvas in use and the recorder's differ in three cases: a canvas in use that was closed or replaced by a load, a view command with no canvas in use, and a wheel event prevented outside the view. The review found no route from any of them to a wrong `observed`.
- [ ] J59. A reviewer found `command-writes:*` decided in no session for any command of the paint app. Find out whether that is by design or a silence.
- [ ] J60. Owner's decision: the paint app's arrow keys are held back over Properties and the menu bar, so they no longer scroll those panels.
- [ ] J61. `slotRestored` for a slot one mode owns clears its mark at a declared write outside the mode, so the next entry is not compared. Setting the mark again at the state after that write would keep the comparison.
- [ ] J62. The default `slotRestored` can fail a correct app: one that keeps a tool for each mode behind one shared slot, where a pick is an undo step and is undone in another mode.
- [ ] J63. Owner's decision: a number field with a text box reads `realtime` once, when it is built, and its inner text box writes each key on its own until the next update. The paint app's `typedOnEnter` works around both through `_textbox`, `onend` and the inner slider's `undoBreakPoint`. A pinned test fails when the library changes this.
- [ ] J64. Owner's decision: a property copied as a tool's input carries the model's change callbacks, and `DataPathSetOp.foldFrom` fires them with no `dataref`. The paint app's callback now tolerates it.
- [ ] J65. Owner's decision: a press on a paint canvas leaves the keyboard focus in a number field, so nothing typed there is committed and the next tool key is typed into the field. Pinned, not fixed.
- [ ] J66. `CustomResult.undecided` and the `own` form of `slotRestored` are stated only in code comments and the paint app's rule notes. The language core plan is 219 bytes under its limit and needs a split before it can take them.
- [ ] J67. Two tests of `tests/nodeeditor_lazy.test.ts` time out at 5 seconds when the machine is busy, and pass alone.
- [x] J68. Owner's decision: an `AppState.fileSaved(path)` hook, a no-op by default, that a save calls after each successful write. Without it the paint app cannot clear its unsaved flag at a Save, so New asks again. It also answers J52. A pinned test fails when the hook lands.
  - Done on `uxmodel-owner-hooks`. Save and Save As call it after the write, unless the document was replaced while the save ran. The paint app notes the picture as the save serializes it and clears the flag only if nothing has changed since then. The pin is flipped (fix list, F23).
- [ ] J69. The adapter cannot declare a popup that the app opens, or a command that only another command runs. The paint app's question before New and Open is outside the model, and five tools are pinned as adapter issues.
- [ ] J70. Owner's decision: the paint app does not count pan, zoom or the layout as unsaved work, though a save writes them. The planning session decided it, so that a question does not come after only looking.
- [ ] J71. The paint app refuses a load from an open dialog when the picture has changed since its own Open was let through. A script that runs the library's `app.open()` directly after an edit is refused the same way. No route in the app does that.
- [x] J72. Owner's decision: a Save and an Open's load hold no lock, so the paint app cannot drop a press made during either. The builder's smallest change is an `AppState.fileLoading(loading)` hook. Nothing is lost today, because a load after a change is refused.
  - Done on `uxmodel-owner-hooks`. `app.open` calls `fileLoading(true)` once it has a file and `fileLoading(false)` in a `finally`, and the paint canvas drops a press in between. A press during a Save is still taken, since the save has already serialized the picture and the flag stays set (fix list, F24 and F25).
- [ ] J73. A wheel over a second canvas during a gesture on the first still zooms the second and makes it the canvas in use. Pinned, not fixed.
- [ ] J74. The recorder records a held pointer's moves and release as inputs that nothing took, so they read as unverified. It could record them as held by the machine that holds the pointer.
- [x] J75. Owner's decision: the paint app tells the user nothing when it drops a press. The builder suggests a note on the status line when the lock is the cause.
  - Decided by the owner: no note. Nothing was built.
- [x] J76. A trace rule with `keeps` that cannot attribute a change reports `observed`, with a clause that counts the inputs it could not attribute. Each such input should probably be an `unverified` of its own, as an unsettled input is. It changes results across the checker, so it was not built in stage 4.
  - The same rule charges a control that declares no writes with every change at its input. For a control on keyed state, which cannot declare its writes, that can be a `violated` on a correct app.
  - Decided by the owner on 2026-12-11: both parts. Done on `uxmodel-j76`. Each input that a `keeps … exceptWrites` rule cannot attribute is an `unverified` of its own, naming the input, why and what changed, and is reported beside the rule's `violated` results. The counting clause is gone; as with an unsettled input, an undecided one takes the place of the summary line.
  - With no command, the rule now reads what took the input as an event pattern's `writes` does. Declared writes are left out, and a change at a taker whose writes are not known, a machine step the model cannot place among them, is an `unverified` naming it. Focus, an opener, a held input that no row matched and a row with no handler and no command run nothing of the app's, so the rule holds them to every change, where `conformance.declared-change` only doubts them (J79). At an input that names no instance, a changed copy of anything the rule leaves out is undecided, and a change outside all of them stays `violated`. The adapter keeps a control's hand-declared empty `writes`, which it used to drop.
- [ ] J77. Pixels are no term, so a cancel that leaves a painted layer's pixels changed is seen by no rule. A term that hashed the active layer's bytes was tried in step 4.11 and worked. It was taken out because a read took 15 to 32 ms in the page, against about 2 ms for the same hash in node. Why the page is slower was not found.
- [ ] J78. A shape's row in the paint app's Layers list is not described, so a click on it is no input, and its change shows as a tool started by code.
- [ ] J79. `conformance.declared-change` leaves a doubt where state changes at an input that a machine row with no handler took, a keymap whose binding ran nothing, focus or an opener. None of them runs anything of the app's, so where the input has settled each could be `violated`, as an input that nothing took is. A `keeps … exceptWrites` rule already reads all four, and a held input that no row matched, as writing nothing (J76).
- [ ] J81. `conformance.declared-change` holds a control or a field to the writes its node declares. One bound to an undoable property moves the undo stack too, so with `writes` that name its own term alone it would be `violated` on a correct app. The paint app's 15 writing nodes are all on properties with no undo, so the stage did not meet it. The adapter would have to add the undo stack's terms.
- [ ] J80. Three acceptance checks of stage 4 were not done as written: two canvases compared by pixels, a hotkey as the third control of a command, and `min-target` for a shape. The results file names a cheap way for each.
- [ ] J82. `conformance.declared-change` reports `violated` for a change that a command declared to finish later makes after a later input has settled. The paint app's Save and Open do this when the user answers the file dialog: with one more input afterwards, the drift of `saveRunning` and `doc.unsaved`, or of the layer terms after a load, is reported as "changed outside any input".
  - The line comes from scripts/uxmodel/trace.ts, where the drift between two inputs is a fault unless `openBefore` (trace_settle.ts `markSettling`) finds the input just before unsettled. That reads only `trace[i-1].settled`. Nothing in scripts/uxmodel reads the model's `asynchronous` fact, and the paint recorder marks an input settled once its tool's exec has returned.
  - A correct result would report a drifted term that a started command declared to finish later may write as a doubt, `unverified`, naming the command. A drifted term that no pending command declares would stay `violated`.
  - How long a started command counts as pending is an open design question. It could last until its next state is recorded, until it reports an end, or to the end of the trace.
  - Pinned as a known fault in tests/uxmodel/settle/j82_late_write.test.ts and playwright/paint/uxmodel_j82_gap.spec.ts, and a fix flips both. The declared-change line of "blames an honest app for its own load" in tests/uxmodel/settle/settle.test.ts changes with them. The two paint sessions that hold a file dialog end before any further input until then.
- [ ] J83. Four layer-row tests of playwright/paint/faults_pinned.spec.ts failed once in a run with four workers and pass alone: the visibility toggle's memory estimate, the press on the active layer's row, and the two F26 double-click tests. The cause was not looked for. The F25 lock test beside them was flaky because it read the canvas in use before an update pass had moved the active area, and it now waits for that pass. Whether the four share that cause is not known.
- [ ] J84. playwright/paint/tool_activity.spec.ts "each route names itself, and each input settles" fails about one run in eight with four workers: after a click on the redo button the settled events are empty. It does so on the stage's last commit too (3 of 24).
- [ ] J85. Two clicks on a number field's arrow fold into one undo step. The slider breaks its undo run at the end of a drag (ui_numsliders.ts:764), and an arrow's click (`_on_click`) does not. The paint app cannot break it through the widget's public surface. Pinned in playwright/paint/brush_undo.spec.ts on a brush's radius with "Undo brush changes" on (F19).
- [ ] J86. In the colour picker, a hue drag after another colour drag folds into the same undo step. The saturation field breaks the run at a press (ui_colorpicker2.ts:531), and the hue field does not. Pinned in playwright/paint/brush_undo.spec.ts on a brush's colour (F19).
- [ ] J87. Owner's decision: six routes of the library's curve editor write the curve in place and can never be an undo step. They are the Degree slider, the Interpolating check, the curve type list and the other types' parameters, the X and Delete keys, and the zoom, range and clip controls. The widget hands the model its own object back, so the undoable write sees no change (ui_curvewidget.ts:57-61). Making them steps means the widget writing a copy through an undoable tool, which changes what every app with a curve sees at Ctrl+Z. Pinned in playwright/paint/brush_undo.spec.ts on the Interpolating check (F19, section 3.3 of its plan).
- [ ] J96. `unsureWrites` (scripts/uxmodel/instances.ts) treats a command input that names no instance as possibly writing any instance's copy of a declared write, even where both states list exactly one instance. With one instance the write is decidable. The four paint inputs behind the kept-view line "trace.declared-writes | the input names no instance" are all of this kind: `view.zoom` and `view.actual_size`, run from the View menu or the canvas keymap, with one canvas open.
