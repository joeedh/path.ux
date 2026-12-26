```json
{
  "name"    : "locked-context-properties",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": ["\\btoLockedImpl\\b", "\\bsaveProperty\\b", "\\bloadProperty\\b"],
  "shims"   : []
}
```

# Properties of a locked context

A context locked by `toLockedImpl` now saves each of its properties through the app's own `saveProperty`.
Before, it used `saveProperty` only for a property that also had a `_load` method and no `_save` method,
and copied the current value of every property without either. A redo could therefore change a document
that an undo had already replaced.

An app is affected if its context sets `toLocked = toLockedImpl` and defines `saveProperty`. Subclasses of
the older `Context` class keep the lock they inherit from it, which has not changed.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**`saveProperty` is called for every property without a `_save` or `_load` method.** Reading the property
from the locked context calls `loadProperty` with the unlocked context and what `saveProperty` returned.
Methods are not passed to `saveProperty`. The locked context has them as before, and is still an instance
of the app's class.

```ts
class AppContext {
  toLocked = toLockedImpl;
  saveProperty = (ctx: AppContext, key: PropertyKey, value: unknown) =>
    value instanceof Block ? new BlockRef(value.id) : value;
  loadProperty = (ctx: AppContext, key: PropertyKey, data: unknown) =>
    data instanceof BlockRef ? ctx.state.library.get(data.id) : data;

  get material() {
    return this.state.library.activeMaterial;
  }
}

const locked = ctx.toLocked();
// OLD: locked.material is the block itself, which an undo may have replaced
// NEW: locked.material looks the block up again on each read
```

**A property saved this way is read-only in the locked context.** Assigning to one throws
`cannot set property … in locked context`. Properties with a `_save` or `_load` method already did this.

## Mechanical rewrites

None.

## Semantic changes

- `saveProperty` now receives values it may never have been given: `null`, `undefined`, numbers, the app
  state, and any other object the context exposes. Check that it accepts each of them, because an error in
  it stops every tool. A `saveProperty` that logs what it does not recognize will log once per tool.
- `loadProperty` must turn everything `saveProperty` returns back into a value. Check that it accepts
  `null`, for which `typeof` is `"object"`.
- An object that an undo replaces (such as a document) needs a saved form that `loadProperty` looks up
  again. The key alone is enough, with `ctx[key]` to load it.
- A property is loaded on each read, so two reads can return different arrays or wrapper objects. Read it
  once into a variable if the tool changes the result or compares it later.
- A tool that assigned to a property of its context writes to `ctx.state` or to the model instead.
- `_save` and `_load` methods still take precedence. One written only because `saveProperty` was not
  called can be removed.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Undo a tool that restores a whole document, redo it, and check that the redo changes the document on
  screen.
- Run a tool with each optional property of the context unset, such as the active object, and check the
  console for errors.
