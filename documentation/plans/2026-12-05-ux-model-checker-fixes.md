# UX model checker: fixing what the pressure test found

Status: **three rounds of fixes done on the branch `uxmodel-trace-rules`, each followed by a review that did not see the fix being made. Three faults were left, the owner decided all three on 2026-12-05, and the work for them is in progress.** Date: 2026-12-05.

- This is the record of group I in [the task list](ux-model-lint-tasklist.md).
- [The pressure test record](2026-12-04-ux-model-pressure-test.md) holds the faults the work began from.
- Nothing here is on `master`. The branch is 32 commits past the Codex probes, in the worktree ../path.ux-uxmodel-prototype.
- 259 tests pass in tests/uxmodel. Typecheck and eslint are clean.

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

## Known limits that are not faults

- The analysis treats the facts of an event as free of state. A host whose facts depend on state could give a witness that pairs values which never occur together.
- A refused command is assumed to write nothing outside what it declares. The `quiet-refusal` rule tests that.
- A row that needs a loop taken once before it can fire is `unverified`, since the search for a firing path never visits a state twice.
- Some results that could be decided are left `unverified`: `or(true, missing)`, a press handler declared to write nothing under `quiet-press`, and a disabled node that two families of one command can both name.
