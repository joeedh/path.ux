# Paint app stage 4: acceptance checks, the record, and risks

- These are sections 7 to 9 of [the stage 4 plan](2026-12-05-paint-app-stage-4.md). Step and decision numbers are that plan's.

## 7. Acceptance checks

One for each row of the integration plan's table that belongs to the desktop app. A check passes when the thing was done and its result written down, whichever way the result went. The pressure test found five of the first draft's checks unable to fail, and each now compares against something the adapter did not produce.

Each was carried out, and [the results](2026-12-09-paint-app-acceptance-results.md) hold the test behind each part. The last column says in a line how each came out.

| The app has                                             | The check                                                                                                                                                                        | The result                                                                                                                         |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Menus built from data                                   | Every menu row is in the schema with its command and arguments, and no menu was opened to get it. The count matches one taken by opening each menu.                              | Done as written.                                                                                                                   |
| A brush kept across a mode switch                       | The slot rule holds on a trace that leaves the paint mode and comes back. A test build that resets the brush on the switch makes it `violated`.                                  | Done as written. A reset that follows an undo made in the other mode stays `unverified`.                                           |
| Raster and vector layers                                | A rule over raster layers and one over vector layers are decided, with no counterexample that is a layer of both kinds.                                                          | Done. Both rules are `proved`, over a term of the host and not over the kinds.                                                     |
| Two canvas editors on one document                      | A snapshot holds zoom and pan for each. A trace of a view command names the canvas it changed, compared with the canvas the pixels changed on.                                   | Done differently: each canvas's zoom was compared, and pixels were not.                                                            |
| Paste, whose `canRun` answers later                     | With a clipboard that answers after a delay, the snapshot's pending mark agrees with the menu row's `aria-disabled`. A paste is not recorded as settled before its shapes exist. | Done as written.                                                                                                                   |
| A stroke that Escape cancels                            | The paint machine is decided by `machines-sound`. A recorded Escape is `observed` to restore the pixel hash, and a test build that skips the restore makes it `violated`.        | Done over the terms there are. The pixel hash is no term, so a planted skip is `violated` only where the cancel empties the layer. |
| A stroke that marks the canvas on the press             | `quiet-press` reports the stroke's press row, and D2's two ways out are both tried and compared.                                                                                 | Done as written. The rule was narrowed, because a waiver excuses one input of one trace.                                           |
| Paint mode and shape mode                               | Each mode key pressed in the other mode is recorded as taken by nothing, which tests the conditions written by hand.                                                             | Done. A binding that runs nothing takes each key, where the check says nothing takes it.                                           |
| Hotkeys in an editor, on the screen and in `on_keydown` | The Space key is in the model through the `on_keydown` stage, and U9 and U11 are reported by a rule.                                                                             | Done as written.                                                                                                                   |
| Shapes selected in two editors                          | `Selection` is claimed twice over one term. A selection made in the Layers list is recorded as the same change the canvas makes.                                                 | Done. The change is the same, and the click in Layers is recorded as a tool started by code and not as an input.                   |
| Brush settings bound to datapaths                       | Each bound widget is a control with its term. A slider drag is recorded as inputs that change only that term.                                                                    | Done. A drag is one input. A control on keyed state declares no writes, so its drag is `unverified`.                               |
| A command on a button, a menu row and a hotkey          | The three routes of Undo, Redo and New Raster Layer are in the schema, and the `enabled` rule compares the three controls on a snapshot.                                         | Done for two controls. A hotkey is no control, and New Raster Layer never refuses.                                                 |
| Tools drawn only in their own mode                      | The controls a paint mode snapshot marks absent are the ones a comparison of the two built pages finds only in the shape mode.                                                   | Done as written.                                                                                                                   |
| The canvas's own pointer listeners                      | The lint reports each raw listener of section 2, and each is covered by a declared surface or listed as not covered.                                                             | Done. 17 listeners, of which 5 are covered and 12 are listed as not covered.                                                       |
| Shapes as press targets                                 | A shape's measured size is in a snapshot, and `min-target` is decided for it.                                                                                                    | The size is measured. `min-target` is not decided, since a shape is no node (J16).                                                 |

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
