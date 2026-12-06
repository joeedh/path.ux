# UX model language: the pressure test

Status: **record of both tests. Folded into the plan on 2026-12-04 as verdicts and marked corrections. No fault is fixed and the design is unchanged.** Date: 2026-12-04. Tasks F2 and F3 of [the task list](ux-model-lint-tasklist.md).

- Three agents with fresh context each got the files of [the language plan](2026-12-03-ux-model-language.md), the code, and a third of the claims in section 10. Each was told to falsify its claims and was given none of the reasoning behind them.
- They read the tree of the branch `uxmodel-trace-rules`, which is `master` plus the trace rule experiment (12.4).
- A Codex session that the owner started ran a second test in its own worktree, without seeing sections A to C. Section D holds what it found.
- The probes are 23 tests in tests/uxmodel/pressure-claude/ and the Codex session's 37 in tests/uxmodel/pressure/, all on the branch `uxmodel-trace-rules`. Each pins what the code does today, faults included.
- "Ran" marks a finding a probe showed. "Read" marks one that comes from reading code or the plan.
- The planning session checked two things itself: all 23 probes pass, and the code cited in finding B1 reads as the agent reported.

## Verdicts of the project's own test

| Claim of section 10, shortened                                             | Verdict   | Findings |
| -------------------------------------------------------------------------- | --------- | -------- |
| Protocols are expressive enough for every behaviour in the survey          | Falsified | C1, C2   |
| Three tiers cover the checks in section 7                                  | Weakened  | A6       |
| Closed predicates and small machines need no escape to code                | Weakened  | B5       |
| Registration-is-description fits path.ux's builders, and `StdUXMeta` emits | Weakened  | B6       |
| Anchor families give a total pick order                                    | Falsified | C4       |
| Emission of 100k elements stays small                                      | Falsified | C5       |
| `canRun` wraps as `opaque(fn, {reads})` with honest reads                  | Falsified | B3       |
| An id of scope and key survives a rebuild, a reorder and a prefix change   | Weakened  | B7       |
| Multi-object edit fits as a `participants` set                             | Falsified | C3       |
| The solver never reports a false proof                                     | Falsified | A1       |
| A proof is withdrawn whenever evidence breaks what it rests on             | Falsified | A3       |
| One model passes a desktop and a touch rule set                            | Weakened  | C6       |
| A machine table can be run and recorded by modal ToolOps                   | Weakened  | B8       |
| Coverage by declaration leaves nothing unseen                              | Falsified | A5       |
| The checker never reports a violation no real state shows                  | Falsified | A2       |
| A contract about what an input changes is a `trace` record                 | Weakened  | A4, C1   |
| A recorder can give the state before and after an input                    | Weakened  | B4       |

Three statements that the plan makes as fact about path.ux were also tested: context pinning (falsified, B1), the keyboard order (falsified, B2) and menus as data templates (weakened, B9).

## A. The checker

**A1. False proofs (ran).**

- A binding whose keymap condition can never hold is proved reachable. The probe uses a misspelt variant tag. The checker reports the hotkey route and the binding as `proved`, and the trace shows the key taken by nothing.
  - `judgeBindings` in keys.ts calls the first binding of a chord live without asking whether its keymap's condition can be satisfied.
- The solver gives a reference to a sub-kind the universe of its root kind. The plan says that keeps a proof sound. It does so only for a proof about every state.
  - A proof that some state exists gains states that no app can be in. Live bindings, routes and reachable rows are proofs of that sort.
  - The probe: a keymap that applies whenever a circle is not among the squares always applies. The checker proves the binding behind it reachable, and the trace shows it never runs.
  - Section 7 and question 30 name only false refutations as the cost of this.
- A set of variant values never contains a value in the solver, because each call builds new objects. A rule is proved, and a snapshot that shows the command disabled does not withdraw it.
- A comparison with brute force over 3000 generated predicates found no false proof about every state. The faults are in proofs that some state exists and at the edges of the types.

**A2. Violations no real state shows (ran).**

- A row that runs a command is reported as able to fire while its command refuses. An earlier row takes every press in that state, so the row never fires then. `checkMachines` ignores that earlier rows must not match.
- A selection kept in an iterable class of the app's own fails the type check and a protocol invariant in a snapshot. The real state satisfies both. The mock host's `copy` flattens any object that is neither a set nor an array.
- A tool with a closed precondition and a coded check is reported for an undeclared read when only the precondition's state changed.

**A3. Proofs that stand after their evidence breaks (ran).**

- A `quiet-press` proof stays `proved` with no `given` when a snapshot breaks the invariant that made its handler row unreachable. `consultedBy` looks the subject up as a machine, and the subject of that proof is the word "machines".
- An invariant is tested on the state after each input and never on the state before the first. A trace that starts in a state that breaks it reports the invariant `observed`, and proofs that rest on it stand.
- A profile's assumptions are never listed in `given` and never tested against a trace. A recorded right-button press under the touch profile withdraws nothing.

**A4. What a `trace` record cannot state, beyond 3.7 and 12.4.**

- Pairing inputs last in, first out (ran). "Each undo restores the state before the command it undoes" needs one mark for each command still to be undone. A rule keeps one mark. A correct app is `violated` without `until`, and a broken app is `observed` with it.
- A relation between the two states other than equality (read). "A shift-click never removes an item already selected" says the selection only grows.
- An input that ran no command (read), such as one that opens a menu.

**A5. Changes to declared state that no check reports (ran).**

- A command that declares no writes is skipped, and the check still reports `observed: commands changed only what they declare`. It should be `unverified` for that command.
- `canonical` sorts every nested set, ordered ones included. A reorder inside a variant's field reads as no change.
- A change inside an iterable class of the app's own reads as no change, for the reason in A2.

**A6. Section 7's table against its own text (read).**

- "Undeclared duplicate selection stores" is in the snapshot row. The same section says no tier sees state the model does not declare.
- "Every mode reachable and exitable" is in the static row. A command declares which terms it writes and not the values, so no static check can decide it, and a trace can never report a mode as unreachable.
- "A family sample violating its declared kind" needs the kind of each id, and a snapshot holds only ids.

## B. The plan against path.ux

**B1. The context is not pinned on every path (ran and read). The plan's statement in 3.3 is wrong.**

- The modal path and popups do not wrap the handler. Each calls `push_ctx_active` and then `pop_ctx_active` before the handler runs (simple_events.ts `handleAreaContext`, FrameManager_popup.ts). The effect is to set the last instance, and while a modal runs that update is skipped.
- `push_ctx_active` updates the last instance on every call, whatever its argument. The update walk visits every area on every frame, so between events a reader gets the last area the walk visited and not the one the user touched last.
- The update walk yields after 20 ms and resumes on a later frame. It can yield with an area still pushed, and every reader outside a wrapped event then gets that area.
- Paths with no wrap: the pointer-down of a node socket (`TerminalDot` is a plain element), animation-frame callbacks, timers, the flush of path notifications, and every tool's `exec`, which runs after the event's pop because the toolstack awaits its lock first.
- With an asynchronous `canRun`, a hover over the other copy of an editor changes the instance before `exec` runs.

**B2. The keyboard order in 3.6 and question 15 is wrong (ran and read).**

- A gesture in progress comes before a focused text input. Modal key handlers listen on the window in the capture phase and stop the event.
- The first gate is wider than "a focused text input". `checkForTextBox` also takes every key while a draggable element is under the pointer, and a tab container marks itself draggable.
- `testAllKeyMaps` walks every area in array order, the active one included.
- A binding whose only modifier is Meta never fires, because the event adds two modifier names and the count never matches. A dead-binding check over declared keys would call it live.
- "A gesture under way takes pointer events on every other surface" is false. The modal captures its own pointer id, the keys and the wheel. A second touch or a pen reaches other widgets during a drag.

**B3. `canRun` with honest reads, and the enabled flag (read).**

- The graph ops' `canRun` reads the datapath named by one of the op's own inputs. No fixed list of reads can name it.
- With no op instance `canRun` answers yes. With one built from saved defaults it may answer for the graph the tool last ran on.
- A second refusal exists that `canRun` never sees. `historyPreflight` refuses at `exec` under the lock, and the rich text ops refuse only there. Their buttons would look enabled and refuse when pressed.
- A widget disabled through its parent carries no reason.

**B4. Where an input ends (read).** The boundary in 6.4, which is "every `canRun` settled, then the flush", ends too early.

- `exec` is always deferred, and the button and the hotkey drop its promise.
- The undo gate awaits three steps after `canRun` settles.
- Watchers with a trailing debounce fire 100 to 200 ms later.
- Polled changes land inside the update walk, at no input boundary.
- A recorder has to watch the toolstack's lock and the debounce timers as well.

**B5. Facts only the host can compute (read).**

- Which editor's keymaps apply depends on where the pointer is, and the active editor comes from a hover test that runs on one move in ten.
- `getKeyMaps()` is code that runs on every key.
- The node move op previews inside the click slop.
- Enter and Space confirm a gesture.

**B6. `StdUXMeta` (read).**

- Adding a tag is safe.
- Each widget has one disabled bit, and applications write it directly. A builder that drives it from `canRun` would fight them.
- Setting `enabled` on a record, or attaching one, writes the widget's disabled flag.
- The record has no field for a scope, a role, the popup a control opens, or a size.
- `c.tool` returns nothing, and makes no node, for an unknown toolpath.

**B7. Ids (read).**

- A rebuild and a reorder are survived.
- A change of data prefix is not. `widgetSegment` hashes the value path, and `changePathPrefix` rewrites it.
- 3.3 still calls `widgetPath` the rendered name of a node, which contradicts the decided scheme. 11.1 item 2 already says so.

**B8. Machines in modal ToolOps (read).**

- An op can host a table runner.
- The press happens before the op exists, and `modalStart` runs after the toolstack's lock.
- No timer exists for a `hold` event.
- A commit is sent after `modalEnd` with its promise dropped.

**B9. Menus as data (read).**

- A fixed list of toolpaths passed to `container.menu` is data, and it can be reached only by running the builder.
- NodeEditor's node menu is assembled in a method when it opens, and leaves rows out where the plan expects a refused row.
- A menu entry may be a closure with a counter for an id, an element, or a callback that makes elements.
- A `DropBox` template may be a function that runs at open, and an enum menu needs its live datapath.
- A tool row's hotkey text comes from the live keymaps.

## C. The design

**C1. The `trace` form cannot state `ToolSlot` or `Combine` (ran).** Section 4 lists both in the library shipped with the language.

- Tool memory keyed by workspace and mode: the `Mode` protocol reports a correct app as `violated`, because a rule keeps one mark and not one for each key.
- `Combine`: add, remove and replace cannot be told apart. Nothing relates a term's value before an input to its value after, other than equality.

**C2. A protocol binds only state and commands (ran).**

- A claim cannot name a machine, a surface, a keymap or the owner of focus. `Gesture`, `Request` and the `owner` line in 3.7 each need one.
- The static rule kinds about machines take no subject. A protocol that returned `quiet-press` for its own machine had another machine judged.
- 6.4 says `implement(Selection, ...)` fails when the pick machine is missing. Nothing can state that obligation.
- `rules(impl)` cannot see the model, so a protocol cannot make a rule for every command that writes a given term.
- Also missing: reading a field of a variant, and equality between two terms, which hover-equals-click needs.
- Argued from the survey and not run: pick cycling, box select by direction and parametric redo each need a fact that carries the whole behaviour.

**C3. Multi-object edit (ran).**

- The predicate language has no `all` form. The claim's premise holds only in the hypothetical text syntax.
- A reference is a flat id, so "the parent is among the participants" has no form. The nearest form reports a correct state as `violated`.
- `is` tests only a variant's tag, so a `participants` field cannot be read.

**C4. Pick order (read).**

- Layer and order rank families and not their members.
- Section 5's own order splits one family by whether an element is selected.
- The order changes with the mode (11.1 item 13).
- No order is declared between the DOM and a canvas.

**C5. Emission size (ran and read).**

- Families sample anchors and never state. A snapshot reads every binding in full, and every recorded input stores all state twice.
- With 100,000 selected elements each invariant over the selection reads all of them, and `DeclaredWrites` compares all state at every input.

**C6. Desktop and touch (ran).**

- `press-covered` is proved under touch for a condition touch can never meet, where section 2 asks for `unverified`. The same rule is violated on desktop, and the log says "kept".
- A waiver written for desktop still excuses a command that has no route left under touch, and the set reports no violation.
- "The move never lowers a demand" (3.8) is false for those two and for the chord rule.
- The reworked app also changed its desktop behaviour: tools moved into a menu, pick moved to the release, and `hold` toggles for a mouse. No desktop rule noticed.

**C7. The plan against itself (read).**

- The task list's table of documents says questions 1 to 26, and two of its lines say the review's findings are not yet in the plan.
- Keyed state is deferred (question 5), and `ToolSlot` with `keyedBy` is in the shipped library (section 4).
- Multi-object edit is decided as part of version 1 (section 0), listed under "defined by a DCC host" (section 4), and left open in the task list.
- B11 and 11.1 item 11 call an "absent" state missing, and `NodeState.present` exists.
- The comment on `each: "command"` says it covers the commands that declare writes. The code filters that way only when `exceptWrites` is set.
- Checked and found accurate: the counts in 3.8, and 12.4's statement that the checker reads three library records.

## D. The Codex session's test

- Its report, as written, is [a file of its own](2026-12-04-ux-model-pressure-test-codex.md). It is 46 KB and is kept whole, since it is another session's record. It landed on `master` on 2026-12-05. The rest of the branch `uxmodel-pressure-codex` is older code that `master` already holds in a later form.
- It ran 37 probes, four of them against real library code in happy-dom, and a search of 1200 generated implications against an evaluator of its own.

**Where the two tests gave different verdicts.**

| Claim                              | This project's test | Codex                                                   |
| ---------------------------------- | ------------------- | ------------------------------------------------------- |
| Three tiers are enough             | Weakened            | Survived, read as a sorting of evidence                 |
| A total pick order                 | Falsified, argued   | Not testable: nothing is built                          |
| Emission stays small               | Falsified           | Not testable for 3D; a full snapshot is measured        |
| Ids are unique and stable          | Weakened            | Falsified: two families share ids and are proved unique |
| One model passes desktop and touch | Weakened            | Not testable for a real editor                          |
| A machine table in a modal ToolOp  | Weakened            | Survived for a minimal adapter it ran                   |

On the other eleven claims the verdicts are the same.

**Found by both, each with its own probe.**

- A binding whose keymap condition can never hold is proved reachable.
- A row that an earlier row always takes is reported as firing while its command refuses.
- A set of variant values gives a false proof.
- `quiet-press` stays proved after a snapshot breaks what it rests on, and an invariant broken before the first input is `observed`.
- A reorder of an ordered set inside a variant is not seen.
- The context is not pinned on every path, and a gesture takes a key before a focused text input.
- The recorder's boundary ends before a trailing debounce and before a deferred `exec`.
- Adding to a selection cannot be stated, and a mark cannot be kept for each workspace.
- Multi-object edit's invariant has no form.
- `NodeState.present` already exists, so task B11 describes the mock wrongly.

**Found only by the Codex test.**

- D1. More false proofs (ran): containment of an ordered set in a plain one over variant values, two values of one variant tag counted as one, a named string that equals a generated stand-in, and a negative `atLeast` that removes witnesses other atoms need.
- D2. A route is proved through a machine that never gets the press, because an earlier machine on the surface takes every press (ran).
- D3. A counterexample holds a variant tag that no value can have, since a field of it has an empty type. It is reported `violated` (ran).
- D4. Values missing from a trace are read as unset (ran). `ensures` over a missing term is `observed`, "keep all state" over empty states is `observed`, and a term recorded only after an input is `violated` as a change. The guard added after the review of the evaluator covers only named terms missing after the input.
- D5. `ensures` is tested at an input that has no mark, and the comment on the rule says such an input is not compared (ran).
- D6. An empty trace gives `quiet-press` as `observed` (ran).
- D7. More proofs that stand (ran): a snapshot that contradicts a definition, and a machine whose id holds a colon, which the lookup splits.
- D8. The `enabled` rule over a coded check reads the command's answer and never the node's own flag. A node disabled through its parent is `observed` as enabled (ran). 3.5 says the node's flag is what is read.
- D9. In path.ux a menu row that refuses writes `_disabled` and `_refusalReason`, and its `StdUXMeta` record reads `disabled` and `refusalReason`. The record says the row is enabled (ran against the real menu).
- D10. A text box's inner input handler is not wrapped, so its callback reads whichever editor is current (ran with a stand-in for the wrapper; the sequence with two editors is read from source).
- D11. Two tools overlap when the first waits on `canRun`. The second finishes first, and the two recorded pairs of states do not form a sequence (ran against the real toolstack).
- D12. Two families of one kind in one scope give the same ids, and `unique-keys` is proved. `commandKey("paint#left")` equals `commandKey("paint", "left")` (ran).
- D13. A machine table was run and recorded through a real modal ToolOp, with Escape taken from a focused input (ran). This is the one claim a test confirmed by running it.
- D14. A `custom` rule is given the model and no snapshot or trace, so the rules 3.7 calls "custom today" cannot be written through it (read).
- D15. `valid-state` is one rule among others and not a gate. 3.1 says checks over wrong values mean nothing, and nothing stops them running (read).
- D16. A menu template may hold a built `Menu` element as well as a function, so "menus are data" covers a subset (read).

**Found only by this project's test:** the faults of proofs that some state exists where sub-kinds share a universe (A1), the mock host's `copy` (A2), the blame on a coded check (A2), profile assumptions (A3), commands with no declared writes (A5), the update walk and the unwrapped `exec` (B1), the Meta binding and the second pointer (B2), the second refusal at `exec` (B3), the vacuous `press-covered` and the surviving waiver (C6), and what a protocol can bind (C2).

## What this record does not hold

- Any fix. [The record of the fixes](2026-12-05-ux-model-checker-fixes.md) holds those. A2's second item, A5's third and part of C5 are faults of the mock host and would not carry over to a real recorder as they stand.
- A decision on what the findings change. The largest are B1 and B4 for the recorder (task C11), A1 to A3 for the checker's soundness (tasks B2 to B4), and C1 and C2 for goal G1.
