# Paint app stage 4: the steps of slice A

- These are steps 4.1 to 4.4 of [the stage 4 plan](2026-12-05-paint-app-stage-4.md), all done. They were moved here on 2026-12-06 to keep the plan under its size limit, with their numbers and text kept.
- [What slice A found](2026-12-05-paint-app-stage-4-slice-a.md) holds the results.

## Slice A: keys, controls and snapshots

### 4.1 What the language needs for slice A — done 2026-12-05

Landed on `master` after three reviews by fresh agents. [The record](2026-12-05-paint-app-stage-4-reviews.md) holds what each review found.

- [x] **A model and a snapshot read from JSON (C12, D5).** `schemaToJSON`, `schemaFromJSON`, `snapshotToJSON` and `snapshotFromJSON` in scripts/uxmodel/json.ts. The reader builds through the `Model` methods, and refuses a malformed form with one error.
  - The code that runs the checker passes the reader every term, kind and rule that its rule sets, protocols and profiles name. A rule written as code that is not passed is reported `unverified`.
- [x] **A stage for an editor's own key handler**, `KeyChainDef.handler`. A binding there may have no command.
- [x] **A value that stands for "none"**, `Term.none`. Unset is `undefined`, `null` or that value, in the evaluator, the solver and the trace comparison alike.
- [x] **A command's attributes**, `undoable` and `asynchronous`.
- [x] **A control that writes its own terms (D10)**, `NodeDef.writes`, a list.
- [x] **Ids as three fields (O4)** in scripts/uxmodel/ids.ts, and command ids with arguments (O5).
- [x] **A guard on term and kind identity.** The checker compares terms and kinds by identity. When two objects share a path or a name anywhere in the model, the rules or the evidence, every result is withdrawn.
- Left for slice B: a key in the handler stage that changes state declares no writes, so a trace says nothing about it.

A follow-up landed the same day, after four more reviews:

- [x] **A condition for a control that is not always there**, `NodeDef.present`, on a node or a family. Routes, `max-controls`, `unique-keys` and `press-covered` read it, and `conformance.presence` holds a snapshot or a trace to it.
  - In evidence, `present` says whether the control exists while its scope is shown. A host leaves out the controls of a popup that is closed.
  - The control that opens a popup can help prove a route and never refutes one, because the model does not say whether a popup outlives its opener.
- [x] **A withdrawal reaches only the results that read what broke**, for a problem with one node, machine, family or route and for evidence against one command's `requires` or one control's command.
- [x] **Three checks of the description against the evidence:** `conformance.kinds`, `conformance.requires` and `conformance.controls`.
- [x] **A second declaration under one id** can add a field that the first left unstated. When the two differ in any other way, the model reports a problem that names both values.
- [x] `max-controls` counts the members of a family, and is `unverified` where the solver cannot bound the set.
- [x] A slot that needs a set takes an ordered set.
- A route rule does not read a command's `requires`. A control that is present only where its command is refused still counts as a route, and a rule for that case is in the task list.

### 4.2 The adapter: what the app is — done 2026-12-05

Landed on `master` after two reviews. The adapter is scripts/uxadapter, its wiring to the app is paint/uxmodel, and documentation/uxadapter.md says what it reads and from where. The golden view of the result is tests/uxadapter/views/paint.schema.txt.

- [x] **Commands (O5, D9):** 41, each with its arguments. 37 registered tools have no route the adapter read, and each is sorted with a reason: 23 library only, 7 run by bound widgets, 6 gestures, 1 raw handler.
- [x] **`container.tool` records the full toolpath.** `PathToolMeta` gains `fullPath` and `classPath`. `toolPath` keeps what it held, and step 4.2 builds ids from `fullPath`.
- [x] **Keymaps:** 4 with 29 bindings, and the canvas's Space key declared by hand in the handler stage. The two mode keymaps carry a condition on `tools.mode`, which the adapter checks in every driven state.
- [x] **Menu rows from the menu's data (B6):** 25, read from each `DropBox.template` with no menu opened. The spec compares them with the rows of the opened menus.
- [x] **Controls over four driven states (D11):** 75 nodes: 30 in the menu bar and its menus, and 45 in the editors, 15 of which write terms. 30 have a presence condition written by hand and checked in every driven state.
- [x] **Controls the builders do not make:** four families declared by hand for the Layers list.
- [x] **State terms (C8):** 22 in the model, three typed by hand as references, and four invariants.
- [x] **A check that the hand-written parts name real things,** with their types, kinds and values in each driven state.
- [x] **Provenance** for each fact, in a side table.

What did not fit the language, what the hand-written parts rest on, and the faults found in the app are in [what slice A found](2026-12-05-paint-app-stage-4-slice-a.md).

### 4.3 The model of the app, first half — done 2026-12-05

Landed on `master` after one review. The hand-written parts are in paint/uxmodel/declarations.ts and in an `availability` table beside each `canRun` in paint/ops.

- [x] **A `requires` for each `canRun` that can be closed (D4).** Of 29 commands with a `canRun`, 3 close over terms that existed, 21 close with 13 terms the host computes, and 5 stay opaque. The plan expected 2, 12 and 11 of 26.
  - The host terms are read-only datapaths: eight facts about the active layer (its kind, whether it is visible, locked, the top or the bottom one, its shapes, and whether the selection is at either end of it), `toolstack.canUndo` and `canRedo`, the two ends of the brush radius, and whether a save is running.
  - Opaque: the four view commands read `ctx.canvas`, and paste reads the system clipboard and answers later.
  - A spec drives 23 states and compares a table written by hand, each `canRun`, and the `requires` as the model's evaluator reads it. They agree in every state. An error planted in any table or host term fails a test.
- [x] **Modes** as two values of `tools.mode`, done in step 4.2.
- [x] **Protocol claims.** `Selection` is claimed by the canvas and by the Layers editor, with `all` bound to the active layer's shapes, which is what Select All selects. A spec runs the static rules on the emitted model and requires every binding to be proved.
  - `Clipboard` is not claimed. Its slot for what the clipboard holds has no term, because the app reads the system clipboard and holds no fact at once.
  - `Mode` is not claimed. Each mode keeps its tool in a term of its own, and the protocol has one slot.
- [x] **Invariants.** Two are kept: the selection holds shapes of the active layer, and there is a brush. The rule: an invariant stays only if some code of the app reads the thing with no test.
  - Five were removed by that rule, among them "there is a layer" and "the active brush is one of the brushes". They may come back if the first run leaves a rule undecided for want of one.
  - A file with no brushes breaks the second. It is listed with the file that breaks it, so that step 4.4 can snapshot that state.
- [x] **Presence conditions** moved from the adapter's side table into `NodeDef.present`.

### 4.4 Snapshots, and the first run of slice A — done 2026-12-06

Landed on `master` after one review. The run's output is tests/uxadapter/views/paint.findings.txt, and [what slice A found](2026-12-05-paint-app-stage-4-slice-a.md) holds the sort.

- [x] **A snapshot** read in the page by scripts/uxadapter/snapshot.ts: every term's value, every command's answer with a pending mark for one that answers later, and every control of a shown scope with how it is drawn.
- [x] **Measured sizes (C14).** The smallest shorter side seen for each control goes into the model. A shape's press target is measured and is in no rule, because a shape is not a node.
- [x] **Snapshots over 45 states:** the driven states of steps 4.2 and 4.3, a file with no brushes, each menu open, a rename in progress and a collapsed panel. They are reproduced by the spec and not kept in the repository.
- [x] **The run,** with the house rules and the rules of `Selection`, and nothing written from the review (D7).
  - The plan's `enabled` rule could not do what the step wanted: for a command with a closed `requires` it never reads a control. The checker gained `controls-follow-commands` for it, which is a house rule now.
- [x] **Every finding sorted.** The first run had three faults of the checker, each fixed and landed before the run that is kept.
- [x] **The stage can stop here.** The pressure test expected this slice to report U1, U2, U6, U9, U11 and U21. It reported U1 and U2, and three faults the review does not have.
