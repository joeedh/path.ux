```json
{
  "name"    : "2027-01-01-refactor-sweep",
  "plan"    : "documentation/plans/2027-01-01-refactor-sweep.md",
  "status"  : "closed",
  "surfaces": ["modules", "behaviour", "dom"],
  "searches": [
    "\\bpickElements?\\(",
    "\\bpushModal\\(",
    "\\bcloseOnMouseUp\\b",
    "\\bContextLike\\b",
    "path-controller/util/(genVectormath|matrix4Code|matrix4|matrix|jobs|expr|kdtree|image|cssutils)\\b",
    "\\bcontextProxy\\b",
    "core/(ui_save|safeobservable)\\b",
    "electron/icogen\\b",
    "scripts/util/graphpack\\b",
    "simple/setup\\b",
    "widgets/ui_colorpicker(\\.ts)?[\"']",
    "uxadapter/(read_app|build_keys)\\b",
    "_menuWrangler\\.on_pointerup\\b",
    "\\butil\\.(isDenormal|termColorMap|termPrint|timers|pollTimer|count|btoa|atob|formatNumberUI|color2css|merge)\\b",
    "\\butil\\.(HashIter|hashtable|fetch_file|FastHash|test_fasthash|ImageReader|MapIter|map|IDMap|MinHeapQueue|Queue)\\b",
    "\\butil\\.(ArrayPool|DivLogger|compress|decompress|undefinedForGC)\\b"
  ],
  "shims"   : []
}
```

# Refactor sweep

Files nothing in path.ux imported are gone, and some arguments that had no effect are too.

## Barrel delta

```text
No change.
```

## Module delta

```text
Deleted:
  scripts/core/safeobservable.ts
  scripts/core/ui_save.ts
  scripts/path-controller/controller/contextProxy.ts
  scripts/path-controller/util/cssutils.ts
  scripts/path-controller/util/expr.ts
  scripts/path-controller/util/genVectormath.sh
  scripts/path-controller/util/genVectormath.ts
  scripts/path-controller/util/image.ts
  scripts/path-controller/util/jobs.js
  scripts/path-controller/util/kdtree.ts
  scripts/path-controller/util/matrix.js
  scripts/path-controller/util/matrix4.js
  scripts/path-controller/util/matrix4.ts
  scripts/path-controller/util/matrix4Code.ts
  scripts/path-controller/util/vectormath.js_old_
  scripts/platforms/electron/icogen.ts
  scripts/simple/setup.ts
  scripts/util/graphpack.ts
  scripts/widgets/ui_colorpicker.ts
```

`scripts/util/graphpack.ts` was a stale copy. The one that path.ux uses, and that the barrel exports, is
`scripts/path-controller/util/graphpack.ts`, and it stays.

## What changed

**`closeOnMouseUp = false` works.** A right-click menu with it set used to select the row under the pointer when
the button that opened it was let go. Now a row ignores a release whose press began outside the menus. A
press that begins on a menu, and slides to another row or into a submenu, still selects on release.
`MenuWrangler` has no `on_pointerup` method any more.

**`pickElement` and `pickElements` take their options by name only**, on every widget and on the screen. The
positional arguments after the options had no effect, except in a call to the screen's own `pickElement` with
something other than an object where the options go.

```ts
// OLD
screen.pickElement(x, y, undefined, 0, Menu);
// NEW
screen.pickElement(x, y, { nodeclass: Menu });
```

**`widget.pushModal(handlers, autoStopPropagation)` takes two arguments.** The `pointerId` and `pointerElem` after
them captured nothing, and are gone. The handlers are typed now instead of `any`. Each handler may be
spelled `pointermove`, `onpointermove` or `on_pointermove`, the object may hold other methods, and `this`
inside them is the object. The call returns a `ModalState`.

**A modal whose pointer cannot be captured leaves the one below it alone.** It used to release the area lock
of the modal below.

**A cancelled pointer during a simple slider's drag reaches other listeners.** The slider used to stop the
event. The slider's `modal` field is gone, and nothing ever set it.

**Panels, a `DragBox` and a dialog's title are dragged by `ToolHandler` classes.** The gestures feel the same.
`DragBox._modal` holds the handler and no longer a modal state, and a `DragBox` logs nothing to the console
while it moves. Some methods of `PanelManager` and `NodeGraphView` whose names start with an underscore moved
to modules beside them.

**A path that ends in `.length` gets a property of its own.** `resolvePath(ctx, "list.length").prop` used to be one
object that every call shared, with the name and range of whichever call came last.

**An unknown item in `path[item]` no longer warns in the console.** The message is in `api.lastResolveError`, as it
was already for `path=item`.

**path-controller typechecks without path.ux.** `ContextLike` in
`scripts/path-controller/controller/controller_abstract.ts` has no `screen` of its own. path.ux adds it from
`scripts/core/context_base.ts`, so code that loads path.ux sees the type it saw before.

**Unused helpers of the `util` namespace are `@deprecated`.** They still work, and a later record removes them:
`isDenormal`, `termColorMap`, `termPrint`, `timers`, `pollTimer`, `count`, `btoa`, `atob`, `formatNumberUI`,
`color2css`, `merge`, `hashtable`, `HashIter`, `fetch_file`, `FastHash`, `test_fasthash`, `ImageReader`, `map`, `MapIter`,
`IDMap`, `MinHeapQueue`, `Queue`, `ArrayPool`, `DivLogger`, `compress`, `decompress` and `undefinedForGC`.

## Mechanical rewrites

- `path.ux/scripts/uxadapter/read_app` → `path.ux/scripts/uxadapter/editors`, for `AdapterContext`, `AreaLike`,
  `areaDef` and `editors`. An import from `path.ux/uxadapter` needs no change.
- `path.ux/scripts/uxadapter/build_keys` → `path.ux/scripts/uxadapter/state_env`, for `stateEnv`.

## Semantic changes

- A menu with `closeOnMouseUp = false` that relied on the opening release to select a row no longer does.
  Leave `closeOnMouseUp` on for that.
- A class passed to `pickElement` by position usually found any widget, since the argument was ignored. Passed
  as `nodeclass`, it finds only widgets of that class.
- Code that wrote to the property of a `.length` path to change it for everyone changes only its own copy.
- An app that imports a deleted module needs its own copy, or another library. `jobs`, `expr`, `kdtree`,
  `image`, `cssutils`, the matrix files and `contextProxy` have no replacement in path.ux. For `matrix4`, use
  `Matrix4` from `vectormath`.
- `menu/menu`, `menu/menu_ops` and `menu/wrangler` no longer register the `dropbox-x` element when imported on
  their own, and `menu/wrangler` no longer registers `menu-x`. Import `menu/dropbox` or `menu/menu` for that.
  The barrel and `core/ui` still register both.
- A program that includes path-controller's `tsconfig.json` alone, without path.ux, has to add `screen` to
  `ContextLike` itself if it reads it.

## Save files

No change. Dock layouts saved before this still load.

## Compatibility

No shims.

## Validation

- Typecheck the app. It reports each extra argument to `pushModal` and `pickElement`, and each import of a
  deleted module.
- Open a right-click menu, and check that letting go of the button does what the app wants.
- Drag a dock panel, a `DragBox`, a dialog and a slider, and cancel each with Escape.
- Searches for `pushModal(` and `pickElement(` must find no call with more arguments than above.
