# UX model language: the core language

Part of [the UX model language plan](2026-12-03-ux-model-language.md), which holds the status, the goals, the decisions and the list of parts.
Section 3. Section numbers are shared by every part, and the list of parts says which file holds each.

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
- **Instances of one editor (review of 2026-12-04, accepted, not built; question 28).**
  - A scope names an editor definition, and a state term is a constant at module level. Splitting an area makes a second copy of an editor, and the two copies then share one scope and one binding for each term.
  - Direction: a node id gains an instance id beside the scope. State that belongs to one copy of an editor is bound once for each instance, and state of the document stays bound once.
  - path.ux resolves the context to the editor an event came from on some paths. `Area.push_ctx_active` and `pop_ctx_active` keep one stack for each editor type in `AreaWrangler`, and the screen wraps them around hotkey dispatch, listeners added through `UIBase`, and updates.
  - **Pressure test:** the wrap is missing on the modal path, popups, a text box's inner input, a listener on a raw element, timers, the notification flush and every tool's `exec`. Between events the context gives the area the update walk visited last (record B1, D).
  - Both sides are therefore missing: an instance id in the model, and a way for the host to say which instance an input and each read belong to.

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
- **The boundary between the schema and a snapshot (review of 2026-12-04, accepted, not built; question 27).**
  - The static anchor map was built on a mock whose builders need no DOM. path.ux's builders need one, and a closed menu puts nothing in a snapshot (11.1 item 10). A route rule then cannot tell a missing command from one inside a menu nobody has opened.
  - Direction: the emitter reads the same menu and control templates that the builders read. path.ux menus are already built from data templates, so a row that a template lists is in the schema whether or not the menu is open.
  - Content computed at runtime, such as a menu that a function fills, is `unverified` until a snapshot holds it.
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
| `trace`             | At each recorded input a pattern picks, named state keeps its value (3.7) |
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
- A binding may carry a `when` of its own, which is joined to its keymap's condition. A binding marked `inert` takes its key and runs nothing; it names no command. Every static rule reads it as a binding that runs code of its own, and only the trace check knows that it ran nothing.
- `resolveKey` answers who takes a key in a given state from the model alone.
- **A binding that earlier keymaps always take is dead.** The check asks whether the binding's condition implies the union of the earlier conditions, so a binding hidden by two conditional keymaps that cover every state between them is found. A dead binding is not a route.
- A key that, pressed in one editor, runs another editor's binding through the fallback is reported by a rule of its own.
- A matched binding takes the key even when its command refuses. The model states that as a host fact.
- A trace is checked against the declared order. For every recorded key, the model's answer has to match what the host did.
- **The model carries the host's dispatch facts as plain sentences,** and the emitted text prints them. In the readability test every guess by a reader of the frontend code was about the host's dispatch order (6.5).
- Not tested: the order among gizmos, a mode and navigation on the pointer, and the area's `on_keydown` fallback.
- **Pressure test: this order is the mock host's and not path.ux's (record B2).** In path.ux a gesture in progress takes a key before a focused text input, a draggable element under the pointer suppresses every key, the fallback walks the active area again, and a gesture captures only its own pointer. The check for dead bindings also calls a binding live when its keymap's condition can never hold.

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
- Not built: `extends`, `with` and parameters other than a kind and the type of a slot. Invariants at the trace tier came later, below.
- **Pressure test:** a claim binds state and commands and nothing else. It cannot name a machine, a surface, a keymap or the owner of focus, so `Gesture` and `Request` cannot be written as protocols, and the pick-machine obligation in 6.4 cannot be stated (record C2, question 35).
- Not fixed: two editors that share one selection each contribute the same invariant, and it is reported twice.

**One general rule over a trace (review of 2026-12-04, accepted; _prototype_, task B1).**

- The review's finding: a protocol returns records of the closed kinds, so a new contract about behaviour needed a new kind in the checker or a rule written as code. Goal G1 asks for such contracts to be defined in the language.
- The rule kind `trace` answers it for contracts about what an input may change. Its parts:
  - `at` is a pattern that picks recorded inputs. It can name a step of a machine (its event, a restoring row, a step that leaves the start state or returns to it), the command the input ran, whether anything ran, and a predicate over the state on either side of the input.
    - `writes` picks the inputs whose taker declares it writes one of its terms. With a command, that is what `keeps.exceptWrites` leaves out, and a refused command matches too: it reached a command that may write the term, and a cleared mark only says less. With none, it is what the control, field or machine row that took the input declares. A command or handler that declares nothing, a keymap's handler, an unnamed row, a raw taker and an unknown one match unknowably.
  - `keeps` is the state that must have the value it had before the input. It is a list of terms, or all state with derived state and the command's declared writes left out.
  - `since` names an earlier input to compare with, in place of the state just before. The latest input that matches sets the mark, and an optional second pattern clears it.
  - `ensures` is a predicate that must hold after the input.
  - `each` checks the rule once for each machine, or once for each command.

```ts
// Entering paint mode finds the tool as it was when paint mode was left.
const paintSlot: Rule = {
  kind : "trace",
  id   : "paint.slot-restored",
  why  : "A tool chosen in a mode is expected to be there on the way back.",
  at   : { before: not(eq(mode, "paint")), after: eq(mode, "paint") },
  keeps: { terms: [activeTool] },
  since: { event: { before: eq(mode, "paint"), after: not(eq(mode, "paint")) }, state: "before" },
};
```

- The emitted text is one sentence: `keep tools.active at an input from [not tools.mode = paint] to [tools.mode = paint] as it was before the last input from [tools.mode = paint] to [not tools.mode = paint]`.
- **What the experiment showed (12.4).**
  - The three trace checks that were code in the checker are now three records of this kind in the library: a quiet press, restoring rows and declared writes. The checker reads the records, and its 102 earlier tests pass with no change to them.
  - `Mode` is written as a protocol. A claim that binds a slot gets one slot-restored rule for each mode. The same rule written as a literal record needs no helper. Neither needed a change to the checker.
  - Since review 59, `slotRestored` takes `own`: the slot belongs to this mode alone. An owned slot's mark ends at an input outside the mode that declares it writes the slot, and an unknowable match leaves the mark unknown. A shared slot, as `Mode` binds, must not set it, because a pick in another mode is the fault the rule is for.
  - A trace rule is `unverified` with no trace, and with a trace that holds no input it can compare. The first entry to a mode has no mark, so it is not compared.
  - The touch transform keeps a trace rule, and flags one that names an event touch input does not send.
  - A claim may now name the type of a slot. `Mode` needs it, because the mode state and the slot have types the app chooses.
- **Tested against findings it was not designed from (12.4).** Nine findings of the paint app's UX review are about what an input changes. The form as designed states one of them. `ensures` was added after the findings were read, and states a second.
- **What the form cannot say:**
  - That state does change at an input. The review wants a pointer readout that moves during a drag, and an undo step after a brush is deleted.
  - A count over a run of inputs, such as one undo step for one typed value. Predicates have no arithmetic (question 3), and a pattern picks one input at a time.
  - Who took the input, such as a focused text field.
  - Anything between the input and the state after it. A frame drawn half built is outside it (6.4).
  - **Pressure test:** a relation between a term's value before an input and after it, other than equality. Adding to a selection needs one, so `Combine` cannot be stated (question 33).
  - **Pressure test:** one mark for each value of a key, which a tool slot keyed by workspace needs, and marks paired last in, first out, which undo needs (question 34).
- Each of those needs code today. A `custom` rule is given the model and no trace, so it cannot hold them either (question 32).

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
  - **Pressure test:** false in three cases (record C6). A `press-covered` rule over a fact touch fixes is proved with nothing to test, a desktop waiver still excuses a command with no route left, and the chord rule asks for less.
- Three sorts of rule go to a person: a rule written as code, a route rule that names only a hotkey, and "the same key in every editor", whose touch counterpart asks for much less (question 23).
- **Limits:**
  - A profile constrains the core's pointer facts and the standard event names. It cannot constrain a fact an app declared for itself, which is why the core has to own the standard facts (3.6).
  - A profile cannot say that typing exists while hotkeys do not, which is the case for a focused text field on a touch screen (question 22).
  - The rule about cancelling is satisfied by the system's `cancel` event alone, and a user cannot cause that event.
  - Sizes are declared and not measured (3.3).
