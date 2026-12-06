# Paint app stage 4: what slice A found

Status: **done** on 2026-12-06. Date: 2026-12-06.

- This is the result of steps 4.2 to 4.4 of [the stage 4 plan](2026-12-05-paint-app-stage-4.md): the paint app described, and the rules run on snapshots of it, with no rule written from [the UX review](2026-12-04-paint-app-ux-review.md).
- Numbers such as U1 are that review's findings. Decisions such as D10 are the plan's.
- The run's output is tests/uxadapter/views/paint.findings.txt, and its sizes are in tests/uxadapter/views/paint.sizes.txt.

## 1. The answer so far

- **The app can be described, with gaps.** Commands, keys, menu rows, tool buttons and plain state are read from the running app. Section 5 lists what the language could not hold.
- **The rules found real faults without the review:** one fault of the library and two of the app (section 3). The review has part of the first and neither of the others.
- **The house rules found two of the six review findings the plan expected from this slice.** The other four need rules that the house set does not have (section 4).
- **Running on a real app found three faults in the checker** that the mock apps had not shown (section 4). Each thing the app needed from the checker also took several reviews to get right, and [the reviews](2026-12-05-paint-app-stage-4-reviews.md) record them.

## 2. What the description holds

| Part                              | Count | Where it comes from                                                                                                                  |
| --------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Commands, each with its arguments | 41    | Read from routes and the tool registry                                                                                               |
| Registered tools left out         | 37    | No route reaches them (D9). Each is sorted with a reason                                                                             |
| Keymaps, with 29 bindings         | 4     | Read. A fifth, for the canvas's own key handler, is declared by hand                                                                 |
| Menu rows                         | 25    | Read from each menu's template, with no menu opened                                                                                  |
| Controls                          | 75    | Read over the driven states. 30 are in the menu bar and its menus, and 30 of the other 45 carry a presence condition written by hand |
| State terms                       | 35    | 22 read from datapaths, and 13 that the host computes for the preconditions                                                          |
| Commands with a closed `requires` | 24    | Written by hand beside each `canRun`. 5 of the 29 with a `canRun` stay opaque                                                        |
| Invariants                        | 2     | Written by hand. Kept only where code of the app reads the thing with no test                                                        |
| Protocol claims                   | 2     | `Selection`, by the canvas and by the Layers editor                                                                                  |

- Each closed `requires` agreed with its `canRun` in 23 driven states and again in all 45 snapshots.
- `Clipboard` and `Mode` are not claimed. The first has no term for what the system clipboard holds, and the second has one slot where the app keeps a tool for each mode.

## 3. The run

45 snapshots, the house rules and the rules of `Selection`. Distinct findings: 97 observed, 46 proved, 35 unverified, 31 violated.

| Findings                                                                     | Count | Where the fault lies                                                                                       |
| ---------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------- |
| `controls-follow-commands`: a button drawn enabled while its command refuses | 17    | The library. `container.tool` never asks `canRun` (scripts/core/utils/container_menu.ts); a menu row does  |
| The invariant "there is a brush" breaks                                      | 1     | The app. A file with no brushes loads                                                                      |
| `valid-state` cannot read `tools.brush.*`                                    | 5     | The same fault, seen again                                                                                 |
| `min-target`: the layer name is 17 pixels                                    | 1     | The app. Only the name's text takes the double-click                                                       |
| `every-command-is-visible`: a command with only a hotkey                     | 12    | The language (section 5): a drag or a bound widget makes the same change, and the model cannot relate them |
| `controls-follow-commands` with the control not shown in that snapshot       | 29    | Nothing. Each is compared in the snapshots where it is drawn                                               |
| `controls-follow-commands` on paste while the clipboard has not answered     | 1     | Not decidable in this slice                                                                                |

Faults that a rule reported:

1. **Ten tool buttons never grey out.** Undo, Redo, Delete Layer, Move Up, Move Down, Clear Layer, Duplicate Layer, Raise, Lower and Delete Brush are drawn enabled while their command refuses. Every menu row agrees with its command. The review has five of the ten, as U1 and U2.
2. **A file with no brushes loads.** `StepRadiusOp.canRun` then throws. The review does not have it.
3. **A layer is renamed by a double-click on its name, and that target is 17 pixels high.** The house rule asks for 20. The review does not have it.

## 4. Against what the plan expected

| Expected from this slice | What happened                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| U1, U2                   | Reported, by a rule the checker did not have before the run                                                         |
| U6                       | Not reported. Raise and Lower each have a button, which satisfies the house rule. No house rule asks for two routes |
| U9, U11                  | Not reported. The house key rules ask that keys do not clash or reach another editor, and those hold                |
| U21                      | Not reported. No house rule forbids a command while its subject is not shown                                        |

- Step 4.9 writes the rules these four need, and the count of what each side found alone is settled there.
- **The first run had three faults of the checker**, fixed before the run that is kept: a Layers row was never found in a set of numeric ids, a value the snapshot left out was called a violation, and nothing compared a button with a command that has a closed `requires`.
- The plan expected 2, 12 and 11 of 26 `canRun` to close over existing terms, close with host terms, and stay opaque. The numbers are 3, 21 and 5 of 29.

## 5. What did not fit the language

Each is kept out of the model, in a side table that says why.

- **Keyed state.** A control on a member's field, such as `doc.layers[n].opacity`, cannot say what it writes. 9 controls and 30 terms.
- **Colours, vectors and curves** have no state type. 6 controls.
- **A visible control that makes a command's change in a more general form.** The mode selector writes the term that `toolmode.set` writes, a slider sets any radius where `brush.step_radius` steps it, and a drag commits `shape.translate` with any offset. The model cannot relate them, so twelve commands count as having only a hotkey.
- **An answer for one member of a family.** The app treats the active layer's row differently, and a snapshot holds one answer for the family's command.
- **A tab page or a collapsed panel.** Neither is a scope, and no term says which page is open, so a snapshot leaves out the controls of a closed one.
- **A press target that is not a node.** A shape on the canvas is picked within 6 pixels, so its smallest target is 12 pixels, and `min-target` has nothing to decide it on.
- **A size that changes with the state.** The model holds one declared size, and a snapshot holds none.
- **A precondition that is half closed.** Paste refuses at once on the layer and answers later on the clipboard.
- **A term that reads through another.** `tools.brush.*` is the active brush, so a control that picks a brush writes those too.
- **Terms tied by an ordering,** such as `toolstack.cur` below `toolstack.length`, and ids of layers and shapes being disjoint.
- **A term that changes with no input.** `canvas.*` reads the canvas the pointer was over last. It waits for step 4.5.
- **Whether a command finishes later** is known for 9 commands and unknown for 32.

## 6. What rests on trust

- A statement written by hand is checked in the states that were driven, and in no other. The review of step 4.3 found two invariants false by loading a file, which no command reaches.
- A snapshot leaves out what it cannot read truthfully: a control on a closed page, a compound widget whose parts disagree, a value whose path does not resolve.
- `enabled` in a snapshot says how a control is drawn. What a press does is for a trace.
- Sizes are bounding boxes read at one window size, 1280 by 720.

## 7. Faults found in the app and the library while building

None is fixed. Each has a test that pins what happens today, in tests/paint/faults_pinned.test.ts or playwright/paint/faults_pinned.spec.ts, named so that the step that fixes it flips the test.

- A file with no layers loads.
- A file with no brushes loads, and `StepRadiusOp.canRun` then throws.
- A loaded file's `tools.activeBrush` is never repaired, though the document's own ids are.
- Clear Layer on an empty layer, and Select All with everything selected, each push an undo step that changes nothing.
- A press on the active layer's row runs nothing.
- The layer visibility toggle writes through an op with no `calcUndoMem`, and the library logs "implement me" at the next command.
- `canvas.*` reads a closed editor when no canvas is open, and changes when the pointer moves to another canvas.
- A slider on a read-only property still looks draggable.
- At 1280 by 720 a press at the centre of Raise, Lower and the lower shape fields lands on the Layers editor, because the Properties area overflows. This is layout, which the stage records and does not judge (O8).
