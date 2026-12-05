<!-- toc -->

- [Tool System](#tool-system)
  - [Registration](#registration)
    - [Macro defaults](#macro-defaults)
    - [The running tool](#the-running-tool)
    - [A registry of your own](#a-registry-of-your-own)
  - [Context](#context)
  - [Undo](#undo)
  - [tooldef()](#tooldef)
  - [Tool Properties](#tool-properties)
  - [History authorization](#history-authorization)

<!-- tocstop -->

# Tool System

Tools are what the user uses to change state in the model. They handle undo, can take control of events if needed and
in general are foundational to path.ux and it's associated projects.

Tools all inherit from [ToolOp](@ToolOp), which roughly looks like this (see Context section for an
explanation for what the "ctx" parameters are):

```
class SomeTool extends ToolOp {
  static tooldef() {return {
    uiname   : "Tool",
    toolpath     : "module.tool"
    inputs   : ToolOp.inherit({
    }), //use ToolOp.inherit to flag inheritance
    outputs  : {}
  }}

  static invoke(ctx, args) {
    /*create a new tool instance.
      args is simple key:val mapping
      where val is either a string, a number
      or a boolean.*/

    //super.invoke will create tool and parse args
    return super.invoke(ctx, args);
  }

  //add a 2d line
  makeDrawLine(v1, v2, css_color);

  //reset temporary drawing geometry
  resetTempGeom();

  calcUndoMem(ctx) {
    return size in bytes of stored undo data
  }
  undoPre(ctx) {
    //create undo data
  }
  undo(ctx) {
    //execute undo with data made in previous call to this.undoPre
  }
  exec(ctx) {
    //execute tool
  }
  modalStart(ctx) {
    super.modalStart(ctx);

    //start interactice mode
  }
  modalEnd(was_cancelled) {
    super.modalEnd(was_cancelled);
    //end interactive mode
  }
  on_[mousedown/mousemove/mouseup/keydown](ctx) {
    //interactive mode event handler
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

- `add()` **aliases**. Every member input without `PropFlags.PRIVATE` goes into the macro's
  `inputs` as the member's own property object, so the macro's inputs _are_ its members'.
- A member reads its **own** toolpath's saved value when it is constructed, which seeds the
  macro.
- `exec` and `modalStart` then call `loadDefaults(false)`, which overrides anything the
  author has not set with the **macro-scoped** value. A macro cannot do this in its
  constructor, since its members are added afterwards.
- The save goes to the macro key: `saveDefaultInputs` writes every aliased property there,
  leaving the members' own toolpaths untouched.

`PropFlags.PRIVATE` and `connect()` are the two opt-outs. `PRIVATE` keeps a property out of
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

`setDefaultUndoHandlers` stores a pair of handlers, but no code calls them, so it does not give
tools an undo. An app that wants a brute-force undo (saving the whole state and loading it back)
writes it in a base class of its own tools.

## Modal tools

A tool with `is_modal: true` in its `tooldef()` is pushed onto the stack when it starts and then
receives pointer and key events until it calls `modalEnd`.

- **A finished gesture** calls `modalEnd(false)`, and the op stays on the stack as one entry.
- **A cancelled gesture** calls `modalEnd(true)`. The toolstack then undoes the op, removes it
  and puts back the redo entries it dropped when the op started. The undo is queued, so a test
  awaits `toolstack.idle()` before it looks.
- **A cancel when the op is no longer at the head of the stack** does nothing but log a warning:
  the op's preview stays applied and the op stays on the stack. Undoing it out of order could
  undo it under the ops pushed after it, which may depend on it, so there is no safe general
  fix. Keep a modal op from pushing anything until it ends, or commit through a separate op
  after `modalEnd`, as the gestures in the node editor do.

## tooldef()

Tools have a special tooldef() static function that "defines" the tool. It returns things like
what properties the tool has, it's name, it's path in the data path system, etc.

## Tool Properties

Tools have input and output slots. See toolprop.js. There are integer properties, float properties,
various linear algebra properties (vectors, matrices), enumerations, bitflags, and in addition client code
may provide it's own property classes.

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
