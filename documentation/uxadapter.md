# The UX model adapter

`scripts/uxadapter/` reads a running path.ux app, in its own page, into a `Model` of the UX model
language (`scripts/uxmodel/`). It builds the model through the `add*` methods, and
`schemaToJSON` writes it. It is reached as `path.ux/uxadapter`; the `pathux` barrel does not
export it.

A description may leave a fact out and say so in `side`, but it must not state something false.
Where the adapter cannot tell, it fails the read or records an issue rather than guess.

For how to use the model and its checker as a whole (the language, running the specs, and reading
the findings), start with [the UX model guide](uxmodel/index.md).

## What it reads, and from where

- **Commands** (`commands.ts`)
  - The id is the toolpath with its arguments, as the app wrote it, without a `|Label` or
    `::Hotkey` suffix (`parsePathOverrides`).
  - Name, modal, undoable and the input names come from `api.toolPaths` and the class's
    `_getFinalToolDef()`.
  - A command has a `canRun` when its class overrides `ToolOp.canRun`. When it may run is then
    the caller's to declare (see "When a command may run" below).
  - A command finishes later when its `exec` is an async function, or when the caller declares
    that its `exec` starts work it does not await (`finishesLater`). Otherwise `asynchronous` is
    absent, which means unknown, never no.
- **Keymaps** (`keymaps.ts`)
  - The screen keymap, and each editor's `getKeyMaps()` in the order it returns them.
    `side.chainsByState` keeps that order for each editor in each state.
  - A chord is spelled the way `normalizeChord` spells it.
  - A keymap with no `pathid` is named `<areaname>.keymap`. A second one an editor returns in
    the same state is named `<areaname>.keymap#2`, and the clash is an issue. Two keymaps under
    one name that bind different keys are an issue too.
  - The dispatch order is written into `model.hostNotes` with the `FrameManager` lines that
    implement it: modal tool, text box, area keymaps, screen keymap, `on_keydown`.
- **Menus** (`menus.ts`)
  - Rows come from each menu bar `DropBox`'s `template`, without opening the menu.
  - A row that is code (a function, a built `Menu`, a custom entry) is reported as unreadable.
- **Controls** (`controls.ts`)
  - A tool button is read from its `StdUXMeta` record (`PathToolMeta.fullPath`).
  - A bound widget is read from its `datapath` attribute. A widget's own parts are skipped.
  - Each editor class is one scope. The area ids of each node go in `side.areaIds`.
  - Label, tooltip and hotkey text go in `side.text`, keyed by node id.
  - Pages of a tab container that are not open are read. Their controls are not drawn, but
    they are present, one tab press away.
- **Chrome** (`controls.ts`, `countChrome`)
  - Dock tabs, a docker's add tab, page tabs, panel header toggles and the borders between
    areas are counted per scope and state in `side.chrome`. Borders are in the scope `screen`.
  - A person operates all of them, and none of the choices they make is a term, so each sort
    is listed in `side.undescribed` with what it does and why it is left out.
- **States** (`merge.ts`)
  - Controls are read in each state the caller names, then merged into one node each.
    `side.presence` records the states a node was built in, drawn in and present in, and how
    many areas drew it in each.
  - Each term outside a list member is recorded in each state; a list as its members' keys.
- **Terms** (`terms.ts`)
  - Every datapath under the api's root struct, typed from its property: int and float give
    `num`, bool gives `bool`, string gives `str`, enum gives `enumOf`, flags give `setOf`.
  - A list is an ordered set of references to the kind the caller declares for it. The
    structs its members can be are read too, for the kind check below.
  - A path mapped with `.readOnly()` is marked read-only and listed in `side.readOnlyTerms`.
  - A field of a list member (`doc.layers[n].name`) is keyed state, which the model does not
    have. It goes in `side.keyedTerms`.
  - Colors, curves and other property types with no state type go in `side.unfit`.
  - A path the caller declares not modelled stays out, and `side.notModelled` keeps its value
    in each state with the reason.

## What a control writes

- A bound control writes the term its datapath names, unless that term is read-only. A control
  on a read-only term has the role `display` and no `writes`. A number slider on one still
  looks draggable, but `setValue` throws for a read-only property (`controller_abstract.ts`),
  so the value never changes.
- A declared view widens a write. `tools.brush.*` is read through `tools.activeBrush`, so a
  control that writes `tools.activeBrush` also writes every term under `tools.brush.`.
- `side.writeMode` records, for each bound control, whether its write goes through
  `app.prop_set` and is undoable, or sets the value directly, with the source line that
  decides it. A widget is undoable when `useDataPathUndo` is set (`ui_base_datapath.ts`); a
  list box when `useActiveUndo` is set (`ui_listbox.ts`).

## Presence

- A control present in only some of the states its scope was open in needs a condition in
  `Declarations.presenceConditions`. The condition must hold in exactly the states where the
  control was present, or the read fails. A control with no condition fails it too.
- The condition becomes the node's `present`, so the model knows which controls are present
  together.
- A control is present when it is drawn or sits on a closed tab page. A control on a closed
  page that the app has also hidden in it counts as present, since the adapter cannot tell.

## Keymaps that follow state

- A keymap that an editor returns in only some states needs a condition in
  `Declarations.keymapConditions`. Without one the read fails, since a keymap with no `when`
  reads as always live.
- Each condition is evaluated in every state against the values read there. If it is true
  where no editor returned the keymap, or false where one did, the read fails.
- `side.keymapPresence` keeps the states each keymap was returned in.
- The screen keymap is one keymap across the states. A binding in only some takes, as its
  `when`, the condition `screenKeysWhen` names for its chord. The read fails where the two
  disagree, or where states order one chord's bindings differently. A named chord bound alike
  everywhere is an issue.
- `inertKeys` names hotkeys that take a key and run nothing; each becomes an `inert` binding.

## Conditions and invariants

- Every hand-written condition, invariant and precondition is a function of a `PathPreds`
  (`path_preds.ts`), which builds predicates over the model's terms by path. A path the model
  lacks fails the read and names the declaration that reads it.
- A keymap or presence condition may read only the terms `conditionTerms` allows for its sort,
  so a stray term that happens to agree with the driven states is refused.
- An invariant is a fact about the terms that some code of the app reads with no test of its
  own, and breaks without. Its `why` names that code. A fact that merely holds in the usual
  states, and that nothing relies on, is not declared.
- An invariant goes in the model as a guarantee, after the adapter checks it in every driven
  state; a breach fails the read.
- When a file the app loads can break an invariant, `brokenByLoading` names that file, and the
  invariant goes in `side.brokenByLoading`. A later step can load the file and report the
  breach as a fault of the app.
- A tie the predicate language cannot write, such as `toolstack.cur < toolstack.length`, goes
  in `side.untoldTies`.

## When a command may run

- `Declarations.availability` maps a command id, the toolpath with its arguments, to either a
  `requires` written over the model's terms or an `opaque` reason. A `requires` goes in the
  command's `requires`; an opaque reason goes in `side.opaque`.
- A command whose tool has a `canRun` and no declaration is an issue, and the command stays
  opaque. The read fails on a declaration for a tool with no `canRun`. It fails on a
  declaration for an id that no route names as well.
- The adapter does not check a `requires` against `canRun`; the paint app's
  `uxmodel_requires.spec.ts` does, in driven states.
- A precondition that reads the op's inputs, `ctx.canvas`, the pointer, or an answer that
  arrives later stays opaque.
- An entry may also say what the command changes. `writes` lists terms by path and goes in the
  command's `writes`; an empty list says the command changes no term. `outside` names what it
  changes that no term holds, such as pixels, the clipboard or a file, and goes in the command's
  `note`. A tool with no `canRun` may have an entry with `writes` alone. The read fails on a
  write that names no term, and on an `outside` with no `writes`.
- A command with no `writes` does not say what it changes, and the checker leaves its changes
  unchecked.

## Protocol claims

- `Declarations.claims` binds a protocol's slots to terms and its actions to command ids, in
  one scope, and with a kind or slot types where the protocol takes them. The adapter checks
  that each name is in the model and calls `model.implement`; whether the claim is right is the
  checker's question.
- `side.claims` keeps each claim with its reason.
- A claim whose required slot cannot be bound is not made, and neither is one that brings no
  rule. `Declarations.notClaimed` lists such protocols with the reason, in `side.notClaimed`.
- `Mode` and `Selection` (from `scripts/uxmodel/library.ts`) are re-exported from
  `path.ux/uxadapter` for the caller to claim.

## Families

- A family is a set of controls the builders do not make, such as the rows of a list built with
  raw listeners. Its CSS selector must match once per member in each area of its scope, in
  every driven state.
- Its command is a tool class path with no arguments, such as `layer.set_active`, and
  `memberArg` names the input that takes the member's key. Both go in `side.familyCommands`,
  and the tool must have that input. A recorder that later sees such a run reports it as the
  class path plus the member, not as one command id per member.
- What the model cannot say about a family's press goes in `side.requiresLater`. Such a
  family gets no command in the model, which would say every press runs it.
- Controls that match a selector but are not one per member of any term are declared as
  undescribed. They stay out of the model and are listed in `side.undescribed` with the reason.

## Machines and pointer surfaces (`build_machines.ts`)

- A caller declares facts (a name with `"bool"` or named values and a `typeName`), machines
  (`id`, `initial`, `live`, `transitions`, `writes`) and surfaces (`scope`, `key`, `selector`,
  `machines`, `rawHandlers`, `why`).
- A machine's guards are written with `PathPreds` for terms and `fact(name)` for facts. A fact not
  declared, a handler writing a path that is no term, and a row whose command no registry holds
  each fail the build. So does a machine no surface runs.
- A surface fails the build when its scope is not shown, it runs a machine not declared, or its
  selector matched nothing in every state or twice in one area.
- Each surface becomes a `pointer-surface` node, and each row with a command becomes a route
  `via: "gesture"` to that node. The command is made from the route like any other.
- A snapshot or live read records the surface for each instance of its scope, present while
  the first element its selector matches is shown. The sizes view measures it.

## Registered tools with no route

- A registered tool that no route the adapter read names is listed in `side.unrouted`. These
  tools are not unreachable; the adapter only reads buttons, menus, keymaps and families.
- The caller sorts each one as `gesture`, `raw handler`, `run by bound widgets` or
  `library only`, with the reason. An unsorted tool is an issue. A sorted tool that no
  registry holds fails the read, and a sorted tool that a route does name is an issue.
- The library's own tools are sorted by default (`libraryToolSorts` in `library_declarations.ts`),
  and `tests/uxadapter/libraryDeclarations.test.ts` holds that list equal to the tools the library
  registers on import. A sort the caller declares replaces the default for its tool.

## What the caller declares (`types.ts`, `Declarations`)

- Kinds, with the lists whose members they are and the struct each stands for.
- Terms the data API holds as plain ids, such as `doc.activeLayer`, typed as references, with
  the value that means none.
- Facts, machines and pointer surfaces, as above.
- Families, undescribed controls, the keys an editor's own `on_keydown` takes, extra control
  writes, views, tool sorts, keymap and presence conditions with the terms they may read,
  invariants, paths not modelled, untold ties, tools that finish later, each command's
  availability and protocol claims, as above.
- Every failure goes in one error (`declare.ts`, `DeclarationCheck`).

## What the hand declarations rest on

Each check below runs at read time. A check against the driven states holds only for those
states; the last column says what would catch a wrong declaration they do not reach.

| Declaration              | Checked at read time                                                                                                    | Caught only later                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Kind                     | the struct exists, and covers the structs of its lists' members                                                         | nothing more                                                               |
| Id term                  | an int property; in every driven state, unset or a key of a list of its kind; a term under a list member is not checked | a value outside the driven states, by a snapshot                           |
| Set term                 | a list property; each member a key of a list of its kind                                                                | as above                                                                   |
| Family                   | the scope, a list of the pattern's kind, the tool and its input, one match per member per area in every driven state    | a state where rows and members differ, by a snapshot                       |
| Undescribed control      | the scope, and a match in some state                                                                                    | nothing; it makes no claim                                                 |
| On_keydown keys          | the editor has an `on_keydown`                                                                                          | which keys it takes, by a trace                                            |
| Control write            | the node is a bound control, and the term exists and is not read-only                                                   | a write it misses, by the spec's real input or a trace                     |
| View                     | the prefix names data API paths, and the selecting term exists                                                          | a view too short or missing, by the spec's real input on every writer      |
| Keymap condition         | reads only allowed terms; agrees with every driven state                                                                | a state the driven ones miss, by a trace                                   |
| Presence condition       | reads only allowed terms; agrees with every driven state                                                                | as above                                                                   |
| Invariant                | reads terms of the model; holds in every driven state                                                                   | a breach elsewhere, by a snapshot or a trace (`check.ts` treats it so too) |
| Requires                 | reads terms of the model; the tool has a `canRun`; a route names the command                                            | disagreement with `canRun`, by the app's own driven-state spec             |
| Opaque reason            | the tool has a `canRun`; a route names the command                                                                      | nothing; it makes no claim                                                 |
| Claim                    | the scope, kind, terms and commands are in the model                                                                    | whether it is right, by the checker's rules                                |
| Not modelled, untold tie | the paths exist                                                                                                         | nothing; they say less                                                     |
| Finishes later           | the tool is registered                                                                                                  | an exec that awaits everything, only by reading it                         |
| Tool sort                | the tool is registered and no route names it                                                                            | a wrong sort, only by reading the source                                   |

## What it returns (`read_app.ts`, `readApp`)

- `schema`: the model's JSON form.
- `side`: tables the model has no field for, such as text, presence, command facts, opaque
  reasons, claims, write modes, views, chrome counts, terms not modelled, invariants, issues and
  provenance. `ReadOptions.stateExtras` adds the caller's own values per state.
- `problems`: the model's own problems.

## Snapshots (`snapshot.ts`, `readSnapshot`)

`readSnapshot(ctx, { model, families, extras })` reads the running app once, against a model
`schemaFromJSON` read, and emits the snapshot with `snapshotToJSON`. The rule for a schema holds
here too: a snapshot may leave a fact out, and must not record one the app did not show.

| Fact                  | Read from                                                                                                                                                         | Left out when                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A term's value        | `api.resolvePath` and `api.getValue`; an enum by the name of its number, a flag set by its names, a list by its members' keys                                     | the path does not resolve or throws, such as `tools.brush.*` with no brushes                       |
| A command's answer    | its class's `canRun(ctx, api.createTool(ctx, id))`, asked as a menu row asks it; a refusal's `reason` is its text                                                 | `canRun` throws; a promise is recorded `pending: true`, with no answer                             |
| A control's `present` | drawn (`checkVisibility`); built and not drawn is absent                                                                                                          | its scope is not shown; it is on a tab page that is not open, or in a collapsed panel              |
| A control's `enabled` | how it is drawn: its meta record's `enabled`, which reads the widget's `disabled` or a menu row's `disabled` accessor; else `UIBase.disabled`                     | a widget whose parts bound to its datapath disagree; a control that is absent is recorded disabled |
| A control's refusal   | its meta record's `refusal` while it is disabled                                                                                                                  | the control is enabled, or carries no text                                                         |
| A family member       | each element the family's selector matches, its member id from `memberAttribute` on it or above it; recorded enabled, since a plain element has no disabled state | the family names no `memberAttribute`                                                              |
| `openScopes`          | each editor drawn, the menu bar, each menu-bar dropbox whose menu is on the menu wrangler's stack, and every header scope                                         | an open scope the model does not have, which goes to `leftOut`                                     |
| `activeScope`         | the open menu, else the editor of `screen.sareas.active`                                                                                                          | the scope is not in the model                                                                      |
| `sizes`               | the shorter side of each drawn control's `getBoundingClientRect`, in CSS pixels; a list box's from its smallest drawn row                                         | the control is not drawn; a list box with no rows                                                  |
| `unreached`           | each drawn control a press at its centre does not land on, by `elementFromPoint` through every shadow root                                                        | nothing: it is layout, recorded beside the snapshot and not judged                                 |

- Controls are keyed as the schema keys them (`controlKey`, numbered `#n` within an area), and
  menu rows as `addMenus` keys them.
- `enabled` records how a control is drawn to the user, not what a press on it does. A Layers
  row is recorded enabled even where a press on the active row runs nothing, and a tool button
  drawn enabled is recorded enabled while its command refuses. A press on such a button runs
  the command, which refuses and shows its reason in the status line.
- A widget made of parts bound to its own datapath, such as `numslider-textbox-x` (a slider and
  a text box), is recorded from its parts: disabled when every part is, enabled when every part
  is. With no brushes the outer element is not disabled while both parts are. Parts that
  disagree leave the control out. No other widget in the paint app has bound parts; the curve
  widget's parts are bound to nothing.
- A control made of rows, such as the brush list, is measured by its rows, since a press lands
  on a row. A control scrolled or clipped out of view is still present with its real size, and
  is listed in `unreached`.
- Two editors of one class that draw a control differently give no one answer, so the control
  is left out and named in `leftOut`.
- A control of a shown scope that no editor drew is recorded absent, unless it was left out.
- `measuredSizes(schema, states)` (`sizes.ts`) puts the smallest size of each control over all
  snapshots into the schema's `size`, a family's from its smallest member, and returns the
  sizes per state, the controls whose size differs between states, and the provenance
  `measured` for each.
- What a snapshot leaves out by design, each named in `leftOut` where it applies:
  - facts, and the values of keyed terms (`doc.layers[n].*`);
  - whatever a pending `canRun` settles to: the answer comes after the moment the snapshot
    records. Beside it, `pendingRows` keeps the `aria-disabled` of the command's row in an open
    menu, which shows what a menu that asked the same question draws while it waits;
  - the controls the model does not declare, and anything about a closed popup;
  - a control on a tab page that is not open, and a control in a collapsed panel. Neither the
    page nor the panel is a scope of the model, and no term holds which page is open or
    whether a panel is collapsed, so the snapshot cannot say what they would show.

### Instances

- A declaration in `instances` names an editor that may be shown in several areas, the list
  datapath holding each open editor keyed by its area id, and the fields each holds alone. The
  editor's scope is built `instanced`, and each field is a term `<list>[n].<field>` declared
  `instanceOf` the scope. A field the data API lacks, or a scope no editor of that name was read
  for, fails the read.
- `readSnapshot` records each area of an instanced scope as an instance named `<scope>#<area id>`.
  An instance's values are read through the list by its area id, and its controls are those
  its area draws. The shared `values`, `nodes` and `openScopes` leave the instanced scope out.
- The snapshot names the instance in use only when the caller tracks it (`inUse`).
  `InUseTracker` takes it to be the area that last received a press or a key.
- The recorder that writes traces against the same reader is described in
  [The UX model recorder](uxrecorder.md).

## The paint app

- `paint/uxmodel/` holds the paint app's states, its declarations, and `readPaintModel`.
- `paint/uxmodel/index.html` loads the app with the reader. `buildtools/esbuild.mjs` builds it
  into `paint/dist/uxmodel.js`, which is git-ignored and outside `dist/`, so
  `build_package_new.sh` does not ship it. It is a second paint bundle, so the reader shares
  the app's copy of path.ux.
- The canvas is an instanced scope. Each canvas's zoom, pan and held Space are the terms
  `canvases[n].zoom`, `panX`, `panY` and `spaceDown` of its instance. `canvas.*` is not
  modelled: it reads whichever canvas the context names, and with two canvases it changes when
  the pointer moves to the other. With the only canvas closed, `canvases` is empty and `canvas`
  still reads the closed editor, which is a fault in the app.
- `playwright/paint/uxmodel_schema.spec.ts` runs it, writes the JSON to `paint/artifacts/`,
  and checks it against the app and against tables written by hand from the app's source:
  - the menus;
  - the controls drawn in each of the four states, counted by a walk of the page that does
    not use the adapter (`uxmodel_dom.ts`); the walk fails on a tag it has not sorted;
  - every keymap binding, the keymap conditions, and each editor's keymaps in each state;
  - undoable and finishing later for twelve commands, and the writes of every writing control;
  - one real input on every control that writes, which must change a term and only terms it
    writes;
  - that `side.issues` is the list the spec expects.
- It also compares the text view with `tests/uxadapter/views/paint.schema.txt`. Run it with
  `UPDATE_VIEWS=1` to rewrite the view. `UXMODEL_SCHEMA_COPY=<file>` writes a second copy of
  the JSON, for a run outside the browser.
- Each op's `availability` sits beside its `canRun` in `paint/ops/`. `paint/uxmodel/declarations.ts`
  gathers them, and writes the library's own commands' (undo, redo, save, save as).
- A refused command may change `lastRefusal`, where the refusal reporter (`paint/app.ts`,
  `setRefusalReporter`) puts its reason; `refusalWrites` declares it.
- The same entries declare writes, built from the groups in `paint/ops/written.ts`. Undo, redo,
  new and open declare none: each changes whatever its step or file holds, and new and open
  reset the view of every canvas, which a write naming the input's own canvas cannot say.
- `playwright/paint/uxmodel_writes.spec.ts` runs each command in each of the driven states where
  it may run, and fails on a term it changed that it does not declare.
  - A declared `canvases[n]` term covers only the canvas the command ran in. A change to another
    canvas fails, except the view commands' change in the two-canvas state, which is the pinned
    wrong-canvas fault.
  - Each state, and each run, waits for two of the screen's update passes, so a change the state
    left undrawn (a loaded file's view fit) is not charged to the command.
  - Each declared term that no run changed is a doubt about the declaration rather than a fault.
    They are written to `tests/uxadapter/views/paint.writes_unseen.txt`; run with
    `UPDATE_VIEWS=1` to rewrite it.
  - It does not run the commands that open a dialog or a file, or the gesture commands, which the
    recorded sessions hold.
- The preconditions read terms that `paint/core/context.ts` adds as read-only datapaths:
  `activeLayer.*` (kind, flags, place and shapes of the active layer, and whether the selection
  can move up or down), `toolstack.canUndo` and `canRedo`, `brushAtLargest`, `brushAtSmallest`
  and `saveRunning`.
- `playwright/paint/uxmodel_requires.spec.ts` drives 25 states, among them a loaded file with
  no layers, and compares three answers for each closed command: a table written by hand from
  the ops' source, what `canRun` answers, and the `requires` evaluated with the model's own
  evaluator. Each `requires` must be seen both true and false, or the spec names why one side
  is out of reach. The invariants are checked in the same states.
- `playwright/paint/uxmodel_claims.spec.ts` runs the checker's static tier in Node on the schema
  the app emits. It asserts that the model has no problems, and that every finding judging a
  claim's bindings is proved, except a list written in the spec with a reason for each entry.
- `playwright/paint/uxmodel_presence.spec.ts` holds the shape panel's presence condition
  against the page with shapes selected and none active.
- The paint app claims `Selection` in the canvas and in Layers, with `all` bound to the
  active layer's shapes, which Select All selects. It does not claim `Clipboard`: whether the
  clipboard has shapes is known only when paste's read of the system clipboard answers, later.
  It does not claim `Mode`, which has one slot for every mode while each mode keeps its tool in
  a term of its own.
- `tests/paint/faults_pinned.test.ts` pins faults of the app as they behave today. A file with
  no layers or no brushes loads, and with no brushes `brush.step_radius`'s `canRun` throws.
  `layer.clear` on an empty layer and `shape.select_all` with every shape selected change
  nothing and leave an undo step. The step that fixes one flips its test.
- `playwright/paint/faults_pinned.spec.ts` pins three faults of the Layers list the same way:
  - The visibility toggle writes through `DataPathSetOp`, which has no `calcUndoMem`. The tool
    stack logs `calcUndoMem: implement me!` when it measures that step, before the next command.
  - A press on the active layer's row runs nothing (`layer_list.ts:355`).
  - Only the name text, about 17 px high, takes the double-click that renames a layer.

### Snapshots of the paint app, and the first run of slice A

- `playwright/paint/uxmodel_snapshots.spec.ts` takes 52 snapshots, each about 17 KB:
  - the adapter's four states;
  - the requires spec's 25 states, which live in `playwright/paint/uxmodel_states.ts`;
  - one state for each entry of `side.brokenByLoading`, which is a loaded file with no brushes;
  - the Properties editor's Document page, which no other state opens;
  - the shape panel built for an active shape and hidden once none is active, with the
    Document page open, so the hidden panel is on the closed page;
  - a layer rename in progress, where the name is an input;
  - the New Shape panel collapsed by a press on its title. A press on the title's label
    toggles the panel (`ui_panel.ts:330-345`);
  - two canvases with the second zoomed by its own key, and then the first put in use and
    zoomed from the View menu. Each canvas is an instance, and the one in use is the canvas
    the key went to;
  - each menu open on a fresh page, each again after some edits, and Edit after an undo;
  - Edit open while a clipboard answers two seconds late, and again once it has answered.
- `paint/uxmodel/page.ts` exposes `readSnapshot(schema)`. Beside each snapshot it puts the
  press target of every shape a canvas can pick. To measure it, the page asks the canvas's own
  `pick` along the two lines through the shape's middle, every quarter pixel, and keeps the
  shortest run of points that pick the shape.
- Each snapshot is read back with `snapshotFromJSON`. The measured sizes go into the schema,
  and the run in `playwright/paint/uxmodel_run.ts` checks every snapshot against these rules,
  under the desktop profile:
  - the house rules, among them `controls-follow-commands`, which compares each drawn control
    that names a command with the command's recorded answer;
  - the rules of the claimed `Selection`;
  - the model's invariants;
  - the conformance rules the checker adds for a snapshot.
- Checks in the spec that read the page without the adapter, so they fail on a wrong snapshot
  before any view does:
  - In every state, each control's recorded presence is compared with what `drawnPaths`
    reads: drawn controls, and controls built and not drawn, which must not be recorded
    present.
  - On a fresh page, five sizes are compared with Playwright's `boundingBox`: the active
    layer's name and row, a brush row, the paint mode button and the radius slider.
- `tests/uxadapter/snapshot.test.ts` runs `readSnapshot` on a live page built for the
  adapter's fixture model, once for each fact a snapshot records and each thing it leaves out.
- The spec checks that every scope a snapshot records a control in is listed in
  `openScopes`, and that the only other open scopes are header scopes, whose keymaps are live
  while the app runs. The checker reads a node only in a scope listed open.
- Two committed views hold the result. `UPDATE_VIEWS=1` rewrites them, and the spec fails
  when one is stale:
  - `tests/uxadapter/views/paint.findings.txt` lists each finding once, with the snapshots it
    came from.
  - `paint.sizes.txt` lists each control's sizes, then the controls a press at their centre
    does not reach at 1280x720. Raise, Lower and the shape fields below X1 sit below the
    Properties editor's fold; so do the brush color, falloff and strength in paint mode. An
    open menu covers the canvas header's buttons. That is layout, which this stage records
    and does not judge.
- The snapshots are not committed. To reproduce them, run `pnpm run build`, then run the spec.
  The snapshots go to `UXMODEL_SNAPSHOTS=<dir>`, or to `paint/artifacts/uxmodel/snapshots/`.
  Each is written as `sNN.json`, beside `schema.json` and `schema.sized.json`.
- The run's result: three faults that a rule reported, besides the three the Layers spec pins.
  - `container.tool` (`scripts/core/utils/container_menu.ts:116`, `toolImpl`) never asks
    `canRun`, so ten tool buttons are drawn enabled while their command refuses
    (`house.controls-follow-commands`). A menu row asks (`menu_ops.ts:123`).
  - A file with no brushes loads (`appstate.ts:25-43`), which breaks `has-a-brush`.
  - A layer's name, the only target of the rename double-click, is 17 px high
    (`layer_list.ts:280-304`, `house.min-target`).

## What it cannot read without input

- The listeners a control adds with `addEventListener`. A declared family's selector stands in
  for them. CDP's `DOMDebugger.getEventListeners` could find the ones nobody declared.
- The keys an `on_keydown` handles.
- Whether a `canRun` that returns a promise allows its command, or what any `canRun` reads.
  The caller's `availability` says.
- Controls built only after input, such as the shape panel. The caller's states build them.
- Which state decides a keymap or a control's presence. The caller's conditions say, and the
  adapter checks them.
