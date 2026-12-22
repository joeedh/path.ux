# Reading UX model findings

What a finding says, the finding codes and how to fix each, when and how to exempt one, and the
mistakes builders have made. This page is part of [the UX model guide](index.md).

## Contents

<!-- toc -->

- [Reading a finding](#reading-a-finding)
  - [Statuses](#statuses)
  - [Tiers](#tiers)
  - [`given`](#given)
  - [Withdrawn results](#withdrawn-results)
- [Finding codes](#finding-codes)
  - [From the checker](#from-the-checker)
  - [House rules](#house-rules)
  - [Library trace rules](#library-trace-rules)
  - [Paint's own rules](#paints-own-rules)
- [Unverified results](#unverified-results)
- [Exempting a finding](#exempting-a-finding)
- [Common mistakes](#common-mistakes)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

## Reading a finding

Each finding (`Finding` in `check_frame.ts`) has a rule id, a status, a tier, a subject and a
message. `reportText` prints them grouped by status, violations first:

```text
  [static] house.machines-sound: list.drag: dragging: the machine holds the input in dragging with no desktop event that restores what it changed (given handler-writes:list.drag.drag.preview, handler-writes:list.drag.drag.drop)
```

The line reads: the rule `house.machines-sound`, the subject `list.drag: dragging` (a machine and
one of its states), what is wrong, and the claims the result rests on.

### Statuses

- **`proved`**: holds in every state the model allows. Static only.
- **`observed`**: held on the evidence supplied. A snapshot or trace result never proves.
- **`violated`**: a fault, in the app or in the description of it. Fix one of the two.
- **`unverified`**: the checker could not decide. The message says why. Not a pass.
- **`waived`**: a violation the app exempted itself from, with the reason shown.

### Tiers

`static` (from the model alone), `snapshot` or `trace`, saying which evidence the result came from.

### `given`

A proof often rests on claims the checker cannot test from the model alone. `given` names them:

- an invariant's id, or `definition:<path>`;
- `requires:<command>`, the claim that the command runs exactly where its `requires` holds;
- `command-writes:<command>` and `handler-writes:<machine>.<handler>`, the claims about what each
  writes;
- `exclusive-gesture:<machine>`, the claim that nothing else changes state during a gesture;
- `present:<node>`, a control's presence condition;
- `profile:<name>` and `type:<path>`.

When the evidence breaks one of them, every result resting on it turns `unverified`, with
"but only given X, which the evidence breaks". Fix the broken claim first, and the rest come back.

### Withdrawn results

A problem in the model itself is reported as a `well-formed` violation. The results that read the
faulty declaration turn `unverified`, and their message gains "but" followed by the problem. A
problem that names no one declaration (two terms at one path, say) withdraws every result. Always
fix `well-formed` findings before reading anything else.

The trace views print `withdrawn` for an unverified result whose message carries a ", but"
reason: a violation or an observation that the evidence took back, usually because the input had
not settled when the state after it was read.

## Finding codes

The id of a house rule or an app rule is the one written in the rule set (`house.*`, `paint.*`,
`touch.*`). A protocol's rules carry the scope of the claim, as `Selection.items-exist@paint_canvas`
does. The checker adds its own ids for evidence and for the model.

### From the checker

| Rule id                            | Means                                                                                                                                                 | Usual fix                                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `well-formed`                      | the model is inconsistent: two declarations under one id that differ, a route naming a missing node, a popup nothing opens, a misspelt term in a rule | fix the declaration the message names                                                       |
| `protocol:<name>@<scope>`          | a claim's slot is bound to state of the wrong type, or a required slot is missing                                                                     | bind the slot to the right term, or fix the claim's kind                                    |
| `conformance.requires`             | a command's answer in a snapshot or a trace disagrees with its `requires`                                                                             | change `canRun` and `requires` together; one changed alone gives this                       |
| `conformance.presence`             | a control is present where its presence condition fails, or absent where it holds                                                                     | fix the condition, or the code that builds the control; check whether the input had settled |
| `conformance.controls`             | a click reached a command other than the one its control declares                                                                                     | fix the control or its declaration                                                          |
| `conformance.keys`                 | a key was taken by something other than the declared key order predicts                                                                               | fix the keymap condition, the chain, or `handlers`                                          |
| `conformance.writes`               | a command changed a term it does not declare, or declares no writes so nothing was checked                                                            | add the term to the command's `writes`, or stop the command writing it                      |
| `conformance.declared-change`      | an input with no command changed state that whatever took it does not declare                                                                         | declare the control's writes (`controlWrites`), or find the hidden write                    |
| `conformance.watched`              | a watched term changed and its watchers were not told                                                                                                 | notify through `api.notifyChange` or a typed update, as the root `CLAUDE.md` describes      |
| `conformance.machines`             | a recorded gesture step does not match a declared row, or a cancel left state behind                                                                  | fix the machine's rows, or the code that runs them                                          |
| `conformance.opaque-reads`         | an opaque command's answer changed with a term it does not list in `reads`                                                                            | add the term to `reads`                                                                     |
| `conformance.kinds`                | one id is held by two terms whose kinds exclude each other                                                                                            | fix the kind of one of the terms                                                            |
| `conformance.takers`               | the trace could not say what took some inputs (unverified only)                                                                                       | usually nothing; it counts inputs taken by code the library cannot see                      |
| `definition:<path>`, invariant ids | an invariant or definition failed in a snapshot or trace, or could not be assumed                                                                     | fix the state, or the invariant                                                             |
| `profile:<name>`                   | an input in the trace breaks the profile's assumptions, such as a right click under `touch`                                                           | check which project recorded the trace                                                      |

### House rules

| Rule id                                         | A violation means                                                                               | Usual fix                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `house.every-command-is-visible`                | a command has no working menu or button route                                                   | add a menu row or a button, or waive it with the route it does have                            |
| `house.no-dead-bindings`                        | a binding is hidden by an earlier keymap in some editor's chain (subject `<scope>: <chord>`)    | move or drop the binding; waive an inert one that exists only to stop the browser              |
| `house.no-borrowed-keys`                        | a key pressed in one editor reaches another editor's keymap                                     | bind the key in the editor's own chain, or stop the fallback                                   |
| `house.select-all-key`, `house.select-none-key` | two editors claiming `Selection` bind the action to different chords                            | use one chord                                                                                  |
| `house.unique-keys`                             | one key names two controls in a scope                                                           | add a discriminator to one key                                                                 |
| `house.surfaces-declared`                       | a surface has raw handlers no machine describes                                                 | describe them as machine rows, or count them in `rawHandlers` and accept the unverified result |
| `house.press-covered`                           | a press on a surface matches no row in the start state                                          | add a row, even one that goes `idle --press--> idle`                                           |
| `house.machines-sound`                          | a machine state cannot be reached, cannot return, or holds the pointer with no restoring cancel | add `cancel` and `key:Escape` rows marked `restores`                                           |
| `house.min-target`                              | a control is smaller than 20 CSS pixels on its shorter side (`declares no size` is unverified)  | make it bigger; sizes come from the snapshots spec's measurement                               |
| `house.valid-state`                             | a value in a snapshot does not fit its declared type                                            | fix the term's type or `none`, or the code writing the value                                   |
| `house.controls-follow-commands`                | a control is drawn enabled while its command refuses, or disabled while it may run              | have the control ask `canRun`, as menu rows do                                                 |

For `house.machines-sound`, a drag with no way back, added to the notes model from
[the language page](language.md#a-model-by-hand-end-to-end). `machine` and `row` come from
`scripts/uxmodel/machine.ts`:

```ts
model.addMachine(
  machine(
    "list.drag",
    "idle",
    [
      row("idle", "press", "dragging"),
      row("dragging", "move", "dragging", { does: "drag.preview" }),
      row("dragging", "release", "idle", { does: "drag.drop" }),
    ],
    undefined,
    { "drag.preview": [notes], "drag.drop": [notes] }
  )
);
model.addNode({ scope: "list", key: "surface:view", roles: ["surface"] });
model.setSurface({
  node       : "list/surface:view",
  scope      : "list",
  machines   : ["list.drag"],
  rawHandlers: 0,
});
```

```text
violated (1)
  [static] house.machines-sound: list.drag: dragging: the machine holds the input in dragging with no desktop event that restores what it changed (given handler-writes:list.drag.drag.preview, handler-writes:list.drag.drag.drop)
```

Adding `row("dragging", "cancel", "idle", { does: "drag.restore", restores: true })` and the same
row on `key:Escape`, with `"drag.restore": [notes]` in the machine's `writes`, turns it into:

```text
proved (1)
  [static] house.machines-sound: list.drag: 5 rows: none is dead, every state is reachable and can return, and every held state can be cancelled with desktop events (given handler-writes:list.drag.drag.preview, handler-writes:list.drag.drag.drop, handler-writes:list.drag.drag.restore)
```

### Library trace rules

| Rule id                 | A violation means                                                              |
| ----------------------- | ------------------------------------------------------------------------------ |
| `trace.quiet-press`     | a press alone changed state                                                    |
| `trace.restoring-rows`  | a cancel or Escape left part of a gesture behind                               |
| `trace.declared-writes` | a command changed state beyond its declared writes and what derives from them  |
| `trace.quiet-refusal`   | a refused input, or one nothing took, changed state other than `refusalWrites` |

Paint narrows `trace.quiet-press` into `paint.quiet-press.start` and `paint.quiet-press.away`, since
a press that starts a gesture may change what its command declares.

### Paint's own rules

`playwright/paint/uxmodel_rules.ts` and `uxmodel_rules_custom.ts` hold the rules written from
paint's UX review. `FROM_REVIEW` maps each rule id to the review finding it states (`U1` and so
on), and each rule's `why` says which fix it chose, so a different fix that the review would also
accept may still fail it. The touch rules (`touch.target-spacing`, `touch.help-everywhere`,
`touch.canvas-pick-slop` and the rest) are in `uxmodel_rules_touch.ts` and
`uxmodel_rules_touch_custom.ts`.

## Unverified results

Most unverified results are expected and say exactly what was missing:

- `never compared with app.undo(): the snapshot does not show the control`: a menu row in a closed
  menu. The snapshots spec opens the menus only in its last snapshots (s38 to s52), so the
  earlier ones cannot see the rows.
- `a rule over recorded inputs is tested only when a trace is supplied`: a trace rule in a run with
  no trace.
- `declared types are tested against values only when a snapshot is supplied`.
- `an invariant is an assumption until a snapshot or a trace tests it`.
- `declares no size`: a node the snapshots never measured.
- `... was not compared, because ...`, naming an input that had not settled: the app was still
  working when the state was read.

Act on an unverified result when it covers something you meant to test. When a rule reports
`unverified` for every subject, it has checked none of them. When it reports nothing for a control
you expected it to check, it has not checked that control either. Count the subjects.

## Exempting a finding

A waiver says the app accepts a violation, and why:

```ts
model.waive({
  rule   : "house.every-command-is-visible",
  subject: "shape.translate(dx=1)",
  why: "A drag on the canvas and the shape's position fields move a shape too; the arrow keys nudge it by one.",
});
```

- The `subject` has to match the finding's subject exactly, as the view prints it.
- A waiver turns only a `violated` result into `waived`. On an `unverified` result it adds a note
  and changes nothing.
- A waiver that names a subject the rule no longer reports is itself reported as a violation, in
  any run that applies the rule: `a waiver names this subject, and the rule does not report it`.
  Delete it.
- `profiles` says which input profiles the reason was judged for. A waiver without it holds for
  the profile the rule set was written for, and lapses when `toTouch` moves the set; the transform
  log lists it for a new judgement. Paint's route waivers say `profiles: ["desktop", "touch"]`
  where the reason holds in both shells. An empty list excuses nothing.
- Paint's waivers are `ROUTE_WAIVERS` and `KEY_WAIVERS` in `playwright/paint/uxmodel_rules.ts`,
  put on the model by `waiveRoutes` as the schema is read.

Waive when the rule's reason does not apply to this subject and you can say why in one sentence a
reviewer would accept. Do not waive to make a view pass, and do not waive an `unverified` result:
find out what evidence it lacks.

Other ways to say less are not waivers and do not hide findings: `toolSorts`, `undescribed`,
`notModelled`, `untoldTies` and `notClaimed` in the declarations each record a gap with its reason.

## Common mistakes

- **Building a second term for a path the model already has.** A rule over a model read from JSON
  has to look terms up with `model.terms.get(path)` (paint's `termOf`), not build them again with
  `state(...)`. A second object at the path gives
  `well-formed: names: two different terms share the path ...` and turns every other result
  unverified. The same applies to a protocol that builds a term inside `rules`: build it once
  outside.
- **Reading a pass as "checked".** In stage 7, three touch rules skipped 38 of 124 controls without
  a word, and the log said the rules held for every control. Before trusting a rule, count the
  subjects it reported against the controls it should cover.
- **A reader page that measures nothing.** Paint's first touch reading had no viewport tag, every
  control counted as scrolled away, and the rules were silent. The spec now fails if a press
  reaches no control. When a size rule reports nothing at all, check that something was measured.
- **Regenerating a view without reading it.** `UPDATE_VIEWS=1` makes the spec pass whatever
  changed. Read the diff first.
- **Changing `canRun` without `requires`, or the reverse.** `conformance.requires` and
  `uxmodel_requires.spec.ts` catch it, but only in the states they drive. Change both in one edit.
- **A command with no `writes`.** It is not a promise to write nothing; it means "does not say".
  `conformance.writes` reports it unverified and the trace rules cannot decide about it. An empty
  list means it writes nothing.
- **A key row out of a machine's start state.** It never fires, and the model reports it. Bind the
  key in a keymap and start the machine with a `command:<id>` row.
- **Controls the adapter cannot see.** A part of a list row, a panel's title, or a callback control
  with no meta tag gets no node, so no rule sees it. In stage 7 the triangle in a layer's row and a
  panel's title were both too small, and no rule caught either, for this reason. Give the control a meta tag, or declare it as a family or as
  undescribed.
- **Flakes under load.** A spec that fails in a whole-suite run and passes alone is load, not a
  finding. Run it alone before calling it a fault. Never run two Playwright commands at once.
- **A stale schema view and a passing unit run.** `pnpm run test` compares `paint.notification.txt`
  against the committed `paint.schema.txt`, so it passes against a stale schema. Run the two
  chromium specs on every commit that touches paint.
- **Phone specs on the chromium project.** The chromium run includes some phone specs. A phone spec
  that fails there is not a desktop regression; check it on `Mobile Chrome` first.
