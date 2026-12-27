```json
{
  "name"    : "hotkey-chord-text",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": [
    "\\bbuildString\\b",
    "\\b(Ctrl|Alt|Shift|Meta) \\+ ",
    "\\+ (Ctrl|Alt|Shift|Meta)\\+"
  ],
  "shims"   : []
}
```

# The text of a chord with two modifiers

`HotKey.buildString()` now joins every part of a chord with `+`. A chord with two or more modifiers read
"Ctrl + Shift+N" before, with spaces around the plus between modifiers and none before the key. It reads
"Ctrl+Shift+N" now, as a chord with one modifier always did ("Ctrl+N").

An app is affected if it has a hotkey with two or more modifiers and either shows its text or compares it
with a string. Menus, tooltips and `getToolPathHotkey` show or return that text, so what a user sees
changes for such a chord.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**The separator between modifiers is `+`, with no spaces.** A chord with no modifier or one reads as it did.

```ts
new HotKey("N", ["ctrl", "shift"], "note.add()").buildString();
// OLD: "Ctrl + Shift+N"
// NEW: "Ctrl+Shift+N"
```

## Mechanical rewrites

- `"Ctrl + Shift+N"` → `"Ctrl+Shift+N"`, and the same for any other two-modifier chord, in a test or a
  stored string that compares with `buildString()`. A search for `\b(Ctrl|Alt|Shift|Meta) \+ ` finds them.

## Semantic changes

- A tooltip or a help text an app wrote by hand to match the old text now differs from what the menu
  shows. Change the hand-written text, or build it with `buildString()`.
- The `hotkeyText` review rule in `path.ux/uxmodel` compares every hotkey text for one style. A chord with
  two modifiers used to fail it, and no longer does.

## Save files

No change.

## Compatibility

No shims.

## Validation

- Search the app's tests and strings for `\b(Ctrl|Alt|Shift|Meta) \+ ` and check that none is left.
- Open a menu that lists a chord with two modifiers and check that it reads "Ctrl+Shift+…".
