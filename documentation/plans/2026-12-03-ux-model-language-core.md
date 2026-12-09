# UX model language: the core language, part 1

Part of [the UX model language plan](2026-12-03-ux-model-language.md), which holds the status, the goals, the decisions and the list of parts.
Sections 3 to 3.5. Sections 3.6 to 3.8 are in [part 2 of the core language](2026-12-03-ux-model-language-core-2.md). Section numbers are shared by every part, and the list of parts says which file holds each.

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
- path.ux's data API has no variants, references or sets (11.1 item 4). The paint app binds its references and sets anyway: a hand declaration names the kind and shape of a datapath that holds an id or a list of ids, and the adapter checks it in every driven state ([stage 4, step 4.2](2026-12-05-paint-app-stage-4-steps-a.md)).

### 3.2 Roles

```text
role editor
role viewport  < editor            // a subrole
role toolmode(m: ToolMode.tag)     // parameterised: toolmode(select), toolmode(paint)
role route(action: string, via: hotkey | menu | button | gesture | search)
```

- Roles are namespaced, declared and typed. A node has a set of role instances.
- `route(select-all, hotkey)` replaces ad hoc hotkey checks: every way of invoking an action is a role instance, so "gesture-only action" is just a missing non-gesture route.
  - That fits a command a menu row could run. A command that commits a drag's points has no other route, and the paint app waived its four ([stage 4, the slice B run](2026-12-06-paint-app-slice-b-run.md); [fix F14](2026-12-06-paint-app-fix-list.md)).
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
  - A node carries a size for rules about target size. The prototype's sizes are declared numbers, and a control that declares none is `unverified`. On path.ux a snapshot reports the measured size of each drawn control, and the smallest seen goes into the model ([stage 4, step 4.4](2026-12-05-paint-app-stage-4-steps-a.md); question 20).
  - A hotkey in the screen keymap needed a scope of its own to be recorded against.
- **Instances of one editor (review of 2026-12-04, accepted; built in [stage 4, step 4.5](2026-12-05-paint-app-stage-4-slice-b.md); question 28).**
  - A scope names an editor definition, and a state term is a constant at module level. Splitting an area makes a second copy of an editor, and the two copies then share one scope and one binding for each term.
  - Built: a scope can be declared `instanced`, and a term declared `instanceOf` it has a value for each instance. Evidence names the instance an input arrived in and the instance of each control, and keeps machine state for each instance. A command that changes another instance's term is a `violated` write.
  - path.ux resolves the context to the editor an event came from on some paths. `Area.push_ctx_active` and `pop_ctx_active` keep one stack for each editor type in `AreaWrangler`, and the screen wraps them around hotkey dispatch, listeners added through `UIBase`, and updates.
  - **Pressure test:** the wrap is missing on the modal path, popups, a text box's inner input, a listener on a raw element, timers, the notification flush and every tool's `exec`. Between events the context gives the area the update walk visited last (record B1, D).
  - The model's side is built. On the host's side the adapter's recorder names the instance the person last worked in, which is not the context's idea of the active editor. The context is still wrong between events: after an update pass a View menu command acts on the last canvas in screen order ([the slice B run](2026-12-06-paint-app-slice-b-run.md)).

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
  - Confirmed on the paint app, whose 25 menu rows were read from the menus' templates with no menu open ([stage 4, step 4.2](2026-12-05-paint-app-stage-4-steps-a.md)).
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
- Declared reads are meant to be checked at runtime in a debug mode, so that the declaration cannot silently rot. What is built is a trace check (below) and a debug proxy, `canRunReads`, that records the object paths a `canRun` reads. The paint app compares those with the named terms in a spec's view and not as findings: 11 of its 24 closed preconditions read more than their named terms ([stage 4, slice B](2026-12-05-paint-app-stage-4-slice-b.md)).
- **Guarantees about enabled state:** the useful check is a `require` over a derived state, not the derivation itself.

```text
require  enabled on role route(select-all, button)  when  viewport.toolMode is Select and scene.hasObjects
```

- Meaning: whenever the predicate holds, the node must not be disabled. A violation means a control is refusing in a state where it must work.
- It was meant to be checked on a snapshot using the node's _actual_ `disabled` flag, so that it works even when the disabling logic is opaque. For a command with a closed `requires` the `enabled` rule reads the precondition and never a control. The rule kind `controls-follow-commands` compares each drawn control with its command's answer in a snapshot ([stage 4, step 4.4](2026-12-05-paint-app-stage-4-steps-a.md)).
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
  - On path.ux menu rows grey out from `canRun`, and tool buttons do since `container.tool` was made to follow it. A refused hotkey still takes its key (3.6; [stage 4, fix C5](2026-12-05-paint-app-stage-4.md)).
- **A guarantee over such a tool is decided from the declarations alone.** It is proved, or refuted with the state that breaks it, with no running app.
  - In the prototype's diagram app three of four guarantees were proved that way.
  - The fourth rests on a coded check. It stays `unverified` until a snapshot reaches a state the rule speaks about, and is then `observed` or `violated`.
- A coded check with declared reads stays as the escape. A trace tests its honesty: an answer that flips while none of the declared reads changed shows an undeclared read.
- `writes` lists the state the tool may change, and a trace reports a write outside the list. State defined by `derive` is exempt.
  - Some tools cannot declare their writes. Undo and redo change whatever their step changed, and no form names a write to every instance of an editor. On the paint app undo, redo, new and open declare none ([stage 4, slice B](2026-12-05-paint-app-stage-4-slice-b.md)).
- A row of a machine that runs a command is checked against the command's precondition (3.6).

**Rules are records in a closed set of kinds (_prototype_).** The kinds the prototype ended with:

| Kind                       | What it asks                                                              |
| -------------------------- | ------------------------------------------------------------------------- |
| `route`                    | A set of commands has a route of one of the listed kinds                  |
| `enabled`                  | A command is offered, or is refused, whenever a predicate holds           |
| `controls-follow-commands` | A drawn control is enabled exactly while its command may run              |
| `invariant`                | A predicate holds in every state                                          |
| `unique-keys`              | No key appears twice in one scope                                         |
| `valid-state`              | Every value in a snapshot fits its declared type                          |
| `no-dead-bindings`         | No key binding is always taken by an earlier keymap                       |
| `no-borrowed-keys`         | A key pressed in one editor never runs another editor's binding           |
| `consistent-chords`        | Editors that claim one protocol action bind it to the same key            |
| `consistent-via`           | Editors that claim one protocol action offer it by the same kind of route |
| `surfaces-declared`        | Every pointer surface responds only through declared machines             |
| `press-covered`            | Every press is taken by a declared row                                    |
| `machines-sound`           | The checks on a machine's table in 3.6                                    |
| `quiet-press`              | A press alone changes nothing                                             |
| `min-target`               | Every pressable control is at least a given size                          |
| `max-controls`             | An editor holds at most a given number of controls of one role            |
| `trace`                    | At each recorded input a pattern picks, named state keeps its value (3.7) |
| `custom`                   | Code over the model, printed as its own sentence                          |

- Every rule carries an id and a `why`.
- A `custom` rule is the escape for an obligation the closed kinds cannot say. It cannot be moved to another platform or printed as anything but its own sentence, so each one is a candidate for a new closed kind. The notes app needed two.
- An app excuses one finding with a waiver that names the rule, the subject and a reason. A trace subject carries an input number, so a waiver excuses one input of one trace and is reported stale on every other trace ([stage 4, step 4.9](2026-12-06-paint-app-review-rules.md)).
- A `custom` rule's result can be marked `undecided` when the rule could not tell from its evidence. The finding is then `unverified`, whatever `ok` says.
- The `derive`, `require` and `forbid` effects at the top of this section are the first draft's form. The prototype used `enabled` and `invariant` records in their place and did not build `derive` over a node's tags.
