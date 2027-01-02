```json
{
  "name"    : "screen-tool-clicks",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": [
    "\\b(hintPickerTool|ToolTipViewer)\\b",
    "\\b([aA]reaDragTool|AreaResizeTool|resizeBorderTool)\\b",
    "\\bScreenBorder\\b"
  ],
  "shims"   : []
}
```

# The help picker, the area drag and a border tell a click from a drag

`screen.hintPickerTool()` and `screen.areaDragTool()` can now be started from a menu row. Before, the release
of the press on the row ended them. A press of a border that does not move no longer changes the layout, so a
double click opens the border's menu.

An app is affected if it starts either tool on a press, extends one of the classes, or listens on a border.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**The help picker ignores the release of a press from before it began.** Every later press and release does
what it did.

**A release ends `AreaDragTool` only once the pointer has moved 4 pixels, or if the tool heard its press.** Before,
any release ended it. A drag that ends on a drop box still drops, and one that ends elsewhere still ends the tool.

**A border moves only once the pointer has moved 4 pixels from the press.** It then catches up with the pointer.
Before, a press and release with no move built every border of the screen again, which lost the `click` and
`dblclick` events of the one pressed.

## Mechanical rewrites

None.

## Semantic changes

- An app that waits for the release before it calls `hintPickerTool()` no longer has to.
- An app that calls `areaDragTool()` on the press of a handle: a click on the handle now leaves the tool running,
  so that the next press picks the place. Escape ends it.
- A listener for `click` or `dblclick` on a border that can move now hears them.
- A test that drags a border by less than 4 pixels must drag further.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Double-click a border between two areas: its menu opens and no area changes size.
- Start the help picker from a menu row with the mouse: pointing at a control shows its help.
