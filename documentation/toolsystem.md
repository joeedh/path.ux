<!-- toc -->

- [Tool System](#tool-system)
  - [Registration](#registration)
    - [Macro defaults](#macro-defaults)
    - [The running tool](#the-running-tool)
    - [A registry of your own](#a-registry-of-your-own)
  - [Context](#context)
  - [Undo](#undo)
  - [Modal tools](#modal-tools)
    - [A second pointer](#a-second-pointer)
    - [The touch slider drags](#the-touch-slider-drags)
    - [Gestures in a macro](#gestures-in-a-macro)
  - [tooldef()](#tooldef)
  - [Tool Properties](#tool-properties)
  - [History authorization](#history-authorization)
  - [Watching the tool system](#watching-the-tool-system)
    - [Tool events](#tool-events)
    - [Settling](#settling)
    - [What a canRun reads](#what-a-canrun-reads)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

# Tool System

Tools are what the user uses to change state in the model. They handle undo, and in general are
foundational to path.ux and its associated projects. A tool that runs as a gesture, such as a drag, also
names a `ToolHandler` class, which takes the events (see [Modal tools](#modal-tools)).

Tools all inherit from [ToolOp](@ToolOp), which roughly looks like this (see the Context section for what
the `ctx` parameters are):

```ts
class SomeTool extends ToolOp<{ radius: FloatProperty }> {
  static tooldef() {
    return {
      uiname  : "Tool",
      toolpath: "module.tool",
      // a parent class's inputs are added to these
      inputs  : { radius: new FloatProperty(25, { range: [1, 500] }) },
      outputs : {},
      // optional, the class that takes the events of a gesture
      modal   : SomeHandler,
    };
  }

  static invoke(ctx: ContextLike, args: Record<string, unknown>) {
    // args maps names to strings, numbers or booleans; super.invoke makes the tool from them
    return super.invoke(ctx, args);
  }

  calcUndoMem(ctx: ContextLike) {
    return 0; // the size in bytes of the stored undo data
  }

  undoPre(ctx: ContextLike) {
    // save what the tool is about to change
  }

  undo(ctx: ContextLike) {
    // restore what undoPre saved
  }

  exec(ctx: ContextLike) {
    // change the model, from this.inputs
  }
}

class SomeHandler extends ToolHandler<SomeTool> {
  on_pointermove(e: PointerEvent) {
    this.inputs.radius.setValue(e.clientX);
    this.apply(); // runs the tool again with the inputs as they are now
  }

  on_pointerup() {
    this.end();
  }
}

ToolOp.register(SomeTool);
```

## Registration

A tool is unreachable by toolpath until it is registered. `ToolOp.register`, `unregister`
and `isRegistered` are the **default registry's** public API, and the module-level tables
are that registry's own tables, by identity rather than by copy:

| Export              | Holds                                                   |
| ------------------- | ------------------------------------------------------- |
| `ToolClasses`       | every registered class, in registration order           |
| `ToolPaths`         | toolpath to class, filled lazily by `initToolPaths`     |
| `MacroClasses`      | the type classes `ToolMacro` generates for saved macros |
| `SavedToolDefaults` | last-used input values, keyed by toolpath               |

Writing to one of them writes to `defaultRegistry`. None of them is a snapshot.

Saved defaults are keyed by **toolpath**, not by class. Two classes reporting the same
toolpath share one set of values, including a subclass that declares no `tooldef()` of its
own.

### Macro defaults

A `ToolMacro` has no toolpath of its own, so `_getTypeClass` generates one from the macro's
shape, under the reserved prefix `macro.`:

```
macro.MoveOp$RotateOp$$mesh$extrude$$x$y
      └── members ──┘  └ subclass ┘  └inputs┘
```

`$` joins the parts of a section and `$$` separates the sections; a subclass toolpath's dots
become `$` too. The key is structural, so two macros built the same way share one set of
values, and the prefix keeps them out of the tree the authored toolpaths land in.

**Every part is a JS identifier, which is the point of `$`.** A datapath segment must match
`/[a-zA-Z_$]+[a-zA-Z_$0-9]*/`, so a key built this way is one segment and a macro's saved
defaults bind like any other tool's — which is what `container.toolPanel` needs, since it
resolves `toolDefaults.<toolpath>.<apiname>` for each input. The sections are what make the
key injective: without them a macro over `[A, B]` taking nothing collided with one over `[A]`
taking `B`. A part carrying a `$` of its own would still merge two shapes, so generation warns
about one rather than escaping it.

The policy is that **macro inputs are macro-scoped**, seeded from the individual toolpath:

- `add()` **aliases**. Every member input whose `access.private` is false goes into the macro's
  `inputs` as the member's own property object, so the macro's inputs _are_ its members'.
- A member reads its **own** toolpath's saved value when it is constructed, which seeds the
  macro.
- The macro's `exec` (or the start of its gesture) then calls `loadDefaults(false)`, which overrides anything the
  author has not set with the **macro-scoped** value. A macro cannot do this in its
  constructor, since its members are added afterwards.
- The save goes to the macro key: `saveDefaultInputs` writes the aliased properties there (except those
  with `access.saveLastValue` off and those of members that did not run),
  leaving the members' own toolpaths untouched.

`access.private` and `connect()` are the two opt-outs. `access.private` keeps a property out of
`add()`'s aliasing; `connect()` deletes a linked property from `inputs`, which takes it back
out of macro-scoped defaults and out of the generated key.

Nothing seeds a macro's values at generation time, on purpose: a seeded value would satisfy
`hasDefault`, and `loadDefaults` would then overwrite the member's individual default with
it. So a macro's values arrive on its first save, and `set()` warns that the class was never
registered — which is true, and is how a macro type class always reaches a cache.

**This is not in tension with the duplicate-toolpath rule below.** A macro-key value
overriding an individual toolpath's is two different toolpaths holding values for one
property object, resolved by an explicit `loadDefaults` call. The duplicate rule is about
two registries offering one toolpath, where there is no principled way to choose.

### The running tool

`ctx.last_tool.<input>` reads and writes the op on top of the toolstack, live — the paths
`LastToolPanel` binds, and the ones a "recent command settings" panel is built from. It is a
separate tree from `ctx.toolDefaults`, which holds saved values rather than a running op's.

Two things are worth knowing about it:

- It reads `ToolStack.headOp`, not `head`. `head` takes the toolstack lock and answers a
  Promise; a datapath resolver cannot await, so a context supplying its own `last_tool` getter
  must return the op itself.
- A macro resolves through its generated type class rather than through `ToolMacro`, since its
  inputs are assembled by `add()` and one struct per class cannot describe them.
  `updateToolSysAPI` wires that with `mapStructCustom`, so a macro on top of the stack panels
  like any other tool.

### A registry of your own

`ToolRegistry` holds one set of those four tables, so a subsystem can carry a tool namespace
the rest of the app never sees. `ModelInterface.registries` is the seam — an **ordered
list**, so a subsystem can have its own tools without losing the built-ins:

```js
const registry = new ToolRegistry();
registry.register(PaneTool);

const api = new DataAPI();
api.registries = [registry, defaultRegistry];
buildToolSysAPI(api, false, rootStruct, RootContextClass);
```

`api.registry` is an alias for the first entry, so the single-registry form still reads
`api.registry = registry`. Composition is per api: two APIs may list the same two registries
in different orders.

The api merges the list into a table of its own, `api.toolPaths`, mapping each toolpath to
the class and the registry that supplied it. `parseToolPath`, `parseToolArgs`, `createTool`
and `getToolDef` are one lookup in it, and so is the `ctx.toolDefaults` getter
`buildToolSysAPI` installs. The free `parseToolPath` and `initToolPaths` functions and the
`window.parseToolPath` hook stay on the default registry. `getToolPathHotkey` consults no
registry at all, since it matches toolpath strings against the screen's keymaps.

**Within one api a toolpath names one tool.** Two registries offering the same one is an
error naming both, thrown where the table is merged. That is what makes a bare toolpath
usable as an identity in a record that outlives the call. One registry cannot collide with
itself — `paths` is keyed on toolpath, so two classes in one registry sharing one stays
last-wins — which is why constructing an api never throws. Macro keys are the one exemption,
and first wins: the key is structural, so two registries holding one means two macros of the
same shape.

The table is built on first read and dropped when a listed registry changes, since merging
is also the collision scan and a rescan in place cannot see a duplicate it introduces.
`register` and `unregister` tell the APIs built against them; an api that lists a registry it
never built into rebuilds on a miss instead.

A `ToolOp` constructor reads its saved defaults and has no ctx to reach a registry through,
so `register` stamps the registry on the class itself, and `hasDefault`, `getDefault` and
`saveDefaultInputs` read it back off `this.constructor`. A subclass inherits its parent's
answer through the static prototype chain, deliberately: an unregistered subclass belongs
wherever its parent does.

Two things to know before building one:

- **Struct names are global.** nstructjs registers by class name across the process, and
  saved files in consumer projects depend on those names. A registry is a runtime concept
  only; struct names are never namespaced by one.
- **Saved values stay per registry, but the binding is the api's.** `ToolPropertyCache` is
  storage: a flat map from toolpath to that tool's values. The tree
  `ctx.toolDefaults.<prefix>.<tool>.<prop>` walks belongs to the api, built from the merged
  table, with each tool's leaf being the owning registry's own record. So a prefix two
  registries both use is one node carrying both halves, and a write through the datapath
  lands in the registry that owns the tool. Two graph panes still do not forget each other's
  last-used values.

## Context

The foundation of the tool system is a special Context struct that's provided by client code. Think of it as defining "arguments" for tools. Path.ux can use any context struct, but requires the following properties be defined:

```
class Context {
  get api() {
    //return reference to a controller.ModelInterface
  }

  get appstate() {
    //return reference to main appstate global
  }

  get screen() {
    //return reference to main FrameManager.screen
  }
}
```

In addition, path.ux has hooks to provide UI context, specifically which are is currently active. To do this,
either override the following methods in ScreenArea.Area.prototype, or subclass Area:

```
  //called when area should be considered "active"
  push_ctx_active() {
  }

  //called when area should be considered "inactive"
  pop_ctx_active() {
  }
```

## Undo

There is no default undo. `ToolOp.undoPre` and `ToolOp.undo` throw, so every tool that goes on
the undo stack overrides both: `undoPre` saves what the tool is about to change, and `undo`
restores it. A tool that changes nothing the undo stack should restore (a view change, a file
save) sets `undoflag: UndoFlags.NO_UNDO` in its `tooldef()` and is not pushed.

A tool that keeps its undo data outside itself overrides `onUndoDestroy` to free it. The toolstack
calls it on each op that `limitMemory` drops.

`setDefaultUndoHandlers` stores a pair of handlers, but no code calls them, so it does not give
tools an undo. An app that wants a brute-force undo (saving the whole state and loading it back)
writes it in a base class of its own tools.

## Modal tools

A tool that names a `ToolHandler` class as `modal` in its `tooldef()` runs as a gesture. `execTool` pushes
the tool onto the stack, runs its `undoPre`, and makes a handler, which receives the pointer and key
events until it calls `end`. The tool itself hears no events and holds no pointers into the app.

- **Starting.** `execTool(ctx, op, event)` starts the gesture, and the promise it returns resolves once
  the gesture has started. With the press as `event`, the handler follows that pointer alone. Without
  one, as from a hotkey, it hears every pointer. A fourth argument changes how it starts:
  - `{ handler }` runs the gesture with a handler you made, for one that needs constructor arguments. Do
    not pass it for a `ToolMacro`: it would take the place of the handler that runs the members, whose own
    handlers are always made with no arguments.
  - `{ pointers }` starts it with pointers that are already down.
  - `{ modal: false }` runs the tool once from its inputs, with no gesture.
- **Changing the model.** The handler writes `this.inputs` and calls `apply()`, which runs the op's
  `reexec(ctx)`. That is `exec(ctx)` unless the op overrides it.
  - `apply()` runs at once if the toolstack is free. Otherwise it runs once when the toolstack is free
    again, with the inputs as they are then.
  - After the gesture, the model must be as one `exec` over the final inputs would leave it. An op whose
    `exec` adds to what it did before overrides `reexec` to keep to that.
- **A finished gesture** calls `end()`, and the op stays on the stack as one entry. A gesture that never
  called `apply()` leaves no entry.
- **A cancelled gesture** calls `end(true)`. The toolstack then undoes the op, removes it and puts back
  the redo entries it dropped when the op started.
- **Cleaning up.** The handler drops its pointers into the app in an override of `end`, which calls
  `super.end(cancelled)`. That override may run twice, and it does not run when `start` threw.
- **`finish(ctx, cancelled)`**, if the op declares it, runs as every gesture ends, before the undo of a
  cancelled one. It must not be the only step that changes the model, since a gesture that never applied
  leaves no entry. If it throws, it runs again with `cancelled` true. A redo, a rerun and `{ modal: false }`
  do not call it, so `exec` does any of its work that they need.
- **A throw from `start`**, or from an `apply()` that `start` makes, rejects `execTool`. The entry is
  dropped without calling `undo`, so `start` makes every check before its first `apply()`.
- **A later throw** from `reexec` or `finish` cancels the gesture, which undoes the op. `done` carries the
  error.
- **Asking whether a gesture is running.** `toolstack.gestureOf(op)` is the handler of the op's gesture,
  and `toolstack.activeHandler` that of the innermost one. Both stay set until the last ending step, the
  undo of a cancelled gesture included. `handler.ended` is true as soon as the input has been given back.
- **Waiting for the end.** `handler.done` resolves to `{ cancelled, error? }` after the last ending step,
  and never rejects. A test awaits it before it looks at the model. It does not wait for a separate tool
  that the gesture ran on release, so a test of such a gesture awaits `toolstack.idle()` as well.
- **A gesture whose op goes on the undo stack may not run another tool.** If the op is no longer at the
  head of the stack, `apply()` only logs a warning. A cancel then ends the gesture and logs a warning, and
  the op stays applied, because undoing it out of order would undo it under the ops pushed after it, which
  may depend on it.
- **A gesture that only previews** gives its op `UndoFlags.NO_UNDO` and runs a separate tool on release,
  which is the one undo entry. Its handler puts the preview back itself when it is cancelled. The
  gestures of the node editor work this way.

The events a handler hears:

- **Pointers.** `on_pointermove`, `on_pointerup` and `on_pointercancel`. The `on_mouse*` methods for moves
  and buttons are not called for a gesture that started from a press.
- **A cancelled pointer** calls `on_pointercancel` if there is one. Otherwise it calls `on_cancel`, which
  cancels the gesture.
- **Keys.** `on_keydown` ends the gesture for Enter and Space and cancels it for Escape. An override that
  wants to keep this calls `super.on_keydown(e)`.
- **Frames.** `on_tick`, if the app calls `ToolHandler.onTick()` once a frame.

A handler that has something to set up overrides `start(ctx, how)`. It makes its checks, calls
`super.start(ctx, how)`, and only then calls `apply()`. Calling `this.end(true)` in place of `super.start`
declines to start without an error.

What an op with a gesture has to allow for:

- `undoPre` runs once, before `start`. An input that decides what it saves is set before `execTool`.
- `start`, `reexec` and `finish` run under the toolstack's lock, so none may await a call on the toolstack.
- `execPre` and `execPost` do not run during a gesture, but a redo runs them.
- `reexec` gets the context that `execTool` was given, and `undoPre` and a redo get the locked copy of it.
  An `exec` that reads the state of a view can therefore work during the drag and fail on redo.
- The gesture starts after `canRun` and the wait for the lock, so a quick tap may lift before it starts, and
  the handler never hears that release. `liftedEarly` in `scripts/widgets/numslider/ops.ts` deals with this.

A gesture that is no tool uses a handler with no op, and starts it with `handler.start(ctx, { event })`.
The screen's area tools do this. Such a handler has no `inputs`, and `apply()` throws.

Lines and labels drawn over the screen during a gesture come from the `TempGeometry` mixin, as in
`class MeasureHandler extends TempGeometry(ToolHandler<MeasureOp>) {}`. It adds `makeTempLine`,
`makeTempText` and `resetTempGeom`, and removes what was drawn when the gesture ends.

An app's toolstack can override `onGestureStart(op, handler)` and `onGestureEnd(op, handler, cancelled)`
to hear every gesture that runs an op. A handler with no op never reaches the toolstack, so
`activeHandler` does not answer with it either.

### A second pointer

A handler started with a pointer event holds that pointer alone: only its own pointer's events
reach `on_pointermove`, `on_pointerup` and `on_pointercancel`. Any other pointer is offered to
the handler before the page hears it:

- `on_extrapointerdown(e)` hears another pointer's press first. A window listener in the
  capture phase delivers it, so a widget that stops the event does not hide it. Returning true
  claims the pointer: it is captured to the gesture, and the press goes no further. Returning false
  (or leaving the method out) lets the press through to the page as before.
- A claimed pointer's moves go to `on_extrapointermove`, and its release or cancel to
  `on_extrapointerup`, with the event's own type.

`ToolStack.handOver(ctx, from, next, handler, pointers)` swaps one gesture for another without
letting go of the pointers. The handler `from` ends as cancelled, so its op's undo runs, and the op `next`
starts with `handler` once that undo is done, with `pointers[0]` as its own and the rest as already claimed.
If a finger lifts in the gap, nothing starts and both pointers are released. It answers whether
`handler` is running.

`PinchViewOp` (`panzoom.pinch`, in `scripts/widgets/ui_pinch.ts`) is the reference: a host
with `getView` and `setView` is panned by the two pointers' centroid and zoomed by their
spread. `PanZoomContainer` starts it for a second touch.

### The touch slider drags

The floating panel a number slider opens on a phone drags its value through two tools in
`scripts/widgets/numslider/ops.ts`: `SliderRulerOp` (`numslider.ruler`) for a roller and
`SliderTrackOp` (`numslider.track`) for a simple slider, each with its handler. Both carry `UndoFlags.NO_UNDO`. They write
through the slider, inside the panel's session, so the session is the one undo step. A cancelled
pointer or Escape writes back the value from the press, and Enter or Space ends the drag as a release
does. An app that sorts or counts tool runs should list both as runs of the widgets that start them.

### Gestures in a macro

A `ToolMacro` with a member that has a handler runs that member's gesture, and the whole macro is one
undo entry. The steps before the gesture run at once, and the steps after it run when it ends.

- `toolstack.gestureOf(macro)` answers with the macro's handler until the last member has ended.
  Its `done` has `cancelled` true when the macro itself was cancelled, or when a member threw and no
  member was kept. A cancelled member leaves it false. `gestureOf(member)` and `activeHandler` answer with the handler
  of the member whose gesture is running.
- A member's handler starts with no pointer of its own and hears every pointer, because the press may
  have lifted while an earlier member ran.
- All the members run under the toolstack's lock, so none may await a call on the toolstack.
- **Cancelling a member's gesture ends the macro.** That member is undone, and the later members do not
  run. The earlier ones stay on the stack as the macro's entry. The macro is dropped if there were none.
- **A member that throws ends the macro too**, and the earlier ones stay. `done` carries the error, and
  `execTool` rejects if the macro was still starting. A gesture that threw as it applied or finished is
  undone. A member with no gesture that throws after it changed something is not, as for any op.
- A macro may be a member of another. A cancel or a throw in the inner one ends both.
- Undo, redo and a rerun cover only the members that ran, which `macro.ranTools` lists. The last-tool
  panel leaves out the inputs of the others. `onUndoDestroy` goes to the same members.
- `gestureOf(macro).end(true)` cancels the whole macro: it undoes every member that ran and drops the
  entry. A macro with `NO_UNDO` is not undone, as no op with that flag is.

## tooldef()

Tools have a special tooldef() static function that "defines" the tool. It returns things like
what properties the tool has, it's name, it's path in the data path system, etc.

## Tool Properties

A tool's inputs and outputs are [tool properties](toolprop.md), which its `tooldef()` makes. The type
parameters of `ToolOp` repeat their names and classes, so that `getInputs()` and `inputs` are typed:

```ts
import { FloatProperty, StringProperty, ToolOp, Vec3Property } from "path.ux";

class AddLightOp extends ToolOp<
  { co: Vec3Property; power: FloatProperty },
  { name: StringProperty }
> {
  static tooldef() {
    return {
      uiname  : "Add Light",
      toolpath: "light.add",
      inputs: {
        co   : new Vec3Property([0, 0, 0]).private(),
        power: new FloatProperty(10, { range: [0, 1000], base: "none", display: "none" }),
      },
      outputs: {
        name: new StringProperty(),
      },
    };
  }

  exec() {
    const { co, power } = this.getInputs();
    this.outputs.name.setValue(`light of ${power} at ${co}`);
  }
}
```

- The example leaves out `undoPre` and `undo`, which a tool on the undo stack needs. See [Undo](#undo).
- A tool gets the inputs and outputs of the classes it extends, and one of its own with the same name
  replaces the parent's. `ToolOp.inherit` is no longer needed for that.
- The key of a slot is the property's `apiname`, and the name that a tool path's arguments use, as in
  `light.add(power=20)`.
- `getInputs()` returns the values, and `this.inputs.power` is the property itself.

These fields of a property's [`access`](toolprop.md#access) matter to an input:

- `saveLastValue` is on by default, so the input starts at the value the tool last ran with. Clear it
  with `.ignoreLastValue()` or the option `saveLastValue: false` for an input whose old value means
  nothing the next time.
- `noDefault` has the tool ignore a remembered value when it starts.
- `private` leaves the input out of the settings of the last tool, out of `ctx.toolDefaults` and out of
  a macro's inputs. `readOnly` leaves it out of the first two.

## History authorization

`ToolOp.historyPreflight(ctx, action)` runs synchronously under the toolstack lock before
execution, folding, undo, redo, or rerun changes history. Return a refusal with a `reason`
to throw `ToolRefusedError` without moving the cursor or discarding a redo branch. Macro
preflight checks its children before executing any child. Replay uses the same check.

The hook must not mutate data, await work, or call back into the locked stack. It supplements
`canRun`, which can perform asynchronous availability checks outside the lock. An operation
whose phases yield must also verify authorization at its synchronous mutation boundary.
Rich text operations resolve their retained session from the execution context, so denying
writes protects application-level history even when another editor has focus.

## Watching the tool system

`scripts/path-controller/toolsys/activity.ts` holds debug hooks for a recorder or a scripted
test: an event when each tool starts and ends, counts of what is still pending, and a test of
whether all of it has settled. The barrel exports the readers as one namespace, `toolActivity`
(`import { toolActivity } from "path.ux"`, then `toolActivity.isSettled()`), and their types the
same way (`toolActivity.SettleState`). The writers the toolstack calls stay private.

- **The flag.** `setActivityTracking(true)` turns the hooks on. While tracking is off, each
  hook tests one boolean, `activityOn`, and then runs the code it ran before the hooks existed:
  no promise, closure or async step is added, and `tests/toolActivityTicks.test.ts` pins the
  microtasks each toolstack call takes. Turning tracking off forgets every open tool and every
  count.
- **One cost stays when tracking is off.** The path watcher keeps its set of running
  `{ trailing: ms }` debounces up to date at all times, one add and one delete per timer, so
  that turning tracking on finds it current. It measured within noise.
- **Import the readers from the barrel, not by path.** `dist/pathux.js` holds one copy of
  `activity.ts`, and `toolActivity` reaches that copy. An app that imports `activity.js` by path
  while running the prebuilt bundle turns on a second copy that no tool reports to, and
  `isSettled()` is then always true. The `path.ux/uxadapter` entry maps to source and re-exports
  `onToolEvent` and `setActivityTracking`, so an app that runs the bundle and also imports the
  uxadapter has the same second copy.
- **Tools that started before tracking was turned on are not seen.** Turn it on before the
  first input the recorder cares about.
- **Check a change with tracking on.** Each toolstack entry point and the loop of a macro with no
  gesture have a tracked copy (`_tracked`, `_trackedHistory`, `ToolMacro._runMember`), and the copies must do what the untracked code does. `tests/toolActivitySweep.test.ts` runs its
  table both ways and compares what the library does. `pnpm run test:tracked` runs the whole
  unit suite with tracking on. Run it before committing a change to
  `scripts/path-controller/toolsys/` (`toolstack.ts`, `toolmacro.ts` and `toolop.ts` above all),
  to `scripts/path-controller/controller/pathwatch.ts`, or to widget code that runs tools. It
  leaves out the test files that turn tracking on and off themselves.

### Tool events

`onToolEvent(listener)` hears a `start` and an `end` event for each tool, synchronously. The
two share an `id`. An event carries the following fields.

- `call` names the toolstack entry point: `exec`, `fold` (`foldOrExec`, which bound widgets
  use), `execOrRedo`, `undo`, `redo` or `rerun`.
- `toolpath` is the tool class's toolpath. An undo, redo or rerun learns its op only once it
  holds the lock, so its start has no toolpath and its end names the op it moved over. An undo
  with nothing to undo still sends both events.
- `command` is the toolpath as the caller wrote it, arguments included. It is the string handed
  to `api.execTool`, or the path a hotkey, menu row or tool button names. An op built in code
  and run as an object is named by its toolpath alone.
- `route` says what reached the tool: `hotkey` (with the key), `menu` (with the row's path),
  `button` (with the button's path), `widget` (a bound widget's write, with its datapath) or
  `code`. A route lasts only for the synchronous call that starts the tool, so a tool that
  another tool's `exec` starts later is `code`.
- `modal` is true for a tool that starts a gesture, and `parent` is the id of the macro a tool runs inside. A
  tool inside a macro carries the macro's route.
- `ended` says how the tool ended, and `reason` holds the refusal's reason or the thrown error's
  message:
  - `ran` — it finished. A tool with a gesture ends when the gesture does, not when `execTool` resolves.
  - `refused` — `canRun` or `historyPreflight` refused it.
  - `threw` — a phase threw, or a handler's `start` threw or rejected.
  - `cancelled` — the tool's gesture was cancelled. A macro whose
    member was cancelled ends as `ran`, and the member as `cancelled`.

Not seen by the events:

- `toolCancel`, `rewind` and `replay`.
- The gesture of a handler with no op, such as a drag of the screen's area borders.
- Which earlier tool queued a tool. `app.undo` queues `toolstack.undo()` without awaiting it,
  so the undo arrives as its own `undo` call with the route `code`.

### Settling

- `openTools()` lists the tools that have started and not ended, with each one's stage:
  `canRun` (awaiting its answer), `lock` (waiting for the toolstack), `running`, or `modal`.
  Each also carries the `id` and `order` of the event that started it, and `since`, its
  `Date.now()` at the start. A recorder that gives up waiting can report which tool it waited
  on and since when.
- Each open tool also says whether it `awaitsInput`. A tool with a gesture awaits input from
  the moment `ToolHandler.start` takes the event capture until its handler gives it back. A macro awaits
  input while one of its open members does. A handler whose own `start` never takes the capture does not.
- `pendingCanRun()` counts the `canRun` answers still pending from every caller of
  `toolopRefusal`, which includes a menu greying its rows. A `canRun` called directly is not
  counted.
- `settleState().locks` counts the toolstack operations holding or waiting for a lock, which
  includes the ending steps of a gesture whose op goes on the undo stack.
- `pendingPathWork()` reports the path watcher's queued work, by datapath: whether the
  coalesced flush is scheduled, the watchers waiting for it (`dirty`), and the watchers whose
  `{ trailing: ms }` debounce is running (`debounced`).
- `onPathNotify(listener)` hears each change notification the path watcher is given, with its
  datapath or property name, while tracking is on. A recorder uses it to list the paths notified
  during an input.
- Polling is never pending. A watcher that polls re-reads its path on each `update()`, and the
  library cannot see the raw write it would catch, so `pollTicks` only counts the ticks.
- `isSettled()` is true when no tool is open and no answer, lock, flush or debounce is pending.
  `settleState()` returns the same answer with what is pending. Both throw while tracking is
  off, since they would otherwise report a running tool as settled.
- `settleState().idle` is true when nothing is running: every open tool awaits input, nothing
  else is pending, and no event method of a handler is still running. `settleState().handlers` counts
  the event methods that returned a promise which has not settled. A synchronous one has always
  finished by the time anything reads the state. `idle` is what a recorder reads to decide that
  the state inside a gesture is a real state of the app; `settled` stays false until the gesture
  ends.
- `whenSettled(timeout)` resolves with the state once it has settled on two reads a macrotask
  apart. After `timeout` milliseconds it resolves with the unsettled state. It only reads, and
  holds no input back.
- A `tool()` button in the document asks its command's `canRun` at the notification flush that
  follows a notification or a toolstack change, so a settled state includes its answer. A
  `canRun` that answers with a promise is counted as pending until it lands. See
  [container.md](container.md) § Tool buttons follow `canRun`.

Two cases are why the lock alone does not say a tool has finished. A `canRun` that answers with
a promise is awaited before the lock is taken, and a tool with a gesture gives the lock back as soon as
the gesture has started. Both leave the tool open in `openTools()`.

### What a canRun reads

`scripts/path-controller/toolsys/read_recorder.ts` records what a piece of code reads. An app
imports it from `path.ux/uxadapter`; the `pathux` barrel does not export it. The data
API sees only the reads that go through `api.getValue` and `resolvePath`, and a `canRun` reads
the model directly, so the recorder reads through a proxy instead.

- `new ReadRecorder(ignore?)` keeps the path at which each object was first reached, so two
  runs that reach one object by different routes name its reads alike.
- `recorder.run(root, fn)` runs `fn` on a proxy of `root` and returns its result and its reads:
  `doc.layers.length`, `doc.layers[n].locked`, and `doc.active:kind` for an `instanceof` test.
  Getters run on the proxy, so the reads a getter makes are recorded too. The record's
  `getters` lists, for each getter read, the reads made while it ran, so a caller can count a
  getter's read as made when every read inside it is.
- Reads are listed once each, in the order first made. A getter's own read comes before the
  reads it makes, so a run's last read is the one that fetched its value. Reading a method is
  not recorded, and neither is the `then` an `await` reads off a result.
- `canRunReads(recorder, ctx, cls, toolop)` asks `canRun` once directly and once through the
  proxy. `sameAnswer` is false when the two differ. That happens when `canRun` compares an
  object from the context with one held elsewhere, which the proxy makes unequal.
- Reads through a closure, a module variable or a call that does not pass through the context
  are not seen.
