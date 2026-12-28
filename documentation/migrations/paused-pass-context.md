```json
{
  "name"    : "paused-pass-context",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": ["\\bgetActiveArea\\b", "\\bactiveArea\\b", "\\bfindEditor\\b", "\\bgetLastArea\\b"],
  "shims"   : []
}
```

# An update pass no longer leaves its area active

The screen's update pass makes each area active while it updates that area, and pauses when it has run for
20 ms. Before, the area stayed active during the pause. If a complete update ran in the pause, as closing an
area does, it stayed active for good, even when it was the closed one. Now no area is left active by a pass
that pauses, is replaced or throws.

An app is affected if it reads the active area outside an event handler of an area, for example in a timer,
or from a command that code runs. It may have been given an area the user was not in, or one that was closed.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**During a pause, `Area.getActiveArea()` and `ctx.activeArea` return the last active area.** Before, they
returned the area the pass had stopped in.

**`Area.getActiveArea(cls)` and `Editor.findEditor(cls)` no longer return a closed editor because a pass
was interrupted.** They still can when the only editor of the class is closed.

**An error thrown by a widget's `update()` no longer leaves the widget's area active.**

## Mechanical rewrites

None.

## Semantic changes

- Code that worked around a wrong active area, by checking that the returned editor is still open or by
  clearing the wrangler after closing an area, can delete the check once it covers no other case.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Split an area, close one half while the app is busy, and check that `Area.getActiveArea()` returns an open
  area afterwards.
