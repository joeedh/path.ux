# UX model checker: fixing what the pressure test found

Status: **done and landed on `master` on 2026-12-05 (not pushed).** Five rounds of fixes, each of the first four followed by a review that did not see the fix being made. The owner decided that the reviews stop before the fifth. Date: 2026-12-05.

- This is the record of group I in [the task list](ux-model-lint-tasklist.md).
- [The pressure test record](2026-12-04-ux-model-pressure-test.md) holds the faults the work began from.
- The work was done on the branch `uxmodel-trace-rules`, 60 commits, in the worktree ../path.ux-uxmodel-prototype.
- 311 tests pass in tests/uxmodel, and 1611 in the whole repository. Typecheck and eslint are clean.

## What was done

| Step    | What it did                                                                                | What its review found                                          |
| ------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Round 1 | Fixed the nine groups of faults from the two pressure tests, and split check.ts            | 15 faults, one of them made by the round                       |
| Round 2 | Fixed those 15                                                                             | 9 faults, 5 of them in the checks over machines                |
| Round 3 | Replaced the checks over machines with one analysis that follows paths, and fixed the rest | No wrong claim in the analysis; 4 faults at its edges, 1 fixed |

- Each fault had a probe that pinned the wrong output. Each fix changed the probe to assert the right output and kept its scenario. No review found a probe weakened.
- The probes are in tests/uxmodel/pressure, pressure-claude, pressure-review, pressure-review2 and pressure-review3.
- The rule for every fix: `proved` and `violated` are claims and must not be wrong, `observed` means something was tested, and a question the checker cannot decide is `unverified`.

## What the reviews measured

- **The solver against an evaluator written apart from it.** A generated search of 1500 cases gave 163 wrong answers before round 1, 4 after it and none after round 2. A second search with chained assumptions also gave none.
- **The machine analysis against a simulator written apart from it.** The third review ran 1600 random pairs of machines on one surface, about 30,000 verdicts. Every contradiction came from the two faults listed below under "left".
- **No result on the two mock apps became `unverified`** in rounds 2 and 3. Their printed views did not change.

## What the fixes cost

- The solver answers "unknown" more often: 36% of generated implications, up from 13%, and 15% of existence questions, up from 1%. Most of the new unknowns are sets of variant values, which the solver cannot model.
- About 9% of machine verdicts on random machines are undecided, and 29% of the answers to "does the command's requirement hold when this row fires".

## What changed in the language

- A machine declares what each handler writes (`MachineDef.writes`). A handler that is not listed may write anything, and a fact about state does not survive it.
- A waiver names the profiles it was judged for. One carried to touch excuses nothing until it is judged again.
- A `custom` rule is given the snapshot and the trace, and says which tier its result came from.
- A family pattern holds exactly one wildcard.
- Sub-kinds with no common descendant share no element.
- Two new subjects of findings: a profile's assumptions (`profile:<name>`), tested against the facts of each input, and a handler's declared writes (`handler-writes:<machine>.<handler>`), tested against the trace. A proof that used either is withdrawn when the trace breaks it.
- A value missing from a snapshot or a trace decides nothing. This holds for trace rules, the conformance checks, invariants, definitions and the `enabled` rule. Question 36 decided the same thing for a real recorder.

## Left, each with a probe that still pins it

- **K1. A key row out of a machine's start state.** The checker treats the row as able to fire. The mock host sends a key to a machine only while it is away from its start state, so the row never fires. This gave a false `violated` and a false `proved` route.
- **K2. A machine that an earlier machine on its surface always shadows.** `machines-sound` reports it `proved`, with every state reachable, as a statement about the table. On that surface the machine never leaves its start state. The route check already says so.
- **K3. A click elsewhere during a gesture.** The analysis assumes that only the gesture's rows write state while the machine is away from its start state. The mock host lets a toolbar click through during a gesture, so a guard proved at release can be false. A trace of that sequence does not withdraw the proof.

All three are about what a host does, and the answer for the mock should follow what path.ux does.

## Decided by the owner on 2026-12-05

- **K1: a key does not start a machine. A command does.**
  - A key row out of a machine's start state is a mistake in the model, and the checker rejects it.
  - A machine may have a start row on a command, written `command:<id>`. The key is bound in a keymap to that command, so the checks for dead, shadowed and borrowed keys apply to it unchanged.
  - The command may be a tool macro. In path.ux a `ToolMacro` subclass can declare its own toolpath, and a macro is modal when one of its members is. To the model it is one command with one id, and its declared writes cover all its members.
  - The row fires when the command runs, so a gesture can be reached by whatever reaches the command: a key, a button or a menu row. The command's `requires` holds as the gesture begins, apart from what the command writes.
  - On path.ux the recorder takes the row when the modal tool starts.
- **K2: `machines-sound` is a claim about the app.** A row that no surface ever delivers, because an earlier machine always takes its event, is `violated` and names that machine. A row shadowed only in some states is live. A machine shadowed on one of two surfaces is not reported. Where the checker cannot decide, the row is `unverified`.
- **K3: gesture exclusivity is a named assumption.** Every result that rests on a fact carried from one event to a later one lists `exclusive-gesture:<machine>`. A trace tests it: an input taken by something else while the machine is away from its start state, which changes state, breaks the assumption and withdraws those results. The mock host keeps letting a toolbar click through, so that a trace can show it.

## Building the three decisions

- All three are built, with the probes K1 to K3 turned into regression tests.
- Two more things came with them:
  - A machine stays where it is at a recorded input that it took with no row matched. A pointer move during a drag is the usual case, and without this rule almost every recorded drag left `exclusive-gesture` as `unverified`.
  - A row on `command:<id>` may not read a pointer fact, since a command has no pointer event.
- The mock host starts at most one machine on a command: the first idle one. A command run by a machine's own row starts no other machine.

**The review of the three decisions found five wrong claims.** Shadowed rows, exclusivity and most of the command start row held. All five are fixed, each with its probe (tests/uxmodel/pressure-review4).

| Fault                                                                                  | Fix                                                                                 |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A row behind a start row that may never fire was said to fire                          | A path is no surer than its least sure row                                          |
| The trace check read the guard of a `command:` row after the row's own handler had run | Where the handler may have changed what the guard reads, that input is not compared |
| A command's declared writes were trusted, and a trace that broke them withdrew nothing | Results list `command-writes:<id>`, and a trace that breaks it withdraws them       |
| One machine on two surfaces was followed as one                                        | A recorded step names its surface, and each copy is followed apart                  |
| A start row on an event no host sends was treated as able to fire                      | An unknown event never fires                                                        |

- The third and the fifth were there before the decisions. Command start rows made the third matter more, since every command that starts a machine now carries facts into it.
- `command-writes:<id>` is listed for each machine as a whole, so some results list it that did not need it. That loses results and makes none wrong.
- **The simulator is no longer written apart from the code for command start rows.** The agent that built them also extended it, from the same notes on the host. It still agrees with the real host on each rule the review checked. It does not cover button and menu routes, several surfaces, touch, or a command that writes more than it declares.

## Where the reviews stop

- The review of the five fixes found four more wrong claims and three results that could be decided and were not (tests/uxmodel/pressure-review5). All seven are fixed.
- Five reviews found 15, 9, 4, 5 and 4 wrong claims. The count did not fall to none.
- The faults moved. The first rounds found them in the solver and in the analysis of machines, and both have held in every review since. The later ones are in the checks over a trace, on cases the mock host hardly produces: one machine on two surfaces, a trace edited by hand, an event spelled wrongly.
- Each addition opened a few: command start rows, following each copy of a machine, and `command-writes`.
- **Decided by the owner on 2026-12-05: the reviews stop after this round of fixes.** The branch lands with every probe as a regression test, and the work moves to stage 4 of the paint app plan.
- The risk that is accepted: a few wrong claims may be left in the checks over a trace. Those checks are rebuilt when the real recorder is built (task C11), and the paint app's rules will run the checker on real cases.
- The last round of fixes is not reviewed. The agent that made it names three things that can still be wrong:
  - A trace rule written by a user, with a pattern over steps, takes a step on a surface the model does not list as a new copy of the machine.
  - A violation does not list the invariants it rests on, so one that needs an invariant to rule out a rival machine is not withdrawn when a trace breaks that invariant.
  - `handler-writes` is listed broadly on route and `quiet-press` results. That can withdraw a result that did not need it, and makes none wrong.

## Known limits that are not faults

- The analysis treats the facts of an event as free of state. A host whose facts depend on state could give a witness that pairs values which never occur together.
- A refused command is assumed to write nothing outside what it declares. The `quiet-refusal` rule tests that.
- A row that needs a loop taken once before it can fire is `unverified`, since the search for a firing path never visits a state twice.
- Some results that could be decided are left `unverified`: `or(true, missing)`, a press handler declared to write nothing under `quiet-press`, and a disabled node that two families of one command can both name.
