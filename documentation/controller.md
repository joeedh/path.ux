<!-- toc -->

- [Datapath Controller](#datapath-controller)
  - [Object Wrapping Example](#object-wrapping-example)
  - [Defining Properties](#defining-properties)
  - [DataPath Modifiers](#datapath-modifiers)
  - [Using Paths From the UI](#using-paths-from-the-ui)
  - [Looking Up Structs by Name](#looking-up-structs-by-name)
  - [Who Owns a DataStruct](#who-owns-a-datastruct)
  - [Update Notifications (subscribe / notify)](#update-notifications-subscribe--notify)
  - [Mounting a Model](#mounting-a-model)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

# Datapath Controller

The controller is the glue by which the view (or UI) queries the model (application state),
and is loosely based on Blender's RNA system. UI code doesn't hold references to model
objects; instead it holds special "data paths". Objects in the model are wrapped
in a special API that describes all the type information a UI needs (e.g. property types,
icon, tooltips, numeric ranges, etc). Simple paths are used to look up data in the model
(e.g. `obj.property.something[bleh]`).

Blender's RNA was originally created to provide one wrapper API that could power Blender's UI,
scripting, and animation systems.

The core types live in `scripts/path-controller/controller/`, and `controller.ts` there exports them
all. `scripts/controller/simple_controller.ts` re-exports that. `path_resolver.ts` beside it walks a path
and returns what the path reaches:

- **`DataAPI`** — the registry. Maps model classes to `DataStruct` definitions, and resolves
  string paths against a context object.
- **`DataStruct`** — the type description for one wrapped class: a collection of `DataPath`
  members.
- **`DataPath`** — one member: its name in the model, its API name, the
  [tool property](toolprop.md) that describes it (type, range, units, enum items, icons), and
  getter/setter behavior.

## Object Wrapping Example

```js
    //our test class we want to wrap
    class Thing {
      constructor(name, id, location, opacity) {
        this.name = name; //str
        this.id = id; //int
        this.location = location; //enumeration
        this.opacity = opacity; //float
      }
    }

    //enumeration for .location member
    const LocationEnum = {
      LIVING_ROOM : 0,
      BEDROOM : 1,
      DRIVEWAY : 2
    };

    import {DataAPI} from 'simple_controller.js';

    export const api = new DataAPI();

    //create a structure mapping to Thing
    let st = api.mapStruct(Thing);

    //define properties and their types
    //these all have the prototype (membername, apiname, ui_name, description)

    st.string("name", "name", "Name", "Name of thing");
    st.int("id", "id", "ID", "Unique ID of thing");
    st.enum("location", "location", LocationEnum, "Location", "Location of thing").icons({
      LIVING_ROOM : [some icon id],
      BEDROOM : [some icon id],
      DRIVEWAY : [some icon id],
    });
    st.float("opacity", "opacity", "Opacity", "Transparency of thing").range(0, 1);
```

## Defining Properties

`DataStruct` exposes a builder method per property type. Each takes
`(path, apiname, uiname?, description?)` and returns a `DataPath` you can chain modifiers on:

- Scalars: `string`, `textblock` (a multi-line string), `report` (a string that is only shown), `int`,
  `float`, `bool`
- Vectors: `vec2`, `vec3`, `vec4`, `color3`, `color4`
- Curves: `curve1d`
- Choice: `enum`, `flags` (both take an `enumdef` object)
  - An `enumdef` can be a numeric TypeScript `enum`. The reverse entries it compiles to (`"0": "A"`)
    are left out, by `stripEnumReverseMapping`, which the `Enum` category applies to what it is given.
- Nested: `struct` (a fixed sub-struct), `dynamicStruct` (sub-struct resolved at runtime),
  `list` / `arrayList` (collections)
- Any other property: `fromToolProp(path, prop, apiname?)`, which takes a property that you made,
  of a class of your own or of one with no method here. Without the last argument, the member's API name is the
  property's `apiname`, or `path` when it has none.

See `api_define.ts` in the app for worked examples.

## DataPath Modifiers

Every builder method returns the `DataPath` itself, so a definition is written as one
chain. Most methods set a field of the underlying property (`.range` sets
`numeric.range`, `.unit` sets `units`), which is why the UI can read all of this back
from a bound path without the widget being told anything. They live on `DataPath` in
`scripts/path-controller/controller/controller_base.ts`.

A path has the class of its property in its type. `st.float(…).data` is a `FloatProperty`, and a
method compiles only where the property has the category that it writes to:
`st.string(…).range(0, 1)` is a type error. Where nothing checks the types, it throws.

```js
st.float("radius", "radius", "Radius", "Brush radius")
  .range(0, 100)
  .uiRange(0, 10)
  .step(0.1)
  .decimalPlaces(2)
  .unit("pixel")
  .simpleSlider();
```

**Names, tooltips and icons.** `.description(text)` sets the tooltip. `.uiNameGetter(fn)`
computes the display name at read time instead of fixing it at definition time.
`.icon(id)` and `.icon2(id)` set a property's primary and secondary icon. For enum and flag
properties, `.uiNames({KEY: "Label"})`, `.descriptions({KEY: "tooltip"})`,
`.icons({KEY: id})` and `.icons2({KEY: id})` say how each item is shown. An enum is a
dropdown of its items unless `.data.enum.ui.useIcons` is set, which makes it a strip of icon buttons.

**Numeric range and slider feel.** `.range(min, max)` is the hard clamp on the value.
`.uiRange(min, max)` is the span a slider's bar maps across, falling back to `.range` when
unset, so dragging can cover a useful sub-range while typing still reaches the full one.
`.step(s)` sets the increment and `.relativeStep(s)` makes it proportional to the current
value. `.decimalPlaces(n)` and `.radix(r)` control display. The model never rounds, but a
slider bound to a property that set `.decimalPlaces(n)` rounds what it writes to the value it
shows. A range bound off that grid gives way to the nearest shown value inside the range. `.expRate(e)` and `.sliderDisplayExp(f)` apply non-linear response in roll mode,
`.slideSpeed(f)` scales drag sensitivity, and `.uniformSlider()` adds a component-linking
slider to a vector property.

**Units.** `.baseUnit(u)` declares the unit values are stored in and `.displayUnit(u)` the
unit they are shown in; `.unit(u)` sets both. Registered names are `meter`, `centimeter`,
`millimeter`, `inch`, `foot`, `square_foot`, `mile`, `degree`, `radian`, `pixel` and
`percent` (`scripts/path-controller/units/units.ts`). `.noUnits()` sets both to `"none"`,
which is what you want for a bare number. `.editAsBaseUnit()` makes typed input be read as
the base unit rather than the display unit.

**Which widget gets built.** `.simpleSlider()` and `.rollerSlider()` pick the slider style
for a numeric property and clear each other. `.checkStrip()` makes an enum render as
checkboxes rather than a dropdown. These decide the widget from the definition, so no call
site has to pass a pack flag — see [container.md](container.md).

**Access and undo.** `.readOnly()` makes the property display-only (`.read_only()` is a
deprecated alias that warns). `.noUndo()` keeps edits off the undo stack.
`.fullSaveUndo()` tells `DataPathSetOp` to snapshot whole app state for undo instead of
just the value, for a property whose edit has effects the value alone does not capture.

**Custom get/set.** `.customGet(fn)`, `.customSet(fn)` and `.customGetSet(get, set)`
replace how the value is read and written, for a property that is computed rather than
stored. Inside these callbacks `this` is the path's property, with `this.dataref`
(the owning object), `this.ctx` (the context) and `this.datapath`, so the getter can reach
the model without a closure over it.

**Reacting and reshaping.** `.on("change", cb)` registers a callback fired when the value
changes, with `.off(type, cb)` to remove it; the same `this.dataref` convention applies.
`.dynamicMeta(cb)` handles an enum whose values are not known at definition time — the
callback runs before the property is read and calls `updateDefinition` to rebuild the value
set. `.customPropCallback(cb)` hands you a fresh copy of the property to modify per read,
for overriding a range or unit that depends on the object being displayed.

**Mass set.** `.evalMassSetFilter()` on a list allows a mass-set filter to be an arbitrary
expression (`scene.paths[{$.id % 2 === 0}]`) rather than a plain property test
(`scene.paths[{$.select}]`). It is off by default because it enables `eval`.

## Using Paths From the UI

Once a class is mapped, UI code references model values by string path against the current
context. Containers and widgets accept these paths directly:

```js
container.prop("scene.objects.active.location");
container.slider("scene.tool.brush.radius");
container.check("settings.snap.enabled");
```

`container.prop(path)` goes further: it reads the property at the end of the path and
builds whichever widget that property calls for, with its UI name, range, step, enum
items and icons already applied. [container.md](container.md) says what each `Container`
method does with a bound path. It covers the widgets that `prop()` builds, the three slider styles,
path prefixes, mass set and undo.

`DataAPI.resolvePath(ctx, path)` is the low-level resolver behind these calls; on failure it
records a message (including "did you mean" hints) on `api.lastResolveError`. In this app the
set of valid paths is catalogued — see `generated/paint/API_PATHS.md` and run `pnpm run gen:paths`
after changing any `defineAPI`.

## Looking Up Structs by Name

`getStruct(cls)` resolves a `DataStruct` from a class reference. When you only have a _name_ —
e.g. a serialized type tag, or a string from a saved file or generic tool — use
`getStructByName(name)` instead:

```js
const st = api.getStructByName("Brush");
if (st) {
  // st is the same DataStruct as api.getStruct(BrushClass)
}
```

It returns `undefined` for a name this api has not mapped. The lookup is per api — see
[Who Owns a DataStruct](#who-owns-a-datastruct).

**Which name?** Every struct is registered under the most stable name available, chosen in
priority order (`resolveStructName`):

1. an **explicit** name passed to `mapStruct` / `mapStructCustom` / `inheritStruct`;
2. the **nstructjs registered name** (`cls.structName`) — a string literal that bundlers
   can't mangle, the same name used for serialization;
3. `cls.name` — the JS constructor name, which production bundlers mangle, so it's only a
   last resort for classes nobody looks up by name.

Because of (2), name lookup survives minification as long as the class is nstructjs-registered.
Prefer it over `cls.name` whenever the lookup string crosses a serialization or bundle boundary.

```js
// explicit name
const def = api.mapStruct(Widget, true, "ExplicitWidget");
api.getStructByName("ExplicitWidget") === api.getStruct(Widget); // true

// nstructjs name (mangle-proof even if the class is minified to `a`)
api.getStructByName("RealBrush") === api.getStruct(brushClass); // true
```

If two classes register the same _explicit_ name, the second `mapStruct` call **aliases** the
first struct (both classes share one `DataStruct`; this is what lets `SavedToolDefaults`
re-register). A genuine collision between _different_ auto-derived structs logs a warning and
keeps the first registration — pass an explicit name to disambiguate.

The tool system leans on that aliasing. An api lists an ordered set of registries and merges
them into one toolpath table, then builds `ctx.toolDefaults` from it: each prefix is mapped
under its bare name, so `foo.a` and `foo.b` coming from two different registries describe
`foo` with a single struct carrying both. Each tool's leaf is the owning registry's own value
record, so the saved values stay separate while the tree does not.

The defaults root is the api's, mapped under the name `ToolDefaults` against the api's view
object. A registry no longer maps a defaults struct of its own; `ToolRegistry.structName`
survives only as the registry's name in a diagnostic, such as the duplicate-toolpath error.

## Who Owns a DataStruct

**A `DataAPI` owns every struct it maps.** Two APIs that both map `Foo` get one struct each,
and neither can reach the other's.

Both tables behind that live on the api: `_structsByClass`, keyed on the class object, and
`_structsByName`, keyed on the stable name `resolveStructName` derives. `api.structs` lists
every struct the api has mapped, in creation order.

Two consequences at a call site:

- **Each api must declare what it will resolve.** `defineGraphAPI(api)`,
  `buildToolSysAPI(api, …)`, an app's own `defineAPI` — each api runs its own. An api that
  skips one resolves nothing through the classes it missed: `mapStruct(cls, false)`, which is what `getStruct` is, throws
  a `DataPathError` naming the class, `resolvePath` records it on `lastResolveError`, and the
  path answers `undefined`. A widget bound to it disables rather than reading someone else's
  data.
- **`getStructByName` answers for the api you ask.** Two APIs mapping one class derive the same
  name and get different structs, so the name is meaningful only alongside an api. It still
  survives bundler mangling, which is what it is for — see the priority order above.

`mapStruct` still shares a struct **within** one api when you ask it to: passing a name that api
has already registered returns the existing struct rather than building a second. That is the
aliasing described above, and it is the one route by which a struct has more than one owner.
`inheritStruct` is not — it `copy()`s the parent, so parent and child are separate objects.

Structs are not shared **between** APIs at all, deliberately. Until
[`plans/per-api-struct-tables.md`](plans/per-api-struct-tables.md) they were, through
module-level tables, and the sharing was a hazard rather than a feature: `clear()` on a struct
an api believed it owned emptied another's paths. That is also why the tool defaults struct
became the api's rather than each registry's — with several registries merged into one api,
there is no per-registry struct left for a `clear()` to reach across.

## Update Notifications (subscribe / notify)

The controller pushes change notifications to subscribers instead of relying on the UI
re-reading every path per frame (`scripts/path-controller/controller/pathwatch.ts`).

**Subscribing.** `api.watch(ctx, path, cb, opts?)` returns a `DataPathWatcher` that owns
change detection for that path: it resolves once, snapshots the value, and invokes `cb(value,
info)` only when a prop-aware compare says the value changed (componentwise for
vectors/arrays, `.equals()` for value objects like `Curve1D`, `Object.is` for scalars).
`info = { resolved, path, prop, source }`. Hold the watcher and call `watcher.remove()` when
done — the registry keeps only a `WeakRef` (a `FinalizationRegistry` prunes leaks). Widgets
should not call `watch` directly; use the `UIBase.watchPath()` / `updateFromPath()` protocol,
which manages watcher lifecycle automatically.

**Snapshotting object values.** To diff, the watcher must snapshot the previous value. Plain
values, arrays/typed arrays (so all vector classes and `Quat`), and `Matrix4` are handled
built-in. Any other object must implement the `CreateSnapshot` symbol method
(`[CreateSnapshot]() { return this.copy() }`, exported from `pathux.js`) — the watcher will
not deep-copy arbitrary objects. Without it, a once-per-path console warning is logged and
change detection degrades: in-place mutations are invisible to the poll fallback, though
explicit push notifications (`api.setValue` / `notifyChange`) still fire.
A new snapshot is compared with the last one, so it must hold everything a watcher of the
object should react to. An object that was replaced counts as changed even if its snapshot is
equal.

**Notifying.** `api.setValue` notifies at the choke point, so tool ops, mass-set, and
undo/redo are covered automatically. For raw model mutation:

```ts
api.updateFrom<BrushSettings>("workspace.brush", "size"); // typed, exact instance
api.updateChanged<BrushSettings>("size"); // typed, any instance of T
api.notifyChange("workspace.brush.size"); // untyped path
api.notifyChange(); // structural epoch bump: wakes everything, re-resolves paths
```

Notifying a path wakes watchers on the path itself, its subtree, and its ancestors
(`"workspace.brush"` wakes a `"workspace.brush.size"` watcher and vice versa).

**Coalescing.** Notifications mark watchers dirty; one `requestAnimationFrame` flush drains
them, so a thousand writes in a frame produce one callback. Watcher `opts.debounce` selects
`"raf"` (default), `"immediate"`, or `{ trailing: ms }`. Outside the DOM (vitest/node) the
flush falls back to a microtask, and `flushPathNotifications()` drains synchronously.

**Polling fallback.** `watcher.tick()` re-reads and diffs on demand; `UIBase` drives it from
`update()` while `UIBase.dataPathPolling` is enabled (the default), catching writes that
bypass `api.setValue` without any instrumentation.

## Mounting a Model

`api.mountModel(prefix, model)` puts a data model that isn't built from structs, such as a native
document with its own history, under a path prefix. Widgets then bind to its paths like any other.

```ts
const unmount = api.mountModel("doc", model);
container.prop("doc.scene.objects[0].transform.location");
```

- The prefix is one identifier. `mountModel` throws if it is mounted already or is a member of the
  root struct, and so does setting a root struct with such a member. A member added to the root
  struct later under that name is hidden by the model.
- The model gets paths without the prefix, and the path `""` for the bare prefix.
- `api.modelOf(path)` returns the model that answers a path, and the path as that model knows it.
- A read or write that passes a `rootStruct` is relative to that object and skips the mounts.

The model implements `PathModel` (`scripts/path-controller/controller/path_model.ts`):

| Method                                     | What it does                                                          |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `describe(ctx, path)`                      | returns the path's `ToolPropertyBase` and last selector, or undefined |
| `getValue(ctx, path)`                      | reads the value                                                       |
| `setValue(ctx, path, value, run?)`         | makes one undoable write, and throws to refuse it                     |
| `beginInteractive?(ctx, path)`             | hears that a drag starts, and returns a token for its end             |
| `endInteractive?(ctx, token, cancelled)`   | hears that the drag ended, after its last write                       |
| `formatNumber?(ctx, path, value, {exact})` | returns a number as text in the model's own units                     |
| `parseNumber?(ctx, path, text)`            | returns the number that typed text means, or NaN                      |

**Values.** A component's path ends in its number (`loc[0]`), and an enum's or flag's key ends the
path in brackets (`flags[HIDDEN]`) and takes a boolean. `setValue` must copy the value, because the
widget keeps and changes it. An error that the model throws reaches callers as a `DataPathError` with
the original as its `cause`, and the widget goes back to the model's value.

**Undo.** The model keeps its own history, so a widget pushes nothing onto the toolstack for a mounted
path, whatever `useDataPathUndo` says.

- Writes with the same `run` belong to one user action, such as typing into a realtime field, and a
  model can keep them as one undo step.
- Between `beginInteractive` and `endInteractive`, every write belongs to the drag. A vector's slider
  drags the whole vector's path.
- Escape writes the starting value, then ends the drag with `cancelled` true. The model then takes back
  everything the drag wrote.
- A value that the model already has isn't written.
- `mass_set_path` is ignored on a mounted path.

**Changes from outside.** Mounted paths aren't polled, so the host must call
`api.notifyChange("doc." + path)` for every change that no widget made, undo included. A widget with
`pollDataPath` set to true is still polled. When a path's range, items or units change, the host builds
the widgets again.

**Number text.** With `formatNumber` and `parseNumber`, sliders, text boxes and path labels show and
read the model's text. path.ux then doesn't round what it writes to the property's `decimalPlaces`.

- A field that is visited but not edited writes nothing, since its text has fewer digits than the value.
- `exact` asks for every digit, for the clipboard.
- The text is cached until the value or the path changes, or until any `api.notifyChange` call. When the
  model's units change, call it with no path, so that every widget updates.
- Integers shown in another radix keep path.ux's own text.

**Not supported yet** on a mounted path: rich text fields, list boxes and the [uxadapter](uxadapter.md).
