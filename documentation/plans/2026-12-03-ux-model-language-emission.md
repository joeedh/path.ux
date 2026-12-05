# UX model language: emission and checks

Part of [the UX model language plan](2026-12-03-ux-model-language.md), which holds the status, the goals, the decisions and the list of parts.
Sections 6 to 8. Section numbers are shared by every part, and the list of parts says which file holds each.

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
- The whole of this example is scripts/uxmodel/mockapps/diagram.ts, and its emitted text is tests/uxmodel/views/diagram.uxmodel.txt.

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
- **Trace boundaries (review of 2026-12-04, accepted, not built; question 31, task C11).**
  - In the mock host an input is one synchronous dispatch, and the state on either side of it is read at once.
  - In path.ux a `canRun` answer may arrive later, and path notifications are delivered together on a later frame. A recorder that reads state at the wrong moment would report a change outside any input, or a stale answer about what is enabled, where the app has no fault.
  - Direction: the recorder states its boundaries. An input ends when every pending `canRun` answer has settled and the notification flush that follows it has run. A check that needs a boundary the recorder cannot give is `unverified`.
  - A rule of the `trace` kind names its sampling points only as the state before an input and the state after it (3.7). The recorder's definition of those two points therefore applies to every such rule.
  - State bound through the context has to be read for the instance the input went to (3.3).
  - **Pressure test: the boundary above ends too early (record B4, D).** `exec` is always deferred and its promise is dropped, the undo gate awaits further steps, a watcher with a trailing debounce fires up to 200 ms after the flush, and two inputs overlap when the first waits on `canRun`.
  - A recorder therefore has to follow the toolstack's lock and the debounce timers.
  - **Decided (question 36):** a trace marks its gaps. A state says which terms it holds, an input is marked settled or not, and a rule that reads a gap is `unverified`. The recorder never holds an input back. A scripted test may wait for an input to settle.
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
  - Trace: the list in 6.4, and rules of the `trace` kind (3.7). A slot restored on re-entry to a mode is one of those rules.
  - Not built: everything in the table about pick layers, overlapping anchors, hover against click and duplicate selection stores.
- **How static checks are decided (_prototype_).** A small solver enumerates the abstract states of the terms that the predicates in question mention. It proves an implication, or refutes it with a state.
  - The size of a universe comes from a stated argument: any real state can be cut down to the named constants plus one witness for each thing an atom can demand.
  - Each scalar or optional term gets a stand-in element of its own.
  - A reference to a sub-kind ranges over its root kind's universe. The solver does not know that two sub-kinds are disjoint, so a refutation that depends on that can be spurious.
  - A membership or containment test between two different types of element answers `unknown`, and `unknown` becomes `unverified`.
  - Reviews found three false proofs after the solver's own tests passed (section 12). A false proof reads the same as a true one, so a solver for this language needs tests aimed at soundness.
- **Soundness of refutations (review of 2026-12-04, accepted, not built; question 30, tasks B2 to B4).**
  - A `violated` from the static tier claims that some real state breaks the rule. The solver can answer with a state no app can be in, because a reference to a sub-kind ranges over the universe of its root kind.
  - Direction: sub-kinds are disjoint in the solver's abstraction. Each counterexample is replayed through the type validator and the predicate evaluator before it is reported, and one that fails the replay is `unverified`.
  - A finding from a snapshot or a trace was taken to show a recorded state. As built that is false: a value missing from a trace is read as unset and reported as a change.
- **Fixed on the branch `uxmodel-trace-rules` (2026-12-05):** every fault in the list below, in three reviewed rounds. [The record of the fixes](2026-12-05-ux-model-checker-fixes.md) holds what is left and what the fixes cost.
- **Pressure test (2026-12-04): the checker as built on `master` is unsound in both directions.** Two tests that did not see each other agree on it. [the record](2026-12-04-ux-model-pressure-test.md) holds every case with its probe.
  - False proofs: a binding whose keymap condition can never hold, a route behind a machine that takes every press, variant values in sets, a named string that equals a stand-in, a negative `atLeast`, and any proof that some state exists where sub-kinds share a universe.
  - False violations: a row that an earlier row always takes, a counterexample with a variant tag no value can have, and a value missing before an input.
  - Proofs not withdrawn: a broken definition, an invariant broken before the first input, `quiet-press`, a machine whose id holds a colon, and a profile's assumptions.
  - `observed` with nothing tested: terms a trace does not hold, an empty trace, and a command that declares no writes.
  - Changes not seen: a reorder of an ordered set inside another value.
  - Generated tests of plain predicates found no false proof about every state, in either test. The faults are in proofs that some state exists, in variant values, and in how evidence is read.
- **Three checks in the table above cannot be decided as the tiers are defined** (record A6): duplicate selection stores that are not declared, every mode reachable and exitable, and a family member of the wrong kind. The Codex test read the table as a sorting of evidence and found no need for a fourth tier.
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
