# Declaring what the adapter cannot read

How an app tells the adapter what it cannot read from the running app, with paint as the example.
This page is part of [the UX model guide](index.md).

The adapter reads commands, keymaps, menus, tool buttons, bound widgets, terms from the data API,
and the controls drawn in each state it is given. It cannot read code: what a `canRun` checks, what
an `on_keydown` takes, what a raw listener does, which state decides a keymap. Those are written by
hand in a `Declarations` object (`scripts/uxadapter/types.ts`), and the adapter checks each one
against every state it drives. A name that does not exist fails the read.

[The adapter's own page](../uxadapter.md) has the full list and a table of what each declaration is
checked against.

## Wiring the reader

The declarations go to `readApp` with the states to drive the app through. Each state has a
`name` and an `enter(ctx)`, and each `enter` starts from where the one before it left the app.
Paint's call, in `paint/uxmodel/read.ts`:

```ts
const out = await readApp(ctx as PaintAdapterContext, {
  states     : touch ? (phoneStates as unknown as typeof paintStates) : paintStates,
  declare    : paintDeclarationsFor(touch),
  stateExtras: canvasViews,
});
```

- `ctx` needs `api` (the app's `DataAPI`) and `screen` (`AdapterContext` in
  `scripts/uxadapter/read_app.ts`).
- Driving the states changes the app, so a page that reads the model reloads before it tests
  anything else.
- A declaration that names something missing fails the read with an error that names it.
- `readApp` leaves out the library's own context members (`LIBRARY_EXCLUDED_TERMS`: `toolDefaults`,
  `last_tool`, `activeArea`) whatever `excludeTerms` says, so the option holds only the app's own.

## Paint's declarations

Paint keeps its declarations in `paint/uxmodel/`:

| File                                   | What it holds                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------------- |
| `declarations.ts`                      | kinds, id terms, families, presence and keymap conditions, invariants, claims    |
| `declarations_phone.ts`                | what the touch shell draws differently; `paintDeclarationsFor(touch)` picks one  |
| `machines.ts`                          | the canvas's machines and surface, built from the gesture tables the canvas runs |
| `read.ts`                              | the driven states and `readPaintModel`, which calls `readApp`                    |
| `phone_states.ts`                      | the touch shell's driven states                                                  |
| `page.ts`                              | the reader page's entry: puts the reader, snapshots and the recorder on `window` |
| `gesture_probe.ts`, `gesture_notes.ts` | hold the gesture tables to what the canvas does, and feed the recorder           |
| `touch_measure.ts`                     | positions, cover and clipping that the touch rules measure beside the model      |
| `unchanged.ts`                         | a fingerprint of app state, so a spec can show that a read left it as it was     |

The declarations that matter most, with the field of `Declarations` each goes in and paint's
examples:

- **Kinds** (`kinds`), with the lists their members live in and the struct each stands for:
  `{ name: "Layer", lists: ["doc.layers"], struct: "paint.Layer" }`.
- **Id terms** (`terms`) the data API holds as plain integers:
  `{ path: "doc.activeLayer", kind: "Layer", shape: "ref", none: -1, why: "..." }`.
- **Availability** (`availability`), beside each op's `canRun`. Paint puts a static `availability` table on each
  op class in `paint/ops/` and gathers them in `declarations.ts`:

  ```ts
  static readonly availability: Record<string, Availability> = {
    "layer.delete()": {
      requires: (p) => p.and(p.atLeast("doc.layers", 2), hasActive(p)),
      writes  : terms(NEW_ACTIVE, ["doc.shapes"]),
    },
  };
  ```

  Where no precondition can be written, `opaque` says why, as `shape.paste()` does: it reads the
  system clipboard, which answers later.

- **Presence conditions** (`presenceConditions`) for controls that some states do not build,
  with the terms they may read limited by `conditionTerms`:

  ```ts
  {
    nodes: ["paint_properties/prop:tools.brushes[n].color"],
    when : p.and(p.eq("tools.mode", "PAINT"), p.not(p.eq("tools.brush.type", "BLUR"))),
    why  : "a blur brush uses no colour, so its settings show no Color (paint_mode.ts)",
  }
  ```

- **Keymap conditions** (`keymapConditions`) for keymaps returned only in some states
  (`toolmode.shape` while `tools.mode = SHAPE`), and `handlers` for keys an editor's `on_keydown`
  takes.
- **Families** (`families`) for rows built with raw listeners, with a CSS `selector` and the
  attribute that holds the member id (`memberAttribute`). **Undescribed** controls
  (`undescribed`) are the ones a family cannot describe, each with its reason.
- **Control writes** (`controlWrites`) for a bound widget whose datapath does not name what it
  writes (the brush list box writes `tools.activeBrush`).
- **Invariants** (`invariants`) that some code relies on with no test of its own, each checked in
  every driven state and added to the model as a guarantee.
- **Tool sorts** (`toolSorts`) for each registered tool that no route names: `gesture`, `raw handler`,
  `run by bound widgets` or `library only`, with the reason. An unsorted tool is an issue. path.ux
  sorts the 35 tools it registers itself (`libraryToolSorts`), and the adapter uses that sort for a
  registered tool that no route names and the app did not sort. An app sorts only its own tools,
  and any of the library's that it runs another way (paint sorts `panzoom.pinch` as a gesture).
- **Undo and redo.** Map the toolstack with `simple.mapToolstack(api, st)` in the context's
  `defineAPI`, which gives the terms `toolstack.canUndo` and `toolstack.canRedo`, and spread
  `libraryAvailability` and `libraryFinishesLater` (from `path.ux/uxadapter`) into the app's
  `availability` and `finishesLater`. Both are about `app.undo` and `app.redo`, which the library owns.
- **Machines and surfaces** (`machines`, `surfaces`). Paint writes its gesture tables once (`PAINT_GESTURES` in
  `paint/toolmodes/paint_mode.ts`, `SHAPE_GESTURES` in `shape_mode.ts`) and the canvas runs by
  them; `machines.ts` turns the same tables into declarations. One table drives both, and
  `playwright/paint/gesture_tables.spec.ts` holds the tables to what the canvas does.
- **Saying less** honestly: `notModelled` for paths left out, `untoldTies` for relations the
  language cannot write, `notClaimed` for protocols not claimed, `finishesLater` for an `exec`
  that starts work it does not await, and `refusalWrites` for what a refused command may still
  change (paint's `lastRefusal`).

When you add a command, a control or a state to the app, the declaration goes beside it. Paint's
rule is that each op's `availability` sits next to its `canRun`, and a touch-shell command that
gains a key or a menu row gains a route in `paint/editors/phone/routes.ts`.
