```json
{
  "name"    : "property-struct-format",
  "plan"    : "documentation/plans/property-struct-format.md",
  "status"  : "open",
  "surfaces": ["behaviour", "struct"],
  "searches": ["uiRange|ui_range"],
  "shims"   : []
}
```

# The property STRUCT format

Some properties used to load from a saved file with a wrong value. They now load with the value that was
saved.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**A number with no UI range has none after a load.** A binary file used to give it a `uiRange` of about
±1e17, and a simple slider drew its track over that instead of over `range`. An open end of `range` or
`uiRange` is now exactly ±1e17 after a load, where it was -99999998430674940 or 99999998430674940.

## Mechanical rewrites

None.

## Semantic changes

- Code that recognised a loaded `uiRange` of about ±1e17 as none tests for `undefined`.

## Save files

Old files load, and the bytes written for a property have not changed.

## Compatibility

No shims.

## Validation

The app's own typecheck and tests. Open a file that an older version saved, and check a tool or a panel whose
properties the searches find.
