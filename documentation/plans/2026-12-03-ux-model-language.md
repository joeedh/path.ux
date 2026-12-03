# UX model language: a checkable description of a running UX, and how the UX emits it

Status: **draft for discussion, not pressure-tested, nothing decided.** Date: 2026-12-03.
Builds on: [DCC interaction standards survey](../research/2026-12-03-dcc-interaction-standards-survey.md) (claims tagged [V]/[K]/[?]) and [the owner's sketch](../research/2026-12-03-ux-model-language-sketch.txt) (summarised in section 1).
Partly supersedes [the first draft](2026-12-03-interaction-behaviour-model.md): its engine and closed action lists give way to protocols written in the language (section 4). Its selection, mode and gesture analysis is kept as input to those protocols.
Related: [the authoring-language report](../research/ux-authoring-language.md), [meta tags](../meta_tags.md), Visualnovel `apps/desktop/src/shared/uxmodel.ts` (in `C:/dev/visualnovel`).
All syntax below is **hypothetical** and exists to make semantics concrete.

## 0. Goals

- **G1. A checkable, generic UX modeling language.**
  - For static analysis and inspection of a _running_ UX. Not for authoring.
  - It must let higher-level constructs (selection systems, modes, tool slots) be defined _in the language_, not be fixed features of it.
  - 3D workflows must fit: unbounded element sets, view-dependent geometry, picking, gizmos.
- **G2. The UX code emits the language.**
  - Emission is a by-product of writing the UX, not a second description to maintain.
  - Reading the UX code should reasonably tell a human or an LLM what the model says.
- **Non-goals:** an authoring syntax; executing behaviour from the model; replacing path.ux's widgets; any commitment to a schedule or to a host application's roadmap.

- **Decided (owner, 2026-12-03):**
  - The closed predicate language (3.5) is enough for now; no arithmetic.
  - Derived state is installed through a registering call that also emits the rule (option C, 3.5 and 6.2). Where a predicate cannot express the logic, the call takes an `opaque` function with declared reads.
  - Checking derived disabled states is not a priority: other systems (`canRun`, refusals) already handle them. The checks that matter are guarantees that something is _never_ disabled under stated conditions (3.5).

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
| `id` "possibly created at emission time"                 | Ids derive from structure and keys, as path.ux's `widgetPath` does           | Random ids break diffs, references and traces across emissions.                       |
| Rule bodies navigate with `getParent<Viewport>.state...` | Predicates over a typed state tree addressed by path                         | Closed predicates are analysable; navigation code is not.                             |
| One `describe()` returns every anchor                    | Anchors split into _instances_ and _families_ (4.1)                          | A 3D scene has 100k pickable elements; emitting each is not workable.                 |

## 2. Principles

- **The language describes and constrains; the code executes.** Nothing in the model runs a behaviour. The model says what exists, what state is held, which obligations hold, and which invariants a trace must satisfy.
- **"Built in the language" means protocols, not engine primitives.** Selection, Mode, Gesture and Request are _protocols_ (contracts with obligations and invariants) defined in a library written in the language. A new editor claims a protocol by `implements`. The checker verifies the claim. The runtime code that makes it true is ordinary code.
- **Three tiers of evidence,** because 3D and time make full static proof impossible:
  - _Static_: over the schema (declarations), with no app state.
  - _Snapshot_: over one emission (nodes and current state values).
  - _Trace_: over a recorded event sequence.
    Each check says which tier it needs and reports `proved`, `violated` or `unverified`.
- **Schema once, snapshot on request.** The schema (kinds, state types, roles, protocols, rules, anchor families) is emitted once per build and is stable. A snapshot is a view of live nodes and values, with query and limit arguments.
- **Opaque is visible.** Anything the model does not govern (a raw DOM listener, a custom canvas handler) is reported as uncovered.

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

### 3.2 Roles

```text
role editor
role viewport  < editor            // a subrole
role toolmode(m: ToolMode.tag)     // parameterised: toolmode(select), toolmode(paint)
role route(action: string, via: hotkey | menu | button | gesture | search)
```

- Roles are namespaced, declared and typed. A node has a set of role instances.
- `route(select-all, hotkey)` replaces ad hoc hotkey checks: every way of invoking an action is a role instance, so "gesture-only action" is just a missing non-gesture route.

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

- A node has a **structural id** (its path of builder keys), roles, optional state, anchors, optional `command` (a registry reference, not a copy), children, local rules, `note` for LLMs, and a source location.
- Nodes are the existing path.ux `StdUXMeta` and Visualnovel offer records, generalised. A tag becomes a node; `widgetPath` is its rendered name; the structural id is the stable one.

### 3.4 Anchors and anchor families

```text
anchor  screen rect                              // a widget
anchor  3d point, handle of gizmo/move           // a gizmo handle
family  object-hit {                             // many, not enumerated
  space 3d
  kind  Object
  count unbounded
  hit   layer scene order 20
  view  dependent                                // bounds change with the camera
}
```

- An **instance** is a concrete anchor with bounds. A **family** is a rule for producing anchors of a kind with a declared cardinality (`one | few(n) | unbounded`), a hit layer and order, and whether bounds depend on the view.
- Static analysis reasons about families (layer ordering, kinds, ownership). Snapshots may include a **sample** of family members, chosen by query.
- A family can be tied to a pick source (an id buffer, a BVH, or a widget list); the model records only the _kind of source_ and its cost class.

### 3.5 Facts, predicates and rules

```text
rule disable-when-wrong-mode
  on  role toolmode(select)
  if  not (viewport.toolMode is Select)
  =>  derive disabled
```

- **Predicates** are closed: `and`, `or`, `not`, equality, membership, `is Variant`, set containment, and comparison against constants. No calls, no loops.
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
- Machines are deliberately small and local. The sketch's "state machine based on context" is this, with context as the guard and ownership as the point of the context.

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

## 4. Library protocols (L1), written in L0

The first draft's analysis becomes this library. None of these is built into the language.

- **`Selection<K>`** (3.7), plus variants:
  - `Combine`: replace, add, toggle, remove and intersect as an enum state, with a modifier-to-combine table as data.
  - `PickPolicy`: mask, priority among kinds, depth (`nearest | through`), cycle on repeat. The hover/click invariant lives here.
  - `BoxSelect`: `enclosed | touching | by-direction`. Fusion and Onshape use direction [V]; Blender's default is touching [K].
  - `Linked`/`Grow`/`Similar`: require an `adjacency` or `similarity` capability on the kind, as a node role, so availability is checked rather than assumed.
- **`Gesture`**: a machine template with press, click, drag, hold and cancel outcomes, and the cancel-restores invariant. The "press on selected, then drag moves the whole selection" behaviour is a Gesture instance with no action on press. Visualnovel's node editor already behaves this way [V in path.ux NodeEditor docs].
- **`Mode`**: a variant state, with each variant naming the `Selection` protocol instance live in it, its tool slots, and its transitions. `invariant slot-restored at trace`: leave and re-enter a mode and each slot's value returns (Blender's per-workspace-and-mode tool memory [V]).
- **`ToolSlot`**: state `value: ref Tool | ref Asset`, with `keyedBy` components (workspace, mode, document, user). Brush assets in Blender 4.3+ are the asset flavour [V].
- **`Request`**: a CAD-style input slot. State `{kinds, min, max, into}`; while active it owns picks (ownership declaration), and the main selection is unchanged. Unifies "command acts on the selection" and "command asks for inputs".
- **`ContextScope`**: an optional `ref` restricting pick candidates to descendants (Fusion activate and edit-in-place [V for edit-in-place], UE actor and component [K]).
- **`Undoable`** and **`LastOperation`**: command-behaviour roles (`redo: none | replay | parametric`) with the checker verifying the host declares the capability it needs.
- **Feedback roles** (`hover, selected, active, requested, disabled, context`): a closed role set that every selection-showing draw path must name.

## 5. 3D workflows

| Difficulty                                 | What goes wrong for a static language                   | Position                                                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unbounded element sets**                 | Emitting every pickable element is impossible           | Describe _families_ with cardinality; snapshots sample on query.                                                                                                                                          |
| **View-dependent anchors**                 | Bounds change every frame                               | A family marks `view dependent`; checks that need geometry run on a snapshot with a named camera. Static checks use only layer, order and kind.                                                           |
| **Picking is a function, not a predicate** | A click's target comes from a hit-test (id buffer, BVH) | Hit-test is a _fact provider_ with a cost class and an ordered layer list (gizmo > selected element > element > background). The checker proves the order is total; traces prove the runtime followed it. |
| **Overlap and occlusion**                  | Two anchors cover one pixel                             | Layer and order are mandatory on every pickable anchor and family. A snapshot check reports unresolved overlaps.                                                                                          |
| **Domain data, not widgets**               | Selection holds ids into a scene, not nodes             | `ref K` into declared kinds, with the kind's schema supplied by the host; the model never stores geometry.                                                                                                |
| **Continuous gestures**                    | Drags, orbit and transform are streams, not events      | Machines with explicit ownership and `ensures`. Tool-specific maths stays opaque; only its lifecycle is modelled.                                                                                         |
| **Per-mode and per-object state**          | Blender edit mode spans several objects                 | `Mode` state may be a map keyed by object; not settled (question 5).                                                                                                                                      |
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
      space: "3d",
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

### 6.2 Three levels of emission

- **Automatic:** builders (`container.tool`, path-bound widgets) already carry the data path.ux meta tags hold: tool path, datapath, enabled, refusal. They emit nodes, roles and routes without extra author work.
  - `c.tool(path)` installs the disabled state itself: `disabledWhen(opaque(() => toolCanRunInContext(path), { reads }))`, using the tool's own `canRun` and its refusal. An author writes no disabling code for ordinary tools; the model records that the state is opaque and what it reads.
  - An author adds `disabledWhen` with a closed predicate only for state the model should see, or a `require enabled when ...` guarantee (3.5).
- **Declared:** `implement`, `role`, `rule`, `family`, `machine` appear next to the code that satisfies them, in the same class, so reading the class reads the contract.
- **Custom `describe()`:** returns nodes for things with no builder. It may only _add_ nodes, roles and anchors; it cannot override what a builder emitted.

### 6.3 Emission modes

- `emitSchema()`: declarations only; stable per build; headless (no DOM), as path.ux meta tags can already build headlessly.
- `emitSnapshot({scope, depth, query, limit, camera})`: live nodes and state values. `scope` names a subtree; `query` is a role or path selector; `limit` bounds family sampling.
- `emitTrace(since)`: decisions and events (see 7).
- Output is a **canonical text form** (diffable, LLM-readable, stable ordering) and a typed JSON form of the same content.

### 6.4 Keeping description and code from drifting

- **Handler binding:** a declared route is created by the same call that registers its handler; a route with no handler, or a handler registered outside the framework, is reported as uncovered.
- **Obligation check at emission:** `implement(Selection, ...)` fails with a diagnostic if the select-none route or the pick machine is missing, before any user interaction.
- **Trace conformance:** traces are checked against machines and invariants, so a declared machine the code does not follow shows as a violation.
- **Source locations** on every node, so a diagnostic points into the UX code.
- **Notes for LLMs** (`note`) are ordinary data, shown in snapshots and diffs, and checked for presence on protocol instances (not for content).

### 6.5 Making the code read as the model

- **Colocation:** protocol claims, routes and families sit in the class that owns them.
- **Names, not strings:** protocols, roles and kinds are imported identifiers, so a reader (or LLM) follows them with ordinary go-to-definition.
- **Defaults are protocol arguments,** shown at the `implement` call, not hidden in a base class.
- **A generated "model view" file** per editor (the canonical text of its subtree) is checked in or produced by a script, so an LLM can read the contract without running the app. Which is a question (section 9).

## 7. What can be checked

| Tier                | Example checks                                                                                                                                                                                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Static (schema)** | Unknown role, kind or state path; protocol obligations present; machine reachability and exits; shadowed hotkeys by layer order; two owners for one device in one state; total pick-layer order; gesture-only actions; every tool role enabled by some mode; every mode reachable and exitable; verbs declared without their capability |
| **Snapshot**        | `require enabled when P` guarantees hold against the actual `disabled` flags; derived tags written with closed predicates match rules; selection ⊆ selectable; overlapping pickable anchors without resolved order; a family sample violating its declared kind; undeclared duplicate selection stores                                  |
| **Trace**           | Hover and click resolve alike; cancel restores state; mode re-entry restores slots; ownership transfers follow declared machines; a press produced a decision from a declared rule                                                                                                                                                      |

- Checking opaque disable logic is not a goal. Tool buttons are `unverified` for derivation by design; the guarantees in 3.5 are the checks that matter.
- Reports separate `violated`, `proved` and `unverified`, and list **uncovered** handlers and controls so coverage cannot grow by wrapping unmodelled code.
- Traces use the same node ids and rule ids as the schema, so a violation points at a declaration and a source line.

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

## 9. Open questions

1. **Surface syntax of the emitted text.** TS-flavoured generics (as the sketch) or a flatter form? Emission is by machine, so the choice is about LLM and human reading only, and canonical formatting.
2. **Type-system power.** Do protocols need parametric kinds (`Selection<K>`) as a real generic mechanism, or is a template expanded before checking enough? Parametric roles (`toolmode(m)`) assume at least simple parameters.
3. **Expression language.** Decided for now: the closed predicate form is enough. Revisit if a surveyed rule needs arithmetic; facts computed by the host remain the escape.
4. **Who evaluates `derive`.** Decided: the installing call evaluates closed predicates and emits them; `opaque(fn, {reads})` covers the rest (3.5, 6.2). Remaining detail: how `reads` is verified in debug mode, and whether path.ux datapath observation supplies change notification for closed predicates.
5. **Per-object modes and multi-object edit** (Blender). Needed in version 1?
6. **Where the language implementation lives and in what language.** It must run headless in Node and inside forgedcc; path.ux (TS) is the likely host, with coredcc supplying kinds and commands. Any coredcc change is for `forge-planner`.
7. **Snapshot cost on large scenes.** Sampling policy for families, and what an LLM actually needs from a 3D snapshot.
8. **Generated model view files:** checked in (stable, reviewable, can drift) or generated on demand (always current, needs a runnable build)?
9. **Migration:** existing `StdUXMeta` records and Visualnovel `uxmodel` records as the first emitters; which protocols to write first, to test the language against a real editor?

## 10. Claims to falsify in the pressure test

A fresh agent, given this file and the code but not the reasoning:

- Protocols (obligations + invariants + `implements`) are expressive enough to define Selection, Mode, Gesture and Request without engine primitives, for every behaviour in the survey.
- Static, snapshot and trace tiers cover the checks in section 7 without needing a fourth.
- A closed predicate language plus small machines expresses the sketch's rules and the survey's keymap layering without escaping to code.
- Registration-is-description can be added to path.ux's builders without breaking existing widgets, and `StdUXMeta` can emit nodes of this form. Verify against `ui_meta_tags.ts`, `ui_meta_walk.ts`, and the NodeEditor selection code.
- Anchor families with layer and order give a total pick order for a viewport with gizmos, scene elements and widgets over it.
- Emission of a 3D editor with 100k elements stays small with families and sampling.
- A tool's `canRun` and refusal can be wrapped as `opaque(fn, {reads})` by `container.tool` with honest `reads`, and `require enabled when P` can be checked from the node's actual flag. Verify against path.ux `ToolOp.canRun`, `Refusal` and the meta walk.
- A structural id scheme survives moves of a control between scopes (path.ux `widgetPath` does not).
