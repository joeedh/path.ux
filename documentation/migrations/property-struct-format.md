```json
{
  "name"    : "property-struct-format",
  "plan"    : "documentation/plans/property-struct-format.md",
  "status"  : "open",
  "surfaces": ["behaviour", "struct"],
  "searches": [
    "uiRange|ui_range",
    "EnumProperty|FlagProperty|\\.enum\\(",
    "QuatProperty|\\.quat\\(",
    "ArrayBufferProperty"
  ],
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

**An enum value that is not a whole number loads as it was saved.** `0.5` used to load as `0`, both as the
value of the property and in `prop.enum.values`. Old files hold the right number, so they load correctly
too.

**An enum or a flag property that was saved with no value loads with none.** `getValue()` used to give the
text `"undefined"` after a load, and now gives `undefined`, as it does before the save. An enum with an item
whose key or value is that text still loads it.

**A `QuatProperty` loads with a `Quat` as its value.** It used to have a `Vector4`, on which `toMatrix()` and
the other methods of `Quat` are missing.

**An `ArrayBufferProperty` loads with an `ArrayBuffer` as its value**, as its type says. It used to have a
`Uint8Array`.

## Mechanical rewrites

None.

## Semantic changes

- Code that recognised a loaded `uiRange` of about ±1e17 as none tests for `undefined`.
- Code that tests a loaded enum value for `"undefined"` tests for `undefined` instead.
- Code that made a `Quat` from the value of a loaded `QuatProperty` can use the value itself.
- Code that indexed the value of a loaded `ArrayBufferProperty` makes a `Uint8Array` from it first.

## Save files

Old files load, and the bytes written for a property have not changed.

## Compatibility

No shims.

## Validation

The app's own typecheck and tests. Open a file that an older version saved, and check a tool or a panel whose
properties the searches find.
