```json
{
  "name"    : "macro-undo-destroy",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": ["\\bonUndoDestroy\\b"],
  "shims"   : []
}
```

# A dropped macro tells its members to free their undo data

When the toolstack's memory limit drops a `ToolMacro`, each member that ran now gets its `onUndoDestroy`
call. Before, only the macro got the call and its members got none, so undo data that a member keeps
outside itself stayed in memory.

An app is affected if one of its tools overrides `onUndoDestroy` and can run as a member of a macro.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**`ToolMacro.onUndoDestroy` calls the method on its members.** It covers the members that ran, which
`macro.ranTools` lists, in the order they ran. A macro inside a macro passes the call on as well.

```ts
const macro = new ToolMacro();
macro.add(new ExtrudeOp()).add(new MoveOp());
// later, limitMemory drops the macro
// OLD: ExtrudeOp.onUndoDestroy is not called
// NEW: ExtrudeOp.onUndoDestroy and MoveOp.onUndoDestroy are called
```

## Mechanical rewrites

None.

## Semantic changes

- A subclass of `ToolMacro` that calls `onUndoDestroy` on its members itself can delete that code. If it
  also calls `super.onUndoDestroy()`, its members get the call twice.
- A subclass that overrides `onUndoDestroy` for its own data must call `super.onUndoDestroy()`, or its
  members get no call.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Run a macro whose member overrides `onUndoDestroy`, run three more tools, call
  `toolstack.limitMemory(0)`, and check that the member's method ran.
