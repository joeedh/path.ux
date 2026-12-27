```json
{
  "name"    : "quat-json-and-matrix-flag",
  "status"  : "closed",
  "surfaces": ["behaviour"],
  "searches": ["QuatProperty", "\\bisPersp\\b"],
  "shims"   : []
}
```

# A quaternion property's JSON, and a matrix flag from an old file

Two loads gave a result that the saved data did not hold. Both now give it.

An app is affected if it calls `QuatProperty.loadJSON` on JSON that has a `range` or a `step`, or reads `isPersp` of a matrix that came from a file saved before it was a bool.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

- **`QuatProperty.loadJSON` keeps the `range` and the `step` of the JSON.** It kept neither, so a quaternion property that went through `toJSON` and `loadJSON` came back with the class default step of 0.05 and its open range.
- **A `Matrix4` read from a file has a `boolean` for `isPersp`.** A file saved before it was a bool holds 0 or 1, and the matrix kept that number. `0` is falsy, so code that tests the flag was unaffected, and code that compares it with `false` or `true` is.

## Mechanical rewrites

None.

## Semantic changes

- A quaternion property reloaded from JSON now writes the same `range` and `step` in `toJSON` as the one it was saved from.
- `matrix.isPersp === false` is true of a matrix loaded from an old file with the flag 0, and `=== true` for 1.

## Save files

No change to what is written.

## Compatibility

No shims.

## Validation

- Save a `QuatProperty` with a `step` of 0.25, load it with `loadJSON`, and check that `step` is still 0.25.
- Load a file saved before the flag was a bool, and check that `typeof matrix.isPersp` is `"boolean"`.
