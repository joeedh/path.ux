```json
{
  "name"    : "background-editor-teardown",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": ["\\b_ondestroy\\b", "\\bondestroy\\b", "\\bon_remove\\b"],
  "shims"   : []
}
```

# Teardown of editors in background tabs

Destroying a screen (or one of its tiles) now also removes and destroys the widgets of the editors in the
tile's background tabs. Before, only the editor element got its `_ondestroy` call, and the widgets inside it
got none. Their listeners stayed registered, and any notification frame among them kept the whole old screen
in memory.

An app is affected if a widget of its own does something in `_ondestroy`, `ondestroy` or `on_remove`.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**Widgets in a background tab get the same teardown calls as those in the visible editor.** The calls come
when the tile is destroyed, for example when the app opens a file and replaces its screen. Switching between
the tabs of a tile makes no such calls, as before.

## Mechanical rewrites

None.

## Semantic changes

- `_ondestroy`, `ondestroy` and `on_remove` can run on a widget whose editor was hidden, or was never shown.
  Check that they do not need the widget to be on screen, or to have run `init`.
- An app that worked around the missing calls by destroying these widgets itself can stop doing so.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Show two editors in one tile, open a file that replaces the screen, and check the console for errors.
