# Interaction behaviour model: runtime metadata for selection, modes, tools and invocation

Status: **partly superseded by [the UX model language draft](2026-12-03-ux-model-language.md)**, which replaces the engine and closed action lists with protocols written in the language. Sections 4.2 to 4.4 remain as analysis feeding those protocols. Draft, not pressure-tested, nothing decided. Date: 2026-12-03.
Evidence base: [DCC interaction standards survey](../research/2026-12-03-dcc-interaction-standards-survey.md) (claims tagged [V]/[K]/[?] there).
Related: [the authoring-language report](../research/ux-authoring-language.md), [meta tags](../meta_tags.md), Visualnovel `apps/desktop/src/shared/uxmodel.ts` (in `C:/dev/visualnovel`).
Home of the code is open (section 10). Nothing here commits an implementation.

## 1. Scope

- **In:** the _runtime model_ only: records a running UI interprets and a headless checker can evaluate, with the same meaning in both.
- **Out:** any authoring syntax. The authoring-language report's avenues (S-expr, JSX, builders, data) are all ways to _produce_ this model. This model is the compiled target they would share, so it should be settled first.
- **Out for now:** viewport display layers (overlays, shading), workspace and docking, smartphone variants. The model leaves room for them (section 9).
- **Why a new model:** existing metadata describes _controls_ (what a button runs, why it refuses) and _offers_ (menu rows, shortcuts per situation). Nothing describes _behaviour_: what a click on an already-selected element does, which selection a tool acts on, what a mode remembers. Those are the cross-editor standards the survey found Blender enforcing.

## 2. What the model must express (from the survey)

| Behaviour                                               | Seen in                                      | Model concept                                         |
| ------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| One selection verb set across editors                   | Blender                                      | selection scope + generic verbs over an adapter (4.2) |
| Active vs selected, key/lead element                    | Blender, Maya                                | selection shape: ordered set + active (4.2.1)         |
| Filter by kind, priority, select-through                | Maya masks and priority, Fusion filters      | pick policy and mask (4.2.3)                          |
| Window vs crossing by drag direction                    | Fusion, Onshape                              | box semantics param (4.2.4)                           |
| Press on selected, then drag moves                      | Blender tweak, node editors                  | gesture contract (4.2.5)                              |
| Dialog input slots take selection                       | Fusion, Onshape                              | selection request (4.2.6)                             |
| Active context limits picking                           | Fusion activate/edit-in-place, UE components | context stack (4.2.7)                                 |
| Selection shared between editors                        | Blender outliner, Onshape lists              | selection store and projection (4.2.8)                |
| Mode owns tool state, restored on re-entry              | Blender, UE                                  | mode and slot (4.3)                                   |
| Tool lifecycle: modal, accept/cancel                    | UE, CAD dialogs, Blender modal ops           | tool lifecycle (4.4)                                  |
| Last operation re-tweakable                             | Blender HUD, Fusion timeline                 | command behaviour: redo policy (4.4)                  |
| Keymaps layered: tool over mode over editor             | Blender                                      | rule layers (4.1)                                     |
| Menus, radial menus, search as routes to one action set | Blender, Maya, Fusion                        | invocation routes (4.5), mostly existing              |

## 3. Architecture

- **Five parts**, each replaceable:
  1. _Model_: immutable, versioned, serialisable records (section 4). Stable ids on everything.
  2. _Evaluator_: pure function `(model, facts, event-kind) -> Decision`. Runs identically in the live UI and in a headless checker over fixtures.
  3. _Engine_: stateful gesture machines (pick, box, lasso, drag, radial) implemented once in code, parameterised by decisions. This is where "consistent across editors" comes from.
  4. _Adapters_: what an app or editor supplies so the engine can act on its data (hit-test, enumerate, read/write selection). Declared as capabilities (4.2.2).
  5. _Trace_: every decision records the rule id, the facts it read and the action taken (section 7).
- **Interpretation, not code generation.** The engine reads the model when it runs, and nothing is generated from it. A rule that is missing from the model cannot run, so the coverage report and the checks see every rule there is.
- **Snapshot semantics.** An interaction in progress keeps the model snapshot it started with; a model swap applies to the next interaction (matches the authoring report's requirement).
- **Escape hatch.** App-specific behaviour is a registered primitive with a declared contract (inputs, effects, cancel behaviour). Opaque callbacks are allowed only as primitives or adapter methods, never inside predicates, and are reported as uncovered.

## 4. Records

The type sketches below show fields and meaning. They are not a schema; serialiser choice (nstructjs, zod, litestl schema) is open (section 10).

### 4.1 Facts, predicates, rules and layers

- **Fact**: a typed, named input the evaluator may read. Declared once in a fact registry.

```ts
interface FactDef {
  id: string;
  type: "bool" | "enum" | "id" | "set";
  values?: string[];
  provider: "event" | "engine" | "adapter";
  cost: "free" | "cheap" | "hit-test";
}
```

- Examples: `button`, `mods` (set), `pointer.type`, `press.hit` (`none|unselected|selected|gizmo`), `mode.id`, `tool.id`, `scope.id`, `ctx.active`, `selection.count`.
- `cost` lets the engine avoid hit-testing for rules that do not need it.
- **Predicate**: a closed, non-Turing-complete form.

```ts
type Pred =
  | { all: Pred[] }
  | { any: Pred[] }
  | { not: Pred }
  | { eq: [FactId, Value] }
  | { in: [FactId, Value[]] }
  | { has: [FactId, Value] };
```

- No arithmetic, no calls. Every predicate is statically analysable (overlap, shadowing, completeness over enum facts).
- **Rule**: `{ id, when: Pred, do: Action, why: string }`. A **table** is an ordered rule list, first match wins. `why` is mandatory prose for diagnostics.
- **Layers**: tables are grouped in an ordered stack, first layer with a match decides:
  1. modal capture (an active selection request or modal tool)
  2. active tool
  3. mode
  4. editor
  5. global
  - This is Blender's keymap layering made explicit. Falling through a layer is the only inheritance mechanism; no rule copies another.
  - [Survey: Blender tool/mode/editor keymaps are [K]; UE and Maya layering not surveyed.]

### 4.2 Selection

Selection is where the tricky parts are, so it is split into small, separately checkable pieces.

#### 4.2.1 Scope, element kinds and shape

```ts
interface SelectionScopeDef {
  id: string; // 'object', 'mesh.element', 'node', 'outliner.row', 'sketch.entity'
  kinds: { id: string; parent?: string; label: string }[]; // 'vertex','edge','face'; 'part','face'
  shape: { ordered: true; active: "none" | "one"; lead: "none" | "last" };
  state: { home: "document" | "view"; undo: "with-document" | "none"; persist: boolean };
}
```

- **Ordered set + optional active**, because every surveyed app has a distinguished element (Blender active, Maya key object, Fusion/Onshape last pick) [V for Blender and Maya].
- **`state` is explicit** because apps disagree: Blender and UE selection is undoable document state; CAD selection is usually view state [K]. The model records the choice per scope instead of assuming one.
- **Element identity** is the adapter's stable id; the model never stores geometry.

#### 4.2.2 Adapter capabilities

The engine needs only these, each optional, and verb availability is derived from them:

```ts
interface SelectionAdapter {
  read(): SelectionState; // required
  write(delta: SelectionDelta): void; // required
  pick?(at: Point, filter: KindMask): Candidate[]; // click, hover
  inShape?(shape: Shape, rel: "enclosed" | "touching", filter: KindMask): Id[]; // box, lasso, brush
  isSelectable?(id): boolean; // flags, layers, locks
  adjacent?(id): Id[]; // linked, grow, shrink
  similar?(id, key: string): Id[]; // select similar
  parentOf?(id): Id | undefined; // context stack, hierarchy
}
```

- `Candidate` carries `id`, `kind`, depth, and screen distance, so priority and cycling are engine-side and uniform.
- **Derived availability:** "Select Linked" exists in an editor iff its adapter implements `adjacent`. The checker reports editors whose scope declares a verb their adapter lacks.
- **Where the adapters would come from:** in a DCC host, the document's scene selection and picking sit in coredcc (a scene selection with ordered ids and a select command exist there) and the renderer's id output in forgedcc; whether those are the adapter or sit behind it is open (section 10).

#### 4.2.3 Pick policy and masks

```ts
interface PickPolicy {
  mask: "scope-mask" | KindId[]; // user-set mask (Maya Q menu, Fusion filter) or fixed
  priority: KindId[]; // which kind wins among overlapping candidates
  depth: "nearest" | "through"; // Fusion "select through"
  cycleOnRepeat: boolean; // repeated click at one spot cycles candidates
  tolerancePx: number;
  hoverUsesSamePolicy: true; // invariant, not a choice
}
```

- **Two separate gates**, matching the survey: _selectable_ (an element property, via `isSelectable`) and _pickable mask_ (a view setting over kinds). _Visibility_ is a third, separate flag owned by the adapter. Blender has all three; CAD apps often merge them [V for Blender Outliner toggles].
- **Invariant:** the hover highlight and the click use the same resolver, so "what lights up is what you get". This is stated as a check, not left to each editor.
- **Mask state** is a fact (`mask.kinds`) and lives with the scope's view state; whether it persists across mode switches is a mode property (4.3).

#### 4.2.4 Verbs, combine and box semantics

- **Verbs** are a closed list: `pick, box, lasso, brush, all, none, invert, linked, similar, grow, shrink, cycle`. Each lists the adapter capabilities it needs.
- **Combine** is separate from the verb: `replace | add | toggle | remove | intersect`.
  - A **combine table** (a rule table, layer `editor` or `global`) maps modifiers and verb to combine. Defaults are data, so Blender-like and CAD-like modifier conventions are two tables, not two code paths.
  - `onEmptyHit: 'clear' | 'keep'` per verb.
- **Box semantics** parameter: `enclosed | touching | by-direction`. Fusion and Onshape pick by drag direction (left-to-right enclosed, right-to-left touching) [V]; Blender's box select uses touching by default [K].
- **Grow/shrink and linked** are defined on `adjacent`, so they behave the same on mesh elements, nodes and outliner rows [K for the Blender consistency].

#### 4.2.5 Gesture contract (the press disposition)

A press cannot be resolved until the user drags, releases or holds. Instead of arbitrary statecharts, every rule's action is a fixed-shape contract:

```ts
interface GestureContract {
  dragThresholdPx: number;
  onPress?: Action; // runs immediately (e.g. begin preselect)
  onClick: Action; // release without drag
  onDrag: Action; // threshold crossed
  onHold?: Action; // touch long-press, radial open
  cancel: "restore-selection" | "none";
}
```

- Typical contracts, as rules in the editor layer:
  - `press.hit = unselected, tool = select` -> click: `select(pick, combine)`, drag: `box(combine, by-direction)`.
  - `press.hit = selected, tool = select` -> click: `select(pick, collapse-to-one)`, drag: `moveSelection`. The _deferred collapse_ (do not replace the selection on press, so the press can become a drag of the whole selection) is expressed by `onPress` being absent. The Visualnovel node editor already does this [V in path.ux NodeEditor docs: "Pressing an already-selected frame changes nothing, so the press can go on to drag the whole selection"].
  - `press.hit = none` -> click: `select(none)`, drag: `box`.
  - `press.hit = gizmo` -> engine hands off to the gizmo.
- **Closed action set** (`select`, `box`, `lasso`, `brush`, `moveSelection`, `invoke`, `pan`, `radialOpen`, `custom`), each with a declared contract: required capabilities, whether it snapshots on press, and what `cancel` restores.
- **Why a table:** it is the form where the standard "tweak" behaviour can be checked for completeness: every combination of `press.hit` x `button` x `mods` x `pointer.type` that matters has a rule, or the checker lists the gap.

#### 4.2.6 Selection requests (CAD-style input slots)

```ts
interface SelectionRequest {
  id: string;
  scope: ScopeId;
  kinds: KindId[];
  min: number;
  max: number | "many";
  validate?: Pred; // over candidate facts only (no callbacks)
  into: ParamRef; // command input the result fills
  adoptCurrent: boolean; // fill from the existing selection at invocation
  feedback: "request-highlight"; // a role token, not a colour
}
```

- A tool or dialog opens a request; the engine **routes picks to the request** (layer 1, modal capture) instead of the main selection. The main selection is left alone unless the request says otherwise.
- This unifies two traditions: DCC commands that act on the current selection (`from: selection`), and CAD commands that ask for inputs (`from: request`). A command input declares which. With `adoptCurrent`, invoking a command with a satisfying selection fills the slot at once; commonly seen in CAD but unconfirmed here [K].
- Only one request is active per interaction owner; nesting is refused by the checker.

#### 4.2.7 Context stack (restricting where picks may land)

- `ctx.active` is an element (a component, an assembly instance, a group) or none. When set, `pick` candidates must be descendants (`parentOf`), unless a rule says otherwise.
- Rules decide how it changes: `enterVia` (double-click, a command, an explicit activate) and `exitVia` (click outside, Escape, finish).
- Seen as Fusion's activate-component and edit-in-place [V for edit-in-place existence], UE's actor/component distinction [K], Onshape's assembly instance vs part [K].
- Kept minimal: one context element per scope, not a general stack, until a surveyed case needs more.

#### 4.2.8 Stores, projection and sync

```ts
interface SelectionStoreDef {
  id: string;
  scope: ScopeId;
}
interface ProjectionDef {
  editor: EditorId;
  store: string;
  rowToElement: "identity" | "adapter";
}
```

- Several editors can read and write **one store** (Blender outliner and viewport, Onshape lists and graphics). An editor displays elements through a **projection** (identity, or an adapter mapping such as outliner row -> object).
- Selection written by one editor is visible to others in the same event turn; the checker flags two editors showing one scope with separate stores when the scope is declared shared.
- Whether selecting in a list scrolls or reveals in another editor is a projection property (`revealOnSelect`), because apps differ.

#### 4.2.9 Feedback roles

- A closed set of _roles_, not colours: `hover, selected, active, requested, disabled, context`. A theme maps roles to appearance.
- Rule: a draw path that shows selection must name a role. The checker lists draws that bypass roles.

### 4.3 Modes and slots

```ts
interface ModeDef {
  id: string;
  label: string;
  scope: ScopeId; // which selection scope is live in this mode
  slots: SlotDef[];
  available: Pred;
  selectionOnEnter: "keep-per-scope" | "clear";
  maskOnEnter: "keep" | "reset";
  transitions: { to: string; via: Route[] }[];
}
interface SlotDef {
  id: string;
  role: "tool" | "asset" | "option";
  accepts: { toolKinds?: string[]; assetType?: string };
  keyedBy: ("workspace" | "mode" | "document" | "user")[]; // where the choice is remembered
  default?: string;
  onReenter: "restore" | "reset";
}
```

- **A mode selects the live selection scope** (Blender object vs mesh element, Maya mask context, UE Modeling vs level). Selection per scope persists across mode switches by default (`keep-per-scope`) [K for Blender's per-mesh element selection].
- **Slots** hold what a mode remembers:
  - _Tool_ slot: Blender stores one active tool per workspace and mode, remembered across a trip to another mode [V].
  - _Asset_ slot: Blender 4.3+ brushes are assets referenced from per-mode tool settings, listed by a per-mode asset shelf [V]. `accepts.assetType` makes this the same record as a tool slot.
  - _Option_ slot: a persisted set of mode-wide toggles (Maya selection masks live here if scoped to a mode).
- **`keyedBy`** is the generalisation that covers the surveyed variants (per workspace and mode in Blender; per mode only in UE; per document in CAD). A checker rejects a lookup whose key components are not available in the current facts.
- **Per-object and multi-object modes** (Blender edit mode over several objects) are not covered; see open question 5.

### 4.4 Tools, lifecycle and the last operation

```ts
interface ToolDef {
  id: string;
  modes: string[];
  command?: CommandId; // reference into the command registry, not a copy
  lifecycle: "instant" | "modal" | "confirm"; // confirm = preview then Accept or Cancel
  gestures: Rule<GestureContract>[]; // layer 2 rules while active
  settings?: SchemaRef;
  settingsKeyedBy: SlotKey[];
  inputs?: SelectionRequest[];
}
interface CommandBehavior {
  command: CommandId;
  registersLast: boolean;
  redo: "none" | "replay" | "parametric";
  repeat: "same-params" | "same-target" | "none";
}
```

- **Commands stay in their registry** (path.ux ToolOp, coredcc commands); this model only adds _behaviour policy_ keyed by command id.
- **Lifecycle** covers the three surveyed shapes:
  - _instant_: runs and is done.
  - _modal_: owns input until commit or cancel (Blender transform).
  - _confirm_: previews, then Accept or Cancel (UE Modeling tools [V], CAD dialogs).
  - A confirm tool and a modal tool differ only in what ends them, which the engine handles; neither is custom code.
- **Redo policies:**
  - `replay`: rerun from the pre-state with edited parameters, only for the most recent registered command (Adjust Last Operation [V], including the manual's warning that a stale panel resets later work).
  - `parametric`: re-edit any earlier command and recompute (Fusion timeline, Onshape feature list [V]); needs the host to keep a recorded command list, which this model only flags.
  - `none`: transaction only (UE level editor [V, absence of evidence only]).
- **A policy cannot promise what the host cannot do.** `replay` requires the host to snapshot the pre-state; `parametric` requires an ordered history. The checker verifies the host declares those capabilities; it does not verify they work.

### 4.5 Invocation routes

- Keymaps, menus, toolbar buttons, search, radial menus and touch affordances are **routes to the same action**. This is largely what Visualnovel's `uxmodel` records already carry (offers, menus, shortcuts, situations).
- New in this model:
  - Routes reference the same action ids as rules, so "gesture-only action" (an action with no non-gesture route) is a checkable property.
  - A **radial** presentation is a menu with `layout: radial`, slot assignments and an `openOn: press | hold | key` field. The prepared-snapshot contract from the authoring report applies unchanged.
  - Shortcut conflicts are decided by the layer order in 4.1, not by registration order.

## 5. Worked examples (each should become a test fixture)

- **Blender-like click on selected, then drag.** Rules in 4.2.5. Expected: press does not alter selection; click collapses to the clicked element; drag moves everything selected; cancel (Escape) restores.
- **Maya-like mask.** `mask.kinds = {face}`; `pick` filters to faces; changing the mask is a rule on the Q route, not a mode. Hover uses the same mask.
- **Fusion window/crossing.** `box` with `by-direction`; left-to-right enclosed, right-to-left touching, with `depth: through` as a toggle fact.
- **CAD feature dialog.** `invoke(extrude)` opens a `confirm` tool with a request `{kinds: [profile, face], min: 1, into: profile}`; picks route to the request; Accept commits and the main selection is unchanged.
- **Mode with remembered tool.** Enter `edit`, tool slot restores `extrude`; switch to `object`, which has no extrude; back to `edit`, `extrude` is restored (keyed by workspace and mode).

## 6. Checks the model enables

Each is a headless evaluation over fixtures plus declared facts; none needs a UI.

- **Table checks:** shadowed rules, rules with no `why`, uncovered fact combinations (enum facts only), conflicting rules at equal priority.
- **Selection checks:** verbs declared without their capability; two editors on one scope with separate stores; draws that bypass roles; hover and click resolving differently (needs the engine's trace); nested requests.
- **Mode checks:** a slot keyed by a fact that is unavailable; a tool offered in a mode that does not list it; a scope no mode activates.
- **Route checks:** gesture-only actions; a route naming an unknown action; a refusal with no reason.
- **Coverage report:** controls and handlers _not_ governed by any rule are listed as opaque, so coverage cannot grow by wrapping unmodelled code.

## 7. Trace

```ts
interface Decision {
  t: number;
  layer: string;
  rule: string;
  facts: Record<FactId, Value>;
  action: ActionRef;
  model: ModelVersion;
}
```

- Recorded for every press, pick, verb and mode change into a ring buffer, queryable by tests and by an LLM debugging "why did that click do X".
- Records only the facts the winning rule and the rules above it read, to keep traces small.
- Same record is the baseline for equivalence tests when porting an existing editor.

## 8. How this relates to what exists

- **path.ux `StdUXMeta`:** describes one control. Add a `behavior` reference (rule or route ids) rather than new fields on every tag; `widgetPath` stays the rendered name, definition ids stay the stable ones.
- **Visualnovel `uxmodel`:** `records`, `shortcuts` and `situations` are the offers and routes half. This model is the missing behaviour half; its `situations` fixtures become the fact fixtures here.
- **path.ux `ToolOp`:** already has modal start/end, undo and `canRun`; the lifecycle in 4.4 maps onto it, with `confirm` being new.
- **coredcc:** owns the document selection and command registry. Nothing is asked of it here; whether it should carry `CommandBehavior` flags is for the coredcc session `forge-planner` (forgedcc's rules route coredcc requests through it), after the owner decides.
- **forgedcc renderer:** the id output could back `pick`; not assumed.

## 9. Deferred, with the hook that leaves room

- **Display layers (overlays, shading, gizmos, show flags):** a `DisplayLayerDef` with the same keyed-slot storage as 4.3, and facts such as `overlay.on`. Not designed.
- **Workspace and docking:** `workspace.id` is already a slot key; layout behaviour is unmodelled.
- **Touch and pen:** `pointer.type` is a fact and `onHold` exists; no touch-specific contract yet.
- **Navigation (orbit, pan, zoom, ViewCube):** treated as gesture actions; its own conventions are unsurveyed.

## 10. Open questions for the owner

1. **Home and serialiser.** path.ux (nstructjs) for the UI-state parts and coredcc (litestl schema) for document-state parts, or one model in one place? Selection with `home: 'document'` crosses the boundary.
2. **Hit-test provider.** CPU picking in coredcc (`pick_scene`) vs GPU id output in the forgedcc renderer: which backs `pick` and `inShape`, and is that a facts-and-adapter concern or a model concern?
3. **Predicate power.** Is the closed predicate form (4.1) enough, or do some surveyed rules need numeric comparison (e.g. drag distance, count thresholds)? The proposal pushes those into facts computed by the engine.
4. **Closed vs open verb and action sets.** Can kits add verbs and actions, with contracts, or is the set fixed per release?
5. **Multi-object modes and per-object state.** Blender edit mode over several objects, and per-object mode state, are not modelled. Needed in v1?
6. **Selection as undoable state.** Per scope the model records the choice; who implements undo for `with-document` selection, and does it coalesce?
7. **Who sees the model.** Is it only compiled from an authoring layer, or also hand-written / edited by users (keymap-style)? This decides how much `why` and defaults matter.

## 11. Claims for the pressure test

To be falsified by a fresh agent given this file and the code, not my reasoning:

- A fixed `GestureContract` (press/click/drag/hold/cancel) is expressive enough for the surveyed press behaviours, including Blender tweak, node-editor drag-of-selection, and CAD box-by-direction.
- Selection verbs derive uniformly from `read/write/pick/inShape/adjacent/similar`; no surveyed verb needs another capability.
- A closed predicate language with first-match tables and ordered layers expresses the surveyed keymap layering without per-rule priorities.
- Selection requests unify DCC "act on selection" and CAD "ask for inputs" without a special case.
- The existing Visualnovel selection and drag behaviour (node editor, tree) can be re-expressed as these records without opaque primitives; check against `renderer/rules` and path.ux NodeEditor code.
- `keyedBy` slot storage covers the surveyed per-workspace, per-mode and per-document variants.
- Hover and click can share one resolver at pointer-move cost on a 100k-element scene.
