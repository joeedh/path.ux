```json
{
  "name"    : "2026-12-30-framemanager-split",
  "plan"    : "documentation/plans/2026-12-30-framemanager-split.md",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": [
    "sareas\\.active",
    "\\bcollapseArea\\b",
    "\\bremoveArea\\b",
    "\\bfreeBorder\\b",
    "\\bmoveBorder(Unused|WithoutVerts)\\b",
    "\\bon_resize\\b",
    "addEventListener\\(\\s*[\"']resize",
    "\\bmergeGlobalCSS\\b",
    "\\bScreen\\.fromJSON\\b",
    "\\b_internalRegenAll\\b",
    "[sS]creen!?\\.(setSize|setPosSize|setPos)\\b",
    "\\bScreenBorder\\b",
    "\\bon_area_(focus|blur)\\b",
    "\\bcompleteUpdate\\b",
    "\\bpurgeUpdateStack\\b",
    "\\bgetHotKey\\b",
    "\\bsetKeyboardDom\\b"
  ],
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

**`resize` listeners on the screen fire once for a window resize.** They used to fire twice, and both calls got
the new size where the old one belongs. The one call now comes after the tiles have settled, with the size
from before. An override of `on_resize` is also called once, not twice.

**`screen.collapseArea(tile)` can refuse.** It used to warn about a locked border and remove the tile anyway. It
now reports a refusal and returns `undefined` when a lock holds the tile, or when removing it would leave a
hole. A tile beside a stack of several tiles now gives its space to all of them.

**`screen.sareas.active` no longer names a tile that is gone.** It is `undefined` after `removeArea` takes the
active tile, and the tile that grew after `collapseArea` does. `floatArea` and a finished tile drag make the
tile they moved active. It also follows the first mouse move over a tile, where it used to follow about one
move in ten, and it stays put while a modal tool runs.

**`screen.setActiveArea(tile)` is new.** It sets `sareas.active` and calls `on_area_blur` and `on_area_focus`.
Assigning `sareas.active` still works, and still calls neither. Closing, floating or dropping a tile now calls
the two hooks as well, so an editor can hear them without the pointer moving.

**A tile drag keeps the tile's background tabs.** They used to be destroyed when the tile moved.

**A tile dropped on its neighbor takes only the neighbor's space.** The other tiles in the row used to change
size as well.

**A floating tile dropped on a tile that shows the same kind of editor replaces that editor.** The old one is
destroyed. It used to stay in the page beneath the new one, with no tab to reach it.

**Size limits are applied to every tile in each round.** A tile whose limit could not be met used to stop the
others from getting theirs. Where the limits of several tiles conflict, the result can differ.

**The promise of `mergeGlobalCSS` settles.** It used to stay pending. Rules merged into a screen now also
survive its `clear()`, which loading a file into that screen calls.

**`Screen.fromJSON` and `screen.loadJSON` return the screen.** They returned `undefined`.

**Two screens in one page no longer end each other's update passes.** A `completeUpdate()` on one used to cut
short the paused pass of the other. The exported `purgeUpdateStack()` still ends the pass of every screen, and
`screen.purgeUpdateStack()` now ends only its own.

**Every layout operation leaves the screen in the same state.** `collapseArea`, `replaceArea`, `removeArea`,
`setSize`, `setPos`, `setPosSize`, `_internalRegenAll` and the screen's tools now all rebuild the borders and
apply the size limits before they return. Some used to leave one or both to the next update. As before,
`replaceArea` and `removeArea` leave the widgets to the timed update, and the others update them at once.

**`screen.moveBorderUnused` and `screen.moveBorderWithoutVerts` are gone.** Nothing in path.ux called the first,
and only the first called the second. Use `screen.moveBorder(border, distance)`.

## Mechanical rewrites

None.

## Semantic changes

- Code that reads `sareas.active` after a tile was closed has to handle `undefined`.
- Code that calls `collapseArea` and assumes the tile went has to check the result. It is the screen on
  success and `undefined` on a refusal.
- A `resize` listener that worked around the wrong old size can use its argument.
- Do not keep a `ScreenBorder` across `setSize`, `setPos`, `setPosSize` or `_internalRegenAll`. They replace the
  borders now, as the other operations did already. Find it again through the tile's `_borders`.
- `freeBorder(border, tile)` needs its second argument. Without a tile the call did nothing.
- Code after a `completeUpdate()` that throws can find more of the UI updated than before.
- A `getHotKey` call that passes only the start of a path finds nothing now. Pass the whole path.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Close a tile next to a locked bar, and one beside two stacked tiles, and check that no hole is left.
- Resize the window with a sheet or a floating panel open.
- Open a menu that shows hotkeys, and check that each item shows its own.
- Drag a tile onto its neighbor, and a floating editor onto a docked one.
- `moveBorderUnused` and `moveBorderWithoutVerts` must find nothing.
