```json
{
  "name"    : "border-double-tap",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": [
    "\\b(AreaResizeTool|resizeBorderTool)\\b",
    "\\bScreenBorder\\b",
    "\\b[aA]reaDragTool\\b"
  ],
  "shims"   : []
}
```

# A double tap opens the menu of a border that can move

Two taps on a border between areas open the menu that a double click opens, with Split Area and Collapse Area.
Before, a finger could not open it there.

An app is affected if it runs on a touchscreen and its layout is not fixed, or if it starts `AreaResizeTool` itself.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**Two taps open the menu.** They must come within `doubleClickTime` of each other. The border still sends no
`dblclick` for them.

**A finger must move 10 pixels to start a drag of a border.** Before, it was 4, which is still the distance for a
mouse or a pen. The same holds for the release that ends `AreaDragTool`.

## Mechanical rewrites

None.

## Semantic changes

- An app that added its own double tap to a border can delete it. Otherwise both menus open.
- A test that drags a border with a finger by less than 10 pixels must drag further.
- A stand-in border passed to `AreaResizeTool` needs an `onTap` method if the test taps it with a finger.

## Save files

No change.

## Compatibility

No shims.

## Validation

- On a touchscreen, double-tap a border between two areas: its menu opens and no area changes size.
