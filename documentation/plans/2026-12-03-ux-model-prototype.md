# UX model prototype run

Date: 2026-12-03. Branch `uxmodel-prototype`, in a sibling worktree.
Design under test: [the UX model language plan](2026-12-03-ux-model-language.md).

## Purpose

- Build the smallest system that lets the open questions in the language plan be answered by experiment.
- The end goal the prototype is judged against is the ability to write UX interaction linters that enforce consistent behaviour.
- Client code that defines UX model data has to be easy to read. A reader should be able to answer some UX model questions from the frontend code alone. The formal model is extracted at runtime.

## Ground rules for this run (owner, 2026-12-03)

- No pressure tests. The rule is removed from this worktree's CLAUDE.md.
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
- Pressure-test rule removed from CLAUDE.md.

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

### Stage 2: experiments on the open questions — todo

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

### Stage 3: the mobile test — todo

- Take the diagram editor's rule set and transform it into a mobile-friendly form. Record which rules translate mechanically, which need judgement and which are new.
- Copy the mock app and run the transformed rules against the copy.
- Change the copy's UX until the rules pass. Record each change and the finding that asked for it.
- **Review 3** follows this stage.

### Stage 4: write-up — todo

- Findings for each experiment are written into this file.
- Decisions the findings support are proposed in the language plan, each marked as a proposal.

## Findings

Filled in as the stages complete.
