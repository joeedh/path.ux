# The UX model language

The vocabulary of the model, each part with a short example, and then a small model built by hand
and checked. This page is part of [the UX model guide](index.md).

Everything below is declared on a `Model` (`scripts/uxmodel/model.ts`). An app built with the
adapter does not call these methods itself; the adapter builds them from the running app and the
declarations. The direct form is still the clearest way to learn what each piece means, and the
mock apps and unit tests use it.

The text form shown after each example is what `schemaText(model)` (`scripts/uxmodel/emit.ts`)
prints, and what `tests/uxadapter/views/paint.schema.txt` holds for paint. Paths such as
`predicate.ts` and `types.ts` below are in `scripts/uxmodel/`.

## Contents

<!-- toc -->

- [Kinds, terms and types](#kinds-terms-and-types)
- [Predicates](#predicates)
- [Scopes](#scopes)
- [Commands](#commands)
- [Nodes and families](#nodes-and-families)
- [Routes](#routes)
- [Keymaps and key chains](#keymaps-and-key-chains)
- [Machines and surfaces](#machines-and-surfaces)
- [Protocols and claims](#protocols-and-claims)
- [Rules](#rules)
- [Rule sets and profiles](#rule-sets-and-profiles)
- [Waivers](#waivers)
- [Evidence: snapshots and traces](#evidence-snapshots-and-traces)
- [A model by hand, end to end](#a-model-by-hand-end-to-end)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

## Kinds, terms and types

- A **kind** is a sort of domain element that state refers to by id, such as `Layer` or `Shape`.
  A kind may have a parent (`RectShape in Shape`).
- A **term** is one named, typed piece of state, declared with `state(path, type, options)` from
  `predicate.ts`. A term carries no value; the host binds a reader to it.
- The types are in `types.ts`: `bool`, `num`, `str`, `enumOf(name, ...values)`,
  `variant(name, tags)`, `ref(kind)`, `optional(type)`, `setOf(type)` and `orderedSet(type)`.
- `none` names the value the host holds for "unset", such as -1 for no active layer. Every check
  reads that value as unset.
- `instanceOf` ties a term to an instanced scope, so each instance has its own value (paint's
  `canvases[n].zoom`).
- A **fact** (`fact(path, type)`) is computed by the host for one input event, such as which
  button was pressed. It has no reader. Paint's canvas facts include `pointer.button` and
  `pointer.target`.

```ts
const Note = kind("Note");
const notes = state("notes.all", orderedSet(ref(Note)));
const selection = state("notes.selection", orderedSet(ref(Note)));
```

```text
kind Note
state notes.all: ordered set<ref Note> (unbound)
state notes.selection: ordered set<ref Note> (unbound)
```

The checker tells terms apart by object identity, not by path. Build each term once and pass the
same object everywhere. A second object at the same path withdraws every result; see
[Common mistakes](findings.md#common-mistakes).

## Predicates

Conditions are written in a closed language (`predicate.ts`): `and`, `or`, `not`, `eq`, `oneOf`,
`is` (a variant's tag), `isEmpty`, `nonEmpty`, `atLeast`, `contains`, `within` (one set inside
another) and `memberOf`. There is no arithmetic and no comparison of two terms. A tie such as
"cur is less than length" cannot be written; paint lists those under `untoldTies` instead.

## Scopes

A **scope** is a place that holds controls: an `editor`, a `header` (the menu bar, the screen) or a
`popup` (a menu, a sheet), declared with `scope(id, title, kind, parent)`. The adapter makes one
scope per editor class. A scope marked `instanced` may be shown several times at once, as paint's
canvas is when the screen is split.

## Commands

A **command** is a ToolOp invocation, keyed by its toolpath with arguments, such as
`layer.add(type='RASTER')`. Its declaration records:

- `requires`: a closed precondition, which must hold exactly where `canRun` lets the command run;
- `opaque` and `reads`: for a command whose availability the model cannot state, the terms its
  answer may change with;
- `writes`: the terms the command may change. Absent means "does not say", which leaves several
  trace checks undecided;
- `undoable` and `asynchronous` (shown as `finishes later`).

```text
command notes.delete() "Delete"
  requires notes.selection is not empty
  writes notes.all, notes.selection
  route hotkey Delete in list (keymap list.keymap)
```

## Nodes and families

- A **node** is a control or a menu row a user can point at. Its id is `scope/key`, and the key
  says what it does: `cmd:<command>` for a tool button or a menu row, `prop:<path>` for a bound
  widget, `open:<popup>` for an opener. Examples from paint:
  `paint_properties/prop:tools.strokeWidth`, `menu.Edit/cmd:app.undo()`,
  `menu/open:menu.Edit`.
- A node may carry `present`, the condition under which it exists, `writes` for a bound control
  that writes state with no command, `opens` for an opener, and `size`, its shorter side in CSS
  pixels.
- A **family** stands for one node per member of a set, such as one row per layer. Its pattern
  holds one `*`, so `paint_layers/item:Layer/*` has the member `paint_layers/item:Layer/7`.

```text
node paint_properties/prop:tools.strokeWidth roles bound-control writes tools.strokeWidth, doc.unsaved present when tools.mode = SHAPE
nodes paint_layers/item:Layer/* roles list-row for each of doc.layers
```

## Routes

A **route** says how a user reaches a command: `via` one of `hotkey`, `menu`, `button`, `gesture`
or `search`, from a scope. A button or menu route names its node, a hotkey route its chord and
keymap, and a gesture route its surface and machine. The route rules count these. A route that
disagrees with its node (the node runs a different command, or lives in another scope) is a
`well-formed` problem.

## Keymaps and key chains

- A **keymap** is a list of bindings from a chord to a command. A binding may carry `when`, so it
  exists only in some states, and a keymap may carry `when` as a whole. A binding with no command
  stands for a handler that acts on the key in code of its own. An `inert` binding takes the key
  and runs nothing, so the browser does not act on it.
- A **key chain** gives the order in which one editor's keymaps are tried. `keyFallbacks` records
  the screen keymap tried after every chain, and whether a key nothing matched is offered to the
  other editors' chains.

```text
keymap toolmode.shape when tools.mode = SHAPE
  ctrl+A -> shape.select_all()
keys paint_canvas: focused text input > gesture in progress > toolmode.paint > toolmode.shape > paint_canvas.keymap > screen.keymap > paint_canvas.on_keydown (own handler)
```

## Machines and surfaces

A **machine** is a small state machine over the pointer (`machine.ts`). Each row goes from a state,
on an event, to a state, with an optional guard (`when`), handler (`does`), command, and a
`restores` mark for a row that undoes everything the gesture changed. Rows are tried in order and
the first match fires. While a machine is away from its initial state it owns the pointer and the
keyboard.

- The events are `press`, `move`, `release`, `hold`, `cancel`, `hover`, `wheel`, `key:<chord>`
  spelled as `normalizeChord` spells it, and `command:<id>` to start a machine when a command runs.
- A key row out of the start state never fires; bind the key to a command and start the machine
  with a `command:<id>` row.
- `writes` on the machine names the terms each handler writes. A handler left out may write
  anything, which leaves results that depend on it undecided.
- A **surface** is the node that takes pointer input, with the machines that may claim it in
  order, and a count of the raw handlers on it that no machine describes.

Paint's painting machine, with its panning rows and its refusal rows left out:

```text
machine canvas.paint starts idle when tools.mode = PAINT
  idle --press--> stroking [pointer.blocked = false and pointer.button = left and ...]: run paint.stroke
  stroking --move--> stroking: stroke.dab
  stroking --release--> idle: stroke.finish
  stroking --cancel--> idle: stroke.restore (restores)
  stroking --key:Escape--> idle: stroke.restore (restores)
pointer paint_canvas/surface:view: canvas.paint > canvas.shape > (4 undeclared handler)
```

## Protocols and claims

A **protocol** (`library.ts`) is a contract an editor claims, with slots of state and actions bound
to commands. Claiming it adds its rules. The library has two:

- `Selection`: binds `items`, and optionally `active` and `all`. It requires `selectAll` and
  `selectNone` to be reachable by hotkey, menu or button, and adds the invariants
  `Selection.active-is-selected@<scope>` (when `active` is bound) and
  `Selection.items-exist@<scope>` (when `all` is bound).
- `Mode`: binds a mode term and a slot, and adds `Mode.slot-restored.<value>` trace rules.

Paint claims `Selection` in the canvas and in Layers, and says in `notClaimed` why it claims
neither `Clipboard` nor `Mode`.

## Rules

A rule is data (`model_rules.ts`, type `Rule`), with an `id` and a `why`. The kinds:

| Kind                         | What it holds                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------- |
| `route`                      | the selected commands each have a working route by one of `anyOf`                |
| `enabled`                    | a command is enabled, or refused, wherever `when` holds                          |
| `invariant`                  | a predicate holds in every valid state; also an assumption for the static proofs |
| `unique-keys`                | no key names two controls in one scope                                           |
| `no-dead-bindings`           | no binding is always taken first by an earlier keymap                            |
| `consistent-chords`          | every editor claiming a protocol binds an action to the same chord               |
| `consistent-via`             | every editor claiming a protocol offers an action by a common route              |
| `no-borrowed-keys`           | a key does not act on an editor the user is not in                               |
| `machines-sound`             | every machine state is reachable, can return, and can be cancelled               |
| `surfaces-declared`          | every pointer handler on a surface is a declared machine                         |
| `press-covered`              | every press on a surface has a declared row                                      |
| `quiet-press`                | a press alone changes nothing                                                    |
| `min-target`, `max-controls` | each control's size is at least `min`; a scope holds at most `max` of a role     |
| `valid-state`                | each value in a snapshot fits its declared type                                  |
| `controls-follow-commands`   | a control drawn enabled has a command that may run, and the other way round      |
| `trace`                      | at each matching recorded input, some state keeps its value or a predicate holds |
| `custom`                     | a check written as code, for what the other kinds cannot say                     |

A `trace` rule picks inputs with an `EventPattern` (`at`), and says what must hold:

- `keeps`: terms that keep their value, or `{ all: true }` with `exceptWrites`, `exceptDerived` or
  `except` to leave some out;
- `since`: compare with an earlier mark in the trace instead of the state just before;
- `ensures`: a predicate over the state after the input.

The library's trace rules are `QuietPressTrace` (`trace.quiet-press`), `RestoringRows`
(`trace.restoring-rows`), `DeclaredWrites` (`trace.declared-writes`), `QuietRefusal`
(`trace.quiet-refusal`), and the `slotRestored(...)` builder. Paint's `paint.refusal-clears` is a
short trace rule:

```ts
{
  kind   : "trace",
  id     : "paint.refusal-clears",
  why    : "A refusal left in the status line after a command runs describes a state that has gone.",
  at     : { ran: true },
  ensures: eq(termOf(model, "lastRefusal"), ""),
}
```

## Rule sets and profiles

- `rulesFor(model, name, house)` (`check.ts`) builds a `RuleSet` from house rules, the rules of
  every protocol claim, and the guarantees the model states about itself (such as the adapter's
  invariants). It carries the model's waivers.
- The house rules every mock app and paint start from are `houseRules` in
  `scripts/uxmodel/mockapps/house_rules.ts`: ids `house.unique-keys`, `house.no-dead-bindings`,
  `house.every-command-is-visible`, `house.select-all-key`, `house.select-none-key`,
  `house.no-borrowed-keys`, `house.surfaces-declared`, `house.press-covered`,
  `house.machines-sound`, `house.min-target` (20 px), `house.valid-state` and
  `house.controls-follow-commands`.
- A rule set is checked under a **profile**: `DESKTOP` (`machine.ts`) or `TOUCH` (`library.ts`),
  which lacks keys, hover and wheel and assumes one button with no modifiers. Under `TOUCH` a
  hotkey stops counting as a route, and a gesture that needs a key is unreachable.
- `toTouch(rules, { minTarget, maxToolButtons })` (`transform.ts`) moves a desktop rule set to
  touch. Each rule comes back `kept`, `changed`, `dropped`, `judgement` (a person has to rework it)
  or `added`, and `transformText(log)` prints the log. Paint's moved set is
  `paintTouchMoved` in `playwright/paint/uxmodel_rules_touch.ts`.

## Waivers

A **waiver** exempts one subject from one rule, with a reason: `model.waive({ rule, subject, why,
profiles })`. See [Exempting a finding](findings.md#exempting-a-finding).

## Evidence: snapshots and traces

- A **snapshot** (`Snapshot` in `model.ts`) holds term values, each command's answer (enabled,
  refused with a reason, or pending), each shown node's presence and enabled state, the open
  scopes and the active scope, and, for instanced scopes, each instance's own values.
- A **trace** is a list of `TraceEvent` (`trace.ts`). Each holds the input
  (`key <chord>`, `click <node>`, `edit <node>`, `pointer <event> <surface>` or `other ...`),
  what took it (`takenBy`, such as `keymap screen.keymap`), the command it reached, whether it
  ran, the refusal, the machine row it fired, the state before and after, the terms whose watchers
  were notified, and whether the input had **settled** when the state after it was read.

## A model by hand, end to end

This is the smallest useful run, written the way the unit tests in `tests/uxmodel/` write theirs.
The imports are relative to a file in `tests/uxmodel/`. It was run for this guide, and the output
below is what it printed.

```ts
import { check, reportText } from "../../scripts/uxmodel/check";
import { QuietRefusal } from "../../scripts/uxmodel/library";
import { Model, scope, type Rule } from "../../scripts/uxmodel/model";
import { nonEmpty, state } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { kind, orderedSet, ref } from "../../scripts/uxmodel/types";

const Note = kind("Note");
const notes = state("notes.all", orderedSet(ref(Note)));
const selection = state("notes.selection", orderedSet(ref(Note)));

const model = new Model();
model.addKind(Note);
model.addScope(scope("list", "Notes"));
model.addTerm(notes);
model.addTerm(selection);
model.addCommand({
  id      : "notes.delete()",
  name    : "Delete",
  requires: nonEmpty(selection),
  opaque  : false,
  reads   : [],
  writes  : [notes, selection],
});
model.addKeymap({ id: "list.keymap", bindings: [{ chord: "Delete", command: "notes.delete()" }] });
model.setChain({ scope: "list", keymaps: ["list.keymap"] });
model.addRoute({
  command: "notes.delete()",
  via    : "hotkey",
  scope  : "list",
  chord  : "Delete",
  keymap : "list.keymap",
});

const rules: Rule[] = [
  {
    kind    : "route",
    id      : "app.every-command-is-visible",
    why     : "A command reachable only by a hotkey cannot be discovered by looking.",
    commands: { all: true },
    anyOf   : ["menu", "button"],
  },
];
console.log(reportText(check(model, { name: "guide", rules })));
```

```text
violated (1)
  [static] app.every-command-is-visible: notes.delete(): needs a route by menu or button; has hotkey
```

Adding a button and its route fixes it:

```ts
model.addNode({
  scope  : "list",
  key    : "cmd:notes.delete()",
  roles  : ["tool-button"],
  command: "notes.delete()",
});
model.addRoute({
  command: "notes.delete()",
  via    : "button",
  scope  : "list",
  node   : "list/cmd:notes.delete()",
});
```

```text
proved (1)
  [static] app.every-command-is-visible: notes.delete(): reachable by hotkey, button
```

A trace with one refused input that still changed the selection, checked with `QuietRefusal`:

```ts
const at = (selected: string[]) => ({
  values: new Map([
    [notes, ["n1", "n2"]],
    [selection, selected],
  ]),
  enabled: new Map([["notes.delete()", selected.length > 0]]),
});
const trace: TraceEvent[] = [
  {
    input   : "key Delete",
    scope   : "list",
    takenBy : "keymap list.keymap",
    command : "notes.delete()",
    ran     : false,
    refusal : "Nothing is selected.",
    before  : at([]),
    after   : at(["n1"]),
    notified: [],
  },
];
console.log(reportText(check(model, { name: "guide", rules: [QuietRefusal] }, { trace })));
```

```text
violated (1)
  [trace] trace.quiet-refusal: input 0 (key Delete): notes.delete() refused it ("Nothing is selected."), and notes.selection changed
unverified (1)
  [trace] conformance.declared-change: state: no recorded input was compared: ...
observed (1)
  [trace] conformance.keys: key dispatch: the declared key order decided in each of 1 recorded input(s)
```

The `conformance.*` results come with any trace; they test the model's own claims against it.
