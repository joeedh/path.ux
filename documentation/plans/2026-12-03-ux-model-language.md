# UX model language: a checkable description of a running UX, and how the UX emits it

Status: **draft for discussion. Pressure-tested on 2026-12-04, and not yet revised to answer what the test found.** Date: 2026-12-03.
Grounded against code on 2026-12-03 (section 11). Several assumptions in sections 3 to 6 did not hold.
Revised on 2026-12-03 from a prototype run ([its plan](2026-12-03-ux-model-prototype.md), summarised in section 12). Sections 0 to 10 now carry what the prototype showed, and each such item is marked _prototype_.
The prototype ran against a mock host. An item marked _prototype_ is a design the prototype supports, and none has been shown on a real path.ux widget.
The parts of sections 3 to 6 that the prototype did not reach stand as first drafted, and section 11 still applies to them.
Revised on 2026-12-04: the owner accepted the five findings of an outside review, and each is written into the section it touches (questions 27 to 31). The first experiment that follows from them, a general rule over a trace, is in 3.7 and 12.4.
Pressure-tested on 2026-12-04 by two tests that did not see each other ([the record](2026-12-04-ux-model-pressure-test.md)). Of the seventeen claims in section 10, both tests falsified seven, and none survived both. Each claim carries its verdict, and each statement the tests found false is marked **Pressure test** where it stands. The design is unchanged, and questions 33 to 36 hold what it has to answer.
Revised on 2026-12-21 with what the paint app's mobile rules found: each finding is added to the question it bears on (marked _Paint, stage 7_), and questions 38 to 44 are new.
Builds on: [DCC interaction standards survey](../research/2026-12-03-dcc-interaction-standards-survey.md) (claims tagged [V]/[K]/[?]) and [the owner's sketch](../research/2026-12-03-ux-model-language-sketch.txt) (summarised in section 1).
Partly supersedes [the first draft](2026-12-03-interaction-behaviour-model.md): its engine and closed action lists give way to protocols written in the language (section 4). Its selection, mode and gesture analysis is kept as input to those protocols.
Related: [the authoring-language report](../research/ux-authoring-language.md), [meta tags](../meta_tags.md), Visualnovel `apps/desktop/src/shared/uxmodel.ts` (in `C:/dev/visualnovel`).
The `text` blocks in this plan are **hypothetical** syntax that exists to make semantics concrete. TypeScript marked _prototype_ is the form the prototype's mock apps use.

## Parts

This plan is split across eight files, because one file had grown too large to read or load in one piece.

| Sections   | File                                                                                       | Holds                                                                                |
| ---------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| 0 to 2     | this file                                                                                  | Status, goals, decisions, the reading of the sketch, principles                      |
| 3 to 3.5   | [2026-12-03-ux-model-language-core.md](2026-12-03-ux-model-language-core.md)               | Kinds and state, roles, nodes, anchors, predicates and rules                         |
| 3.6 to 3.8 | [2026-12-03-ux-model-language-core-2.md](2026-12-03-ux-model-language-core-2.md)           | Machines and key order, protocols, input profiles                                    |
| 4 to 5     | [2026-12-03-ux-model-language-library.md](2026-12-03-ux-model-language-library.md)         | The protocol library and its split, and the positions on 3D                          |
| 6 to 8     | [2026-12-03-ux-model-language-emission.md](2026-12-03-ux-model-language-emission.md)       | How UX code emits the model, what can be checked at each tier, and the worked sketch |
| 9 to 10    | [2026-12-03-ux-model-language-questions.md](2026-12-03-ux-model-language-questions.md)     | Questions 1 to 37 with what is decided, and the claims for the pressure test         |
| 9, cont.   | [2026-12-03-ux-model-language-questions-2.md](2026-12-03-ux-model-language-questions-2.md) | Questions 38 to 44, from the paint app's mobile rules                                |
| 11 to 12   | [2026-12-03-ux-model-language-evidence.md](2026-12-03-ux-model-language-evidence.md)       | What the code does today, and where each lesson of the prototype went                |

- Section numbers are shared by all eight files. A reference such as "3.5", "11.1 item 10" or "question 15" means the same thing in every part, and the table says which file holds it.
- The tasks that follow from this plan are in [ux-model-lint-tasklist.md](ux-model-lint-tasklist.md).

## 0. Goals

- **G1. A checkable, generic UX modeling language.**
  - For static analysis and inspection of a _running_ UX. Not for authoring.
  - It must let higher-level constructs (selection systems, modes, tool slots) be defined _in the language_, not be fixed features of it.
  - 3D workflows must fit: unbounded element sets, view-dependent geometry, picking, gizmos.
  - The end it serves is interaction linters, which are rules that enforce consistent behaviour across a UX (owner, 2026-12-03).
- **G2. The UX code emits the language.**
  - Emission is a by-product of writing the UX, not a second description to maintain.
  - Reading the UX code should reasonably tell a human or an LLM what the model says. A reader should be able to answer some questions about the model from the frontend code alone. The formal model is extracted at runtime (owner, 2026-12-03).
- **Non-goals:** an authoring syntax; executing behaviour from the model; replacing path.ux's widgets; any commitment to a schedule or to a host application's roadmap.

- **Decided (owner, 2026-12-03):**
  - The closed predicate language (3.5) is enough for now; no arithmetic.
  - Derived state is installed through a registering call that also emits the rule (option C, 3.5 and 6.2). Where a predicate cannot express the logic, the call takes an `opaque` function with declared reads.
  - Checking derived disabled states is not a priority: other systems (`canRun`, refusals) already handle them. The checks that matter are guarantees that something is _never_ disabled under stated conditions (3.5).
  - The language does not embed the logic of DCC applications. A concept that applies across the broader category of office applications may be part of it (section 2).
  - Spaces are declared by the host, `view dependent` means that bounds depend on a view transform, and a snapshot takes a named view (question 17).
  - The model states input precedence explicitly, and follows path.ux's existing division of keyboard handling: one global handler that resolves keymaps from the active editor, and input-focused elements that capture their own keys (question 15).
  - An id is a declared scope plus a key that says what the control does; the thing it acts on is a separate field (question 10).
  - Fixtures are left out for now, in favour of checks that are more formal than Visualnovel's (question 11).
  - `c.tool` disables its button from the tool's `canRun`. Checking `canRun` asynchronously is fine. A tool that needs inputs is covered by `container.toolPanel`, which builds the widgets for them (question 12).
  - A toolmode and a mode are one concept. The sketch's `toolMode` is what the `Mode` protocol (section 4) describes, and a Blender-style Edit Mode is one toolmode.
  - Multi-object edit is in version 1, as one mode with a set of participating objects (section 4, question 5). Per-object mode memory is deferred.
  - Objects are not expected to define full modes of their own, with hotkeys and pointer control. They may carry gizmos; modelling those is deferred too.
- **Applied from the prototype (2026-12-03, at the owner's request).** Each is marked _prototype_ where it appears in this plan, and section 12 lists the evidence.
  - State is declared once as a typed term, and a host binds it to a datapath or to an accessor. Computed state is written as a closed definition where it can be (3.1).
  - A tool states a closed precondition, and its `canRun` and refusal come from it. A tool may declare the state it writes (3.5).
  - Rules are data in a closed set of kinds, with a rule written as code as the escape (3.5).
  - A check reports one of five results, and a proof names the invariants it used (section 2).
  - A pointer machine is a table of rows that the host both runs and records, and the key order of each editor is data (3.6).
  - Coverage is defined by what is declared (section 2).
  - A selection over several kinds is one claim for each kind (3.7).
  - A rule set is checked under an input profile (3.8).
  - The frontend form is TypeScript declarations at module level (6.1).

## 1. Reading of the sketch

Kept, and why:

- **A tree of described nodes** with `id`, `debugTag`, `llmNotes`, `roles`, `state`, `anchors`, `children`, `rules`. Matches how path.ux metadata hangs off widgets.
- **Anchors typed `screen | 3d`**, with bounds and shape, owned by a model node. This is the hook that makes 3D describable.
- **Roles as the join key** between nodes and rules, like selectors over tags. Rules can be inline (local) or global (selector `IfRole<...>`).
- **`declare state`**: typed state records, with tool modes as variants (`ToolModeSelectState`, `ToolModePaintState`).
- **`ruleset Selects<SelectRule>` with `hotKey<SelectRule,'select-all'>`**: an _obligation_. Anything that claims to be a selection owner must have routes for select-all and select-none. This is the most important idea in the sketch (section 4).
- **Context state machine** (the "Context requirements" note): guards and transitions over state.
- **Emission on request** of the _current_ UX and behavioural state.
- **Automatic inclusion of the 2D widget tree**, with `describe()` written by hand only for what has no builder (the 3D scene, tool modes, gizmos).

Changed, and why:

| Sketch                                                   | Proposal                                                                     | Reason                                                                                |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `roleFor<a,b>` builds role strings by template           | Roles are declared with typed parameters: `toolmode(select)`                 | The checker can enumerate and type-check parameters; string concatenation hides them. |
| `describe()` parallel to behaviour code                  | Registration emits (section 6): `this.hotkey(...)` registers _and_ describes | A parallel description drifts from the code it describes.                             |
| `id` "possibly created at emission time"                 | An id is a declared scope plus a key that says what the control does (3.3)   | Random ids break diffs, references and traces across emissions.                       |
| Rule bodies navigate with `getParent<Viewport>.state...` | Predicates over a typed state tree addressed by path                         | Closed predicates are analysable; navigation code is not.                             |
| One `describe()` returns every anchor                    | Anchors split into _instances_ and _families_ (4.1)                          | A 3D scene has 100k pickable elements; emitting each is not workable.                 |

## 2. Principles

- **The language describes and constrains; the code executes.** Nothing in the model runs a behaviour. The model says what exists, what state is held, which obligations hold, and which invariants a trace must satisfy.
- **"Built in the language" means protocols, not engine primitives.** Selection, Mode, Gesture and Request are _protocols_ (contracts with obligations and invariants) defined in a library written in the language. A new editor claims a protocol by `implements`. The checker verifies the claim. The runtime code that makes it true is ordinary code.
- **No DCC logic in the language (decided).** The core language and the library shipped with it hold only concepts that apply across office applications in general.
  - The test for a concept is whether a word processor, a spreadsheet or a diagram editor would use it.
  - A concept that fails the test is still written in the language, as a protocol the host application defines. It is not shipped with the language.
  - G1's requirement that 3D workflows fit is a test of what the language can express. It does not put 3D concepts into the language.
- **Formal checks first (decided).** The aim is a system that can be checked more formally than Visualnovel's, which runs hand-written state fixtures through rule code. Fixtures are left out for now, and a system of that kind is added later only if formal checks prove not to be enough.
- **Three tiers of evidence,** because 3D and time make full static proof impossible:
  - _Static_: over the schema (declarations), with no app state.
  - _Snapshot_: over one emission (nodes and current state values).
  - _Trace_: over a recorded event sequence.
    Each check says which tier it needs.
- **A check reports one of five results (_prototype_).** The first draft had three.
  - `proved` means true in every state the declarations allow.
  - `observed` means true of the snapshot or trace supplied, which is weaker.
  - `violated` means false, with the state or the event that shows it.
  - `unverified` means the checker could not decide. Opaque code, a rule whose condition can never hold, a missing snapshot and a solver that gave up all give this result.
  - `waived` means a violation that the app has excused with a written reason. A waiver that excuses nothing is itself reported.
- **A proof names the invariants it used (_prototype_).**
  - An invariant does two jobs. It is tested on every snapshot, and it is an assumption for static proofs.
  - Every proof lists the invariants it used. Evidence that breaks one of them withdraws the proof to `unverified`.
  - Invariants that cannot hold together are a violation, because a contradiction would prove every guarantee.
  - The prototype's reviews found each of these missing at first, and until then the checker reported proofs that did not hold.
- **Schema once, snapshot on request.** The schema (kinds, state types, roles, protocols, rules, anchor families) is emitted once per build and is stable. A snapshot is a view of live nodes and values, with query and limit arguments.
  - _Prototype:_ most of the schema is constants at module level: state, tools, keymaps and machines.
  - The mock host's builders run with no DOM, so the prototype's nodes appear in its emitted schema. path.ux builders cannot run that way (11.1 item 10), and on a real host nodes still belong to a snapshot.
- **Rules are data (_prototype_).** House rules and protocol obligations are records in a closed set of kinds (3.5). A rule set can then be printed, compared, and moved to another platform one rule at a time (3.8).
- **Coverage is by declaration (_prototype_, question 14).** The first draft said that anything the model does not govern is reported as uncovered. Raw listeners cannot be found that way (11.1 item 9).
  - A pointer surface responds through declared machines. A surface with no machine is a violation, and a surface that also has a handler in plain code is `unverified`.
  - Every press has to be taken by a declared row. Ignoring a press is written as a row with no effect.
  - A trace reports declared state that changed during an input no declaration took.
  - No tier sees code that changes only state the model was never told about.
- **Opaque is visible.** A check written as code is recorded with the state it reads. Every finding that rests on it is `unverified` until a snapshot or a trace tests it.
- **Behaviour worth protecting is a command (_prototype_).** The model knows a handler only by its name. A rule can ask that a command stays reachable, and no rule can ask that of a handler (question 21).
