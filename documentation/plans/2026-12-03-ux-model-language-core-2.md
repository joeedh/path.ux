# UX model language: the core language, part 2

Part of [the UX model language plan](2026-12-03-ux-model-language.md), which holds the status, the goals, the decisions and the list of parts.
Sections 3.6 to 3.8. Sections 3 to 3.5 are in [part 1 of the core language](2026-12-03-ux-model-language-core.md). Section numbers are shared by every part, and the list of parts says which file holds each.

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

**A machine is a table of rows (_prototype_).** The mock host runs the table and records it, so the two cannot disagree. On path.ux only `shape.pick_drag` runs from its table. The other ops report the rows they take, `conformance.machines` found reports that disagreed with the table, and a press whose outcome is decided across an `await` cannot run from a table ([stage 4, slice B](2026-12-05-paint-app-stage-4-slice-b.md); [the slice B run](2026-12-06-paint-app-slice-b-run.md)). An excerpt from the reworked diagram app:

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
  - The model states both as host facts. Both hold on the mock host and not on path.ux, where a second pointer started a second gesture and the canvas's own key listener handles Space's release during a pan ([the slice B run](2026-12-06-paint-app-slice-b-run.md); record B2 below).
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
  - That is too strong for a press that starts a stroke by design, and for a refused press that writes its refusal. The paint app narrows the rule by where the press leaves its machine ([stage 4, step 4.9](2026-12-06-paint-app-review-rules.md)).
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
- Not tested: the order among gizmos, a mode and navigation on the pointer.
- The area's `on_keydown` fallback is the keymap stage `KeyChainDef.handler`, whose bindings may have no command. The paint canvas's Space key is declared there ([stage 4, step 4.1](2026-12-05-paint-app-stage-4-steps-a.md)).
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
  - The paint app keeps each mode's tool in a term of its own and `Mode` has one slot, so the app claims no `Mode` and the rule did not run there ([the slice B run](2026-12-06-paint-app-slice-b-run.md)).
  - Since review 59, `slotRestored` takes `own`: the slot belongs to this mode alone. An owned slot's mark ends at an input outside the mode that declares it writes the slot, and an unknowable match leaves the mark unknown. A shared slot, as `Mode` binds, must not set it, because a pick in another mode is the fault the rule is for. The shared form can fail a correct app whose pick is an undo step undone in another mode.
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
- Each of those needs code today. A `custom` rule is given the snapshot and the trace and can hold them ([the checker fixes](2026-12-05-ux-model-checker-fixes.md); question 32). The paint app stated four review findings that way ([stage 4, step 4.9](2026-12-06-paint-app-review-rules.md)).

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
  - The mock host's sizes are declared and not measured. path.ux measures them (3.3).
