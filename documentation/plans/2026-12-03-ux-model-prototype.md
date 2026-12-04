# UX model prototype run

Date: 2026-12-03. Branch `uxmodel-prototype`, in a sibling worktree.
Design under test: [the UX model language plan](2026-12-03-ux-model-language.md).

## Purpose

- Build the smallest system that lets the open questions in the language plan be answered by experiment.
- The end goal the prototype is judged against is the ability to write UX interaction linters that enforce consistent behaviour.
- Client code that defines UX model data has to be easy to read. A reader should be able to answer some UX model questions from the frontend code alone. The formal model is extracted at runtime.

## Ground rules for this run (owner, 2026-12-03)

- No pressure tests. The rule was taken out of the worktree's CLAUDE.md for the run and put back before the branch landed, so it never left master.
- Three code reviews of the worktree by an agent, at points chosen during the run.
- One mobile test: a mock app's rules are transformed into a mobile-friendly form, the app is copied, and the copy's UX is changed until it meets the new rules.
- Mock apps only. The prototype does not touch path.ux's widgets.

## Layout

- scripts/uxmodel holds the language, the model, the checker and the emitter. It imports nothing from the rest of path.ux and nothing from the DOM, and the `pathux` barrel does not export it.
- scripts/uxmodel/mockhost holds a small headless UI toolkit that stands in for path.ux: editors, containers, tools, keymaps and pointer handling. Its registering calls both install behaviour and record the model.
- scripts/uxmodel/mockapps holds the mock applications.
- tests/uxmodel holds the vitest suites.

## Stages

Status values: `todo`, `in progress`, `done`.

### Stage 0: worktree — done

- Sibling worktree created, submodule initialised, dependencies installed.
- Pressure-test rule removed from the worktree's CLAUDE.md for the length of the run.

### Stage 1: minimum viable implementation — done

- State types, state sources and the closed predicate language, with evaluation and a text form.
- A model registry: declared scopes, nodes keyed by what they do, tools, routes, keymap chains.
- The mock host, with tool buttons that disable from `canRun`.
- One mock app: a diagram editor with a canvas and an outline that share one selection.
- A protocol mechanism and a first `Selection` protocol.
- A checker with a first handful of lint rules, held as data.
- A canonical text emission of the schema, the rule set and a snapshot.
- **Review 1** follows this stage.

What the stage showed:

- **A small solver makes the checks formal.** It enumerates the abstract states of the terms that two predicates mention, and so proves or refutes an implication between them. A refutation comes with the state that breaks it.
- **Invariants do two jobs.** A protocol's invariant is tested on every snapshot, and it is also an assumption for static proofs. The guarantee "Select All is offered whenever something is selected" is refuted on the tool's precondition alone and proved once `Selection` contributes "the selection is within the shapes".
- **The checker needed a fourth result.** `proved` means true in every state. `observed` means true of the snapshot supplied, which is weaker. The language plan has only `proved`, `violated` and `unverified`.
- **The predicate language needed containment and membership between two pieces of state.** The language plan lists both; the first cut here had left them out, and neither Selection invariant could be written without them.
- **Most of the schema is declared at module level.** State, tools and keymaps are constants, so the code reads as a list of declarations. Nodes and state readers still need an editor instance.
- **The linter found three real faults in the first mock app without being aimed at them.** Stop Drawing, Place Shape and Save are reachable only by a hotkey.
- **Two things to revisit.** Two editors that share one selection each contribute the same invariant, so it is reported twice. A hotkey in the screen keymap needed a scope of its own to be recorded against.

### Stage 2: experiments on the open questions — done

Each experiment records what was built, what was observed and what it says about the question.

| Id  | Question in the language plan           | Experiment                                                                                                                                          |
| --- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| X1  | 13, state with no datapath              | Back one source with a watch and one with a bare accessor. Validate declared types at snapshot time. See what static checks lose.                   |
| X2  | 16, selection over several kinds        | Model a node-and-link selection twice: once over a sum of kinds, once as two instances with clearing rules. Compare what the lints can say.         |
| X3  | 18, formal preconditions                | Give tools a closed `requires` predicate and derive `canRun` from it. Count which `require enabled when P` guarantees become provable.              |
| X4  | 14, uncovered handlers                  | Define coverage by declaration. Lint for a pointer surface with no machine over it. List what stays invisible.                                      |
| X5  | 15, input precedence                    | Check shadowed hotkeys over the ordered keymap chain, with mode keymaps that apply only in some states, the two fallbacks and a focused text input. |
| X6  | 3.6, machines                           | Declare a pick machine that also drives the mock gesture. Check determinism, coverage of press targets and cancel. Check a trace against it.        |
| X7  | 3.4, anchor additions                   | Implement the resolution query over a snapshot, with a static anchor map for what is not drawn.                                                     |
| X8  | 1, surface syntax; the readability goal | Ask an agent UX questions with only the frontend code, and again with only the emitted text. Compare both with the extracted model.                 |
| X9  | 17, the library split                   | Write a second mock app whose host defines its own protocols outside the library. Record anything the core had to learn about the host's domain.    |

- **Review 2** follows this stage.
- Every experiment is done. Each has tests in tests/uxmodel/experiments.test.ts, except X8 (two reading agents) and X9 (tests/uxmodel/notes.test.ts). The results are under Findings.

### Stage 3: the mobile test — done

- Take the diagram editor's rule set and transform it into a mobile-friendly form. Record which rules translate mechanically, which need judgement and which are new.
- Copy the mock app and run the transformed rules against the copy.
- Change the copy's UX until the rules pass. Record each change and the finding that asked for it.
- **Review 3** follows this stage.
- Done. The transformation is scripts/uxmodel/transform.ts, the reworked copy is scripts/uxmodel/mockapps/diagram_touch.ts, and tests/uxmodel/mobile.test.ts holds both. The results are under Findings.

### Stage 4: write-up — done

- Findings for each experiment are written into this file.
- Decisions the findings support are proposed in the language plan, each marked as a proposal.
- Done. The proposals were written as section 12 of the language plan. Stage 5 has since moved them into its body.

### Stage 5: apply the lessons to the language plan — done

- The owner asked for the lessons to be applied to the language plan.
- Sections 0 to 10 of the language plan now carry them, each marked _prototype_. Input profiles became its section 3.8.
- Its section 12 is now a record: where each lesson went, what the reviews found and the limits of the evidence.
- Its open questions 19 to 26 are the ones this run raised and did not answer.

## Reviews

### Review 1, after stage 1

An agent reviewed the stage 1 commit and reported thirteen findings. All were fixed, and each fix that changes behaviour has a regression test.

- **The solver could report a false proof.** The number of stand-in elements in a universe depended on the order of the atoms, and each kind had a universe of its own, so a reference to a sub-kind could never be a member of a set of its parent kind. The universe is now sized by a stated argument: any real state can be cut down to the named constants plus one witness for each thing an atom can demand. Every kind now shares its root kind's universe. Review 2 found one more false proof of this sort, described below.
- **The dead-binding check compared bindings in pairs.** A binding hidden by two conditional keymaps that cover every state between them went unreported. The check now asks whether the later condition implies the union of the earlier ones.
- **A proof could be vacuous, or rest on an untested invariant, without saying so.** A rule whose condition can never hold is now `unverified`. A proof names the invariants it rests on, and is withdrawn when the evidence breaks one of them. Review 2 found that only guarantees about enabled state did this, and every rule kind that uses the solver does now.
- **A protocol's route rules ignored scope.** An editor passed because another editor had a button for the same command. Route rules that come from a claim now count only routes a user can take from the claiming editor.
- **The model and the host could disagree.** Two tools with one id overwrote each other silently, a menu opener was recorded and could not be pressed, and the host re-read an editor's keymap list on every key while the model had recorded it once.
- **Smaller fixes.** A solver that gives up now produces `unverified` in place of a pass, a claim with a missing kind produces a finding in place of an exception, and `valid-state` says that it tested nothing when no snapshot was supplied.
- **Design points taken forward.** Rule kinds are a closed union that three modules switch on. A matched key binding takes the key even when its command refuses, and the model now states that as a host fact.

### Review 2, after stage 2

An agent reviewed the stage 2 commit. Its findings are fixed except the one listed last, and tests/uxmodel/review2.test.ts holds a regression test for each fix that changes behaviour.

- **The solver could still report a false proof, in two ways.**
  - All scalar terms of one universe shared a single stand-in element, so "x is in S" appeared to imply "y is in S". Each scalar term now gets an element of its own.
  - A string term tested for membership in a set of an enum never took the enum's values. The solver now answers `unknown` when the two sides of a membership test hold different types.
- **Invariants that contradict each other proved every guarantee.** Each invariant is now tested against the others over the same state, and one that cannot hold with them is a violation.
- **Only guarantees about enabled state recorded what they rested on.** Proofs about routes, key bindings, machines and press coverage also use invariants, and they stayed proved after a snapshot broke one. Every such proof now lists the invariants that share state with the predicates it used. The list can include an invariant the proof did not need, so a proof may be withdrawn that could have stood.
- **A hotkey counted as a route even when an earlier keymap always took the key.** One rule called the command reachable while another reported that the binding could never run. A dead binding is no longer a route.
- **The trace checks missed three things.**
  - A derived state was reported as a stray write whenever a tool wrote the state it is defined over.
  - The host copied state one level deep, so a value changed in place looked unchanged.
  - Nested values were spelled in a way that made different values look equal.
- **The host disagreed with its own notes in two places.** A gesture under way on one surface did not stop a press on another. A key pressed during a gesture was matched without the facts of the pointer event, while the static check assumed those facts were available.
- **The diagram editor restored stale positions.** Pressing a shape and then Escape moved it back to where an earlier, finished drag had started. No check reported it, because a shape's position is not state the model declares. The app is fixed, and X6 now states the limit.
- **Smaller fixes.**
  - A waiver for a rule the checker supplies itself is now reported when it is stale.
  - Two claims of one protocol in one editor no longer overwrite each other when their keys are compared.
  - A restoring row no longer compares against the start of an earlier gesture.
- **Left as it is.** A counterexample from the solver leaves out the assumptions that share no state with the question, so the state it prints may be incomplete. This cannot produce a wrong proof.
- **Claims corrected in this plan.** X5 said a host that dispatches in the wrong order is caught, and X6 said a cancel that fails to restore is caught. Both now say what was tested.

### Review 3, after stage 3

An agent reviewed the stage 3 commit against the write-up. It found that the first version of the mobile test claimed more than it showed. The checker, the transformation, the copy and the write-up were all reworked, and tests/uxmodel/review3.test.ts and tests/uxmodel/mobile.test.ts hold the regression tests.

- **One sentence of the write-up was false.** It said fourteen kept rules reported new faults under touch. Only machine soundness did. The write-up now says so.
- **The copy changed state on the press while its own comment said it did not.** Clearing the selection and placing a shape ran on the press, and a touch the system took away left both in place. No rule saw this, because the cancel check looks only at held states. A rule now forbids a press from changing anything, and the copy commits on release.
- **Rows a platform cannot fire were violations.** That forced the copy to delete its Escape rows, so it stopped serving a keyboard, and the claim that one model serves both rule sets held only for the unchanged app. Such rows are now counted and not reported. What a platform loses through them is reported.
- **The transformation could lower a demand.** A desktop minimum of 48 became 44. It now keeps the larger value, and the same holds for the toolbar limit.
- **Two entries of the transformation log were misleading.**
  - Removing the hotkey from a route rule did nothing the profile had not already done. Route rules are now kept as written.
  - The rule about a common kind of route is much weaker than the rule about a common key that it replaces. It was logged as a mechanical change and is now handed to a person.
- **A long press left the finger down with no machine holding it.** The following move, release and cancel did nothing, and the change made at the long press could not be called off. A long press now enters a held state.
- **A menu row counted as a route when nothing opened its menu.** A route by button or menu now needs every popup on the way to have an opener.
- **A control with no declared size was skipped silently.** It is now `unverified`.
- **Limits recorded and not fixed.** Sizes are declared and not measured, the toolbar limit counts one role, and a profile constrains facts by name. All three are under "What the rules did not catch".

## Findings

### X1, question 13: state with no datapath

- A state source needs three things from the host: a declared type, a reader, and whether changes are announced. That is option B from the discussion of question 13, and nothing else was needed to register state that has no datapath.
- A snapshot validates every value against its declared type. A wrong value is a finding in its own right, since every check that reads it is meaningless.
- **A source declared as watched is checked against that declaration.** The trace records which watchers were told during each input. A watched source that changed without telling them is a violation. A polled source cannot fail this way, so marking a source as watched is a claim the checker tests.
- **No proof can go through state that an accessor computes.** The guarantee "Clear is offered whenever there are items" is refuted when `hasItems` is an accessor, because the solver must treat it as free.
- **Declaring the same state as a closed predicate closes the hole.** With `derive(hasItems, nonEmpty(items))` the host computes the value from the predicate, and the same guarantee is proved, with the definition named as what the proof rests on. The notes app uses this for `page.writing`.
- Proposal: keep both forms. An accessor with declared reads is the escape, and a closed definition is the form to prefer.

### X2, question 16: a selection over several kinds

- **Two claims, one for each kind, keep preconditions closed.** "Delete Nodes needs a selected node" is `nonEmpty(nodes)`, the guarantee is proved, and "one kind at a time" is an ordinary invariant between the two sets. This needed one addition, a label that tells two claims of one protocol in one editor apart.
- **One claim over the parent kind pushes the same precondition into opaque code.** The predicate language has no test for the kind of a member, so the tool has to decide in code and the guarantee stays unverified.
- The solver handles a parent kind soundly: a reference to a sub-kind ranges over its root kind's universe. A refutation that depends on two sub-kinds being disjoint can be spurious, since the abstraction does not know they are disjoint.
- Proposal: model a selection over several kinds as one claim for each kind, and do not add a kind test to the predicate language yet.

### X3, question 18: formal preconditions

- A tool states a closed `requires` and the host derives its refusal from it. In the diagram app three of four guarantees are proved with no running app, and the fourth, over Paste's coded check, is `unverified` until a snapshot reaches a state the rule speaks about.
- **A row of a machine that runs a command is checked against that command's precondition.** A probe whose row runs a command with an unmet precondition is reported with the state that breaks it. The diagram's pick machine clears the selection on a press on empty canvas, and that row carries a guard that mixes a pointer fact with state, because Select None refuses when nothing is selected.
- **An opaque check can still be tested for honesty.** The trace records every command's answer before and after each input. An opaque check whose answer flips while none of its declared reads changed has an undeclared read.
- **A command can declare what it writes.** A trace then catches a command that changed something else. Most tools in the diagram app declare their writes in one line.
- Proposal: adopt closed preconditions as the default, keep the coded check with declared reads as the escape, and add declared writes.

### X4, question 14: uncovered handlers

- **Coverage is defined by declaration.** A pointer surface responds only through declared machines. `surfaces-declared` reports a surface with no machine as a violation, and a surface with a handler in plain code as `unverified`.
- **Every press is either handled or ignored by a declared row.** `press-covered` asks the solver for a press that no row takes, and reports its facts. Doing nothing has to be written down as a row with no effect, and the diagram app has two such rows.
- **What stays invisible statically shows up in a trace.** State that changed during an input nothing declared took is a violation. State that changed between two inputs is a violation. State that changed inside a registered plain-code handler is `unverified`, with the paths that changed.
- What no tier sees: code that changes only state the model was never told about.

### X5, question 15: input precedence

- **The model states the whole key order for each editor.** A focused text input, then a gesture in progress, then the editor's keymaps, then the screen keymap, then other editors when that fallback is on. `resolveKey` answers who takes a key in a given state from the model alone.
- **Shadowing is decided over that order with the solver**, including keymaps that apply only in some states. A binding hidden by two conditional keymaps that between them cover every state is found.
- **The other-editors fallback is a separate rule.** `no-borrowed-keys` reports each key that, pressed in one editor, runs another editor's binding.
- **A trace is checked against the declared order.** For every recorded key the model's answer has to match what the host did. The test for this edits a recorded trace so that it names the wrong keymap. No test runs a host that really dispatches in another order.
- How a mode departs from the editor's pointer order was left open by the owner. In the prototype a mode contributes a machine with a condition, listed before the editor's own machine. The diagram's drawing tool works this way and nothing else was needed.

### X6: machines

- A machine is a table of rows that the host both runs and records. Static checks under a profile: rows an earlier row always takes, states nothing leads to, states with no way back, held states with no restoring exit, commands no row can run, and rows that can fire while their command refuses.
- **A machine away from its start state owns the pointer and the keyboard.** Escape during a drag goes to the machine and never to a keymap. The model states this as a host fact.
- **A trace is checked against the table.** Each recorded step has to be the first row that matches the recorded facts. A row marked as restoring has to leave declared state as it was when the machine left its start state, and a cancel that leaves declared state changed is reported. State the model does not declare is outside this check, which is how the diagram editor's own cancel went wrong unnoticed (Review 2).
- A row's handler is a name. The model knows when it runs and nothing about what it does, which the readability test below also ran into.

### X7: anchors

- `resolveAnchor` looks an id up in a snapshot and returns one of six outcomes: ready, disabled with the refusal, closed with the controls to press in order, unreachable, no such member, or unknown with the scopes where the same key now lives.
- `anchorMap` lists every anchor and how to reach it with no running app, including a family of rows as one pattern.
- A popup that no declared control opens is reported as a fault in the model.
- This needed two additions to the model: a node records the popup it opens, and a family of nodes is declared once over a set in state.

### X8: the readability goal

Two agents answered the same fifteen questions about the diagram editor. One read only the app's frontend file, the other only the emitted text.

| Reader        | Correct | Answers marked as guesses | Wrong |
| ------------- | ------- | ------------------------- | ----- |
| Frontend code | 14      | 6                         | 1     |
| Emitted text  | 15      | 5                         | 0     |

- **The frontend code answers what the app declares.** Which commands have no shortcut, what a press on empty canvas does, when a command refuses, what a row of a machine does: all answered from the file and marked as stated.
- **Every guess by the code reader was about the host.** Whether a focused field takes keys, whether a gesture outranks a keymap, whether the screen keymap applies in every editor, which of two machines goes first. The one wrong answer was that R starts a drawing tool in the middle of a drag.
- **The emitted text states those host facts**, so its reader got them right. Its guesses were about what a named handler does and what a refused key press does next.
- Two changes came out of this. A bare `true` argument became `{ watched: true }`, and the model now carries the host's dispatch facts as plain sentences, which the emitted text prints.
- Proposal: the surface syntax can stay plain TypeScript declarations at module level. A reader needs the host's dispatch order once, and it belongs in the toolkit's documentation and in every emitted model.

### X9, question 17: the library split

- The notes app defines three protocols of its own (`Clipboard`, `Modal`, `Searchable`) with the same API the library's `Selection` uses, and the checker holds it to them and to the house rules alike.
- **The core learned nothing about notes.** No kind, state or command of the app is named outside the app's two files.
- **The core did have to grow a general escape.** Two obligations could not be written with the existing rule kinds: "Escape runs this command here" and "this editor holds a node with this role". They are `custom` rules, written as code over the model. A custom rule prints its own sentence and cannot be transformed.
- A protocol slot states one exact type. `Modal` wanted "any variant" for its mode and got a derived boolean instead, which worked and is arguably clearer.
- Proposal: the core holds the mechanism and a short list of protocols any office app would claim. `Selection` is the only one the prototype needed there.

### The mobile test

The rule set of the diagram editor was moved to touch input with no keyboard, and a copy of the app was reworked until it passed. Review 3 found faults in the first version of this test. This section describes the test as it stands after those fixes, and the Reviews section says what changed.

**How the rule set was transformed.** `toTouch` goes through the rules one at a time and logs what it did to each. The checked-in log is tests/uxmodel/views/diagram.touch-before.txt.

| What happened             | Rules | Which                                                                                                                      |
| ------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------- |
| Kept as written           | 18    | Invariants, guarantees about enabled state, route rules, unique keys, declared surfaces, press coverage, machine soundness |
| Changed by a fixed recipe | 1     | The minimum target size grows from 20 to 44                                                                                |
| Dropped                   | 2     | The two rules that speak only about key bindings                                                                           |
| Handed to a person        | 2     | "The same key in every editor" becomes "the same kind of route in every editor", which asks for less                       |
| Added                     | 2     | How many tool buttons fit in one editor, and that a press alone changes nothing                                            |

- For the notes app three more rules go to a person: both custom rules, and a route rule that named only a hotkey.
- **The profile does most of the work.** A profile says which events a platform lacks and what holds of every event's facts. Touch lacks key events, hover and the wheel, has one button and has no modifier keys. A route rule is kept as written, hotkey included, because under the touch profile a hotkey is no longer a route.
- Of the 18 kept rules, only machine soundness reports anything new for this app.
- **A row the platform cannot fire is not a fault.** The checker counts such rows and reports what the platform loses through them: a handler no row can run any longer, and a held state with no restoring exit.
- **Rules held as data are what made the recipe possible.** The two custom rules of the notes app are code, so the transformation can only flag them.
- The transformation never lowers a demand. A desktop rule that already asks for 48 pixels keeps 48.
- The standard pointer facts (button and modifiers) had to move into the library, since a profile that speaks about them has to mean the same thing in every app.

**What the unchanged app failed.** 28 violations, of five kinds:

- 21 controls are smaller than 44 pixels.
- The canvas toolbar holds six buttons and five fit.
- Both held states of the pick machine can be cancelled only with Escape, so on touch nothing restores a drag.
- Two behaviours are lost. Shift-press was the only way to add to the selection, and Escape was the only way to put a drag back.
- Two presses commit at once: placing a shape, and clearing the selection on empty space. A trace adds a third, since pressing a shape changes the selection before the pointer lifts.

**What changed in the copy**, each with the finding that asked for it:

| Change                                                                                              | Asked for by                               |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Every toolbar, menu, text field and outline row declares a size of 48                               | The minimum target size                    |
| The two drawing tools move from the toolbar into a Draw menu, and Stop Drawing stays on the toolbar | The toolbar limit                          |
| A long press on a shape adds it to the selection or removes it                                      | The lost behaviour `toggle`                |
| Every held state gains an exit on the system's `cancel` event, which restores                       | A held state with no restoring exit        |
| Letting go over a cancel zone calls a drag off                                                      | The lost behaviour `restore`               |
| A press on a shape only remembers it, and the pick happens on release                               | A press that changes the selection (trace) |
| Clearing the selection and placing a shape happen on release                                        | A press that runs a command                |
| A long press enters a held state of its own, so it can be called off                                | Review 3, since no rule asked for it       |

- Nothing was taken out of the copy. The Escape rows, the row for the other mouse buttons and shift-click are still declared. On touch the checker counts them as seven rows that cannot fire.
- **One model serves both rule sets.** The copy passes the touch rules and the desktop rules. One test drives it by touch alone and another by mouse and keyboard, and both traces conform.
- The copy differs from the original in 82 added and 42 removed lines of about 440. State, tools, preconditions, keymaps and guarantees are untouched.
- The unchanged app still passes the desktop rules.

**What the rules did not catch.**

- **Sizes are declared and nothing measures them.** The 21 size violations come from defaults the mock host chose, and the fix is a declared constant. A real host would report measured sizes in a snapshot. A shape on the canvas is not a node, so no size rule sees the targets a finger presses most.
- **The toolbar limit counts one role.** Moving two tools into a new menu costs nothing under the rule, although the menu's opener takes as much room as a button.
- **A profile binds by name.** The touch profile constrains the library's pointer facts and the standard event names. An app that declares a button fact of its own is not constrained by it. The checker now refuses an event name no host sends. The fact side stays open until the host supplies the pointer facts itself.
- **"The same kind of route" asks for much less than "the same key".** Two editors with unrelated gestures both count as offering the action by gesture. That is why the transformation hands the rule to a person.
- **The rule about cancelling is satisfied by the system event alone.** A user cannot make the system take a touch away. The cancel zone was a design decision the rule allowed and did not require.
- **A press that runs a handler is judged only from a trace.** Without one the finding is `unverified`.
- **A behaviour the model knows only as a handler name is weakly protected.** The checker reports it when every row that carries it becomes inert. Deleting those rows outright would pass. Behaviour worth protecting should be a command, because the rule that every command needs a route would then refuse the deletion.
- **No rule asked for the keymaps to be removed, so the copy keeps them.** A tablet with a keyboard can still use them. A rule set for a phone might forbid them.
- The toolbar limit and the rule that both editors offer Select All the same way pull against each other. Moving Select All into a menu on the canvas alone fixes the first and breaks the second. A probe confirms that the checker reports it, so the drawing tools moved instead.
- A focused text field on touch brings up a keyboard. The profile has no way to say that typing exists while hotkeys do not.
