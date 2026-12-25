# Additions

Names added to the `pathux` barrel outside a [migration record](README.md). The commit that adds a
name adds its entry here, and the record that removes a name deletes its entry. A name that was
already exported and gains a type or a value needs no entry.

Each entry is one list item. The backticked names come first, then a dash, then a sentence or two on
what they are for:

```markdown
- `MarkingMenu`, `MarkingMenuOp`, `MarkingSlot` — a fan of commands around a button.
```

## Entries

- `ToolHandler`, `ToolHandlerClass`, `AnyToolHandler`, `GestureStart`, `GestureResult` — receives the
  events of a gesture, for the op that names it as `modal` in its `tooldef()` or on its own.
- `TempGeometry` — adds lines and labels drawn over the screen to a `ToolHandler` class.
- `PinchViewHandler`, `PanZoomPanHandler` — the gestures of `PinchViewOp` and `PanZoomPanOp`.
