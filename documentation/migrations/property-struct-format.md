```json
{
  "name"    : "property-struct-format",
  "plan"    : "documentation/plans/property-struct-format.md",
  "status"  : "closed",
  "surfaces": ["behaviour", "struct"],
  "searches": [
    "uiRange|ui_range",
    "EnumProperty|FlagProperty|\\.enum\\(",
    "QuatProperty|\\.quat\\(",
    "ArrayBufferProperty",
    "Mat4Property|isPersp",
    "extends \\w*Property\\b",
    "static categories",
    "nstructjs\\.inherit\\(",
    "abstract\\(ToolProperty\\)",
    "migrateSTRUCT",
    "migrateJSON",
    "validateJSON",
    "readJSON\\(",
    "_structName",
    "schemaVersion",
    "_savedField",
    "_ui_value_names",
    "syncedHash|contentHash"
  ],
  "shims"   : []
}
```

# The property STRUCT format

A saved property holds its categories, each in a struct of its own, where it used to hold every field side by
side. Files in the old layout still load. Some properties that used to load with a wrong value now load with
the value that was saved.

## Barrel delta

```text
No change.
```

## Module delta

```text
No change.
```

## What changed

**The struct of a property has a `categories` array.** This is version 3 of the layout. A saved
`FloatProperty` used to look like this in JSON:

```json
{ "apiname": "radius", "type": 32, "flag": 256, "range": [0, 4], "step": 0.1, "data": 2 }
```

It now looks like this, with some of the fields left out here:

```json
{
  "apiname"      : "radius",
  "schemaVersion": 3,
  "appFlags"     : 0,
  "categories": [
    { "_structName": "toolprop.Access", "readOnly": false, "undo": true },
    { "_structName": "toolprop.Numeric", "range": [0, 4], "step": 0.1 },
    { "_structName": "toolprop.UnitSpec", "base": "meter" }
  ],
  "data"         : 2
}
```

The names of the property structs are the same. `apiname`, `uiname`, `description`, `icon`, `icon2`, `wasSet`
and `data` are where they were. `type` and `flag` are gone from the file, and `appFlags` has the bits of
`flag` that are the app's own. `prop.flag`, `toJSON` and `loadJSON` work as before.

**A file holds more of a property.** The icons of a vector's components, the names, descriptions and icons
of a `StringSetProperty`, the slide speed of a `QuatProperty` and any `units.dimension` are now saved. A
`ListProperty` without a template can be saved. The numbers of a category and the value of a
`FloatProperty` are 64-bit in a binary file, so 0.1 loads as 0.1.

The layout is described in [toolprop.md](../toolprop.md#save-files).

**An app's own category is saved when its class has a struct script.** A category class that has none and
extends a built-in one, such as `Numeric`, is saved as the built-in one.

**A property has accessors named `categories` and `appFlags`.** They are what the struct script reads and
writes.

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

**`isPersp` of a saved `Matrix4` is a boolean.** The struct script used to declare an integer, so
`validateJSON` refused any JSON with a matrix in it, such as a `Mat4Property`. It now accepts that JSON.

## Mechanical rewrites

None.

## Semantic changes

- **Code that reads or writes the saved JSON of a property** finds `flag`, `range`, `step`, `baseUnit`,
  `_values` and the other old fields in `categories`, under the names the category class gives them. The
  `optional` field of `access` is saved as `isOptional`.
- **Code that reads JSON written before this change with `readJSON`** calls `migrateJSON` first, or reads
  with the struct scripts saved in the file. Otherwise the load throws an error that names `migrateJSON`.
- **Code that changes a `_structName` in saved JSON** does it before `migrateJSON`. `migrateJSON` skips a
  struct whose name it does not know, together with the properties inside it.
- **A property class that overrides `loadSTRUCT`** calls `super.loadSTRUCT(reader)`. Without the call, a
  file from before this change gives the property its flags and none of its other categories.
- **A property class with a field or a method named `categories` or `appFlags`** renames it.
- **A property class whose struct script copies fields of its categories**, such as
  `range : array(float) | this.numeric.range`, can drop those lines.
- **A property class with a `migrateSTRUCT` of its own** needs a version number of its own too, and a
  `getVersionSTRUCT` that gives it. `schemaVersion` is always the current one after a load.
- **An app that renames or removes a category struct** registers the old name with nstructjs, or rewrites it
  before the load. In a binary file, a category with an unknown struct is dropped. In JSON it is an error.
- `_savedField` and `_saveMap` are gone from the property classes.
- Code that recognised a loaded `uiRange` of about ±1e17 as none tests for `undefined`.
- Code that tests a loaded enum value for `"undefined"` tests for `undefined` instead.
- Code that made a `Quat` from the value of a loaded `QuatProperty` can use the value itself.
- Code that indexed the value of a loaded `ArrayBufferProperty` makes a `Uint8Array` from it first.

## Save files

- Files in the old layout load, as binary and as JSON, and are saved in the new one.
- A file saved after this change does not load in an older path.ux.
- JSON in the old layout has to go through `migrateJSON`, or be read with the struct scripts of its file. The
  JSON then passes `validateJSON`.
- The hash of every group definition changes. Each group instance in a saved graph is therefore rebuilt from
  its definition when the graph loads, and keeps the values that were set on it. This happens on each load
  until the graph is saved again.
- A binary file is about the same size. The JSON of a graph is about a third larger.
- fairmotion's `.fmo` files have not been tried, because fairmotion is pinned to a much older path.ux and
  cannot run this one. The tests cover a property class written the way fairmotion's are.

## Compatibility

No shims.

## Validation

The app's own typecheck and tests. Open a file that an older version saved, and check a tool or a panel whose
properties the searches find. Save the file, and open it again.
