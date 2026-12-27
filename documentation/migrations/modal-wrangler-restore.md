```json
{
  "name"    : "modal-wrangler-restore",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": [
    "\\bpushModal\\b",
    "\\bcontextWrangler\\b",
    "\\bpush_ctx_active\\b",
    "\\bAreaWrangler\\b"
  ],
  "shims"   : []
}
```

# The context wrangler after a modal handler call

A handler of a modal begun with `pushModal` runs with the context wrangler as it was when the modal began.
Before, the wrangler stayed that way after the call, so any push, pop or last-area change made since the
modal began was lost. It is now put back as it was before the call.

An app is affected if it calls `pushModal`, or reads `contextWrangler`, `getLastArea` or the area stacks
from a modal handler.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**The live wrangler is restored after each handler call.** A `push_ctx_active` made by an update pass that
is suspended while a modal handler runs now keeps its entry, so the matching `pop_ctx_active` finds it.
Before, a drag that moved during such a pass logged `pop_ctx_area called in error`.

```ts
area.pushModal({
  on_pointermove(e) {
    // sees the areas that were active when the modal began, as before
    const view = contextWrangler.getLastArea(View2D);
    // OLD: this call left the wrangler as it was at pushModal
    // NEW: this call leaves the wrangler as it was before the call
  },
});
```

## Mechanical rewrites

None.

## Semantic changes

- A handler that changes the wrangler on purpose, with `push_ctx_active`, `updateLastRef` or a pop, and
  relies on the change lasting after the handler returns, loses it now. Make the change in the code that
  runs the pass, or push and pop within one call.
- A push and pop that both happen within one handler call are unaffected.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Drag a slider while the screen updates, and check the console for `pop_ctx_area called in error`.
- Run `pnpm run test:tracked` and `pnpm run lint:check`.
