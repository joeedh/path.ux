# UX model language: grounding against code and the prototype run

Part of [the UX model language plan](2026-12-03-ux-model-language.md), which holds the status, the goals, the decisions and the list of parts.
Sections 11 to 12. Section numbers are shared by every part, and the list of parts says which file holds each.

## 11. Grounding against code (2026-12-03)

- Six read-only passes compared this draft with the code it describes. Three covered path.ux: meta tags, builders and hotkeys; the tool system, data API and path watching; NodeEditor selection. One each covered Visualnovel, webgl-app-framework, and forgedcc together with coredcc.
- Agents did the reading. Four findings were re-read by hand afterwards and are marked "checked". The rest stand as reported.
- This is not the pressure test. It records what the code does. Section 9 (questions 10 to 16) lists the choices it raises.

### 11.1 Assumptions that do not hold

1. **Builders do not carry enabled state or refusals (6.2).**
   - Two places write a `StdUXMeta` tag: the tool button builder in scripts/core/utils/container_menu.ts and the tool-path menu rows in scripts/menu/menu_ops.ts.
   - Widgets built by `prop`, `slider`, `check` and the other path builders carry only a `datapath` attribute. Plain buttons, custom menu entries, Areas and hotkeys carry nothing.
   - `container.tool` never calls `canRun` and never disables its button (checked). A refusal reaches the user only when the tool runs and `ToolRefusedError` is thrown.
   - Menus are the one place that asks `canRun`, and they ask once, when the menu is built.
   - `canRun` is static and may return a promise. The graph ops give a real answer only when handed an op instance with its inputs; without one they answer `true`.
   - Consequence: a `c.tool` that disables its button is new widget behaviour. It needs a trigger for re-evaluation, a pending state for async answers and a constructed op. Until it exists, `require enabled when P` holds trivially for every tool button.
2. **No builder takes a key, and tree-shaped ids were tried and dropped in Visualnovel (3.3).**
   - `widgetPath` is `<scope>/<stem>~<hash>`. The stem and hash come from the tool path and from the datapath with list indices erased. The scope is a string the caller passes, and nothing derives it from the container tree.
   - Two `tool("x")` buttons in one scope collide, and every row of a list shares one segment by design. Collisions are reported, not resolved.
   - The hashed datapath includes the container's prefix, so the id changes when the prefix does.
   - Visualnovel rejected occurrence indices, positional paths, pane-instance scopes and tree-chained paths. Its plan records that tree paths "assumed a tree that nothing builds".
   - Visualnovel's ids also diverged wherever the item a control acts on was hashed into its identity: 72 of 295 such controls matched between its two tiers, against all 44 controls with no such item.
   - Consequence: question 10.
3. **Declared reads can be checked only at the context and datapath boundary (3.5).**
   - Context properties are getters, and datapath reads go through `api.getValue`, so both can be recorded.
   - The real `canRun` bodies (twelve graph ops) then call methods on the object a path returned, and read the op's own inputs. Neither can be observed.
   - Consequence: a read names a context root or a datapath. The debug check can catch an undeclared read at that boundary and nothing below it. Tool inputs built by `toolPanel` are datapaths under `toolDefaults`, so they are ordinary reads (question 12).
4. **Host state is often not a datapath, and the data API has no variants or refs (3.1, 3.7).**
   - `DataAPI` knows records, enums, flags, lists, vectors and optional properties. It has no tagged union, no reference to an entity by id and no set of references.
   - NodeEditor's selection is a field on the view widget. In webgl-app-framework the mesh element selection lives in C++ attributes and the active element in a shared log.
   - Consequence: question 13.
5. **Nothing records who owns input (3.6, 3.7).**
   - A modal tool captures the pointer on the screen element and the keyboard on `window`. The modal stack holds records with no owner, and `haveModal()` answers only yes or no.
   - Sixteen files take modal capture without a ToolOp: sliders, the colour picker, tabs, dock panels and text boxes among them.
   - Hotkeys go to the active area. Focus sets it, and so does a hover pick sampled on roughly one mouse move in ten. It is not keyboard focus.
   - Consequence: `owns pointer in viewport when ...` has nothing to be checked against until the modal stack records an owner. The `owner = keyboard focus is viewport` binding has to read the active area, supplied by the host as a fact.
6. **NodeEditor has no single pick machine (3.6).**
   - NodeEditor's press handling is spread over the socket dot, the frame, the pan container, the box-select handler and three modal ops. The view decides "armed" before any op exists, and "dragging" is a private `_moved` field on the op.
   - There is no hit resolver. DOM event order, `stopPropagation`, listener order on one element and a geometric nearest-link pick decide the target of a press between them.
   - About twenty sites write the selection sets directly.
   - Consequence: a machine cannot be declared over this code as it stands (11.4).
7. **NodeEditor does not satisfy `Selection<K>` as written (3.7, 4).**
   - It has two sets, nodes and links, and each clears the other: a link click clears the nodes, and a frame press without shift clears the links.
   - It has no active element and no mask.
   - It has no select-all or select-none route (checked). `selectAll` exists only on the graph context proxy and covers nodes only. Select-none is a click on empty canvas.
   - A drag from a selected node moves only that node. The whole selection moves only with shift held (checked). NodeEditor.md states both behaviours in adjacent bullets.
   - Escape during a move restores positions but not the selection change the press made.
   - Frames and links have no hover highlight, so the hover-equals-click invariant cannot be evaluated.
   - The selection is neither saved nor undoable.
   - Consequence: `active` and `mask` become optional, and the protocol takes arguments for where selection state lives and whether it is undoable (the first draft's 4.2.1 had both). Question 16 covers the two coupled sets. The two missing routes are a correct finding against the code, which is the purpose of the obligation.
8. **Hotkeys have no action id, and their layering is written nowhere (3.2, 7).**
   - `HotKey.action` is a tool path or a closure. NodeEditor's five hotkeys are all closures (checked), so nothing joins them to a menu row or a button.
   - One tool gets different identities on a button (arguments stripped) and on a menu row (arguments kept).
   - Dispatch order, as FrameManager.ts implements it:
     1. Nothing fires if a text input has focus.
     2. Nothing fires while a modal is running.
     3. The active area's keymaps are tried in array order.
     4. The screen keymap is tried.
     5. Every other area is tried if `testAllKeyMaps` is set.
     6. The area's `on_keydown` runs.
   - The two functions that look up a hotkey for display use other orders, and `tooldef.hotkey` is a display string that registers nothing.
   - webgl-app-framework assembles toolmode keymaps, then the view's, then addon contributions, in `View3D.getKeyMaps`.
   - Consequence: `route(action, via)` needs an action id added to `HotKey`, and has to allow a route whose command is opaque. The layer order has to be stated in the model before "shadowed hotkeys by layer order" can be checked. This draft never defined it; the first draft's 4.1 did.
9. **Raw listeners cannot be reported as uncovered (2, 6.4).**
   - path.ux's own widgets are built from raw listeners: about 64 pointer and key listener sites in 32 files, and builders that assign `onclick`.
   - `UIBase.addEventListener` is a partial choke point. It does not see listeners on inner elements, on `window` or on `document`.
   - Consequence: question 14.
10. **The schema cannot come from running the builders headless (6.3).**
    - `container.tool`, menus and keymaps need a context, live Area instances and a DOM. Keymaps are often built lazily inside `getKeyMaps()`. Menu rows exist only while the menu is open.
    - Only the tag classes are free of the DOM.
    - Consequence: the schema can hold what is declared statically (kinds, roles, protocols, machines, tool definitions). Nodes that builders produce belong to snapshots, and a closed menu or a closed virtualized panel contributes nothing to one.
11. **Description and code agree only at the registering call (6.1).**
    - Visualnovel's `act(node, offer, run)` sets the handler, the greyed state, the tooltip and the tag from one value, and that part does not drift.
    - Its headless model comes from a second list (a `controls(state)` function for each module) kept beside each editor, and that list does drift. The header draws no Stop button when idle, and the model records a refused one.
    - Consequence: anything enumerated without the live UI is a second source. The model also needs an "absent" state next to "disabled", because a hidden control and a refused control are different facts.
12. **A toolmode is larger than the `Mode` protocol, and it lives on the scene (4).**
    - In webgl-app-framework the active toolmode is `scene.toolmode`: one instance for each scene and class, shared by every 3D view.
    - A toolmode supplies its keymap, pointer handlers, drawing, gizmos, header and settings UI, and a select mask.
    - The pan and sculpt modes have no selection.
    - Sculpt has a tool enum inside the mode with a brush slot for each tool, and shift swaps in the smooth tool for one stroke.
    - Remembered state is keyed by scene, mode and tool, and is saved in the document.
    - The mesh being edited is whatever the active object is at that moment. Nothing pins it when the mode is entered.
    - Consequence:
      - The host chooses the mode's state path.
      - The `Selection` in a variant is optional.
      - `ToolSlot` needs a key for a tool inside the mode, and a transient override.
      - `participants` may be a derived binding (`{scene.active}`) instead of stored state.
13. **Input precedence is a convention, not a list (5).**
    - The 3D view calls the toolmode first and the gizmos second (checked). A toolmode yields to a highlighted gizmo by checking `hasWidgetHighlight()` itself. The object and box-model modes do that; sculpt does not.
    - A press that nothing consumed starts orbit, pan or zoom.
    - coredcc's tool manager does have an explicit order: the top modal, the best gizmo hit, the active tool, then the host.
    - Consequence: question 15.

### 11.2 Assumptions that hold

- **Commands by reference.** A toolpath resolves through the api, and `tooldef()` gives a name, description, icon, undo flag, modal flag and inputs without a DOM. coredcc's `apiCatalog` lists commands, structs and kits as JSON from plain Node.
- **An ordered selection with a separate active element.** coredcc keeps selection order and a separate active object. NodeEditor's set keeps insertion order, and grouping depends on that order.
- **Slots restored on re-entry.** webgl-app-framework keeps every toolmode instance the user has visited and saves them all.
- **Refusals with reasons.** path.ux has `Refusal`. coredcc's `canRun(ctx, id, inputs)` returns a reason string, and `InvocationChecks.changed()` reports which invocations changed their answer.
- **Change notification for closed predicates over datapaths.** path.ux has `api.watch`, with polling to catch raw writes. coredcc has a change bus, read through `PathReader.watch` and one `flushChanges` each frame.
- **Stable identity for domain objects.** A coredcc `BlockId` survives undo, save and load. Element handles do not: a `topoStamp` changes whenever they may mean other elements, so a `ref MeshVertex` is valid only within one stamp.
- **One resolver for hover and click** in webgl-app-framework's object mode. Its box-model mode has two copies of the dispatch that agree today.

### 11.3 What Visualnovel's model suggests

- **A fixture tier.** 195 named situations, each a state fixture for one module, run through pure rule functions and give 2160 records with no UI. The live sweep sees one state; the fixtures see the rest. Left out for now (question 11).
- **Emission as a pure function, checked by equality.** The committed model carries no hash and no timestamp. A test regenerates it and compares.
- **Identity kept apart from subject** (11.1 item 2).
- **Allow-lists where every entry has a reason,** and a check that fails on an entry nothing needs.
- **No comparison of enabled state or refusal text across tiers.** 46 of 302 controls disagree on enabled between situations, as they should.
- **A caution for geometric checks.** `getBoundingClientRect` under-reports the hit area where a pseudo-element extends it.

### 11.4 What the NodeEditor slice needs first

These are path.ux changes that have to exist before NodeEditor selection can be described as a protocol:

- One `resolveHit` that both the press handlers and hover consume.
- One setter that every selection write goes through.
- Select-all and select-none routes.
- A decision on whether Escape during a move restores the selection.
- An action id on `HotKey`.
- Tags, or nodes, for path widgets and Areas.

### 11.5 Host facts: coredcc and forgedcc

Facts only; nothing here proposes a change to either.

- forgedcc is one N-API addon, and today its only JavaScript host is Node. path.ux is not wired in. Its docs plan NW.js or Electron for the window.
- A coredcc command is a `CommandDef(id)` with typed inputs and outputs and the flags `NoUndo`, `UndoBarrier`, `Interactive`, `RerunSafe` and `Private`.
- `core.scene.select` takes a mode of SET, ADD, REMOVE, TOGGLE, ALL or NONE. It does not change the active object. Hidden and unselectable flags gate it.
- coredcc has no selection below object level. Pick hits do carry an element domain (point, edge or face).
- Picking runs on the CPU over the last evaluated scene. The forgedcc renderer writes an id target that nothing reads back for picking.
- Tools, modals and gizmos exist in coredcc. Neither repository has an editing mode or a toolmode, in code or in docs.
- Scene, commands, undo and datapaths run under plain Node. Rendering needs a GPU or a software adapter.

## 12. The prototype run (2026-12-03)

- A prototype of this language was built on the branch `uxmodel-prototype`, in scripts/uxmodel, with a mock host, two mock apps (a diagram editor and a notes app), a checker and a text emitter.
- Its plan, [2026-12-03-ux-model-prototype.md](2026-12-03-ux-model-prototype.md), holds the experiments (X1 to X9), a test that moved one app's rules to touch input, and three code reviews.
- Its lessons were applied to sections 0 to 10 of this plan at the owner's request, and each is marked _prototype_ there. This section records where each went and the evidence for it.

### 12.1 Where each lesson went

| Lesson                                                                               | Applied in       | Evidence in the prototype plan |
| ------------------------------------------------------------------------------------ | ---------------- | ------------------------------ |
| State is a typed term bound to a reader, and a closed definition is preferred        | 3.1, question 13 | X1                             |
| A selection over several kinds is one claim for each kind                            | 3.7, question 16 | X2                             |
| Tools state closed preconditions and declare their writes                            | 3.5, question 18 | X3                             |
| Coverage is by declaration                                                           | 2, question 14   | X4                             |
| Key order is data, and dead bindings are decided over it                             | 3.6, question 15 | X5                             |
| A machine is a table of rows that the host runs and records                          | 3.6              | X6                             |
| Anchors resolve from a snapshot, and a node records the popup it opens               | 3.3, 3.4         | X7                             |
| The frontend form is TypeScript declarations, and the host's dispatch facts are text | 6.1, 6.5, 3.6    | X8                             |
| The core needs `Selection` and a rule written as code as the escape                  | 4, 3.5           | X9                             |
| Rules are data in a closed set of kinds                                              | 2, 3.5           | The mobile test                |
| A rule set is checked under an input profile                                         | 3.8              | The mobile test, Review 3      |
| A press alone changes nothing                                                        | 3.5, 3.6         | Review 3                       |
| Five results, and a proof names the invariants it used                               | 2                | Stage 1, Reviews 1 and 2       |
| The solver's limits and its false proofs                                             | 7                | Reviews 1 and 2                |
| A route counts only if a user can take it                                            | 3.2              | Reviews 1, 2 and 3             |
| Behaviour worth protecting is a command                                              | 2, question 21   | The mobile test                |

### 12.2 What the reviews found

Each review found faults that the prototype's own tests had passed.

- **The solver reported false proofs in three ways.** Stand-in elements were shared where they should not have been, a sub-kind had a universe of its own, and a membership test between two types was decided when it should have been `unknown`.
- **Proofs used assumptions that nothing checked.** A rule whose condition can never hold was proved, invariants that contradict each other proved everything, and most proofs did not record the invariants they used.
- **Two rules disagreed about one fact.** A hotkey counted as a route while another rule reported that its binding could never run.
- **The model and the mock host disagreed** about keymap lists, about a gesture on one surface while another is pressed, and about which facts a key pressed during a gesture is matched with.
- **The first write-up of the touch test claimed more than it showed.** One sentence was false, the reworked app changed state on a press while its comment said otherwise, and rows a platform cannot fire were treated as violations.

### 12.3 Limits of the evidence

- The host is a mock of about 700 lines that imitates path.ux's dispatch. Nothing was tried on a real path.ux widget, on `StdUXMeta` or on a modal ToolOp.
- Both mock apps were written for the prototype, so they fit the language better than existing code will. Section 11 says how far NodeEditor is from that.
- Nothing 3D was built: no spaces, no anchor families, no hit layers and no sampling.
- Sizes are declared numbers.
- No pressure test was run. The owner asked for three code reviews in its place for this run.

### 12.4 The trace rule experiment (2026-12-04)

Task B1 of the task list, which follows from the review finding about protocols and rule kinds (question 29, 3.7).

- Built on the branch `uxmodel-trace-rules`, in scripts/uxmodel/trace_rules.ts, with the records in library.ts and the tests in tests/uxmodel/tracerules.test.ts. The branch has not landed on `master`.
- The test set for the experiment, written before it:
  - State a quiet press, restoring rows and declared writes in the new form.
  - Then state "a tool slot returns to its value when a mode is left and entered again" with no change to the checker and no rule written as code.
- **Result.**
  - The three checks are three records in the library. The checker's own reports of them are produced from those records, and the 102 tests that existed before pass with no change to them.
  - The slot rule is a literal record in a test, and it is also what the `Mode` protocol returns for a claim. An app that remembers the tool is `observed`, an app that forgets it is `violated` with the two inputs named, and a first entry to a mode is `unverified`.
  - 20 tests were added, and the suite is 122.
- **A fault the checker caught in the experiment's own test.** A test changed a status message between two inputs, and the existing check for a change outside any input reported it. The test was rewritten so that a command makes the change.
- **Tested against the paint app's UX review.** The form was designed before the review's 46 findings were read. Nine of them are about what an input changes:

| Finding                                                  | Stated by                                                      |
| -------------------------------------------------------- | -------------------------------------------------------------- |
| U24, a selection click adds an undo step                 | The form as designed, one rule for each selection command; run |
| U12, a refusal stays in the status line                  | `ensures`, which was added after the findings were read        |
| U38, New discards unsaved work                           | No trace rule needed: an `enabled` rule that forbids it        |
| U18, the pointer readout freezes during a drag           | Not stated: asks that state does change                        |
| U28, deleting a brush leaves no undo step                | Not stated: asks that state does change                        |
| U25, one typed value leaves four undo steps              | Not stated: a count, and an input that a text field took       |
| U26, each arrow-key nudge is an undo step                | Not stated: a count over a run of inputs                       |
| U27, some brush settings are undoable and others are not | Not stated: agreement across a set of commands                 |
| U19, a drag leaves the old selection marked              | Not tried: may be stated by `ensures` over a fact of the app   |

- Two more findings are about the moment after an input and are outside the form: a frame drawn half built (U15, question 31) and a notice that moves the menu bar (U29, since a position is not state, question 20).
- U24 and U12 each need state the paint app does not declare today: the depth of the undo stack, and the status message.
- **A review by an agent with fresh context found five faults that the experiment's tests had passed.** Each reported the wrong status, each was confirmed with a probe, and each is fixed with a test.
  - A rule checked for each machine or command that also named its own was checked once for every subject. One input was reported several times, some of them against the wrong machine.
  - A mark taken after an input was compared with that same input, so such a rule always held.
  - A rule with `keeps` and `ensures` was `observed` when only `ensures` had been checked.
  - A kept term the trace holds no value for read as unchanged, so a `Mode` claim whose slot was never bound was `observed`. It is `unverified` now.
  - The printed sentence left out whether the input ran, and said "runs" for a command that may have refused.
  - Two tests passed because nothing in their traces matched. Each now reaches the case its name states.
  - The review found no difference between the old coded checks and the three records that replaced them.
- **Limits.**
  - `ensures` is fitted to U12, so U12 is no longer a finding the form has not seen.
  - The slot rule reports an app that remembers correctly when one input both enters a mode and picks a tool on purpose. The review raised it, and it is not fixed.
  - A round trip in which the slot never changes in the other mode is `observed`, although that trace cannot tell an app that remembers from one that forgets.
  - `Mode` returns no rule, and no finding, for a mode state that is neither an enum nor a variant.
  - The touch transform reads only the event a pattern names. A rule whose predicates read a fact touch input lacks is logged as kept, and is `unverified` when checked.
  - The mock host never runs a refused command, so the record "an input that runs nothing changes nothing" was tested on an input written by hand.
  - The sampling points are the mock host's. Question 31 is untouched.
  - scripts/uxmodel/check.ts is still over the size limit for a source file (task H6).
