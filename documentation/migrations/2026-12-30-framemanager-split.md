```json
{
  "name"    : "2026-12-30-framemanager-split",
  "plan"    : "documentation/plans/2026-12-30-framemanager-split.md",
  "status"  : "open",
  "surfaces": ["behaviour"],
  "searches": ["\\bcompleteUpdate\\b", "\\bgetHotKey\\b", "\\bsetKeyboardDom\\b"],
  "shims"   : []
}
```

# FrameManager fixes and split

The screen's update pass, key handling, layout operations and resize had faults that an app could see, or
could have worked around.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**A widget that throws from `update()` no longer stops the others.** The screen reports the error and goes on
with the pass. `completeUpdate()` still throws the error, the first one if there are several, but only once
every widget has been updated.

**`screen.getHotKey(path)` matches whole tool paths.** `getHotKey("app.undo")` used to return a hotkey for
`app.undo_all`. A hotkey with arguments, such as `app.undo(steps=1)`, still matches `app.undo`. The active
editor's keymaps are now searched before those of the other editors.

**`setKeyboardDom(dom)` takes effect.** It used to ignore its argument, and the key listeners stayed on the
window path.ux runs in.

**The screen's own keymap works while the active tile has no editor.** The key press used to be dropped.

## Mechanical rewrites

None.

## Semantic changes

- Code after a `completeUpdate()` that throws can find more of the UI updated than before.
- A `getHotKey` call that passes only the start of a path finds nothing now. Pass the whole path.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Open a menu that shows hotkeys, and check that each item shows its own.
