# UX model lint: master task list

Date: 2026-12-04.

The aim of this work is interaction linters for path.ux: rules that enforce consistent behaviour across a UX, checked against a model that the UX code emits as it registers its controls. This file lists what is done and what is open. The design is in the plan files below, and this file does not repeat it.

## Documents

| File                                                                                   | Holds                                                                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [2026-12-03-ux-model-language.md](2026-12-03-ux-model-language.md)                     | The plan's entry point: status, goals, decisions, principles (sections 0 to 2)                                  |
| [2026-12-03-ux-model-language-core.md](2026-12-03-ux-model-language-core.md)           | The core language (section 3)                                                                                   |
| [2026-12-03-ux-model-language-library.md](2026-12-03-ux-model-language-library.md)     | Library protocols and 3D workflows (sections 4 and 5)                                                           |
| [2026-12-03-ux-model-language-emission.md](2026-12-03-ux-model-language-emission.md)   | Emission and checks (sections 6 to 8)                                                                           |
| [2026-12-03-ux-model-language-questions.md](2026-12-03-ux-model-language-questions.md) | Open questions 1 to 37, and the claims for the pressure test (sections 9, 10)                                   |
| [2026-12-03-ux-model-language-evidence.md](2026-12-03-ux-model-language-evidence.md)   | Grounding against code, and the record of the prototype (sections 11, 12)                                       |
| [2026-12-03-ux-model-prototype.md](2026-12-03-ux-model-prototype.md)                   | The prototype run: stages, experiments X1 to X9, the mobile test, three reviews                                 |
| [2026-12-03-interaction-behaviour-model.md](2026-12-03-interaction-behaviour-model.md) | The first draft, partly superseded                                                                              |
| [2026-12-04-paint-app-integration.md](2026-12-04-paint-app-integration.md)             | The next integration test: a paint app, its mobile shell and mobile rules                                       |
| [2026-12-04-paint-app-implementation.md](2026-12-04-paint-app-implementation.md)       | The desktop paint app: tasks and milestones. Written for its builder, and names nothing of the UX model         |
| [2026-12-04-paint-app-design.md](2026-12-04-paint-app-design.md)                       | Section 4 of the implementation plan                                                                            |
| [2026-12-04-paint-app-library-notes.md](2026-12-04-paint-app-library-notes.md)         | What the library offers an app's author, and its faults                                                         |
| [2026-12-04-paint-app-stage-3-record.md](2026-12-04-paint-app-stage-3-record.md)       | The code reviews of the desktop paint app after milestones 3 and 6, and what was fixed                          |
| [2026-12-04-paint-app-ux-review.md](2026-12-04-paint-app-ux-review.md)                 | A review of the desktop paint app's UX, made before any rule was written. Stage 4 compares its rules against it |
| [2026-12-04-ux-model-pressure-test.md](2026-12-04-ux-model-pressure-test.md)           | The pressure test of the language plan: two tests, the verdict on each claim, and every fault with its probe    |
| [2026-12-05-ux-model-checker-fixes.md](2026-12-05-ux-model-checker-fixes.md)           | The fixes to the checker after the pressure test: three rounds, what the reviews measured, and what is left     |

- The prototype's code is in scripts/uxmodel and its tests are in tests/uxmodel.
- A reference below such as "question 19" or "11.4" is a section or question number of the language plan. The plan's entry point says which file holds each.

## How to read this list

- `[x]` is done and `[ ]` is open.
- **Owner** marks a decision that only the owner can make. Nothing marked that way is decided here.
- Each task names where it comes from, so the reasoning can be read there.
- The groups under Open are in a suggested order. The order is a proposal.
- Two gates come before the rest. A1 decides which tasks in groups B and C go ahead as written, and F1 decides whether group C waits for the pressure test.

## Done

- [x] Survey of interaction standards in DCC applications, and the owner's sketch of the language (documentation/research).
- [x] First draft of an interaction behaviour model, later partly superseded.
- [x] Language plan drafted (sections 0 to 10).
- [x] Grounding pass against path.ux, Visualnovel, webgl-app-framework, forgedcc and coredcc (section 11).
- [x] Owner decisions recorded on questions 3, 4, 10, 11, 12, 15 and 17, and in part on question 5 (section 0).
- [x] Prototype run, stages 0 to 5: a mock host, two mock apps, a checker, nine experiments, the mobile test and three code reviews (the prototype plan).
- [x] Lessons of the prototype applied to the language plan, each marked _prototype_ (sections 0 to 10, with the record in section 12).
- [x] Prototype branch landed on `master` (commits `ce570db5` to `a08be953`).
- [x] An outside review of the language plan read and assessed (2026-12-04). Its findings are listed under group A, and were written into the plan on 2026-12-04 (A2).
- [x] Language plan split into six files, and this list written (2026-12-04).
- [x] This list checked against the plan files by an agent with fresh context, and its findings folded in (2026-12-04). The check did not test the design, which is group F.
- [x] `master` pushed, up to the landed prototype (`a08be953`).

## Open

### A. Fold the review of 2026-12-04 into the plan

An outside review of the language plan found five gaps. All five were checked against the plan and the code and found to be real. They are recorded here because the plan does not hold them yet.

- **R1. The boundary between schema and snapshot.** The static anchor map is said to cover rows of a closed menu (3.4). Real builders need a DOM, and a closed menu gives a snapshot nothing (11.1 item 10). A route rule then cannot tell a missing action from one inside a menu nobody has opened.
  - Suggested: the emitter reads the same menu and control templates that the builders read, and content computed at runtime is `unverified`. path.ux menus are already built from data templates.
- **R2. Protocols against rule kinds.** A protocol in the prototype returns records of the closed rule kinds. A new behavioural contract therefore needs a new kind in the checker or a rule written as code (3.5, 3.7). That falls short of goal G1, which asks for such constructs to be defined in the language.
  - Suggested: one general trace form, such as "across events that match E these terms are unchanged, or equal their value at a marked earlier point".
- **R3. Soundness of refutations.** The solver does not know that two sub-kinds are disjoint, and a refutation that depends on it is reported as `violated` although no real state shows it (section 7).
- **R4. Instances of one editor.** A scope names an editor definition, and state terms are constants at module level. Two copies of one editor, which splitting an area creates, need separate node identities and separate state bindings (3.1, 3.3). NodeEditor's selection is a field on the view widget, so it is state of one instance (11.1 item 4).
- **R5. Trace boundaries.** "State changed during an input" is one synchronous dispatch in the mock host. In path.ux a `canRun` answer can arrive later and path notifications are delivered together on a later frame, so the trace checks in 6.4 would report faults that are not there.

Tasks:

- [x] A1. **Owner:** say which of R1 to R5 to accept, and whether the suggested direction for each is the one to write down.
  - Decided 2026-12-04: all five, each with its suggested direction. R2 goes first.
- [x] A2. Write the accepted findings into the plan: new open questions in section 9, and the affected sections (3.3 and 3.4 for R1 and R4, 3.7 for R2, section 7 for R3, 6.4 and question 12 for R5).
- [x] A3. Add a claim to section 10 that the checker never reports a violation that no real state shows, beside the existing claim about false proofs.

### B. Experiments on the mock

These need no real path.ux widget. Each extends scripts/uxmodel and its tests.

- B1, B3, B6 and B7 follow from findings of the review. A1 is decided, so none of them waits.
- B2, B4, B8, B9 and B10 follow from the plan as it stands and can start now.

- [x] B1. A general trace rule form, which would also be the first invariant at the trace tier (R2, 3.7). The test is to express `quiet-press`, restoring rows and declared writes with it, and then to state "a tool slot returns to its value when a mode is left and entered again" with no change to the checker and no rule written as code (section 4, `Mode`).
  - Done 2026-12-04 on the branch `uxmodel-trace-rules`, which landed on 2026-12-05. The rule kind is `trace` (3.7), and the record of the run is 12.4.
  - The test passed. Against the paint app's UX review the form stated two of the nine findings about what an input changes, and B12 holds what it lacked.
  - A review with fresh context found five faults in the evaluator, all fixed. The limits that remain are listed in 12.4.
- [x] B2. Test the solver against a brute-force evaluator on generated formulas (R3, section 7). Reviews found three false proofs by reading the code, after the solver's own tests had passed.
- [x] B3. Replay each counterexample through the type validator and the predicate evaluator before it is reported as `violated` (R3).
- [x] B4. Make sub-kinds disjoint in the solver's abstraction (R3, question 16).
- [ ] B5. **Owner:** whether the predicate language gains a test for the kind of a member of a set, once B4 is in (question 16). The prototype's proposal was to leave it out for now.
- [ ] B6. Menus and toolbars as data that the builder and the emitter both read, with a static anchor map made from the data alone (R1).
- [x] B7. Two instances of one editor in the mock host, with state bound for each instance, and an instance field beside the id in snapshots and traces (R4). Done in step 4.5 of the stage 4 plan.
- [ ] B8. Report an invariant once when two editors contribute the same one (3.7).
- [ ] B9. Record the invariants a proof really used, in place of every invariant that shares state with it (question 25).
- [ ] B10. Report rules that no model can meet together (question 26).
- [ ] B11. An "absent" state beside "disabled" for a control that is not drawn, since a hidden control and a refused control are different facts (11.1 item 11).
  - Both pressure tests point out that the mock already has it, as `NodeState.present`. What is open is the real host.
- [ ] B12. Decide what the `trace` rule kind grows (question 32): state that must change at an input, a count over a run of inputs, and who took the input. Each is a rule written as code today. Decided by the owner on 2026-12-04: wait for the paint app's mobile rules, which the form has not seen, and write these rules as code until then.

### C. First slice on real path.ux

Everything so far ran on a mock host (question 19, 12.3). The review's proposed next step is a small slice of real path.ux, and it is more specific than question 19.

- **Owner's direction (2026-12-04):** the slice is to be more substantial than the review proposed. It is a paint app with a mobile shell, planned in [2026-12-04-paint-app-integration.md](2026-12-04-paint-app-integration.md).
- The tasks below are the library work that plan's stage 4 carries out against the app. That plan holds its own stages and its own decisions for the owner.

- [x] C1. **Owner:** F1 comes first. It decides whether this group waits for the pressure test. Decided 2026-12-04: the group waits.
- [x] C2. **Owner:** settle the decisions that block stage 1 of the paint app plan. Settled on 2026-12-04, and stage 1 is done. The app has to offer what the review's slice asked for: two instances of one editor, one command reachable by a button, a menu row and a hotkey, a refusal that resolves asynchronously, and a modal ToolOp that can be cancelled.
- [x] C3. **Owner:** where the implementation lives (question 6). scripts/uxmodel imports nothing from the rest of path.ux today, and the `pathux` barrel does not export it.
  - Decided 2026-12-05 for this project: scripts/uxmodel stays free of imports, the adapter goes beside it in scripts/uxadapter, and the barrel exports neither. What forgedcc needs is not decided.
- [ ] C4. An action id on `HotKey`, so a key, a button and a menu row name one command (11.1 item 8, 11.4).
- [ ] C5. `container.tool` disables its button from `canRun`. This needs a trigger for a new check, a state for a pending answer, and a constructed op (question 12, 11.1 item 1).
- [x] C6. **Owner**, before any id is built: whether an id's discriminator and its subject are two fields from the start (question 10), and whether keyed state can be added later without changing ids or bindings (question 5).
  - Decided 2026-12-05: a scope, a discriminator and a subject are three fields from the start. A command's id is its toolpath with its arguments. Keyed state stays deferred, and stage 4 of the paint app records where the app wanted it.
- [ ] C7. Nodes from the builders for tool buttons, menu rows, path widgets and Areas, with ids made of a declared scope and a key (question 10, 11.1 items 1 and 2).
- [ ] C8. State terms bound to datapaths and to accessors, including the types the data API lacks (question 13, 11.1 item 4).
- [ ] C9. Change notification for closed predicates from path.ux's datapath watching, and a debug check of declared reads at the context and datapath boundary (question 4, 11.1 item 3).
- [ ] C10. A machine table that a modal ToolOp runs and records, and a modal stack that records who owns the input (3.6, 11.1 items 5 and 6).
- [ ] C11. A trace recorder with stated boundaries: when notifications are flushed, how state is captured, how an input is tied to the command it ran, and what happens to an asynchronous answer that arrives late (R5).
  - The pressure test changed what this needs (6.4, questions 28, 31 and 36): the boundary has to follow the toolstack's lock and the debounce timers, the host has to say which editor instance an input belongs to, and a trace has to mark what it does not hold.
  - Question 36 is decided: each state says which terms it holds, each input is marked settled or not, and a helper lets a scripted test wait for an input to settle.
- [ ] C12. Emission of the slice as schema, snapshot and text, and in the typed JSON form that the prototype did not build (6.3). Ids and diagnostics have to survive a rebuild, a split, a close and a restore (R4, the claim about ids in section 10).
- [ ] C13. Run the checker and the house rules on the slice, and record what did not fit the language.
- [ ] C14. Sizes that the host measures, reported in a snapshot (question 20).
- [ ] C15. Try a lint for raw listeners in application code. It would cover part of what no tier sees (question 14).
- [ ] C16. The key order on a real host, with the area's `on_keydown` fallback, which the mock did not model (3.6, question 15).
- [ ] C17. The anchor points from Visualnovel that the prototype did not try: who resolves a click (`dom` against `pick`), the answers `input`, `offscreen`, `wrong-subject` and `pane-closed`, and bounds read live (3.4).

### D. NodeEditor selection as a protocol

This comes after group C. The grounding pass listed what path.ux needs first (11.4).

- [ ] D1. One `resolveHit` that the press handlers and hover both use.
- [ ] D2. One setter that every write to the selection goes through.
- [ ] D3. Routes for select-all and select-none.
- [ ] D4. **Owner:** whether Escape during a move restores the selection as well as the positions.
- [ ] D5. Describe the selection of nodes and of links as two claims of `Selection` (3.7, 11.1 item 7).

### E. Decisions that are open and block nothing yet

Each is the **owner's**. The question numbers are those of section 9.

- [ ] E1. The surface syntax of the emitted text (question 1).
- [ ] E2. Whether protocols need a real generic mechanism, and whether `extends`, `with` and parameters other than a kind are still wanted (question 2, 3.7).
- [ ] E3. The remaining details of multi-object edit: how `items` and `active` bind across participants (question 5). The point about keyed state is C6.
- [ ] E4. Snapshot cost on large scenes, and the sampling policy for families (question 7).
- [ ] E5. Whether generated model view files are checked in (question 8).
- [ ] E6. Migration of existing `StdUXMeta` records, and which protocols to write first (question 9).
- [ ] E7. The split of the protocol library between the core and a host (question 17, section 4).
- [ ] E8. Whether a handler that changes declared state has to be a command (question 21).
- [ ] E9. What an input profile can say: typing without hotkeys, and a phone against a tablet with a keyboard (question 22).
- [ ] E10. What a touch rule set asks for in place of "the same key in every editor" (question 23).
- [ ] E11. Whether a space budget belongs among the rule kinds (question 24).
- [ ] E12. Whether `derive` over a node's tags is still wanted. The first draft's `derive`, `require` and `forbid` effects and the prototype's `enabled` and `invariant` records both stand in 3.5 and are not reconciled.
- [ ] E13. What the rule about cancelling should ask for on touch. The system's `cancel` event satisfies it, and a user cannot cause that event (3.8).

### F. The pressure test

The repository's rule is that a plan is pressure-tested by an agent with fresh context. The owner deferred it for this plan until the design is settled, and suspended it for the prototype run.

- [x] F1. **Owner:** say when the design is settled enough, and whether group C waits for the pressure test. resume.md put the first implementation slice after it. This is a gate on group C, and the first task of that group points here.
  - Decided 2026-12-04: the pressure test runs now, and group C and stage 4 of the paint app plan wait for it.
- [x] F2. Run it: a fresh agent gets the plan and the code and tries to falsify each claim in section 10.
  - Two tests run apart from each other, so that neither reads the other's findings: agents of this project's own with fresh context, and a Codex session the owner starts.
  - The Codex session works in the worktree `C:\dev\path.ux-uxmodel-pressure-codex`, on the branch `uxmodel-pressure-codex`. The branch is `master` with the commits of `uxmodel-trace-rules` on top, so the plan and the code it describes are in one tree.
  - Its report is documentation/plans/2026-12-04-ux-model-pressure-test-codex.md in that worktree, and its probes are under tests/uxmodel/pressure/. Neither is committed by the session.
  - The project's own test is done: three agents, 23 probes on the branch `uxmodel-trace-rules`, and the record [2026-12-04-ux-model-pressure-test.md](2026-12-04-ux-model-pressure-test.md). Nine of the seventeen claims were falsified and eight weakened. The Codex session's test is done too: 37 probes, now on the same branch, and its report on the branch `uxmodel-pressure-codex`.
- [x] F3. Fold the results into the plan and into this list.
  - Done 2026-12-04. Each claim in section 10 carries the verdicts, each statement a test found false is marked **Pressure test** where it stands, questions 33 to 36 are new, and group I below holds the faults.
  - Both tests falsified seven of the seventeen claims, and none survived both. The design itself is not revised.

### I. Faults the pressure test found

Each has a probe on the branch `uxmodel-trace-rules` that pins the fault, so a fix turns the probe into a regression test. Letters and numbers such as A1 and D4 are findings in [the record](2026-12-04-ux-model-pressure-test.md).

- [x] I0. **Owner:** say whether these are fixed now on the mock, before stage 4 of the paint app plan, and whether questions 33 to 36 are answered before or after it.
  - Decided 2026-12-04: the faults are fixed now. Question 36 is answered now (a trace marks its gaps), and questions 33 to 35 wait for the paint app's mobile rules.
- [x] I1. False proofs (A1, D1, D2): a keymap condition that can never hold, a route behind a machine that takes every press, variant values in the solver's domains, a named string that equals a stand-in, a negative `atLeast`, and proofs that some state exists where sub-kinds share a universe. B2 and B4 are the wider tasks.
- [x] I2. False violations (A2, D3, D5): a row that an earlier row always takes, a counterexample no value can have, the blame on a coded check for a closed precondition, and `ensures` at an input with no mark. B3 covers the replay.
- [x] I3. Proofs that stand (A3, D7): a definition that a snapshot contradicts, an invariant broken before the first input, `quiet-press`, a machine id with a colon, and a profile's assumptions.
- [x] I4. Results with nothing tested (A5, D4, D6, C6): values missing from a trace, an empty trace, a command with no declared writes, and a `press-covered` rule whose condition can never hold.
- [x] I5. Changes not seen (A5): `canonical` sorting an ordered set inside another value, and the mock host's `copy` of an iterable class.
- [x] I6. Ids (D12): two families that give the same ids, and a `#` inside a command key.
- [x] I7. The `enabled` rule reads the node's own flag, as 3.5 says it does (D8).
- [x] I8. The move to touch: a waiver written for desktop, and a rule that the move leaves with nothing to test (C6).
- [x] I9. A `custom` rule is given the snapshot and the trace (D14).
- [x] I10. Two faults in path.ux itself, apart from the model: a menu row's `StdUXMeta` record reads `disabled` while the menu writes `_disabled` (D9), and a binding whose only modifier is Meta never fires (B2). Decided by the owner on 2026-12-04: fix them now, on the branch `fix-menu-meta-and-meta-key`.
  - Done 2026-12-04 on the branch `fix-menu-meta-and-meta-key`, in the worktree ../path.ux-fix-menu-meta-and-meta-key, with the same branch in `scripts/path-controller`. Landed on `master` on 2026-12-05, after `paint-app`, with the two probes that pinned the old behaviour changed to expect the fixed one.
  - The Meta fault was wider than the record says: no binding that names Meta ever ran, with or without another modifier.
  - Two probes on `uxmodel-trace-rules` pin these faults (the Meta test in tests/uxmodel/pressure-claude/b/keymap.test.ts, and H4 in tests/uxmodel/pressure/host.pressure.test.ts). Each has to assert the fixed behaviour once that branch is rebased over this one.
- [x] I12. **Owner:** three faults are left after three rounds of fixes, and each depends on what a host does ([the record of the fixes](2026-12-05-ux-model-checker-fixes.md), K1 to K3): a key row out of a machine's start state, a machine that an earlier one always shadows, and a click elsewhere during a gesture.
- I1 to I9, B2 to B4 and H6 were done on 2026-12-05 on the branch `uxmodel-trace-rules`, in three rounds, each reviewed by an agent that did not see the fix being made. The record of the fixes holds what each round did, what the reviews measured and what the fixes cost.
- [x] I13. Build the three decisions of I12 on `uxmodel-trace-rules`: the `exclusive-gesture` assumption, the `command:<id>` start row with key rows out of a start state rejected, and shadowed rows under `machines-sound`. Decided 2026-12-05; the record of the fixes holds each decision.
- [ ] I11. Split 2026-12-03-ux-model-language-core.md, which the corrections brought to 34.5 KB.

### J. What stage 4 of the paint app left open in the checker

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

### G. Deferred

No task here is scheduled. Each is named in the plan as deferred or untested.

- [ ] G1. 3D workflows: spaces, anchor families, hit layers, sampling (section 5).
- [ ] G2. A mode stored on each object, and gizmos that objects own (question 5).
- [ ] G3. A fixture tier, only if formal checks prove not to be enough (question 11).
- [ ] G4. Library protocols other than `Selection` (section 4).
- [ ] G5. Checks in section 7's table that were not built and are not 3D: hover resolving the same as a click, and duplicate selection stores across several views of one scene.
- [ ] G6. The pointer order among gizmos, a mode and navigation (3.6, question 15).

### H. Housekeeping

- [ ] H1. Commit the split of the plan and this list.
- [ ] H2. Fold what is still current in resume.md (repository root, untracked) into the plan files, and delete it. It predates the prototype.
- [ ] H3. **Owner:** remove the worktree at `C:\dev\path.ux-uxmodel-prototype` and the branch `uxmodel-prototype`, which are landed and still on disk.
  - The worktree now holds the branch `uxmodel-trace-rules` (B1), so it stays until that branch lands.
- [x] H7. Land `uxmodel-trace-rules` on `master`. It changes scripts/uxmodel and tests/uxmodel only. Decided by the owner on 2026-12-04: not before the pressure test is folded in (F3). Decided on 2026-12-05: it lands after the last round of fixes, with no further review ([the record of the fixes](2026-12-05-ux-model-checker-fixes.md)). Landed 2026-12-05 by fast-forward, 60 commits, not pushed.
- [ ] H4. **Owner:** push `master` again once H1 is committed.
- [ ] H5. Run the plan's own formatting and prose checks after each change (`pnpm run format:check`, `pnpm run lint:prose`).
- [x] H6. Split scripts/uxmodel/check.ts, which is 38 KB. The file-size rule being added to CLAUDE.md sets the limit for a source file at 35 KB.
