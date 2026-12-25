<!-- toc -->

- [Containers and Property Binding](#containers-and-property-binding)
  - [`prop()` — build the widget the property asks for](#prop--build-the-widget-the-property-asks-for)
    - [Property fields that steer `prop()`](#property-fields-that-steer-prop)
    - [Pack flags](#pack-flags)
  - [Sliders](#sliders)
    - [Sliders on a phone](#sliders-on-a-phone)
  - [Other path-taking methods](#other-path-taking-methods)
    - [Tool buttons follow `canRun`](#tool-buttons-follow-canrun)
  - [Virtualized panels](#virtualized-panels)
  - [Path prefixes](#path-prefixes)
    - [Declaring the prefix to the type system](#declaring-the-prefix-to-the-type-system)
  - [Mass set](#mass-set)
  - [Undo](#undo)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

# Containers and Property Binding

`Container` (`scripts/core/ui.ts`) is the base class every layout widget extends
(`RowFrame`, `ColumnFrame`, `Panel`, `ScreenArea` contents, and so on; the row and
column subclasses live in `scripts/core/ui_containers.ts`). Its build methods
take a data path string rather than a value, and the widget they create binds itself to
that path: it reads the path's property for its type, UI name, tooltip, range, step,
unit, enum items and icons, and it writes back through `api.setValue` so undo, mass-set and
change notification all work without the caller wiring anything up.

The path syntax, `DataAPI`/`DataStruct`/`DataPath`, and the change-notification runtime are
covered in [controller.md](controller.md). The property types themselves are covered in
[toolprop.md](toolprop.md). This document covers what the `Container` methods do with them.

## `prop()` — build the widget the property asks for

`container.prop(path, packflag?, mass_set_path?)` resolves the path, reads the
property at the end of it, and picks a widget by the property's categories (see
[toolprop.md](toolprop.md#categories)). The caller does not choose the widget:

| Property                                   | Widget built                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| a `ReportProperty`                         | `pathlabel` (read-only text)                                                   |
| `Text`                                     | textbox in a labeled strip; `textarea` when `text.ui.multiline`                |
| `Text`, read-only                          | `pathlabel`                                                                    |
| `Curve`                                    | `curve1d` curve widget                                                         |
| `Numeric` without `Vector`                 | `slider` (or `simpleslider`, see below)                                        |
| a `BoolProperty`                           | `check`                                                                        |
| `Enum` without `Bitfield`                  | `listenum` dropdown, or a `checkenum` strip (see the hints of `enum.ui` below) |
| the same, with a subkey in the path        | a single `check` for that one value                                            |
| `Vector` without `Quaternion`              | `vector-panel-x` (one slider per component)                                    |
| the same, with `units.dimension` `"color"` | `colorbutton`                                                                  |
| the same, with a subkey in the path        | a single slider for that component                                             |
| `Enum` with `Bitfield`                     | a strip of checkboxes, one per item                                            |
| the same, with a subkey in the path        | a single `check` for that one bit                                              |

A property class of your own gets its widget by the same table. Anything the table lacks throws
`DataPathError("Unsupported property: …")`: a list, a string set, a quaternion, a matrix, a buffer or
a class with none of these categories. An unresolvable path throws
`DataPathError("Unknown property at path …")` carrying `api.lastResolveError`'s "did you mean" hint.

Because the property carries the metadata, this is usually all a panel needs:

```js
const panel = container.panel("Brush");
panel.prop("scene.tool.brush.radius"); // float → slider, with the property's range/step
panel.prop("scene.tool.brush.color"); // color4 → color button
panel.prop("scene.tool.brush.mode"); // enum → dropdown
panel.prop("scene.tool.brush.flags"); // flag → checkbox strip
```

### Property fields that steer `prop()`

Fields of the property's categories change what gets built, so the choice lives with the
property definition rather than at each call site:

- `access.readOnly`: a string renders as a label instead of a textbox, and any other type gets its
  own widget, disabled. The `DataPath` builder sets it with `.readOnly()`.
- `access.undo`: when it is false, the widget is built with `useDataPathUndo` off, so edits do not
  push an undo step. The builder clears it with `.noUndo()`.
- `enum.ui.useIcons`: an enum or flag renders as an icon strip rather than a dropdown.
- `enum.ui.checkboxes`: an enum renders as a strip of checkboxes without icons. The builder sets it
  with `.checkStrip()`.
- `numeric.ui.sliderStyle`: `"simple"` or `"roller"` picks the slider style (see below), and `"auto"`
  leaves it to the pack flags. The builder sets it with `.simpleSlider()` and `.rollerSlider()`.
- `units.dimension`: a vector whose dimension is `"color"` gets a color button. `.color3()` and
  `.color4()` set it.

A path can continue past a property, as `brush.falloff.active.deg` does past a curve. The first two
fields are then read from both properties, and `pathAccess(rdef)` gives the result for what
`api.resolvePath` returned.

The builder's full set of modifiers — range, step, units, icons, per-value enum names,
custom get/set, and the rest — is in
[controller.md](controller.md#datapath-modifiers).

### Pack flags

`packflag` is a bitfield (`PackFlags`, in `scripts/core/ui_base.ts`) passed down from the
container and merged with `this.inherit_packflag`, so setting it on a panel affects
everything built inside it. The ones that affect property binding:

- `SIMPLE_NUMSLIDERS` — build simple sliders rather than rollers.
- `FORCE_ROLLER_SLIDER` — the reverse, and it wins over `SIMPLE_NUMSLIDERS`.
- `NO_NUMSLIDER_TEXTBOX` — leave off the slider's paired textbox.
- `FORCE_PROP_LABELS` — wrap the widget in a `widget-with-label-x` strip carrying its
  property's UI name, for a widget that would otherwise show only its own value (a slider,
  a color button, a checkbox) rather than a name beside it. `prop()` always ORs this flag
  in, regardless of what was passed, so a property built through `prop()` always gets a
  label unless `NO_PROP_LABELS` is also set.
- `NO_PROP_LABELS` — opt one widget out of a label even though `FORCE_PROP_LABELS` is set
  on it, directly or via `inherit_packflag`. Wins over `FORCE_PROP_LABELS`.
- `LABEL_ON_TOP` / `LABEL_ON_LEFT` / `LABEL_ON_RIGHT` — place the label relative to the
  widget when `FORCE_PROP_LABELS` is in effect. With none of the three set, the label falls
  back to the strip's parent container's own layout direction (row → label to the left,
  column → label on top), so a label set once on an ancestor with
  `Container.inherit_packflag` reads correctly whether that ancestor happens to be a row or
  a column. `LABEL_ON_TOP` stacks the label above the widget; `LABEL_ON_LEFT` /
  `LABEL_ON_RIGHT` put it in a row beside the widget, before or after it. `xmlpage`'s
  `labelPosition="top" | "left" | "right"` attribute maps to these three flags
  (`showLabel` / `noLabel` map to `FORCE_PROP_LABELS` / `NO_PROP_LABELS`); omitting the
  attribute leaves the parent-direction fallback in place.
- `USE_ICONS` — enums and flags render as icon strips.
- `PUT_FLAG_CHECKS_IN_COLUMNS` — lay a flag property's checkboxes out in two columns.
- `WRAP_CHECKBOXES` — wrap a flag property's checkboxes at `checkRowWrapLimit` /
  `checkColWrapLimit` theme keys.

Passing `packflag` to a build method only affects that one call. To make a label setting
flow down an entire widget subtree — a panel where every property should show its name, or
a node-graph property row where labels always sit on top — set it on
`Container.inherit_packflag` instead: every container created underneath merges its
parent's `inherit_packflag` into its own (`Container._container_inherit`), and every
`prop()`/`slider()`/`colorbutton()`/etc. call ORs `self.inherit_packflag` into the flags it
resolves. `NO_PROP_LABELS` propagates the same way (it is just another bit in
`inherit_packflag`), so setting it on a sub-container turns labels back off for everything
built underneath, without touching the ancestor that turned them on.

## Sliders

`slider()` and `simpleslider()` both bind a numeric path. They differ only in which element
they create, and `simpleslider(path, args)` is `slider(path, args)` with
`PackFlags.SIMPLE_NUMSLIDERS` added.

Four elements can come out of the call:

- `numslider-x` — the roller: dragging spins a value that has no fixed travel, which suits
  an unbounded or wide-ranged number.
- `numslider-textbox-x` — the roller with a textbox beside it.
- `numslider-simple-x` — a bar that fills between `min` and `max`, with a textbox beside it.
- `numslider-simple-base-x` — the bar alone, built for a simple slider with
  `NO_NUMSLIDER_TEXTBOX`. Before 2026-12-18 the flag changed only the roller, and a simple
  slider always had its textbox. `cconst.useNumSliderTextboxes = false` still leaves a simple
  slider its textbox.

`slider()` decides, and the decision happens there rather than in `prop()`. Tracing
`prop()` alone is misleading: its branch for numbers tests only
`PackFlags.SIMPLE_NUMSLIDERS` to pick between `slider` and `simpleslider`, and both calls
converge on `slider()`, which re-resolves the path and folds the property's
`numeric.ui.sliderStyle` into `packflag` there. From that merged
value: `FORCE_ROLLER_SLIDER` overrides `SIMPLE_NUMSLIDERS`; `cconst.simpleNumSliders`
supplies the app-wide default when neither flag is present; and
`cconst.useNumSliderTextboxes` (minus `NO_NUMSLIDER_TEXTBOX`) decides whether the roller
gets the textbox variant.

Those two `cconst` fields are library-wide defaults declared in `scripts/config/const.ts`
(`useNumSliderTextboxes: true`, `simpleNumSliders: false`). An app using the `simple`
framework carries them on the `StartArgs` record it hands to `AppState.start()`
(`scripts/simple/app.ts`), which copies the whole record into `cconst` through
`cconst.loadConstants`. Setting either one there changes what every subsequently-built
slider looks like across the app; changing it later means writing to `cconst` directly,
since `start()` copies once rather than binding.

`cconst.softwareCanvases` (on by default) is set the same way. Sliders, checkboxes, buttons and color
buttons draw on software canvases then. Before that setting existed they drew on accelerated ones, so
an app that relies on those has to turn it off before it builds its widgets.

Both methods take either positional arguments or a `SliderArgs` object, and the object form
is preferred:

```js
container.slider("scene.tool.brush.radius", {
  name         : "Radius",
  min          : 0,
  max          : 100,
  step         : 0.5,
  isInt        : false,
  decimalPlaces: 2,
  packflag     : PackFlags.NO_NUMSLIDER_TEXTBOX,
  callback     : (slider) => console.log(slider.value),
});
```

Every field is optional. Anything left out falls back to the bound property's own
`uiname`, `range`, `step` and unit, which is why `container.prop(path)` on a float needs no
arguments at all. Passing `min`/`max`/`step` overrides the property for this widget only.

The datapath itself may be omitted (`slider(undefined, {…})`) for a slider that is not
bound to the model; it then reports changes through `callback` / `on_change` and holds its
own value.

`callback` and `on_change` receive the slider widget, never the bare number, so read
`.value` from the argument. This holds for every slider element and every change: drags,
typed values, keyboard and wheel steps, and `setValue()`. Older versions passed the number
from `setValue()`, so a handler written as `(v) => (model.x = v)` must now read `v.value`.
A drag fires once when it ends, whichever way it ends, and a realtime slider also fires on
every move.

### Sliders on a phone

On a touch screen a number slider is too small to drag and too easy to bump while scrolling. With
the touch presentation on, each number slider draws as a **trigger** instead: one 44 px button with
the slider's name on the left and its value on the right. A press draws it pressed and does nothing
else. A release over it opens a **floating panel** by the trigger, holding the value, a ruler (for a
roller) or a track (for a simple slider), two step buttons, a Fine toggle and Done.

- **Turning it on.** `cconst.sliderPopups` is `"auto"` by default, which follows `isMobileUI()`, so a
  desktop is unchanged. `true` or `false` sets it app-wide. `UIBase.sliderPopup` (`true`, `false` or
  `undefined`) overrides it for a widget and everything under it, the nearest setting winning, as
  `mergeConsecutiveEdits` does.
- **One undo step per panel.** Everything done between opening and closing a panel (drags, steps and
  typed values) is one undo step. Done, a press outside, Escape, an undo and another panel opening
  all close it and keep the values. Revert writes back the values it opened with.
- **A press outside** closes the panel and goes no further, so a press on the canvas does not paint.
  A press on another slider's trigger is the exception: it closes the panel and opens that one.
- **Typing.** A slider with a text box gets a typable field in its panel. One without gets a keyboard
  button that makes the field typable. A typed value is written once, at Enter, Done or a blur.
- **A compact trigger.** `slider.setAttribute("trigger-look", "compact")` on the widget `prop()`
  returned narrows its trigger for a crowded row: less padding, a value box only as wide as its
  text, and no ruler mark on a roller. The name gets the space. A vector's components keep their
  own look.
- **The label.** A slider packed with `FORCE_PROP_LABELS` draws its name inside the trigger rather
  than in a label above it.
- **Sliders already in a popup** (a colour picker, say) draw the panel's controls in place instead of
  a trigger. There each drag, step and typed value is its own undo step, as on the desktop.
- **Vectors.** A `VectorPanel`'s components draw as compact triggers, three to a row. Any of them
  opens one panel for the whole vector, with a switcher between the components (and an "All" segment
  when the vector has a uniform slider). `VectorPopupButton` opens that panel at a release.
- **Two DOM events**, dispatched on the widget `prop()` returned, let an app vet a typed value:
  `slidertypedbegin` when the panel's field takes the focus and again at its first key, and a
  cancelable `slidertypedcommit` (`detail: { value }`) before the value is written. Cancelling it
  drops the value.

The drags in the panel run as the modal tools `SliderRulerOp` and `SliderTrackOp` (see
[toolsystem.md](toolsystem.md)), and the panel's look comes from the `numslider_touch` theme record
(see [theming.md](theming.md)).

## Other path-taking methods

Each of these creates one widget bound to `datapath`, and each reads the property for its
name, tooltip and value type:

- `textbox(path, text?, cb?, packflag?)` — single-line text. An explicit `text` argument
  overrides the bound value; leave it out to let the binding supply it.
- `textarea(path, value?, packflag?, mass_set_path?)` — multi-line text: `TextArea`, or the
  bound `RichTextArea` when the property has `text.ui.richText` set or `isRichEdit` is passed
  (see [richtext.md](richtext.md) § Binding a string property).
- `viewer(path, value?, packflag?, mass_set_path?)` — read-only HTML view.
- `pathlabel(path, label?, packflag?)` — a label showing the value, with the property's UI
  name when `label` is omitted.
- `check(path, name, packflag?, mass_set_path?)` — checkbox, or an icon check under
  `USE_ICONS`. A path ending in `[KEY]` binds one enum value or one flag bit.
- `iconcheck(path, icon, description?, mass_set_path?)` — icon-only checkbox.
- `checkenum(path, args?)` — a strip of checkboxes covering an enum's values.
- `checkenum_panel(path, name?, packflag?, callback?, mass_set_path?, prop?)` — the same
  strip inside its own panel.
- `listenum(path, args?)` — dropdown for an enum. `args.enumDef` supplies the values when
  no path is given; with a path the bound `EnumProperty` supplies them.
- `colorbutton(path, packflag?, mass_set_path?)` — a button opening a color picker.
- `colorPicker(path, args?)` — the picker itself, inline.
- `curve1d(path, packflag?, mass_set_path?)` — curve editor for a `Curve1DProperty`.
- `vecpopup(path, packflag?, mass_set_path?)` — a button opening a vector editor.
- `treeview()`, `panel()`, `row()`, `col()`, `strip()`, `table()`, `tabs()` — layout
  containers; they carry `dataPrefix`, `massSetPrefix` and `inherit_packflag` down to
  whatever is built inside them.

`tool(toolpath, …)` and `menu()` bind a _tool_ path rather than a data path — see
[toolsystem.md](toolsystem.md) and [menus.md](menus.md).

`tool()` with `PackFlags.USE_ICONS` draws an icon button when the tool's definition has an
icon. The object form's `icon` gives it one, or replaces the tool's own:

```ts
container.tool("layer.duplicate()", { packflag: PackFlags.USE_ICONS, icon: Icons.DUPLICATE });
```

### Tool buttons follow `canRun`

A button built by `tool()` is disabled while its command's `canRun` refuses, and its
tooltip states the refusal, as a menu row does.

A phone has no hover, so a finger lifted from a disabled `Button` or `IconButton` shows the same
tooltip text, refusal over description, above the finger
(`scripts/widgets/disabled_touch.ts`). A mouse release shows nothing: its hover already did.

- **Which buttons follow.** Every `tool()` button whose tool class declares a `canRun` of
  its own. A class that inherits `ToolOp.canRun` never refuses, so it is never asked and no op
  is built for it. A call that passes its own `createCb` does not follow unless it also passes
  `followCanRun: true`, because that callback was written to run at a click.
- **When it asks.** An enabled button asks `canRun` again from its `update()` when one of
  these has changed since it last asked:
  - a datapath notification, with a path or without;
  - `ToolStack.revision`, which moves on every push, fold, undo, redo, cancel, reset and
    load, and when a modal tool starts or ends;
  - the toolstack on the context, when a different one is put there.

  A button in the document is also asked at the next notification flush after the first two
  change, without waiting for an `update()`. A settled state (`whenSettled`) therefore
  includes its answer, a late one included.
  - The flush skips a button while its toolstack runs a modal tool, and the tool's end asks
    it. It skips every button while a modal holds the input (`haveModal()`), such as a slider
    drag, and the modal's end asks them.
  - A button that has left the document is dropped from the flush, and enlists again when it
    is put back.
  - The flush does not ask a button while its late answer is out. If the button's inputs moved
    before the answer landed, it is asked once more. A move made while that second answer is out
    is taken as the `canRun`'s own write and does not count for the button, so a `canRun` that
    notifies is asked twice per real change, not again and again.
  - In a hidden window the flush runs from a timer, since the window runs no animation frames.
    Path watchers therefore also deliver changes while the window is hidden.

  A button that this holds disabled asks at every `update()`, so it cannot stay disabled
  while its command may run. A `canRun` that answers later is not asked again while an answer
  is still out.

- **What staleness is left.** Only an enabled button whose command has begun to refuse,
  after a raw write that notifies nobody and leaves the toolstack alone. It stays enabled
  until one of the three changes; a click on it is then refused as before. Notify such writes
  with `api.notifyChange`. A `push()` or a `length = 0` made on a toolstack from outside its
  lock does not move `revision`; call `touch()` after one.
- **The state.** A refusal sets `internalDisabled` and `refusalReason`. `disabled` is
  left to the caller, so a button the caller disabled stays disabled.
  - An answer that comes later (a `canRun` returning a Promise) leaves the button disabled
    with no reason until the first answer, and keeps its last answer during later checks. An
    older answer that lands after a newer one is dropped.
  - A `canRun` that throws is logged once, and the button is left enabled.
  - A click on the button while it is disabled runs nothing.
- **The op it asks about** is built anew at each check, by `api.createTool` from the tool
  path, or by the call's `createCb` when the call opted in. `toolPanel` passes its own
  `createCb` straight through: with none, its button follows and is asked about the tool
  defaults its fields edit now; with one, it does not follow. `dragbox` and the xmlpage
  `<tool>` element build their buttons through `tool()` and behave the same way.
- **Turning it off.** `Container.toolButtonsFollowCanRun = false` turns it off for every
  button built after the assignment; the switch is read when a button is built. A single
  call overrides it either way:

  ```ts
  container.tool("app.save()", { followCanRun: false });
  ```

## Virtualized panels

`container.panel(title)` returns a `PanelContents` (`scripts/widgets/ui_panel.ts`), which
by default is built eagerly and keeps its widgets for the life of the panel. A panel whose
contents are expensive — hundreds of rows, one category out of many — can instead build
them each time it opens and tear them down when it closes:

```ts
const panel = container.panel("Colors");
panel.virtualize({
  onOpen: (con) => {
    for (const key of keys) con.prop(`theme.colors.${key}`);
  },
});
```

`virtualize()` exists on both `PanelContents` and the `PanelFrame` behind it; the former
forwards to the latter. It takes:

- `onOpen(con)` — builds the contents. Required, and it runs on every open, so it must be
  safe to call repeatedly.
- `onClose(con)` — runs before the contents are cleared, for anything `onOpen` allocated
  outside the widget tree.
- `closePanel` — closes the panel as part of virtualizing it, so nothing is built until
  the user opens it. Defaults to `true`; pass `false` to virtualize a panel that is
  already open and build it immediately.
- `discardEphemeral` — skip the `saveUIData`/`loadUIData` round trip. Defaults to `false`,
  which is what carries scroll position, expanded tree rows and the like across a
  close/open cycle.

`rebuild()` re-runs the teardown and the build on an open panel, so a virtualized panel
refreshes by calling it rather than by clearing and re-populating by hand; on a closed
panel it does nothing, since the next open rebuilds anyway. `isVirtual` reports whether a
panel has been virtualized.

The consequence for tests and automation is that a virtualized panel starts closed and
empty — open it before looking for anything inside it. The theme editor's per-category
panels are built this way.

## Path prefixes

`dataPrefix` is prepended to every path a container builds (`_joinPrefix`), so a panel can
be written against one object and re-pointed at another:

```js
panel.dataPrefix = "scene.objects.active";
panel.prop("location"); // resolves "scene.objects.active.location"
panel.prop("opacity");
```

`pushDataPrefix(prefix)` / `popDataPrefix()` scope it to part of a build, and
`changePathPrefix(newPrefix)` rewrites the prefix on a container and its children after the
fact. `massSetPrefix` does the same for mass-set paths.

### Declaring the prefix to the type system

`dataPrefix` is a runtime string, so on its own it tells neither the editor nor the linter
what `panel.prop("location")` resolves to. A container that was handed a prefix declares it
with `withDataPrefix<Prefix>()`, which re-types the container without touching it:

```ts
buildUI(container: Container) {
  const con = container.withDataPrefix<"scene.objects.active.">()
  con.prop("location")   // checked as "scene.objects.active.location"
}
```

The prefix lands in `Container`'s third type parameter and is readable as the phantom
`__dataPathPrefix` property. The `pathux/valid-datapath` ESLint rule reads that tag off the
receiver and checks prefix + path against generated/api-paths.json, reporting the joined
path when it does not resolve. Without a declared prefix the rule has nothing to resolve
against and falls back to accepting any known path suffix.

`prop` and the other path methods are also typed `PathsUnderPrefix<Prefix>` (from
`core/datapath_registry`), the tails of the registered paths starting with that prefix. In
practice that resolves to `string`: it only narrows where something augments the
`DataPathRegistry` seam, and the apps big enough to want the checking are the ones whose
compiler the generated union chokes, so they do not. Treat the prefix as what feeds the
lint rule rather than as an editor feature.

Prefixed containers are not assignable to `Container<CTX>`, which is what stops one from
being passed somewhere that expects a bare container. Plumbing that legitimately does not
care takes `AnyContainer<CTX>` instead. The tails come from `IndexedDataPathRegistry`,
which `pnpm run gen:paths` emits alongside `DataPathRegistry`; a prefix pointing into a list
(`foo.items[n].`) needs it, since the plain registry holds no indexed paths.

The type parameter does not survive `row()`, `col()` or `panel()` — those return their own
container classes, which carry no prefix parameter yet, even though `_container_inherit`
does copy `dataPrefix` to them at runtime. Call `withDataPrefix` again on the child to get
the checking back.

## Mass set

A mass-set path applies one edit to every member of a list, so a slider dragged in the UI
can drive a whole selection. It is an ordinary data path with a filter expression inside a
list subscript:

```js
container.prop("object.size", 0, "scene.objects[{$.select}].size");
```

The widget stores it as its `mass_set_path` attribute; on commit,
`api.massSetProp(ctx, path, value)` resolves the filter to a list of concrete paths and
sets each one, and the whole thing lands as a single undo step. Filters are property tests
(`$.select`) unless the list opts into expressions with `.evalMassSetFilter()`, which
allows things like `scene.paths[{$.id % 2 === 0}]`.

When `massSetPrefix` is set on the container, the argument may be left out entirely: each
build method derives the mass path from the property's own name via `_getMassPath`.

## Undo

`Container.useDataPathUndo` (inherited by children) decides whether widgets push undo
steps for their edits. `prop()` clears it per widget for a property whose `access.undo` is false, and
every build method returns a widget on which `.setUndo(bool)` overrides it. Under the hood
an edit runs as a `DataPathToolOp`; consecutive edits to the same path from the same widget
coalesce into one undo step rather than one step per drag frame.

Coalescing happens on the toolstack, through `foldOrExec`. A widget builds an op per
frame and the stack either pushes it or merges it into the head, which has two
consequences for a consumer app:

- **A folded frame re-runs `exec` without an intervening `undo`.** The written value is
  absolute, so this is the same result for an ordinary property. A path with
  `customGetSet` runs the app's own setter, which nothing constrains to be
  idempotent — it used to see the pre-drag state restored before each write, and no
  longer does. Call `undoBreakPoint()` on the widget to end a run wherever that matters.
- **A failed write throws.** `DataPathSetOp` used to catch, log and carry on, which also
  let a mass set fan out a value the single write had already failed to apply. The
  toolstack now drops the op and restores the branch it displaced, and the error reaches
  the caller.
