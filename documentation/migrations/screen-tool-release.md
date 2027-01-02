```json
{
  "name"    : "screen-tool-release",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": ["\\b([sS]plitTool|[rR]emoveAreaTool)\\b"],
  "shims"   : []
}
```

# The split and collapse tools wait for a press

`screen.splitTool()` and `screen.removeAreaTool()` now act on the tile that is pressed, and ignore a release.
Before, a release also ended them. A menu row acts on its press, so the release of that press ended a tool
that the row had just started. Nothing happened, or the tile under the release was split or collapsed.

An app is affected if it starts either tool, or extends `SplitTool` or `RemoveAreaTool`.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**A release no longer ends `SplitTool` or `RemoveAreaTool`.** A press, Enter or Space ends them, and Escape
cancels them, as before.

**A press picks the tile under it.** Before, only a move did, so a tap did nothing unless a move came before it.

## Mechanical rewrites

None.

## Semantic changes

- An app that overrides `on_pointerup` in a subclass of either tool to ignore the release, or calls
  `on_pointermove` from `on_pointerdown` so that a tap works, can delete the override.
- Code that starts either tool on a press and expects the release of that press to pick the tile must call
  `tool.end()` on the release itself.
- A test that ends either tool by sending `pointerup` sends `pointerdown` instead.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Start each tool from a menu row with the mouse, then click a tile. Do the same with taps.
