# UX model language: a checkable description of a running UX, and how the UX emits it

Status: **draft for discussion, not pressure-tested.** Date: 2026-12-03.
Grounded against code on 2026-12-03 (section 11). Several assumptions in sections 3 to 6 did not hold.
Revised on 2026-12-03 from a prototype run ([its plan](2026-12-03-ux-model-prototype.md), summarised in section 12). Sections 2 to 7 now carry what the prototype showed, and each such item is marked _prototype_.
The prototype ran against a mock host. An item marked _prototype_ is a design the prototype supports, and none has been shown on a real path.ux widget.
The parts of sections 3 to 6 that the prototype did not reach stand as first drafted, and section 11 still applies to them.
Builds on: [DCC interaction standards survey](../research/2026-12-03-dcc-interaction-standards-survey.md) (claims tagged [V]/[K]/[?]) and [the owner's sketch](../research/2026-12-03-ux-model-language-sketch.txt) (summarised in section 1).
Partly supersedes [the first draft](2026-12-03-interaction-behaviour-model.md): its engine and closed action lists give way to protocols written in the language (section 4). Its selection, mode and gesture analysis is kept as input to those protocols.
Related: [the authoring-language report](../research/ux-authoring-language.md), [meta tags](../meta_tags.md), Visualnovel `apps/desktop/src/shared/uxmodel.ts` (in `C:/dev/visualnovel`).
The `text` blocks below are **hypothetical** syntax that exists to make semantics concrete. TypeScript marked _prototype_ is the form the prototype's mock apps use.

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
- **Applied from the prototype (2026-12-03, at the owner's request).** Each is marked _prototype_ where it appears below, and section 12 lists the evidence.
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

## 3. Core language (L0)

### 3.1 Kinds, state and references

```text
kind Object
kind MeshVertex { parent: Object }
kind MeshFace   { parent: Object }

type SelectionMode = vertex | edge | face
state ToolMode = Select { selectionMode: SelectionMode }
               | Paint  { brush: ref Brush }
```

- **Kinds** name domain element types (what can be selected, picked, edited). They link to the host's schema (path.ux datapaths, coredcc block types) by name; the model does not copy them.
- **State** types are records, tagged variants (modes), sets, optionals and `ref K` (a stable id into the domain).
- State lives at **paths** (`viewport.toolMode`), which is also the vocabulary rules use.
- A `ref K` to a kind that declares a `parent` names the element by its parent and its own id together, so one selection can hold elements of several objects.

**State terms (_prototype_, question 13).** A state term is declared once with its type, and a host binds it to a reader.

```ts
export const S = {
  mode     : state("doc.mode", ToolMode),
  shapes   : state("doc.shapes", setOf(ref(Shape))),
  selection: state("doc.selection", orderedSet(ref(Shape))),
};

app
  .state(S.shapes, () => new Set(doc.shapes.keys()))
  .state(S.selection, () => doc.selection, { watched: true });
```

- The reader may be a datapath or an accessor function. The type comes from the declaration and never from the binding.
- A snapshot validates every value against its declared type. A wrong value is a finding of its own, since every check that reads it means nothing.
- `watched` claims that the source announces its changes, and a trace tests the claim. A watched source that changed without telling its watchers is a violation.
- **Computed state has two forms, and the closed one is preferred.**
  - `derive(term, predicate)` defines the term in the predicate language. The host computes the value from the predicate, and a proof can go through it.
  - An accessor is the escape. A snapshot and a trace can test it, and no proof can go through it.
  - The prototype refuted one guarantee while `hasItems` was an accessor, and proved the same guarantee once `hasItems` was defined as `nonEmpty(items)`.
- Not faced by the mock host: path.ux's data API has no variants, references or sets (11.1 item 4), so a term of such a type has no datapath to bind to as things stand.

### 3.2 Roles

```text
role editor
role viewport  < editor            // a subrole
role toolmode(m: ToolMode.tag)     // parameterised: toolmode(select), toolmode(paint)
role route(action: string, via: hotkey | menu | button | gesture | search)
```

- Roles are namespaced, declared and typed. A node has a set of role instances.
- `route(select-all, hotkey)` replaces ad hoc hotkey checks: every way of invoking an action is a role instance, so "gesture-only action" is just a missing non-gesture route.
- **A route counts only if a user can take it (_prototype_).**
  - A hotkey route needs a binding that earlier keymaps do not always take (3.6).
  - A button or menu route needs every popup on the way to have a control that opens it.
  - A gesture route needs a row of a machine that can fire.
  - A route rule that comes from a protocol claim counts only routes a user can take from the claiming editor. Without that, an editor passed because another editor had a button for the same command.
  - Under an input profile a route also needs events the platform has (3.8).
- In the prototype a route is a record of its own (command, kind of route, scope, node) and not a role instance. Parameterised roles were not exercised.

### 3.3 Nodes

```text
node viewport/toolbar/select-all {
  roles   tool-button, route(select-all, button), toolmode(select)
  command tools.select_all
  anchor  screen rect
  note    "Disabled outside Select mode"
  source  "ui/viewport.ts:212"
}
```

- A node has an id, roles, optional state, anchors, optional `command` (a registry reference, not a copy), children, local rules, `note` for LLMs, and a source location.
- **Ids (decided, question 10):** an id is a scope the author declares plus a key that says what the control does.
  - The scope comes from a declared list (an editor, a header, a popup). It is not derived from the widget tree, so the path in the example above is a scope followed by a key and not a chain of containers.
  - The key names the command or effect the control runs. A row that selects something is keyed by the domain id of what it selects, never by an index or a label.
  - The thing a control acts on is a separate field and stays out of the id.
  - No key may appear twice in one scope, and a check enforces that.
- Nodes are the existing path.ux `StdUXMeta` and Visualnovel offer records, generalised. A tag becomes a node, and `widgetPath` is its rendered name.
- **Additions from the prototype (_prototype_):**
  - A node records the popup it opens. Whether anything inside the popup can be reached depends on it (3.2, 3.4).
  - A family of nodes is declared once over a set in state, such as one row for each shape. Its id is a pattern, and a snapshot lists the members.
  - A node carries a size for rules about target size. The prototype's sizes are declared numbers, and a control that declares none is `unverified`. A real host would have to report measured sizes in a snapshot (question 20).
  - A hotkey in the screen keymap needed a scope of its own to be recorded against.

### 3.4 Anchors and anchor families

```text
space   scene                                    // declared by the host; `screen` is the one built in
anchor  screen rect                              // a widget
anchor  scene point, handle of gizmo/move        // a gizmo handle
family  object-hit {                             // many, not enumerated
  space scene
  kind  Object
  count unbounded
  hit   layer scene order 20
  view  dependent                                // bounds depend on a view transform
}
```

- **Where anchors come from (owner):** Visualnovel's anchor layer, which was written for a guided tour of the UI and is also useful for debugging the app over CDP. An anchor therefore answers two questions: where a control is, so that something can point at it or click it, and what a press at that place does.
- An **instance** is a concrete anchor with bounds. A **family** is a rule for producing anchors of a kind with a declared cardinality (`one | few(n) | unbounded`), a hit layer and order, and whether bounds depend on the view.
- **Spaces are names the host declares (decided).** `screen` is the only space the language knows. A 3D scene, a node canvas and a document page are spaces their hosts declare.
- **`view dependent` means the bounds depend on a view transform (decided).** That holds for a 3D camera and equally for a canvas that pans and zooms.
- Static analysis reasons about families (layer ordering, kinds, ownership). Snapshots may include a **sample** of family members, chosen by query.
- A family can be tied to a pick source (an id buffer, a BVH, or a widget list); the model records only the _kind of source_ and its cost class.
- **Resolution over a snapshot (_prototype_).** `resolveAnchor` looks an id up in a snapshot and gives one of six answers.
  - Ready.
  - Disabled, with the refusal.
  - Closed, with the controls to press in order to open it.
  - Unreachable.
  - No such member of a family.
  - Unknown, with the scopes where the same key now lives.
- **A static anchor map (_prototype_).** `anchorMap` lists every anchor and how to reach it with no running app, and gives a family as one pattern. It gives a place to things that are not drawn, such as a row in a closed menu, which a snapshot cannot see (11.1 item 10).
- A popup that no declared control opens is a fault in the model.
- **From Visualnovel's anchor layer and not yet tried:**
  - **Who resolves the click.** A `dom` anchor is hit by the node itself, and a hit test at its centre verifies it. A `pick` anchor sits on a canvas whose own pick function resolves the click. The pick source above is the same idea.
  - **More answers.** Visualnovel's `resolveAnchor(map, live, action)` also answers `input`, `offscreen`, `wrong-subject` and `pane-closed`, which have no counterpart in the prototype.
  - **Bounds are read live.** They go stale on pan and zoom, so a snapshot's bounds are valid for one frame.
- The prototype built anchors for nodes only. Spaces, anchor families, hit layers and view-dependent bounds were not built.

### 3.5 Facts, predicates and rules

```text
rule disable-when-wrong-mode
  on  role toolmode(select)
  if  not (viewport.toolMode is Select)
  =>  derive disabled
```

- **Predicates** are closed: `and`, `or`, `not`, equality, membership, `is Variant`, set containment, and comparison against constants. No calls, no loops.
  - _Prototype:_ the forms used were `eq`, `oneOf`, `is` (a variant's tag), `isEmpty`, `nonEmpty`, `atLeast`, `contains`, `within` (one set inside another) and `memberOf`.
  - Containment and membership between two pieces of state are needed. Neither `Selection` invariant can be written without them.
  - There is no test for the kind of a member of a set (question 16).
  - A predicate may also read **facts** about one input event, such as the pointer's button (3.6).
- **Rules** have a selector (a role, a path, or both), a predicate and an effect:
  - `derive T`: node has tag or derived state `T` whenever the predicate holds. Replaces the sketch's `this.isDisabled` and `hasTag('disabled')` alternatives with one form.
  - `require P`: an obligation (see protocols).
  - `forbid P`: the predicate must never hold.
- Inline rules (on a node) and global rules (with a selector) are the same construct; only the scope differs.
- **Who evaluates a derivation (decided):** the call that installs it also emits it, so there is one statement.

```ts
this.disabledWhen(not(isVariant("viewport.toolMode", "Select"))); // closed predicate: the runtime evaluates it, the model records it
this.disabledWhen(
  opaque(() => canRunInContext(tool), { reads: ["scene.active", "viewport.toolMode"] })
);
```

- **`opaque(fn, {reads})`** runs the function at runtime. The model records only the declared `reads`, so the checker cannot evaluate the rule and reports it _unverified_ and uncovered.
- Declared reads are checked at runtime in a debug mode: reading a state path not listed is reported, so the declaration cannot silently rot.
- **Guarantees about enabled state:** the useful check is a `require` over a derived state, not the derivation itself.

```text
require  enabled on role route(select-all, button)  when  viewport.toolMode is Select and scene.hasObjects
```

- Meaning: whenever the predicate holds, the node must not be disabled. A violation means a control is refusing in a state where it must work.
- It is checked on a snapshot using the node's _actual_ `disabled` flag, so it works even when the disabling logic is opaque.
- The converse (`forbid enabled when P`) is available for controls that must refuse.
- A refusal's reason (path.ux `Refusal`) is recorded in snapshots, so a violation can say why the control refused.

**Tools state closed preconditions (_prototype_, question 18).**

```ts
export const DeleteSelected = tool({
  id      : "diagram.delete",
  name    : "Delete",
  requires: nonEmpty(S.selection),
  refuse  : "Nothing is selected.",
  writes  : [S.shapes, S.selection, S.active],
  run     : (doc: DiagramDoc) => doc.deleteSelected(),
});
```

- `canRun` and the refusal are derived from `requires`, so a button, a menu row and a hotkey refuse alike.
- **A guarantee over such a tool is decided from the declarations alone.** It is proved, or refuted with the state that breaks it, with no running app.
  - In the prototype's diagram app three of four guarantees were proved that way.
  - The fourth rests on a coded check. It stays `unverified` until a snapshot reaches a state the rule speaks about, and is then `observed` or `violated`.
- A coded check with declared reads stays as the escape. A trace tests its honesty: an answer that flips while none of the declared reads changed shows an undeclared read.
- `writes` lists the state the tool may change, and a trace reports a write outside the list. State defined by `derive` is exempt.
- A row of a machine that runs a command is checked against the command's precondition (3.6).

**Rules are records in a closed set of kinds (_prototype_).** The kinds the prototype ended with:

| Kind                | What it asks                                                              |
| ------------------- | ------------------------------------------------------------------------- |
| `route`             | A set of commands has a route of one of the listed kinds                  |
| `enabled`           | A command is offered, or is refused, whenever a predicate holds           |
| `invariant`         | A predicate holds in every state                                          |
| `unique-keys`       | No key appears twice in one scope                                         |
| `valid-state`       | Every value in a snapshot fits its declared type                          |
| `no-dead-bindings`  | No key binding is always taken by an earlier keymap                       |
| `no-borrowed-keys`  | A key pressed in one editor never runs another editor's binding           |
| `consistent-chords` | Editors that claim one protocol action bind it to the same key            |
| `consistent-via`    | Editors that claim one protocol action offer it by the same kind of route |
| `surfaces-declared` | Every pointer surface responds only through declared machines             |
| `press-covered`     | Every press is taken by a declared row                                    |
| `machines-sound`    | The checks on a machine's table in 3.6                                    |
| `quiet-press`       | A press alone changes nothing                                             |
| `min-target`        | Every pressable control is at least a given size                          |
| `max-controls`      | An editor holds at most a given number of controls of one role            |
| `custom`            | Code over the model, printed as its own sentence                          |

- Every rule carries an id and a `why`.
- A `custom` rule is the escape for an obligation the closed kinds cannot say. It cannot be moved to another platform or printed as anything but its own sentence, so each one is a candidate for a new closed kind. The notes app needed two.
- An app excuses one finding with a waiver that names the rule, the subject and a reason.
- The `derive`, `require` and `forbid` effects at the top of this section are the first draft's form. The prototype used `enabled` and `invariant` records in their place and did not build `derive` over a node's tags.

### 3.6 Machines and input ownership

```text
machine pick on viewport {
  state idle | armed | dragging | committed | cancelled
  idle     --press[hit=selected]--> armed
  armed    --release-->            committed
  armed    --move > threshold-->   dragging
  dragging --escape-->             cancelled   ensures selection restored
}
owns pointer in viewport when pick is armed or dragging
```

- A **machine** is a finite state machine over a state variable, with events, guards and optional `ensures` conditions. The checker does reachability, dead states, and "every non-terminal state can be left".
- **Ownership** declarations say which node holds pointer or key capture in which state. The checker flags two nodes owning one device in one state, and any state where nothing does.
  - _Prototype:_ no separate `owns` declaration was needed. A machine away from its start state is the owner (below).
- Machines are deliberately small and local. The sketch's "state machine based on context" is this, with context as the guard and ownership as the point of the context.

**A machine is a table of rows (_prototype_).** The host runs the table and records it, so the two cannot disagree. An excerpt from the reworked diagram app:

```ts
export const PickMachine = machine("canvas.pick", "idle", [
  row("idle", "press", "pressed", { when: onShape, does: "remember" }),
  row("idle", "press", "idle", { when: not(left) }),
  row("pressed", "release", "idle", { does: "pick" }),
  row("pressed", "move", "dragging", { does: "beginMove" }),
  row("pressed", "cancel", "idle", { restores: true }),
  row("dragging", "release", "idle"),
  row("dragging", "cancel", "idle", { does: "restore", restores: true }),
  row("dragging", "key:Escape", "idle", { does: "restore", restores: true }),
]);
```

- A row is `from, event, to`, with an optional guard (`when`), a handler name (`does`), a command, and a mark that the row restores what the gesture changed.
- The events are `press`, `release`, `move`, `hold`, `cancel`, `hover`, `wheel` and `key:<chord>`. An event name no host sends is a fault.
- The first row that matches takes the event.
- A guard is a predicate over state and over **pointer facts**.
  - The core defines the standard facts, which are the button and the modifier keys, and the host supplies them.
  - An app declares only the facts it works out itself, such as what is under the pointer.
  - The prototype began with every fact declared by the app, and an app with a button fact of its own escaped the input profile (3.8).
- A machine may carry a condition, and a surface lists its machines in order. **A mode contributes a machine with a condition, listed before the editor's own** (question 15). The diagram app's drawing tool needed nothing else.
- **A machine away from its start state owns the pointer and the keyboard.**
  - Escape during a drag goes to the machine and never to a keymap.
  - A gesture under way on one surface takes pointer events on every other surface.
  - The model states both as host facts.
- **Static checks on a table** (the rule kind `machines-sound`, with `press-covered` and `quiet-press`):
  - A row that an earlier row always takes.
  - A row whose guard can never hold.
  - A state nothing leads to.
  - A state with no way back to the start.
  - A held state with no exit that restores.
  - A command no row can run.
  - A row that can fire while its command refuses, reported with the state that shows it.
  - A press that no row takes.
  - A press row that runs a command, since nothing can then call the press off.
- **Trace checks:**
  - Each recorded step has to be the first row that matches the recorded facts.
  - A restoring row has to leave declared state as it was when the machine left its start state.
  - A press that changes declared state is reported. For a press row that runs a handler this is the only evidence, and without a trace the finding is `unverified`.
- **Limits:**
  - A handler is a name. The model knows when it runs and nothing about what it does.
  - State the model does not declare is outside every check. The diagram app's own cancel restored stale positions and no check saw it, because a shape's position is not declared state.
  - The mock host runs the table directly. path.ux's gestures live in modal ToolOps, and NodeEditor has no single pick machine (11.1 item 6), so running a table there is untested.

**Key order is data (_prototype_, question 15).**

- The model carries the whole key order of each editor: a focused text input, then a gesture in progress, then the editor's keymaps in order, then the screen keymap, then other editors where that fallback is on.
- A keymap is a constant that binds keys to tools, with an optional condition. A mode's keymap is one whose condition is the mode.
- `resolveKey` answers who takes a key in a given state from the model alone.
- **A binding that earlier keymaps always take is dead.** The check asks whether the binding's condition implies the union of the earlier conditions, so a binding hidden by two conditional keymaps that cover every state between them is found. A dead binding is not a route.
- A key that, pressed in one editor, runs another editor's binding through the fallback is reported by a rule of its own.
- A matched binding takes the key even when its command refuses. The model states that as a host fact.
- A trace is checked against the declared order. For every recorded key, the model's answer has to match what the host did.
- **The model carries the host's dispatch facts as plain sentences,** and the emitted text prints them. In the readability test every guess by a reader of the frontend code was about the host's dispatch order (6.5).
- Not tested: the order among gizmos, a mode and navigation on the pointer, and the area's `on_keydown` fallback.

### 3.7 Protocols (contracts)

```text
protocol Selection<K: kind> {
  state   items: ordered set<ref K>
  state   active: ref K?
  state   mask: set<kind K>
  require route(select-all)  via hotkey | menu | button
  require route(select-none) via hotkey | menu | button
  require machine pick
  invariant items-selectable   at snapshot : items all selectable
  invariant hover-equals-click at trace    : resolve(hover at p) = resolve(click at p)
}

node viewport {
  implements Selection<Object> {
    items  = scene.selection
    active = scene.active
    owner  = keyboard focus is viewport      // the sketch's Selects<IfRole<'viewport'>>
  }
}
```

- A protocol has parameters (kinds, roles), state it needs, `require`d nodes, routes and machines, and `invariant`s, each tagged with the evidence tier needed.
- `implements` binds a protocol's state to the node's actual state paths. **The checker verifies obligations** (the routes exist, the machine exists, the state types match); the runtime code that fulfils them is ordinary code.
- Protocols compose (`extends`, `with`) and are parameterised, so Blender-like and CAD-like selection are two instances with different arguments, not two code paths.

**What the prototype's protocols are (_prototype_).**

- A protocol is a value with typed slots for state, named actions with the kinds of route each must have, and a function that returns rule records for one claim. A claim binds the slots to state terms and the actions to tools (6.1).
- The checker holds the claiming editor to those rules. They are ordinary rule records, so nothing in the checker knows about selection.
- **A protocol's invariants become assumptions for static proofs** (section 2). "Select All is offered whenever something is selected" is refuted on the tool's precondition alone, and proved once `Selection` contributes "the selection is within the shapes".
- **A selection over several kinds is one claim for each kind (question 16).**
  - Each claim has a label that tells it from another claim of the same protocol in the same editor.
  - "One kind at a time" is an ordinary invariant between the two sets.
  - Preconditions stay closed: "Delete Nodes needs a selected node" is `nonEmpty(nodes)`.
  - One claim over a parent kind pushed the same precondition into opaque code, because no predicate tests the kind of a member.
- A slot states one exact type. A protocol that wanted "any variant" for a mode took a derived boolean in its place.
- An app defines protocols of its own with the same API (section 4).
- The prototype's `Selection` has slots for the items, an optional active element and an optional set of everything selectable. It asks for select-all and select-none routes. It has no mask and asks for no pick machine.
- Not built: `extends`, `with`, parameters other than a kind, and invariants at the trace tier.
- Not fixed: two editors that share one selection each contribute the same invariant, and it is reported twice.

### 3.8 Input profiles

_Prototype._ Nothing in the first draft covered this. It came out of moving a mock app's rules to touch input.

```ts
export const TOUCH: Profile = {
  name  : "touch",
  lacks : ["key:*", "hover", "wheel"],
  assume: [eq(Pointer.button, "left"), isEmpty(Pointer.mods)],
};
```

- A rule set is checked under a named profile. A profile lists the events a platform lacks, and predicates that hold of every event's facts.
- **A row that a platform cannot fire is not a fault.** The checker counts such rows and reports what the platform loses through them.
  - A handler that no row can run any longer.
  - A held state with no exit that restores.
  - A command with no route left.
- A hotkey is not a route under a profile that lacks key events. A route rule is therefore kept as written and gives a different answer.
- **One model serves two platforms.** The reworked diagram app passes the desktop rules and the touch rules, with its Escape rows and its shift-click still declared.
  - An earlier version of the checker treated rows the platform cannot fire as violations. That forced the app to delete its Escape rows, and it stopped serving a keyboard.
- **A rule set is moved to another platform one rule at a time,** with a log of what happened to each rule.

| What happened             | Rules, of the diagram app's 23 | Which                                                                                                  |
| ------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Kept as written           | 18                             | Invariants, guarantees, route rules, unique keys, declared surfaces, press coverage, machine soundness |
| Changed by a fixed recipe | 1                              | The minimum target size                                                                                |
| Dropped                   | 2                              | The two rules that speak only about key bindings                                                       |
| Handed to a person        | 2                              | "The same key in every editor"                                                                         |
| Added                     | 2                              | A limit on tool buttons in one editor, and `quiet-press`                                               |

- The move never lowers a demand. A desktop rule that already asks for more keeps what it asks.
- Three sorts of rule go to a person: a rule written as code, a route rule that names only a hotkey, and "the same key in every editor", whose touch counterpart asks for much less (question 23).
- **Limits:**
  - A profile constrains the core's pointer facts and the standard event names. It cannot constrain a fact an app declared for itself, which is why the core has to own the standard facts (3.6).
  - A profile cannot say that typing exists while hotkeys do not, which is the case for a focused text field on a touch screen (question 22).
  - The rule about cancelling is satisfied by the system's `cancel` event alone, and a user cannot cause that event.
  - Sizes are declared and not measured (3.3).

## 4. Library protocols (L1), written in L0

The first draft's analysis becomes this library. None of these is built into the language.

The list below predates the rule in section 2 that keeps DCC logic out, and mixes two things. A proposed split, not yet agreed:

- _Prototype:_ `Selection` is the only protocol the prototype needed in the core. The core also holds the standard pointer facts and the input profiles (3.6, 3.8).
- The notes app defined three protocols of its own (`Clipboard`, `Modal` and `Searchable`) with the same API, and the core named no kind, state or command of the app's.
- That supports the split and tests only its first entry. Every other entry of both lists below is untested.
- `Gesture` was not written as a protocol. Two of its obligations exist as rule kinds: `machines-sound` holds "a cancel restores", and `quiet-press` holds "no action on press" (3.6).

- **General library, shipped with the language:**
  - `Selection` with an optional active element, select-all and select-none routes and a pick machine.
  - `Combine` (replace, add, toggle, remove).
  - `BoxSelect` (a marquee, enclosed or touching).
  - `Gesture`.
  - `Mode` in its minimal form: a variant state with transitions and an optional selection.
  - `ToolSlot` as a remembered choice.
  - `Request` (a dialog field that asks the user to pick something, as a spreadsheet's range input does).
  - `Undoable`.
  - The feedback roles.
- **Defined by a DCC host, in the language:**
  - `PickPolicy` (kind masks, priority among kinds, depth, cycling).
  - `Linked`, `Grow` and `Similar`.
  - `ContextScope`.
  - `LastOperation` with parametric redo.
  - The `participants` set, as an extension of `Mode`.
  - Brush and asset slots, as an extension of `ToolSlot`.
  - Gizmos and anything that names a mesh element.

- **`Selection<K>`** (3.7), plus variants:
  - `Combine`: replace, add, toggle, remove and intersect as an enum state, with a modifier-to-combine table as data.
  - `PickPolicy`: mask, priority among kinds, depth (`nearest | through`), cycle on repeat. The hover/click invariant lives here.
  - `BoxSelect`: `enclosed | touching | by-direction`. Fusion and Onshape use direction [V]; Blender's default is touching [K].
  - `Linked`/`Grow`/`Similar`: require an `adjacency` or `similarity` capability on the kind, as a node role, so availability is checked rather than assumed.
- **`Gesture`**: a machine template with press, click, drag, hold and cancel outcomes, and the cancel-restores invariant. The "press on selected, then drag moves the whole selection" behaviour is a Gesture instance with no action on press. path.ux's NodeEditor defers the press this way, but its drag moves only the pressed node unless shift is held (11.1 item 7).
- **`Mode`**: a variant state, with each variant naming the `Selection` protocol instance live in it, its tool slots, and its transitions. `invariant slot-restored at trace`: leave and re-enter a mode and each slot's value returns (Blender's per-workspace-and-mode tool memory [V]).
  - **Multi-object edit (decided):** a variant may carry `participants: set<ref Object>`, the objects that are in the mode together. It is still one mode value at one path, so rules keep reading it with `is Variant`.
  - The `Selection<K>` live in that variant holds elements of any participant: `invariant items-in-participants at snapshot : items all parent in participants`.
  - **Not modelled:** a mode stored on each object, with the viewport's mode derived from the active object. That needs keyed state, paths through a `ref` and quantified predicates (question 5).
- **`ToolSlot`**: state `value: ref Tool | ref Asset`, with `keyedBy` components (workspace, mode, document, user). Brush assets in Blender 4.3+ are the asset flavour [V].
- **`Request`**: a CAD-style input slot. State `{kinds, min, max, into}`; while active it owns picks (ownership declaration), and the main selection is unchanged. Unifies "command acts on the selection" and "command asks for inputs".
- **`ContextScope`**: an optional `ref` restricting pick candidates to descendants (Fusion activate and edit-in-place [V for edit-in-place], UE actor and component [K]).
- **`Undoable`** and **`LastOperation`**: command-behaviour roles (`redo: none | replay | parametric`) with the checker verifying the host declares the capability it needs.
- **Feedback roles** (`hover, selected, active, requested, disabled, context`): a closed role set that every selection-showing draw path must name.

## 5. 3D workflows

The prototype tested nothing in this section. Its mock apps are 2D, and a shape on its canvas is neither a node nor an anchor.

| Difficulty                                 | What goes wrong for a static language                   | Position                                                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unbounded element sets**                 | Emitting every pickable element is impossible           | Describe _families_ with cardinality; snapshots sample on query.                                                                                                                                          |
| **View-dependent anchors**                 | Bounds change every frame                               | A family marks `view dependent`; checks that need geometry run on a snapshot with a named view. Static checks use only layer, order and kind.                                                             |
| **Picking is a function, not a predicate** | A click's target comes from a hit-test (id buffer, BVH) | Hit-test is a _fact provider_ with a cost class and an ordered layer list (gizmo > selected element > element > background). The checker proves the order is total; traces prove the runtime followed it. |
| **Overlap and occlusion**                  | Two anchors cover one pixel                             | Layer and order are mandatory on every pickable anchor and family. A snapshot check reports unresolved overlaps.                                                                                          |
| **Domain data, not widgets**               | Selection holds ids into a scene, not nodes             | `ref K` into declared kinds, with the kind's schema supplied by the host; the model never stores geometry.                                                                                                |
| **Continuous gestures**                    | Drags, orbit and transform are streams, not events      | Machines with explicit ownership and `ensures`. Tool-specific maths stays opaque; only its lifecycle is modelled.                                                                                         |
| **Per-mode and per-object state**          | Blender edit mode spans several objects                 | One `Mode` variant with a `participants` set, and element refs that carry their parent (decided). A mode stored per object is deferred (question 5).                                                      |
| **Several views of one scene**             | Four viewports share a selection                        | Selection stores and projections: nodes reference a store; the schema declares sharing, and the checker flags undeclared duplicates.                                                                      |
| **Gizmos that exist only in some states**  | Anchors appear and disappear                            | Anchors may carry a `when` predicate; the schema lists the conditions.                                                                                                                                    |

## 6. Emission (G2)

### 6.1 Principle: registration is description

- The UX code calls framework methods that both _do_ the thing and _record_ it. One call, two outputs; they cannot disagree.

```ts
class Viewport3D extends Editor {
  init() {
    this.role("viewport");
    this.implement(Selection, Object, {
      // checked at emission
      items : this.scene.selection,
      active: this.scene.active,
      owner : focusIs(this),
    });
    this.hotkey("select-all", "A", () => this.selectAll()); // registers handler + emits route(select-all, hotkey)
    this.hotkey("select-none", "Alt+A", () => this.selectNone());
    this.family("object-hit", {
      kind : Object,
      space: "scene",
      count: "unbounded",
      hit  : { layer: "scene", order: 20 },
      view : "dependent",
    });
  }
  createToolBar(c: Container) {
    c.tool("tools.select_all"); // button + node + command ref + route(select-all, button), automatic
    c.pathlabel({ datapath: "viewport.toolmode.type", label: "mode" });
  }
}
```

- This replaces the sketch's separate `describe()` / `anchors()` for everything that has a builder. They remain for custom surfaces (the 3D scene, gizmos), where there is no builder to emit from.

**The form the prototype used (_prototype_, question 1).** State terms, tools, keymaps and machines are constants at module level (3.1, 3.5, 3.6). An editor's `build` holds the builder calls, the protocol claims and the guarantees.

```ts
const CanvasKeys = keymap("canvas", [
  ["ctrl+A", SelectAll],
  ["Delete", DeleteSelected],
]);

export class CanvasEditor extends Editor<DiagramDoc> {
  readonly scope = scope("canvas", "Canvas");

  // a drawing tool's keys come first, so Escape leaves the tool before it clears the selection
  keymaps() {
    return [DrawKeys, CanvasKeys];
  }

  build(ux: EditorBuilder<DiagramDoc>) {
    ux.toolbar().tool(SelectAll).tool(SelectNone).tool(DeleteSelected);
    ux.menu("edit", "Edit").tool(Copy).tool(Paste).tool(DeleteSelected);

    ux.implement(Selection, {
      kind   : Shape,
      state  : { items: S.selection, active: S.active, all: S.shapes },
      actions: { selectAll: SelectAll, selectNone: SelectNone },
    });

    ux.guarantee({
      kind   : "enabled",
      id     : "canvas.delete-works-on-a-selection",
      why    : "Delete must never refuse while something is selected.",
      command: DeleteSelected.id,
      when   : nonEmpty(S.selection),
      expect : true,
    });
  }
}
```

- A hotkey binds a key to a tool constant and not to a closure. The key, the button and the menu row then name one command, which a closure cannot give (11.1 item 8).
- A pointer surface is built with its list of machines and a table of handlers for the names the rows use (3.6).
- The first-draft example above differs in three ways: it registers hotkeys with closures, it assigns roles by hand, and it declares an anchor family. The prototype built none of those.
- The whole of this example is scripts/uxmodel/mockapps/diagram.ts on the prototype branch, and its emitted text is tests/uxmodel/views/diagram.uxmodel.txt.

### 6.2 Three levels of emission

- **Automatic:** builders (`container.tool`, path-bound widgets) know the tool path or datapath they were given, and can emit nodes, roles and routes from it without extra author work.
  - Today only tool buttons and tool-path menu rows write a meta tag, and neither sets an enabled state or a refusal (11.1 item 1).
  - `c.tool(path)` installs the disabled state itself: `disabledWhen(opaque(() => toolCanRunInContext(path), { reads }))`, using the tool's own `canRun` and its refusal. An author writes no disabling code for ordinary tools; the model records that the state is opaque and what it reads. This is new widget behaviour: no tool button consults `canRun` today (question 12).
  - An author adds `disabledWhen` with a closed predicate only for state the model should see, or a `require enabled when ...` guarantee (3.5).
  - _Prototype:_ a tool with a closed `requires` needs no opaque wrapper. Its button, its menu row and its hotkey take the refusal from the predicate, and the model records the predicate. What triggers a new check on a real host is still open (question 12).
- **Declared:** `implement`, `role`, `rule`, `family`, `machine` appear next to the code that satisfies them, in the same class, so reading the class reads the contract.
  - _Prototype:_ state, tools, keymaps and machines sit at module level, above the class that uses them. Claims, guarantees and waivers sit in the class's `build`.
- **Custom `describe()`:** returns nodes for things with no builder. It may only _add_ nodes, roles and anchors; it cannot override what a builder emitted.

### 6.3 Emission modes

- `emitSchema()`: declarations only; stable per build; headless (no DOM), as path.ux meta tags can already build headlessly.
- `emitSnapshot({scope, depth, query, limit, view})`: live nodes and state values. `scope` names a subtree; `query` is a role or path selector; `limit` bounds family sampling; `view` names the view transform that view-dependent bounds are computed under.
- `emitTrace(since)`: decisions and events (see 7).
- Output is a **canonical text form** (diffable, LLM-readable, stable ordering) and a typed JSON form of the same content.
- _Prototype:_ only the text form was built. It carries the declarations, the rule set and the host's dispatch facts as sentences. For a rule set moved to another platform it also carries the log of the move (3.8).
- A test regenerates the text and compares it with a checked-in view file.

### 6.4 Keeping description and code from drifting

- **Handler binding:** a declared route is created by the same call that registers its handler. A handler registered outside the framework is not found by the model. Coverage is defined by declaration instead (section 2).
- **Obligation check at emission:** `implement(Selection, ...)` fails with a diagnostic if the select-none route or the pick machine is missing, before any user interaction.
- **Trace conformance:** traces are checked against machines and invariants, so a declared machine the code does not follow shows as a violation.
- **Source locations** on every node, so a diagnostic points into the UX code.
- **What kept description and behaviour together in the prototype (_prototype_):**
  - The host runs the same machine table it records.
  - A refusal is computed from the predicate the model records.
  - A hotkey binds a tool constant.
  - The host reads what the model recorded and nothing fresher. The first version re-read an editor's keymap list on every key while the model had recorded the list once, and a review caught the difference.
- **What a trace tests (_prototype_):** the key order, each machine step, restoring rows, presses that change state, declared writes, the declared reads of a coded check, the `watched` claim, and declared state that changed with no declared input.
- **Notes for LLMs** (`note`) are ordinary data, shown in snapshots and diffs, and checked for presence on protocol instances (not for content).

### 6.5 Making the code read as the model

- **Colocation:** protocol claims, routes and families sit in the class that owns them.
- **Names, not strings:** protocols, roles and kinds are imported identifiers, so a reader (or LLM) follows them with ordinary go-to-definition.
- **Defaults are protocol arguments,** shown at the `implement` call, not hidden in a base class.
- **A generated "model view" file** per editor (the canonical text of its subtree) is checked in or produced by a script, so an LLM can read the contract without running the app. Which is a question (section 9).
- **The readability test (_prototype_).** Two agents answered the same fifteen questions about the diagram editor. One read only the frontend file and got 14 right. The other read only the emitted text and got all 15.
  - The frontend code answers what the app declares: which commands have no shortcut, what a press on empty canvas does, when a command refuses.
  - Every guess by the code reader was about the host: whether a focused field takes keys, whether a gesture outranks a keymap, which of two machines goes first.
  - The host's dispatch order therefore belongs in the toolkit's documentation and in every emitted model (3.6).
  - Named options read better than positional ones. A bare `true` argument became `{ watched: true }` after the test.

## 7. What can be checked

| Tier                | Example checks                                                                                                                                                                                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Static (schema)** | Unknown role, kind or state path; protocol obligations present; machine reachability and exits; shadowed hotkeys by layer order; two owners for one device in one state; total pick-layer order; gesture-only actions; every tool role enabled by some mode; every mode reachable and exitable; verbs declared without their capability |
| **Snapshot**        | `require enabled when P` guarantees hold against the actual `disabled` flags; derived tags written with closed predicates match rules; selection ⊆ selectable; overlapping pickable anchors without resolved order; a family sample violating its declared kind; undeclared duplicate selection stores                                  |
| **Trace**           | Hover and click resolve alike; cancel restores state; mode re-entry restores slots; ownership transfers follow declared machines; a press produced a decision from a declared rule                                                                                                                                                      |

- Checking opaque disable logic is not a goal. Tool buttons are `unverified` for derivation by design; the guarantees in 3.5 are the checks that matter.
- Reports separate the five results in section 2. Coverage is defined by declaration (section 2), so a report lists surfaces with plain-code handlers as `unverified` and has no list of uncovered handlers.
- Traces use the same node ids and rule ids as the schema, so a violation points at a declaration and a source line.
- **What the prototype built, by tier (_prototype_):**
  - Static: guarantees about enabled state, route rules, dead and borrowed key bindings, the machine checks, press coverage, invariants that contradict each other, unique keys, popups with no opener, declared sizes and control counts.
  - Snapshot: invariants, values against their declared types, guarantees over coded checks, and anchor resolution.
  - Trace: the list in 6.4.
  - Not built: everything in the table about pick layers, overlapping anchors, hover against click, slots restored on re-entry and duplicate selection stores.
- **How static checks are decided (_prototype_).** A small solver enumerates the abstract states of the terms that the predicates in question mention. It proves an implication, or refutes it with a state.
  - The size of a universe comes from a stated argument: any real state can be cut down to the named constants plus one witness for each thing an atom can demand.
  - Each scalar or optional term gets a stand-in element of its own.
  - A reference to a sub-kind ranges over its root kind's universe. The solver does not know that two sub-kinds are disjoint, so a refutation that depends on that can be spurious.
  - A membership or containment test between two different types of element answers `unknown`, and `unknown` becomes `unverified`.
  - Reviews found three false proofs after the solver's own tests passed (section 12). A false proof reads the same as a true one, so a solver for this language needs tests aimed at soundness.
- **What no tier sees (_prototype_):** state the model does not declare, what a named handler does, and measured sizes.

## 8. Worked sketch: the scratch example, normalised

```text
state ToolMode = Select { selectionMode: SelectionMode } | Paint { brush: ref Brush }
state ViewportState { toolMode: ToolMode }

node viewport {
  roles viewport, editor
  state ViewportState
  note  "3D editor; toolMode decides which tool buttons are enabled"
  implements Selection<Object> { items = scene.selection; owner = focus is viewport }

  node toolbar/select-all {
    roles tool-button, toolmode(select), route(select-all, button)
    command tools.select_all
  }
}

rule disable-wrong-mode
  on  role tool-button, toolmode(select)
  if  not (viewport.toolMode is Select)
  =>  derive disabled

check  every route(select-all) has a hotkey    // from Selection: satisfied by hotkey("select-all", "A")
```

- Both of the sketch's alternatives for disabling (`isDisabled`, `hasTag('disabled')`) are the one `derive disabled` effect.
- The sketch's `rule Selects<IfRole<'viewport'>>` is the `implements Selection<Object>` line, with `owner` carrying the role selector.
- A worked example in the prototype's form, with its emitted text, is the diagram app named in 6.1.

## 9. Open questions

1. **Surface syntax of the emitted text.** TS-flavoured generics (as the sketch) or a flatter form? Emission is by machine, so the choice is about LLM and human reading only, and canonical formatting.
   - Applied from the prototype: the frontend form is plain TypeScript declarations (6.1).
   - The text the prototype emits is a flat form with one declaration to a line, and its reader answered 15 of 15 questions (6.5). The choice between that and a TS-flavoured form is still open.
2. **Type-system power.** Do protocols need parametric kinds (`Selection<K>`) as a real generic mechanism, or is a template expanded before checking enough? Parametric roles (`toolmode(m)`) assume at least simple parameters.
   - _Prototype:_ a protocol took its kind as an ordinary argument of the claim, with no generic mechanism (3.7). Parametric roles were not exercised.
3. **Expression language.** Decided for now: the closed predicate form is enough. Revisit if a surveyed rule needs arithmetic; facts computed by the host remain the escape.
   - _Prototype:_ no rule in either mock app needed arithmetic. `atLeast` compares the size of a set with a constant. A test for the kind of a member was wanted once and left out (question 16).
4. **Who evaluates `derive`.** Decided: the installing call evaluates closed predicates and emits them; `opaque(fn, {reads})` covers the rest (3.5, 6.2). Remaining detail: how `reads` is verified in debug mode, and whether path.ux datapath observation supplies change notification for closed predicates.
   - _Prototype:_ a trace verifies `reads` by looking for an answer that flips while no declared read changed (3.5). That finds an undeclared read only when a trace happens to exercise it.
5. **Per-object modes and multi-object edit** (Blender). Decided in part: multi-object edit is in version 1 as a `participants` set on the mode variant (section 4). Deferred: a mode stored on each object, and gizmos owned by objects. Remaining detail:
   - How `items` binds when each participant keeps its own selection store: a union of several paths, or one store the host supplies.
   - Whether `active` is one element, or an active object plus an active element in each participant.
   - Whether keyed state can be added later without changing ids or existing `implements` bindings. Deferring per-object modes is only safe if it can.
6. **Where the language implementation lives and in what language.** It must run headless in Node and inside forgedcc; path.ux (TS) is the likely host, with coredcc supplying kinds and commands. Any coredcc change is for `forge-planner`. Grounding found that path.ux and coredcc each already expose a command catalog, refusal reasons and watched datapaths to TypeScript without a window (11.2, 11.5).
7. **Snapshot cost on large scenes.** Sampling policy for families, and what an LLM actually needs from a 3D snapshot.
8. **Generated model view files:** checked in (stable, reviewable, can drift) or generated on demand (always current, needs a runnable build)?
   - _Prototype:_ the view files were checked in and a test compares them with a fresh emission, so they could not drift. That worked for two mock apps that build with no DOM, and it does not settle the question for a host whose builders need one.
9. **Migration:** existing `StdUXMeta` records and Visualnovel `uxmodel` records as the first emitters; which protocols to write first, to test the language against a real editor?
   - _Prototype:_ nothing was tried against `StdUXMeta` or a real widget (question 19).

Raised by the grounding pass (section 11):

10. **Ids.** Decided: a scope the author declares, a key that says what the control does, and the thing it acts on as a separate field (3.3). The alternative was to add a key to every builder and derive the scope from container nesting; no builder takes a key today, and Visualnovel tried tree-shaped paths and dropped them (11.1 item 2).
    - Remaining detail: whether to split Visualnovel's `on` into two fields from the start, one a discriminator the author picks and one the subject. Proposed, not agreed.
    - Visualnovel uses the decided scheme (read in its renderer/rules/anchors.ts and toolmeta.ts):
      - The scope is a "home" from a closed, declared list: an editor id, the header, or one of the toolbar popups. Nothing derives it from the widget tree.
      - A control's key says what it does: `cmd:<command id>` or `fx:<effect id>`, with an optional `#<on>` that the author supplies to tell two controls apart. A row that selects something is `item:<kind>/<key>`, where the key is a domain id and never an index or a label.
      - The props a control acts on stay out of the identity, because they differ between a fixture and the live screen.
      - A test asserts that no key appears twice in one home.
      - Its remaining trouble is `on`, which serves as both the discriminator and (often) the subject. That is the source of the 72-of-295 mismatch in 11.1 item 2.
11. **A fixture tier.** Decided: fixtures are left out altogether for now. The aim is checks that are more formal than the ones Visualnovel has, and a fixture system is added later only if that turns out not to be possible (section 2).
12. **Tool-button disabling.** Decided: `c.tool` disables its button from `canRun`, and the check may be asynchronous. Inputs are covered by `container.toolPanel`.
    - `toolPanel` builds one widget for each input, bound to `toolDefaults.<toolpath>.<input>`, and then the tool's button. The default `ToolOp.invoke` loads those saved defaults, so an op built through `api.createTool` carries them. Menu rows already build the op for their check that way.
    - The inputs are therefore datapaths. A change to one can be watched and can trigger a new check.
    - Remaining detail: what triggers a new check when state other than the inputs changes (polling, or a watch on the declared reads), and what the button shows while an answer is pending. Menu rows stay disabled until the answer settles.
13. **State with no datapath.** May `implements` bind to a host accessor function as well as to a path, and where does the type of that state come from?
    - Applied from the prototype: a binding may be an accessor, and the type comes from a term declared once at module level (3.1).
    - Remaining detail: how a term whose type is a variant, a reference or a set binds to a path.ux datapath, since the data API has none of those (11.1 item 4).
14. **Uncovered handlers.** Drop the automatic report and define coverage by what is declared, or add a lint for raw listeners in application code?
    - Applied from the prototype: coverage is defined by declaration (section 2).
    - A lint for raw listeners in application code was not tried. It would cover part of what no tier sees.
15. **Input precedence.** Decided: the model states the precedence explicitly. It has to respect how path.ux already divides keyboard handling, and must not describe or introduce a second dispatch path.
    - **Keys reach one of two places.** An element that holds input focus (a text box) captures its own keyboard events. Every other key goes to the single global handler, which resolves an ordered list of keymaps from the active editor and then the screen keymap.
    - The model's keyboard chain for an editor is therefore the list its `getKeyMaps()` returns, in order. A mode or a gizmo contributes keymaps to that list. Neither handles keys itself.
    - A focused input element is declared as an owner of the keyboard while it has focus (3.6). It sits outside the keymap chain.
    - **The pointer has its own chain,** separate from the keyboard's: modal capture first, then the order the editor gives its gizmos, its mode and its navigation.
    - The keyboard chain includes the two fallbacks the global handler has today: `testAllKeyMaps`, which tries every other area, and the area's `on_keydown` (decided).
    - Applied from the prototype: a mode contributes a machine with a condition, listed before the editor's own machine on the same surface (3.6). The diagram app's drawing tool needed nothing else.
    - Not tested: the order among gizmos, a mode and navigation.
16. **Selection over several kinds.** One `Selection` over a sum of kinds, or two instances with declared clearing rules between them?
    - Applied from the prototype: one claim for each kind, each with a label, and an ordinary invariant between them (3.7).
    - Open: whether to add a test for the kind of a member to the predicate language, and how to tell the solver that two sub-kinds are disjoint (section 7).
17. **DCC terms in the core language.** Decided: a space is a name the host declares, `view dependent` means that bounds depend on a view transform, and `emitSnapshot` takes a named view where it took a `camera` (3.4, 6.3).
    - Applied from the prototype: the resolution query and the static anchor map (3.4).
    - Still awaiting agreement: the split of the library in section 4. The prototype supports it and tested only `Selection`.
18. **Formal preconditions for tools.** With fixtures out, a `require enabled when P` guarantee over a tool button can be tested only against live snapshots and traces, because `canRun` is opaque code. Should a tool be able to state its precondition as a closed predicate, from which its `canRun` is derived, so that the guarantee can be proved from the schema?
    - Applied from the prototype: yes, with declared writes as well (3.5). A coded check with declared reads stays as the escape.

Raised by the prototype (section 12):

19. **A real host.** Everything ran on a mock host of about 700 lines. Which path.ux slice comes first, given what 11.4 lists as needed before NodeEditor can be described?
    - A machine table has to be run and recorded by modal ToolOps, which is where path.ux's gestures live.
    - Nodes have to come from builders that need a DOM (11.1 item 10).
20. **Measured sizes, and targets that are not nodes.** A size rule needs sizes that a host measured. On a canvas the targets a finger presses most are shapes, and a shape is not a node. Do canvas elements enter the model as an anchor family that carries a size?
21. **Handlers that carry behaviour.** A behaviour the model knows only as a handler name is protected only while some row still names it, and deleting those rows passes every rule. Should a handler that changes declared state have to be a command?
    - path.ux's convention for modal gestures already commits a document change through a separate undoable op, and that op would be the command.
22. **What a profile can say.** A profile lists missing events and facts that always hold. It cannot say that typing exists while hotkeys do not, and it cannot tell a phone from a tablet with a keyboard.
23. **Consistency across editors without keys.** "The same kind of route in every editor" asks for much less than "the same key in every editor". Two editors with unrelated gestures both pass it. What should a touch rule set ask for in its place?
24. **Rules that count controls.** The toolbar limit counts one role. Moving two tools into a new menu costs nothing under it, although the menu's opener takes as much room as a button. Does a space budget belong among the rule kinds?
25. **Proofs withdrawn too readily.** A proof lists every invariant that shares state with the predicates it used. The list can include an invariant the proof did not need, so a proof may be withdrawn that could have stood. Is tracking the invariants a proof really used worth its cost?
26. **Rules that conflict.** The toolbar limit and "both editors offer Select All the same way" could not both be met by the obvious fix, and the checker reported the second when the first was fixed. Should a rule set be checked for rules that no model can meet together?

## 10. Claims to falsify in the pressure test

A fresh agent, given this file and the code but not the reasoning. The grounding pass (section 11) has already answered some of these as written; each such claim carries a note. Sections 2 to 7 were revised from the prototype on 2026-12-03, and each claim below also says what the prototype did and did not show. The prototype was not a pressure test, and it ran on a mock host.

- Protocols (obligations + invariants + `implements`) are expressive enough to define Selection, Mode, Gesture and Request without engine primitives, for every behaviour in the survey.
  - Grounding: `Selection<K>` as written does not fit NodeEditor (11.1 item 7), and `Mode` as written is smaller than a real toolmode (item 12).
  - Prototype: `Selection` and three protocols of an app were written with no engine primitive. Two obligations needed a rule written as code. `Mode`, `Gesture` and `Request` were not written as protocols.
- Static, snapshot and trace tiers cover the checks in section 7 without needing a fourth.
  - Grounding: Visualnovel's state fixtures were a candidate fourth. They are left out for now (question 11).
  - Prototype: three tiers were enough for two mock apps. The results needed two more values, `observed` and `waived`.
- A closed predicate language plus small machines expresses the sketch's rules and the survey's keymap layering without escaping to code.
  - Grounding: false for NodeEditor's double press (elapsed time), its click slop (distance on each axis) and its link pick (nearest within a radius). Each needs a fact the host computes.
  - Prototype: true for both mock apps, with pointer facts that the host computes and with conditional keymaps for layering. Neither app has a double press, click slop or a nearest pick.
- Registration-is-description can be added to path.ux's builders without breaking existing widgets, and `StdUXMeta` can emit nodes of this form. Verify against `ui_meta_tags.ts`, `ui_meta_walk.ts`, and the NodeEditor selection code.
  - Grounding: most widgets carry no tag, and builders cannot run without a DOM (11.1 items 1, 10 and 11).
  - Prototype: not tested. The mock host is not path.ux.
- Anchor families with layer and order give a total pick order for a viewport with gizmos, scene elements and widgets over it.
  - Grounding: the one 3D editor read has no such order in code (11.1 item 13).
  - Prototype: not tested.
- Emission of a 3D editor with 100k elements stays small with families and sampling.
  - Prototype: not tested.
- A tool's `canRun` and refusal can be wrapped as `opaque(fn, {reads})` by `container.tool` with honest `reads`, and `require enabled when P` can be checked from the node's actual flag. Verify against path.ux `ToolOp.canRun`, `Refusal` and the meta walk.
  - Grounding: no tool button reads `canRun` today, and reads are observable only at the context and datapath boundary (11.1 items 1 and 3).
  - Prototype: a closed `requires` replaces the wrapper for most tools (3.5). The wrapper was used for one tool, on a mock host where every read is observable.
- An id made of a declared scope and a key for what the control does is unique within its scope and survives a rebuild, a reorder and a change of data prefix. (This replaces the earlier claim about structural ids, which grounding answered; see question 10.)
  - Prototype: a rule checks that keys are unique in a scope, and both mock apps pass it. Rebuilds, reorders and data prefixes were not tested.
- Multi-object edit fits as a `participants` set on one mode variant, with no keyed state and no quantifier beyond the `all` form invariants already use.
  - Prototype: not tested.

Claims the prototype adds:

- The solver never reports a false proof. Reviews found three after its own tests passed (section 7).
- A proof is withdrawn whenever evidence breaks something it rests on, for every rule kind that uses the solver.
- One model of a real editor can pass a desktop rule set and a touch rule set. The prototype showed it for a mock app that was reworked with that aim.
- A machine table can be both run and recorded by path.ux's modal ToolOps.
- Coverage by declaration leaves nothing unseen that changes declared state, given a trace that exercises it.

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
