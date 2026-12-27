# The property STRUCT format

Task 3 of [the property and tool system tasks](property-system-tasks.md). A saved property still has the
flat layout from before the categories. This plan replaces it with one that saves the categories, and
raises `TOOLPROP_SCHEMA_VERSION` from 2 to 3. Files saved in the old layout keep loading.

Status: written and pressure-tested on 2026-12-26. All five stages are done, and the migration record is
closed.

<!-- toc -->

- [Status](#status)
- [Why change it](#why-change-it)
- [What nstructjs does](#what-nstructjs-does)
- [The new layout](#the-new-layout)
  - [The category structs](#the-category-structs)
  - [Decisions](#decisions)
  - [Size](#size)
- [Loading](#loading)
  - [Which layout an object has](#which-layout-an-object-has)
  - [One converter](#one-converter)
  - [A list of categories that does not match the class](#a-list-of-categories-that-does-not-match-the-class)
  - [Adding a field to a category later](#adding-a-field-to-a-category-later)
  - [Versions](#versions)
- [What carries properties](#what-carries-properties)
  - [Group definitions are synchronized once](#group-definitions-are-synchronized-once)
- [Stages](#stages)
  - [Stage 1: fixtures from the old layout](#stage-1-fixtures-from-the-old-layout)
  - [Stage 2: loading faults that exist today](#stage-2-loading-faults-that-exist-today)
  - [Stage 3: the new layout](#stage-3-the-new-layout)
  - [Stage 4: documentation](#stage-4-documentation)
  - [Stage 5: consumers, and closing the record](#stage-5-consumers-and-closing-the-record)
- [The migration record](#the-migration-record)
- [Risks](#risks)
- [Out of scope](#out-of-scope)
- [Evidence](#evidence)

<!-- tocstop -->

## Status

- [x] Stage 1: fixtures from the old layout (2026-12-26)
- [x] Stage 2: loading faults that exist today (2026-12-26)
- [x] Stage 3: the new layout (2026-12-26)
- [x] Stage 4: documentation (2026-12-26)
- [x] Stage 5: consumers, and closing the record (2026-12-26)
  - visualnovel: checked. The change it needs is on its local branch `retired-node-migration` and has to
    land with or before its next path.ux update.
  - webgl-app-framework: checked. It needs no change.
  - Neither app has been updated to the new path.ux yet.

## Why change it

The flat layout costs more with each category, because every new field needs a line in a script, a line in
`saved_fields.ts` and often a bit in `flag`. It also loses data:

- Vector icons, and the names, descriptions and icons of a string set, are not saved.
- `units.dimension` is one bit that means color. Task 4 needs any dimension.
- A quaternion's `slideSpeed` and `sliderDisplayExp` are not saved.
- An app's own category is not saved unless the property class copies its fields by hand.
- Every property writes a number's fields, so a `BoolProperty` saves a range and a step.

## What nstructjs does

These facts decide the design. Each was checked in the source of nstructjs 0.8.12 or by running it.

- **Binary files carry their schema.** A per-file `STRUCT` made by `parse_structs` reads the fields the
  file has, and assigns each one to the object by name. `migrateSTRUCT` then runs on the loaded object,
  after `loadSTRUCT`.
- **JSON is migrated only on request.** `migrateJSON` runs `migrateSTRUCT` on the raw JSON. A plain
  `readJSON` does not, and it reads only the fields of the schema it is given. With the current schema it
  drops the old fields. It prints a warning for each field that is missing, and none for the fields it
  drops. With a file's own schema the old fields arrive on the object.
- **`migrateJSON` skips a struct it does not know**, together with everything inside it.
- **`validateJSON` refuses unknown and missing fields.** A migration has to delete every old key and add
  every new one. A field declared `optional` may be missing.
- **The reader runs once.** An override of `loadSTRUCT` that calls `reader(this)` and then
  `super.loadSTRUCT(reader)` gets the fields from the first call. The base class then sets
  `schemaVersion` to 0 and the second call does not restore it. Classes in `webgl-app-framework` and
  fairmotion do this, so `schemaVersion` cannot say which layout an object was read from.
- **A nested struct without a version of its own sees the file's version in binary.** It does not see the
  version of the property that holds it.
- **An unknown struct in an `abstract` field** loads as a placeholder object when the file's schema is
  used. A plain `readJSON` throws, and `validateJSON` returns false.
- **`optional` is a reserved word in a script**, so no field can be called that.
- **A getter expression ends at the end of its line**, so a field with one has to be on a line of its own.

## The new layout

```
ToolProperty {
  apiname       : string | ""+this.apiname;
  uiname        : string | this.uiname || this.apiname || "";
  description   : string;
  icon          : int;
  icon2         : int;
  wasSet        : bool;
  schemaVersion : int;
  appFlags      : int;
  categories    : array(abstract(toolprop.Category));
}
```

- The names of the property structs do not change. Files and `webgl-app-framework`'s table of old struct
  names depend on them.
- The fields that keep their names keep their place at the top level. The socket migration in
  `scripts/graph/socket.ts` writes `uiname` and `apiname` on raw JSON, and visualnovel's migration
  reads and writes `apiname` and `data` there.
- `categories` and `appFlags` are accessors on the base class, as `flag` is today. Each setter puts what
  the reader gives it where it belongs. A class whose `loadSTRUCT` never calls `super` therefore loads
  its categories too.
- `type` goes, since the struct's name gives the class. `flag` goes too. `appFlags` holds the bits that
  no category holds, and has a new name so that a reader cannot take it for the old number.
- Each class keeps the fields of its value: `data`, `value`, `data_is_int` and a list's `prop`.
- `FloatProperty.data` becomes a `double`. A range would otherwise be more exact than the value it
  limits, and a value at the end of its range could load as a number outside it.
- A list's `prop` becomes `optional(abstract(ToolProperty))`. A list with no template cannot be saved
  today.

### The category structs

| Struct               | Fields                                                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toolprop.Category`  | none; it is the declared type of the array                                                                                                                              |
| `toolprop.Access`    | `readOnly`, `private`, `isOptional`, `undo`, `saveLastValue`, `realtime`, `noDefault`                                                                                   |
| `toolprop.Numeric`   | `range`, `uiRange` (optional), `step`, `stepIsRelative`, `expRate`, `slideSpeed`, `sliderDisplayExp`, `decimalPlaces`, `decimalPlacesSet`, `ui : toolprop.NumericHints` |
| `toolprop.Integer`   | `radix`                                                                                                                                                                 |
| `toolprop.Vector`    | `descriptions` and `icons`, both optional                                                                                                                               |
| `toolprop.UnitSpec`  | `dimension`, `base` and `display`, all optional; `ui : toolprop.UnitHints`                                                                                              |
| `toolprop.Text`      | `richTextFormat` and `idleTimeout`, both optional; `ui : toolprop.TextHints`                                                                                            |
| `toolprop.Enum`      | `values`, `uiNames`, `descriptions`, `given`, `icons`, `icons2`, `ui : toolprop.EnumHints`                                                                              |
| `toolprop.StringSet` | `values`, `uiNames`, `descriptions`, `icons`, `icons2`                                                                                                                  |

- Numbers a person sets are `double`. The flat layout uses `float`, so a step of 0.1 loads from binary as
  0.10000000149011612.
- `Access.optional` is saved as `isOptional`, because of the reserved word.
- Maps are arrays of the existing `EnumKeyPair` struct. `Enum.keys` is not saved, since it is the
  inverse of `values`.
- `Vector.arity` is not saved. The class decides it.
- `Quaternion`, `Bitfield`, `Buffer` and `Curve` have no fields, so they get no struct. `Elements` gets
  none either, because the list saves its template as `prop`.
- The hints in a category's `ui` are saved in a struct of their own, with one named field for each hint.

### Decisions

- **One array in the base script, rather than a named field for each category.** `inlineRegister` and
  `nstructjs.inherit` copy the base script into every subclass. An app's class therefore saves its
  categories with no script of its own, including categories path.ux does not know. With named fields, an
  app's class with `Numeric` would stop saving its range until its author added a line.
- **Every field of a category is written, not only the ones that differ from the default.** A default in
  code can change, and a file should not change its meaning when that happens. This is what the flat layout
  does.
- **`decimalPlacesSet` is the only record of a chosen field that is saved**, as it is today. A category
  remembers which of its fields were set by the author, in `explicit`. Nothing in the library reads that
  off a property for any field but `decimalPlaces`. Saving every name made a changed `FloatProperty` 479
  bytes instead of 215.
- **`toJSON` and `loadJSON` do not change.** They are a separate form that no carrier and no consumer
  checked here uses for properties. The numbers in `type_ids.ts` stay, since `toJSON` and
  `DataPathSetOp.destType` use them.
- **All classes change in one commit.** Two commits would leave files that call themselves version 3 and
  differ.

### Size

Measured on the finished code, over the 34 cases of `tests/support/savedProperties.ts`:

| Case                    | Binary, old | Binary, new | JSON, old | JSON, new |
| ----------------------- | ----------- | ----------- | --------- | --------- |
| `BoolProperty`, fresh   | 118         | 54          | 379       | 300       |
| `FloatProperty`, fresh  | 130         | 153         | 436       | 683       |
| `Vec3Property`, changed | 203         | 286         | 586       | 890       |
| `EnumProperty`, changed | 438         | 333         | 1,545     | 1,320     |
| `ListProperty`, changed | 513         | 615         | 1,625     | 2,537     |
| All 34                  | 7,462       | 6,907       | 21,491    | 24,890    |

- Binary files get about 8% smaller. JSON gets about 16% larger, because each category repeats its field
  names, and a fresh `FloatProperty` grows by 57%. visualnovel's graph files are JSON.
- Leaving out the fields that equal their defaults would shrink JSON. The second decision above says why
  the plan does not.

## Loading

### Which layout an object has

- The layout is decided by shape. A record with `categories` is in the new one, and on an object the
  setter notes that it ran. `schemaVersion` is not used, because it can be 0 for any layout.
- The rule for strings older than version 2 is decided the same way, by the presence of the `multiLine`
  key that only those files have.
- An old record holds `type` as a number, and a property's own `type` is a string. After the reader has run
  on an old file, the property's `type` is therefore a number. This holds for the oldest files too, which
  have only `type`, `flag` and `data`.
- An object with neither `categories` nor a number in `type` comes from old JSON that was read with the
  current schema and not migrated. The base `loadSTRUCT` throws an error that names the struct and
  `migrateJSON`. The alternative is a property that has lost its range and its flags, and is saved that
  way.

### One converter

- `loadFlat(target, record)` in `saved_fields.ts` reads the old fields out of a record and puts them
  into the categories of a property. It is the only code that knows the old layout.
- **On an object** (binary, and JSON read with the file's own schema), `loadSTRUCT` calls it with the
  fields the reader left on the property.
- **On raw JSON**, `migrateSTRUCT` makes an instance with the class's `newSTRUCT`, as nstructjs does, so
  a class whose constructor needs arguments works. It runs the converter on the instance, and writes the
  categories into the JSON with `nstructjs.writeJSON`. That function leaves out `_structName` for a bare
  object, so the migration adds it to each.
- Both then remove the old fields, except any that the class's current script lists. An app class with a
  `range` field of its own keeps it. Nothing is removed from a record in the new layout.
- `StringSetProperty`'s old `values` is one of the fields to remove. On an object, `flag` stays because
  it is an accessor, and `type` is set back to the tag of the class.
- Maps arrive in two forms. The reader gives `EnumKeyPair` objects with their values converted, and raw
  JSON has text with `val_is_int` beside it.
- The converter keeps today's rules for files saved without `decimalPlacesSet` and `_given`.
- It treats a UI range of ±1e17 as none after rounding both sides to 32 bits. See stage 2.
- An old JSON record gives the same state by both routes, so it converts to the same text. An empty map of
  vector descriptions becomes `undefined` for this. An old binary record can differ from the JSON of the
  same property in the last digits, since its numbers were 32-bit.

### A list of categories that does not match the class

The file is matched to the class by the category's `key`, and the class's `static categories` decides:

- A category the class no longer has is dropped.
- A category the file lacks keeps the class's defaults, including `categoryDefaults`.
- A category whose struct is unknown is dropped when the file's own schema is used. In JSON read with the
  current schema it is an error, as for any unknown struct. An app that renames or removes a category
  registers the old name with `nstructjs`, or rewrites it in a migration.
- A category class with no struct of its own is saved as the nearest parent that has one. One that extends
  `Numeric` keeps its range, as it does today.
- A category that extends `Category` directly and has no struct is not saved. That is what happens to an
  app's category today.
- Dropped categories are not kept for the next save. A property class names its categories in code, so
  when an addon is missing its property class is missing too, and `webgl-app-framework` keeps such a
  property whole in a placeholder.

### Adding a field to a category later

- `Category.loadSTRUCT` notes which fields the reader assigned, and the property takes only those. A
  binary file without the new field leaves the class's default in place.
- `migrateSTRUCT` on raw JSON fills in each field and each category the record lacks, from the defaults
  of a new instance. The record then validates. So a new field needs no new version.
- A plain `readJSON` of a file without the field keeps the default too, unless the field is `optional`.
  nstructjs cannot tell a missing optional field from an empty one, so it loads as `undefined`.
- Categories define neither `migrateSTRUCT` nor `getVersionSTRUCT`. The property migrates them, because
  in binary they would be given the file's version.

### Versions

- `loadSTRUCT` sets `schemaVersion` to the current version at its end, since the object is then in the
  current form. A class that calls the reader twice no longer saves a version of 0.
- A class that extends a property and has its own `migrateSTRUCT` needs a version of its own, and gives
  it with its own `getVersionSTRUCT`. No consumer has one today.

## What carries properties

| Carrier                                          | How it is read                                             | What has to work                                                    |
| ------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------- |
| Graph and group files in visualnovel             | `migrateJSON`, its own renames, `validateJSON`, `readJSON` | the raw JSON conversion, validation, and nodes of a retired type    |
| `simple.FileFull` and screen slots, as JSON      | `readJSON` with the file's schema, with no migration       | the conversion in `loadSTRUCT`                                      |
| `simple.FileFull` and screen slots, as binary    | `readObject` with the file's schema                        | the same                                                            |
| Toolstacks, macros and tool inputs               | whichever their file uses                                  | `PropKey` in both forms, and a macro's tools                        |
| Copies of graphs in `group.ts` and `grouping.ts` | `writeJSON` and `readJSON` in one session                  | a round trip that loses nothing                                     |
| `webgl-app-framework` projects                   | binary, after old struct names are rewritten in the schema | old structs under their new names                                   |
| fairmotion `.fmo` files                          | binary, with `nstructjs.inherit` classes                   | classes that call the reader first, and app flags in bits 25 and 26 |

### Group definitions are synchronized once

`GroupDef.contentHash()` hashes the definition's JSON, so every hash changes. `GroupNode.syncedHash` in a
saved graph then differs from the hash of its definition, and `resolveGroups` rebuilds the instance.

- The rebuild is the one that any edit of a definition causes. It keeps the values set on the instance.
- It happens on each load until the graph is saved again.
- It marks the group's nodes dirty. visualnovel's node hashes read property values and not their JSON, so
  no picture is drawn again.
- Hashing the old form for this case would keep the old layout's writer in the library, so the plan
  accepts the rebuild. The migration record describes it.

## Stages

Each stage is done when `pnpm run typecheck`, `pnpm run test`, `pnpm run test:tracked` and
`pnpm run lint:check` pass. path-controller is committed first and path.ux after it.

### Stage 1: fixtures from the old layout

The old code has to write these, so they come before any other change.

- Rename `tests/fixtures/saved-properties.json` to `saved-properties-v2.json`, and take away the switch
  that writes it again.
- Add `tests/fixtures/saved-carriers-v2.json`, with the schema of each and both forms:
  - a graph with a group instance, and the group's definition;
  - a toolstack with a tool, a macro and a `DataPathSetOp`;
  - a `simple.FileFull`;
  - a list of lists;
  - app classes in a test support file: one made with `nstructjs.inherit` that calls the reader first,
    one that overrides `loadSTRUCT` without `super`, one with `Numeric` and no script line for it, one
    with a category that extends `Numeric`, one with a `range` field of its own, one with a `newSTRUCT`,
    and one that uses app flag bits.
- Add an enum saved before `_given`, a float saved before `decimalPlacesSet`, and a property that has
  only `type`, `flag` and `data`, which is the form in the oldest fairmotion files. Each has its schema,
  its binary and its JSON. The last one is read only with its own schema. Its JSON lacks fields such as
  `uiname`, so it does not validate after a migration, now or later. `enumSavedDescriptions.test.ts` and `floatSavedDecimalPlaces.test.ts` make
  their old schemas by taking lines out of today's, so they change to read these fixtures.
- Add a version 1 string with `multiLine`, written with a hand-made schema, as binary and as JSON.
- Add a test, `propertyOldFiles.test.ts`, that loads each and compares the categories and the value with
  what was saved. It passes against the old code, apart from the faults named in stages 2 and 3. The test
  lists those faults, and fails when one is mended and still listed.

Done, with these differences from the list above:

- One schema serves all the carriers, because they were written in one run. Each older property has its
  own.
- What was saved is described by the builders in `tests/support/propertyCarriers.ts` and
  `savedProperties.ts`. A change to a builder no longer matches the file.
- Two more faults were found: an enum with no value (stage 2) and a version 1 multiline string (stage 3).
- An app class that has a `range` field of its own loses it on every route today. The file holds it, and
  the test expects the failure until stage 3.

### Stage 2: loading faults that exist today

These faults are in the current library, and were found by running it. Each gets a commit and a test. The
first commit opens the migration record, because loaded values change.

- **A UI range of ±1e17 after a binary load.** The loader treats `[-1e17, 1e17]` as no UI range, but a
  32-bit float gives -99999998430674940. A simple slider then draws its track over ±1e17 instead of
  over `range`. The comparison rounds both sides, and a `range` of that size loads as exactly ±1e17.
- **Fractional enum values load as 0.** `EnumKeyPair` uses `parseInt`. `Number` reads old files
  correctly too, because they hold the whole number as text. `EnumProperty.loadSTRUCT` does the same to
  `data` and gets the same fix.
- **An enum or a flag property with no value loads with the text `"undefined"` as its value.**
- **A `QuatProperty` loads with a `Vector4` as its value**, without the methods of `Quat`.
- **An `ArrayBufferProperty` loads with a `Uint8Array`** where its type says `ArrayBuffer`.

Done. `propertyOldFiles.test.ts` expects none of these any more, and `propertyLoadedValues.test.ts` checks the
exact values after a new save and load. The record `property-struct-format.md` is open.

### Stage 3: the new layout

One commit in path-controller and one in path.ux, then one more in each for `Mat4Property`.

- Scripts for the categories and their hints, each next to its class. `EnumKeyPair` moves to a file of its
  own, because `items.ts` needs it and `enum.ts` imports `items.ts`. `enum.ts` still exports it.
- `FieldSet.loadSTRUCT` and the step that takes the loaded fields. The `ui` accessor gets a setter for
  the reader.
- The base script, the `categories` and `appFlags` accessors, `loadSTRUCT` and `migrateSTRUCT`. The
  scripts and the `loadSTRUCT` overrides of the other classes shrink to their values.
- `loadFlat` replaces the old writer's code in `saved_fields.ts`. `_savedField` and `_saveMap` go.
- Comments that describe the flat layout: the one on `Vector.icons` in `numeric.ts`, the header of
  `saved_fields.ts`, the doc of `flag` in `base.ts`, and those in `flag_bits.ts` and `type_ids.ts`.
- A new fixture for version 3, with the switch that writes it again. `propertySavedFormat.test.ts`
  compares written bytes with this one, and only loads the version 2 fixture.
- **`Mat4Property`'s JSON validates.** It fails today because `isPersp` is a boolean in an `int` field.
  The field becomes a `bool` in `vectormath.ts` and in `matrix4Code.ts`, which generates it. This changes
  the bytes of every saved matrix, so it cannot be in stage 2, where the frozen bytes are still compared.
  Old JSON validates with a number or a boolean there.
- **A multiline string of version 1 stays multiline** when its JSON is read with the file's own schema.
  Only the migration reads `multiLine` today, and that route has none. The converter mends it.
- Tests:
  - every case of the version 2 fixture, by three routes: binary with the file's schema, JSON with the
    file's schema, and JSON migrated and validated;
  - a plain `readJSON` of an old property, which throws the error that names `migrateJSON`;
  - the `toJSON` form of each case, which loads with `loadJSON` as before;
  - a class that calls the reader twice, which then saves version 3;
  - the carrier fixtures;
  - each rule for lists that do not match, an app's category with and without a struct, and a category
    script that lacks a field;
  - writing, loading and writing again gives the same bytes, also for a converted version 2 file. A
    class with a value that is 32-bit in binary is compared from its second write;
  - a group instance from the old fixture keeps its overrides, and a second save and load does not
    rebuild it.
- No new name reaches the `pathux` barrel. Check it with `migration.mjs barrel-diff`.

Done, with these additions to the list above:

- `saved_categories.ts` is a new file for the categories in raw JSON: writing them, and filling in what a
  file lacks. `key_pair.ts` is the file that `EnumKeyPair` moved to.
- The migration fills in a missing hint inside a category's `ui` as well as a missing field.
- `propertySavedCategories.test.ts` holds the tests of the rules for lists that do not match. It also saves
  and loads every carrier in the new layout, and checks each kind of data that version 2 lost.
- After a load from an older binary file, `isPersp` is 0 or 1 rather than a boolean, as it was before.

### Stage 4: documentation

- `documentation/toolprop.md`: rewrite § Save files and the last item of § A category of your own, which
  says that a file does not hold an app's category. The example gets a script for `Audio`.
- Correct its sentence that says `flag` is the number a file holds.
- State there that an override of `loadSTRUCT` should call `super.loadSTRUCT`. Without the call, a file in
  the old layout gives the property its flags and none of its other categories.
- `documentation/debugging.md`: a 32-bit float in a script does not compare equal to the number it was
  written from.
- The prose of the migration record.

Done. The debugging guide already had an entry on 32-bit floats, so it only gained the failed comparison.
The record had its prose from stage 3 and now links to `toolprop.md`. The new examples in `toolprop.md` were
compiled and run once, and no test keeps them.

### Stage 5: consumers, and closing the record

Each consumer's commit and push is asked for separately.

- **visualnovel** needs a change, or a graph with a retired node type no longer loads.
  - `packages/gengraph/src/migrate.ts` calls `migrateJSON` first and renames `graph.OpenRouterImage` to
    `graph.GenImage` after it. `migrateJSON` skips the unknown node, its properties stay in the old
    layout, and validation refuses the whole graph. The rename has to come first, for graphs and for
    group definitions.
  - Its test for this writes the graph with the current writer, so it passes either way. It gets a
    fixture written by the current pin, with a retired node in it.
  - Its test suite passes, and graphs written by its current pin load and validate.
  - `graphfile.test.ts` writes `flag` into saved JSON, which the new layout does not have. It clears the
    flags on the node's properties before the save instead.
  - Its typecheck builds declarations from path.ux, and failed on the return type of `TempGeometry`, which
    came with task 5. path.ux now gives that function a return type, and its own typecheck reports such
    errors.
- **webgl-app-framework** needs no change. `DataRefProperty.loadSTRUCT` does not call `super`, and the
  accessors cover it. A project saved by its current pin opens, and so do several of the 20 projects in its
  `examples` folder, which are older. Any that does not open is tried with the current pin first.
  - All 20 examples and 7 other project files were opened with the current pin and with the new path.ux.
    Their objects, screen areas, property values and data blocks were the same. The app's default brushes
    were left out, because the app adds them at a varying time.
  - Two of the examples, `ts2` and `brush_asymmetric_toolstack`, have a saved tool stack with brush strokes.
    Two more files were saved with the current pin: one whose tool stack has every registered tool, and one
    with real edits. The properties in all four loaded with the same values.
  - Files saved by the current pin opened in the new path.ux, and so did files the new path.ux saved. A
    startup file and settings stored by the current pin loaded too.
  - The very large examples open only with the native backend, on both versions.
  - Its typecheck reports the same three errors on both versions, all in `sculptcore`. Its 644 unit tests
    pass. One integration test, `draw-sharp displacement stays bounded`, fails on both versions.
  - The two examples with a tool stack raise `tool.constructor.tooldef is not a function` on both versions.
    The app loads their strokes as a placeholder class that its "last tool" panel cannot show.
- **fairmotion** is pinned to a much older path.ux and cannot run the new one. The app class in the
  stage 1 fixtures stands in for it, and its own `.fmo` files are not tested. The record says so.
- Close the migration record, set the status here and in `property-system-tasks.md`.

## The migration record

`documentation/migrations/property-struct-format.md`, opened in stage 2 and closed in stage 5.

- `surfaces`: `struct` and `behaviour`.
- `searches`: `migrateSTRUCT`, `migrateJSON`, `validateJSON`, `readJSON\(`, `_structName`,
  `static categories`, `extends \w*Property\b`, `nstructjs\.inherit\(`, `_savedField`,
  `_ui_value_names`, `schemaVersion`, `syncedHash|contentHash`, `abstract\(ToolProperty\)`.
- **What changed**: the two layouts, and the values that load differently after stage 2.
- **Semantic changes**:
  - code that changes a `_structName` in JSON has to do it before `migrateJSON`;
  - an override of `loadSTRUCT` should call `super.loadSTRUCT`, or old files lose their categories;
  - code that reads `flag`, `range` or another old key out of saved JSON finds it in `categories`;
  - an app category is saved once it has a struct, so a class that saved its fields by hand can stop;
  - after a load, a fractional enum value is the fraction, a `QuatProperty` holds a `Quat`, and an
    `ArrayBufferProperty` holds an `ArrayBuffer`.
- **Save files**:
  - old files load, and are saved in the new layout;
  - a new file does not load in an older path.ux;
  - JSON written by the old layout has to go through `migrateJSON`, or be read with the file's own schema.
    A plain `readJSON` with the current schema throws;
  - each group instance is rebuilt on load until its graph is saved again.
- **Shims**: none. Reading old files is permanent.

## Risks

- **A carrier that reads old JSON with the current schema.** The load now throws where it used to work.
  visualnovel, `webgl-app-framework` and fairmotion were searched and none does so.
- **An app class with a field called `categories` or `appFlags`.** None exists in the consumers searched.
  The record names both.
- **Loading takes longer**, because each category in a file is built as an object and then copied.
  The graph fixture, which has a group instance and 4 KB of binary, was timed in stage 3:

  | Load                              | Before | After  |
  | --------------------------------- | ------ | ------ |
  | Binary, a file of its own layout  | 7.0 ms | 5.9 ms |
  | Binary, a version 2 file          | 8.2 ms | 8.6 ms |
  | Migrated JSON of its own layout   | 0.9 ms | 1.8 ms |
  | Migrated JSON of a version 2 file | 1.0 ms | 2.3 ms |

  The binary times include reading the file's schema, which is most of them. The graph's binary is 7% larger
  than in version 2 and its JSON 34% larger, because most of its properties are numbers.

## Out of scope

- Color as a unit dimension, which is task 4. This layout already saves any `dimension`.
- The shape of `toJSON`.
- Values in `Vec2Property`, `Vec3Property` and `Vec4Property`, which stay 32-bit in binary because
  nstructjs's vector structs are.

## Evidence

A prototype of stage 3 was built on a copy of path-controller, outside the repo. All 34 cases of the version
2 fixture loaded by the three STRUCT routes with the state they have today, apart from 32-bit rounding in
binary. The JSON validated after migration in every case except `Mat4Property`, which fails today as well.
The rules for lists that do not match, unknown structs, app categories and missing fields were each run.

An agent with fresh context then tested the plan against the code, the consumers and the prototype. These
changes came from it:

- the rename in visualnovel, which would have made graphs unreadable;
- `Mat4Property` moved to stage 3, and fixtures for files older than `_given` and `decimalPlacesSet`;
- accessors for `categories` and `appFlags`, `newSTRUCT`, the match by `key`, one rule for removing old
  fields, and the error for JSON that was not migrated. All of them were then run on the prototype.

It also ran lists of lists, macros, `DataPathSetOp`, group definitions and sockets with no `defaultProp`,
which all convert. Not run: the files of the consumers, load times, and typecheck and lint of the new code.
