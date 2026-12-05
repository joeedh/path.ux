# UX model language: library protocols and 3D workflows

Part of [the UX model language plan](2026-12-03-ux-model-language.md), which holds the status, the goals, the decisions and the list of parts.
Sections 4 to 5. Section numbers are shared by every part, and the list of parts says which file holds each.

## 4. Library protocols (L1), written in L0

The first draft's analysis becomes this library. None of these is built into the language.

The list below predates the rule in section 2 that keeps DCC logic out, and mixes two things. A proposed split, not yet agreed:

- _Prototype:_ `Selection` is the only protocol the prototype needed in the core. The core also holds the standard pointer facts and the input profiles (3.6, 3.8).
- The notes app defined three protocols of its own (`Clipboard`, `Modal` and `Searchable`) with the same API, and the core named no kind, state or command of the app's.
- That supports the split and tests only its first entry. Every other entry of both lists below is untested.
- `Gesture` was not written as a protocol. Two of its obligations exist as rule kinds: `machines-sound` holds "a cancel restores", and `quiet-press` holds "no action on press" (3.6).
- _Prototype, task B1:_ `Mode` in its minimal form is written as a protocol in the core. A claim binds the mode state and may bind one slot that each mode remembers, and it gets one slot-restored rule of the `trace` kind for each mode (3.7). Variants that name a selection, transitions and `participants` are not built.
- **Pressure test:** `ToolSlot` with `keyedBy`, `Combine`, `Gesture` and `Request` cannot be written with the language as built (3.7). The invariant of multi-object edit needs a quantifier and a parent relation that the predicate language lacks (record C3).
- The library also holds four `trace` records: a press changes nothing, a restoring row puts back what its gesture changed, a command changes only what it declares, and an input that runs nothing changes nothing. The checker's own trace checks read the first three.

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
