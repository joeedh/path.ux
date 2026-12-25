# Property categories

A `ToolProperty` becomes a value slot plus a set of _categories_: small objects that each own
their fields, their flags as named booleans, their presentation hints and their attribute
names. `IntProperty` is `Access + Numeric + Integer + UnitSpec`; `Vec3Property` is
`Access + Numeric + Vector + UnitSpec`; `FlagProperty` is `Access + Enum + Bitfield`.
`PropTypes`, `PropFlags`, `subtype`, the positional constructors, the `setXXX` setters and
the intermediate base classes go. The on-disk STRUCT format does not change.

This is the first plan that opens a migration record
([`migration-records.md`](migration-records.md)); the record convention is proven by it.
Colour as a unit dimension is a separate plan that follows this one.

## Context

- `scripts/path-controller/toolsys/props/` is 2,817 lines over ten files; `base.ts` is 740
  of them. The base class carries number-only configuration (`range`, `uiRange`, `step`,
  `stepIsRelative`, `expRate`, `radix`, `decimalPlaces`, `baseUnit`, `displayUnit`) in its
  fields and its STRUCT, so a `BoolProperty` serializes a range. `_NumberPropertyBase`
  re-declares and re-serializes the same fields, plus `slideSpeed` and
  `sliderDisplayExp`.
- Seventeen concrete classes carry a `PROP_TYPE_ID`: `Int`, `Float`, `String`, `Report`,
  `Bool`, `Enum`, `Flag`, `Vec2`, `Vec3`, `Vec4`, `Quat`, `Mat4`, `FloatArray`,
  `ArrayBuffer`, `List`, `StringSet`, and `Curve1D` (`curve/curve1d_toolprop.ts`,
  read at `container_prop.ts:112` and `controller_abstract.ts:455`).
- `toolsys/allprops.ts` (`isVecProperty`, `ToolPropertyTypes`) is an existing category-test
  layer; this plan absorbs it.
- `PropTypes` is a bit-per-type table. `ToolProperty.register` allocates custom ids from
  `1 << customPropTypeBase` with `customPropTypeBase = 17`, and `ARRAY_BUFFER` is
  `65536 << 1` = `1 << 17`, so the first custom type a consumer registers collides with it;
  after fourteen more the shift wraps. Every bitmask test in path.ux (20 sites) is a
  category test — numeric, vector, enum-like — and the other 77 type tests are equality
  or `instanceof`. Several of the numeric tests distinguish scalar from vector
  (`ui.ts:240`, `ui_textbox.ts:424–427`, `controller_abstract.ts:459–463`), and two
  include `QUAT` where a third does not (`controller.ts:1689`, `controller_abstract.ts:629`
  against `:463`).
- `PropTypes` is also used as data in four places. `getTempProp` (`controller_base.ts:67`)
  is one, as a cache key. The others are:
  - `controller/property_structs.ts` keeps a `Map<number, PropertyStructBuilder>` keyed by
    type id, so that a path can continue past a property into its value.
    `curve/curve1d_api.ts:245` registers `PropTypes.CURVE` in it, and
    `DataAPI.propertyStruct` (`controller.ts:784`) reads it.
  - `DataPathSetOp` declares `destType: new EnumProperty(PropTypes.INT, PropTypes)`
    (`controller_ops.ts:403`), so the table is an enum definition inside a saved tool
    input. It is written at `:89` and compared with `PropTypes.FLAG` at `:357`.
  - `propType()` in `scripts/uxadapter/terms.ts:39` switches on a numeric `prop.type`
    through a structural `PropLike`, so a string tag falls to its `default` branch
    without a type error at the call.
- `PropFlags` mixes semantics (`PRIVATE`, `READ_ONLY`, `NO_UNDO`, `OPTIONAL`,
  `SAVE_LAST_VALUE`, `NO_DEFAULT`, `NO_REALTIME`) with presentation (`LABEL`, `USE_ICONS`,
  `SIMPLE_SLIDER`, `FORCE_ROLLER_SLIDER`, `FORCE_ENUM_CHECKBOXES`, `MULTILINE_STRING`,
  `RICH_TEXT_STRING`, `EDIT_AS_BASE_UNIT`) and three controller internals that are live:
  `USE_CUSTOM_GETSET` (`controller.ts:1649`, `controller_abstract.ts:418,621`,
  `ui_widgets2.ts:629`), `USE_BASE_UNDO` (`controller_ops.ts:91`) and
  `USE_CUSTOM_PROP_GETTER`, whose readers (`controller.ts:1281,1474`) already use the
  `DataFlags` bit. `DataPath.customGetSet`, `customPropCallback` and `fullSaveUndo` set a
  matching bit on `DataFlags` (`controller_base.ts:259–280,459–461`; for `USE_BASE_UNDO`
  it is named `USE_FULL_UNDO`), so those three have a home on the path already. `SELECT`
  and `LABEL` have no reader.
- A read-only or no-undo test now often covers two properties. When a path continues past a
  property, `rdef.enclosing.prop` is the property it passed through, and
  `ui_base_datapath.ts:27` and `container_prop.ts:56,69` combine its `flag` with
  `rdef.prop.flag`.
- Two saved fields record whether the app gave a value, and the schema version stayed at 2
  when they were added on 2026-12-13:
  - `FloatPropertyBase.decimalPlacesSet` (`number.ts:281,306`, `801acab`) is true once
    `setDecimalPlaces` has been called. A slider rounds what it writes only then
    (`scripts/widgets/slider_round.ts:30`). `FloatProperty` and the three vector classes
    inherit it; `IntProperty` does not have it.
  - `EnumPropertyBase._given` (`enum.ts:135`, `b34588f`) saves `givenDescriptions`, the
    keys whose description the app gave. The other descriptions are names made from the
    key. `hasDescription` reads it for tooltips, and `loadSTRUCT` rebuilds it for a file
    saved without it.
- `subtype` has one value, `COLOR`; `PropSubTypes` is defined twice (`props/base.ts`,
  `toolprop_abstract.ts`). Outside `props/` it is written at `controller.ts:289,301`
  (and passed, unused, at `:350,354`) and read at `container_prop.ts:190`,
  `theme_editor.ts:1175–1183` and `editors/nodeeditor/nodeframe.ts:692`.
- Four surfaces express the same vocabulary and none derives from another:
  1. `ToolProperty.setXXX()` chained setters: 38 sites in path.ux outside `props/`;
     fairmotion 10, visualnovel 7, webgl-app-framework 0 in its own code.
  2. The `DataPath` fluent builder in `controller_base.ts` — thirty-odd one-line
     delegations to (1), typed through `DataPathToolProperty`, an interface that declares
     subclass methods on the base because "they exist at runtime". This is the public API:
     fairmotion 141 uses, webgl-app-framework 238. `DataStruct.float()` and its siblings
     already return `DataPath<CTX, number, STRUCT>`, so the path is typed by value, not
     yet by property.
  3. DOM attributes on widgets. `loadNumConstraints` (`core/base/ui_base_datapath.ts`)
     copies the prop's numeric fields onto the widget, then lets attributes override them
     (`min`/`max` → `range`, `integer` → `isInt`, the rest by the same name), iterating the
     hand-maintained `NumberConstraints` set. `ui_textbox.ts:443–454,539–546` reads
     `decimalPlaces`/`baseUnit`/`displayUnit` by hand again, and `:442` prefers
     `this.decimalPlaces` when a caller set it programmatically, which
     `container_prop.ts`'s `sliderImpl` does. Callers: `core/ui_base.ts:980` and
     `widgets/numslider/` (`roller.ts`, `simple.ts`, `shared.ts`).
  4. Seven positional constructor parameters, repeated by every subclass; `Enum` and
     `Flag` take their definition positionally too (`enum.ts:167–176`).
- Readers of `prop.range/step/decimalPlaces/baseUnit/displayUnit/radix/expRate` outside
  `props/`: `ui_base_datapath.ts`, `ui.ts`, `controller_abstract.ts`, `ui_textbox.ts`,
  `ui_widgets2.ts`, `richtext/providers/markdown_provider.ts`, and — untyped —
  `buildtools/datapath-walker.mjs:37–65`, which `gen:paths` runs and which would silently
  emit an empty catalog if the fields moved without it.
- `ToolPropertyIF` (`toolprop_abstract.ts`) is "the contract any tool property library must
  implement": a seam for swapping in a custom property base class. Nothing else implements
  it, and there is no current use for one. It declares `flag` as a plain field initialised
  in its constructor (`:74,98`), which under `useDefineForClassFields` shadows any accessor
  a subclass defines — the same reason `data` is `declare` (`props/base.ts:189–192`).
- `ListProperty` stores a _template instance_ (`prop: abstract(ToolProperty)`,
  `props/list.ts:14–16,41–49`); a `PropTypes` id is one of three accepted constructor
  inputs, resolved through `PropClasses`. `controller_base.ts:69` calls
  `ToolProperty.getClass`.
- Units (`path-controller/units/units.ts`) already carry a category as a loose string:
  `UnitDefinition.type` is `"distance"`, `"angle"`, and so on.
- **What persists property STRUCTs.** `scripts/graph/node.ts:148`
  (`props: array(abstract(ToolProperty))`), `scripts/graph/socket.ts:63`, a tool's inputs
  (`toolop.ts:1156`) through `toolstack.ts:1027` and `toolmacro.ts:641`,
  `props/list.ts:15–16`; in consumers, fairmotion `brush_types.ts:423` and `animdata.ts:197`
  (binary `.fmo` files), webgl-app-framework `lib_api.ts:1112` (`DataRefProperty`'s STRUCT
  inherits the base fields) and `legacy_struct_migration.ts:68,86` (maps saved schema
  names to `toolprop.NumProperty` and `toolprop._NumberPropertyBase`), and visualnovel's
  committed `vngen/work/graphs/*.json` through `@vn/gengraph`. gengraph is a
  migrate-then-validate reader: `migrate.ts:58` runs nstructjs `migrateJSON` on the raw
  JSON, which dispatches through `STRUCT`, `TSTRUCT` and array fields and so reaches a
  property's `migrateSTRUCT` inside `node.props`, and `graphfile.ts:141` validates the
  migrated result. A format change with a JSON-shape `migrateSTRUCT` therefore loads
  there. `SavedToolDefaults` and `ToolPropertyCache` (`toolsys/tooldefaults.ts`) hold
  plain values in memory and are never serialized.
- nstructjs facts, verified: `array(abstract(…))` over a heterogeneous list works
  (`ui_meta_tags.ts:126`, `node.ts:148`); `inlineRegister` flattens parent fields into each
  concrete STRUCT, so deleting an intermediate base changes nothing about what
  `toolprop.IntProperty` writes; binary `migrateSTRUCT` runs post-order on the loaded
  object, JSON `migrateSTRUCT` runs pre-read on raw JSON. gengraph content hashes use
  `getValue()` only (`hash.ts:33`), so property serialization does not touch asset hashes.
- Consumer custom property classes all extend `ToolProperty` directly (fairmotion 6,
  webgl-app-framework 2), none of the intermediate bases. fairmotion also augments
  `interface ToolProperty<T = unknown, TYPE extends number = number>` and
  `EnumPropertyBase<TYPE, VALUE>` (`src/core/toolprops.ts:107,133`) — an interface
  cannot merge with a type alias, so once `ToolProperty` is a union the augmentation has
  to target `ToolPropertyBase` — and extends `flag` with its own bits
  (`TPropFlags`, bits 25–26, `:87–93`), relying on `USE_CUSTOM_GETSET` for
  `userSetData`/`userGetData`.
- JSX intrinsics do not type these attributes today, so a typed attribute map is a
  follow-up, not part of this plan.
- `migration-records.md` landed on 2026-12-24, so stage 1 can open a record and stage 8 can run
  `migration plan`.
- `visualnovel` pins `c91767d7`, a commit that is only on `origin/visualnovel-pin`. It stops
  a long menu from staying on the menu stack after it closes: `pushMenu` ignores a menu
  already on the stack, and `startSearch` clears `closed`. `master` does not have it
  (`scripts/menu/wrangler.ts:100` pushes unconditionally), so bumping `visualnovel` to
  `master` today would bring the fault back. The fix must be on `master` before stage 8.
- `visualnovel` uses the removed names itself: `packages/gengraph/src/edit.ts:838–843`
  switches on `PropTypes`, and `PropFlags` or `PropTypes` appears in `nodes/sockets.ts`,
  `nodes/types.ts` and two test files beside them.

## Decisions already made

Recorded so the plan carries them without the conversation that produced them.

- Presentation hints live in a `ui` sub-object on the category they belong to. One
  system, with the semantic/presentation split visible in the shape.
- `Access` is a category, not base-class fields. "Read-only" is a fact about a property
  the same way "integer" is. The base class declares `static categories = [Access]`, so a
  consumer subclass that declares nothing still has `access`.
- `has(C)` narrows at the type level to the _base_ class with `C`'s value type and `C`'s
  member present — never to a concrete subclass.
- The `DataPath` builder methods are written out by hand, not generated.
- Attribute names stay as they are (`min`, `max`, `step`, `decimalPlaces`, `baseUnit`,
  `displayUnit`, `integer`, `radix`, …).
- A widget owns its own category instances. It merges in whatever categories the
  datapath's property provides, and a field set explicitly on the widget — by a DOM
  attribute or by code — wins over the property's value for that field.
- **The on-disk format does not change.** Categories are the in-memory shape; the STRUCT
  stays the flat version-2 layout, written through STRUCT write expressions that read
  the owning category, and read back by `loadSTRUCT` into the categories. `flag` keeps
  being written, derived from `Access` and the `ui` fields, and read back into them. No
  version bump, no new struct names, no `migrateSTRUCT` work, and every carrier above
  keeps loading. A format change is survivable — gengraph migrates before it validates,
  and binary readers migrate post-order — but it would need a `migrateSTRUCT` in both the
  JSON and the binary shape, a version bump per STRUCT-changing stage, a rule for a file
  whose category list disagrees with the class, and category names frozen as file
  content before they have settled. That is a plan of its own, after this one.
- Colour as a unit dimension is out of this plan. `subtype === COLOR` becomes
  `units.dimension === "color"` here, with `dimension` a plain field on `UnitSpec`; making
  colour spaces real units, with vector-aware conversion, is the follow-up plan.
- Constructors take `(value, options?)`. The base constructor takes `(options?)` only;
  each concrete class owns `value`. Metadata arrives through the options object or by
  assigning category fields; `apiname` is assigned by the owner (a `tooldef` key, an
  `api_define` call) as it is today.
- Built-in properties carry a string literal type tag. The class is
  `ToolPropertyBase<VALUE, TYPE extends string, C>`, each built-in fixes `TYPE` to a
  literal (`"float"`, `"vec3"`, `"enum"`, …), and `ToolProperty` is exported as the union
  of the built-ins. Code that also accepts consumer classes is typed `ToolPropertyBase`. So
  `prop.type === "vec3"` narrows a `ToolProperty` to `Vec3Property`, and `has()` narrows to
  the base with a category — two mechanisms, each explicit about what it resolves to.
- No custom property base class. `ToolPropertyIF` was the seam for one; nothing uses it
  and nothing is planned to, so it goes rather than being carried forward.
- No compatibility shims. Every consumer is agent-maintained and pinned; the migration
  record carries the rewrite.
- No signature-level API diff for this plan. `paint/` and each consumer's typecheck are
  the oracle for deleted or reshaped members; the record's searches exist for what a
  typecheck cannot see (`.js` files, `any`-typed properties).

## Design

### Category

```ts
abstract class Category<V = unknown> {
  static readonly key: string; // "numeric", "units", …: the member name on the property
  static readonly fields: FieldTable; // name → { type, default, attrs? }
  // the fields that attributes set; `from` completes one that sets a part of a field
  static readAttrs(dom: Element, from?: this): Partial<Fields>;
  explicit: Set<string>; // fields assigned on this instance by code
  assign(values: Partial<Fields>): this; // sets fields and adds them to `explicit`
  load(values: Partial<Fields>): this; // sets fields and leaves `explicit` alone
  merge(from: this): void; // takes `from`'s value for every field not in `explicit`
  copyTo(target: this): void;
  copy(): this;
  ui: object; // presentation hints; shape is per category
}

class Access extends Category {
  static readonly key = "access";
  static readonly fields: FieldsOf<Access> = { readOnly: { type: "bool", default: false } /* … */ };
  declare readOnly: boolean;
}
```

- A category declares its members with `declare`, and `FieldsOf` makes its table name every one of
  them with the right type. The accessors are put on the class's prototype when its first instance
  is made.
- `Category` extends `FieldSet`, which holds the fields and `explicit`. `ui` is a `FieldSet` of its
  own, made from the class that the category names in `static hints`, and `merge` and `copyTo` cover it.
- A property class gives defaults that differ from its category's in `static categoryDefaults`, such as
  `{ numeric: { step: 0.05 } }` for `QuatProperty`.

- `V` is the value-type constraint. `Numeric` is `Category<number | VectorLike>`, `Text`
  is `Category<string>`, `Enum` is `Category<string | number>`.
- `fields[].attrs` is `true` for a field that reads the attribute of its own name, or a reader,
  `(dom, from) => value | undefined`: `range` reads `min` and `max`. A widget may set `min` alone
  and take the other end from the property, so `from` is the value the field has without the
  attributes. A widget calls `merge(prop.numeric)`, then `readAttrs(dom, prop.numeric)`, then
  `load`, so the property's value comes back when an attribute is removed. Category
  _membership_ is not a field, so `integer` is read by the widget, not by a table: a
  widget that declares `integer?: Integer` sets it when the attribute is present or the
  property `has(Integer)`.
- `fields` is the one declaration. From it: the options type, `readAttrs`, and the list
  `merge` walks. The STRUCT script stays hand-written, as it is today, because it is the
  on-disk format and this plan does not change it. `NumberConstraints`,
  `IntegerConstraints`, `FloatConstrinats` and their sets are deleted.
- Every category field is an accessor pair. Assigning through it adds the field's name to
  `explicit`, on a property's category as well as a widget's. An option passed to a
  property's constructor is assigned the same way. Class defaults (`decimalPlaces = 4` on
  a float) and values read by `loadSTRUCT` or `loadJSON` are written underneath the
  accessor and leave `explicit` alone.
- Today only `setDecimalPlaces` sets `decimalPlacesSet`. Under this rule a plain assignment
  does too, so code that copies fields from one property to another by hand starts marking
  them. fairmotion's `load_ui_data` (`src/core/toolprops.ts:192`) does this for
  `decimalPlaces`, and its sliders would begin to round. The record lists it under
  **Semantic changes**, and `copy` or `merge` is the replacement.
- On a property, `numeric.explicit.has("decimalPlaces")` replaces `decimalPlacesSet`, and
  `slider_round.ts` reads it there. `merge` copies values and never copies `explicit`, so a
  widget cannot mistake its property's choice for its own. `copy` does copy it.
- Categories are per-instance objects: every tool's `range` differs, and a `ToolOp` copies
  its properties per invocation. `ToolProperty.copy` copies each category. A `DataPath`'s
  property and a `ToolOp`'s copy of it never share a category instance.
- The units category is `UnitSpec`, with the member name `units`. `Units` is already a value in
  the barrel (`units/units.ts:81`).
- Names avoid shadowing globals: `Numeric` not `Number`, `Text` not `String`, `StringSet`
  not `Set`. Categories are not nstructjs structs in this plan, so the names are not yet
  file content and can still change.

### The categories

| Category     | Value type             | Fields                                                                                                     | `ui`                                                           | Replaces                                                                            |
| ------------ | ---------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `Access`     | any                    | `readOnly`, `private`, `optional`, `undo`, `saveLastValue`, `realtime`, `noDefault`                        | —                                                              | `PropFlags` semantic bits                                                           |
| `Numeric`    | `number \| VectorLike` | `range`, `uiRange`, `step`, `stepIsRelative`, `expRate`, `slideSpeed`, `sliderDisplayExp`, `decimalPlaces` | `sliderStyle: "auto" \| "simple" \| "roller"`, `uniformSlider` | base-class number fields, `_NumberPropertyBase`, `NumProperty`, `FloatPropertyBase` |
| `Integer`    | `number`               | `radix`                                                                                                    | —                                                              | `IntProperty`'s constraint set; `elem.isInt`                                        |
| `Vector`     | `VectorLike`           | `arity`, `descriptions`, `icons`                                                                           | —                                                              | `VecPropertyBase`, `allprops.isVecProperty`                                         |
| `Quaternion` | `Quat`                 | —                                                                                                          | —                                                              | `QuatProperty`'s special-casing                                                     |
| `UnitSpec`   | `number \| VectorLike` | `dimension`, `base`, `display`                                                                             | `editAsBaseUnit`                                               | `baseUnit`, `displayUnit`, `subtype`, `EDIT_AS_BASE_UNIT`                           |
| `Text`       | `string`               | `richTextFormat`, `idleTimeout`                                                                            | `multiline`, `richText`                                        | `StringPropertyBase`, the two string flags                                          |
| `Enum`       | `string \| number`     | `keys`, `values`, `uiNames`, `descriptions`, `given`, `icons`, `icons2`                                    | `useIcons`, `checkboxes`                                       | `EnumPropertyBase`, `USE_ICONS`, `FORCE_ENUM_CHECKBOXES`                            |
| `Bitfield`   | `number`               | —                                                                                                          | —                                                              | `FlagProperty`'s special-casing                                                     |
| `Elements`   | list-like              | `template: ToolProperty`                                                                                   | —                                                              | `ListProperty`'s `prop` and its `PropTypes` constructor input                       |
| `StringSet`  | `Set<string>`          | as today                                                                                                   | —                                                              | `StringSetProperty` internals                                                       |
| `Buffer`     | typed array            | as today                                                                                                   | —                                                              | `FloatArrayProperty`, `ArrayBufferProperty` internals                               |
| `Curve`      | `Curve1D`              | as today                                                                                                   | —                                                              | `Curve1DProperty` internals                                                         |

- `Vector.descriptions` and `Vector.icons` are per component. `VecPropertyBase` keeps both
  today and saves only the descriptions: its script writes `this.iconmap`, but the field is
  called `icons`, so every file holds an empty list. This plan keeps writing the empty list,
  and task 3 decides whether to save the icons.
- `QuatProperty` extends the base class directly today. Its default step stays 0.05, passed as
  a class default, since `Numeric`'s own default is 0.1.
- `Enum.given` is the set of keys whose description the app gave. `Enum.describe(map)`
  writes descriptions and adds their keys to `given`. The constructor's `descriptions`
  option and the builder's `descriptions()` both go through it. Filling a description from
  the key's name does not add to `given`, and `hasDescription(key)` moves to `Enum`.
- `Enum` runs `stripEnumReverseMapping` on any definition it is given as an object, both in
  the constructor and in `updateDefinition`, so an app can still pass a numeric TypeScript
  enum.
- `LABEL` and `SELECT` are deleted; nothing reads them. `USE_CUSTOM_GETSET`,
  `USE_BASE_UNDO` and `USE_CUSTOM_PROP_GETTER` are not categories: any property-side
  reads move to `dpath.flag`, where `DataFlags` already carries them (`USE_BASE_UNDO` as
  `USE_FULL_UNDO`).
- A read-only or no-undo test that covers the enclosing property reads `access` on both
  `rdef.prop` and `rdef.enclosing?.prop`. The copies of that test become one helper beside
  `rdef`'s type.
- `Access.undo` and `Access.realtime` are the positive forms of `NO_UNDO` and
  `NO_REALTIME`; a default of `true` reads as today's default of the flag being clear.
- Scalar-versus-vector tests are `has(Numeric) && !has(Vector)`. `Quaternion` implies
  `Vector`. The `QUAT` inconsistency at `controller_abstract.ts:463` is resolved toward
  including it, and recorded in the record's **Semantic changes**.

### Concrete classes and their sets

| Class                                          | Categories                                  |
| ---------------------------------------------- | ------------------------------------------- |
| `IntProperty`                                  | `Access`, `Numeric`, `Integer`, `UnitSpec`  |
| `FloatProperty`                                | `Access`, `Numeric`, `UnitSpec`             |
| `Vec2Property`, `Vec3Property`, `Vec4Property` | `Access`, `Numeric`, `Vector`, `UnitSpec`   |
| `QuatProperty`                                 | `Access`, `Numeric`, `Vector`, `Quaternion` |
| `Mat4Property`                                 | `Access`                                    |
| `BoolProperty`                                 | `Access`                                    |
| `StringProperty`, `ReportProperty`             | `Access`, `Text`                            |
| `EnumProperty`                                 | `Access`, `Enum`                            |
| `FlagProperty`                                 | `Access`, `Enum`, `Bitfield`                |
| `ListProperty`                                 | `Access`, `Elements`                        |
| `StringSetProperty`                            | `Access`, `StringSet`                       |
| `FloatArrayProperty`, `ArrayBufferProperty`    | `Access`, `Buffer`                          |
| `Curve1DProperty`                              | `Access`, `Curve`                           |

- `IntProperty` keeps `UnitSpec` because it carries `baseUnit = displayUnit = "none"` today
  (`number.ts:234`) and `ui.ts:240` formats ints through `units.buildString`.
- Each class is a declaration of its set, its type tag and a value type:

  ```ts
  class FloatProperty extends ToolPropertyBase<number, "float", typeof FloatProperty.categories> {
    static readonly type = "float";
    static categories = [Access, Numeric, UnitSpec] as const;
    declare access: Access;
    declare numeric: Numeric;
    declare units: UnitSpec;
    constructor(value = 0, options?: OptionsOf<typeof FloatProperty.categories>) { … }
  }
  ```

### Type tags and the `ToolProperty` union

- `ToolPropertyBase<VALUE, TYPE extends string, C>` is the class. It declares
  `static categories: readonly CategoryClass[]`, because a subclass's `as const` tuple does
  not extend a base typed as `[Access]`. `type` is a readonly
  instance field mirroring the class's `static type`, so it discriminates at the type
  level.
- `ToolProperty` becomes a type alias: the union of the seventeen built-ins. A test of
  `prop.type` against `"float"` narrows it to `FloatProperty`.
- `ToolPropertyBase<unknown, string>` cannot be a member of that union. `string` includes
  `"float"`, so the test would leave the base class in, and `prop.numeric` would not compile
  (checked with `tsgo`).
- A property that may be a consumer's, such as `rdef.prop`, is typed `ToolPropertyBase`. It
  narrows with `has()`, with `instanceof`, or with `isBuiltin(prop)`, a type guard that
  returns `prop is ToolProperty`. A consumer that wants tags of its own to narrow declares its
  own union.
- The union lives in one module beside the class list nstructjs registers, so a class
  cannot be registered without being in the union.
- Internal constraints that mean "any property" — `PropertySlots`, `DataPath`'s
  property parameter, `Elements.template` — are written against `ToolPropertyBase`, not
  the union; the union is for narrowing at use sites.
- The runtime class is renamed, but its STRUCT name stays `ToolProperty`: nstructjs takes
  the name from the script, not the class, so every `abstract(ToolProperty)` in a STRUCT
  script and every file on disk is unaffected.

- `EnumProperty` and `FlagProperty` take their definition as the value-side argument:
  `new EnumProperty(initial, { enum: { A: 0, B: 1 }, uiNames: … })`, since the
  definition is `Enum`'s fields and the options object is where fields go.
- `ToolPropertyIF` is deleted in stage 1: whatever `ToolProperty` still needs from it
  moves into `ToolProperty`, and `flag` can be an accessor from that stage on.
  `toolprop_abstract.ts` then holds only `PropTypes`, `PropFlags` and `PropSubTypes`, and
  is deleted with the last of them in stage 5.
- Deleted by the end: `NumProperty`, `_NumberPropertyBase`, `FloatPropertyBase`,
  `VecPropertyBase`, `StringPropertyBase`, `EnumPropertyBase`, `allprops.ts`, `PropTypes`,
  `PropFlags`, `PropSubTypes`, `setPropTypes`, `customPropertyTypes`, `PropClasses`,
  `ToolProperty.register`, `ToolProperty.getClass`, `ToolProperty.internalRegister`,
  `PROP_TYPE_ID`, `subtype`, the `setXXX` setters, `TYPE extends number` (replaced by
  `TYPE extends string`), `defaultRadix`/`defaultDecimalPlaces` as module `var`s (they become `Numeric.defaults`),
  `SliderDefaults` in `widgets/numslider/defaults.ts`.
- `registerPropertyStruct` and `DataAPI.propertyStruct` take a string tag, so `Curve1D`
  registers under `"curve"`.
- `getTempProp` (`controller_base.ts:67`) keeps a ring of scratch properties per type id and
  builds them through `getClass`. It takes the class instead (`prop.constructor`) and keys
  its rings by it.
- A consumer's custom property becomes `extends ToolPropertyBase<X, "myapp.thing">`,
  declares `static categories` (or inherits `[Access]`) and no longer calls
  `ToolProperty.register`. Its tag is any string; dotted with the app's name by
  convention, since nothing checks uniqueness across consumers. A consumer that
  needs its own facts — fairmotion's `TPropFlags` bits — writes its own `Category`
  subclass and lists it; its persistence is the consumer's own STRUCT, as it is today.
  fairmotion's module augmentations of `ToolProperty<T, TYPE>` and
  `EnumPropertyBase<TYPE, VALUE>` are rewritten against the new generics in its local
  migration plan.

### `has()`

```ts
has<K extends C[number]>(c: K): this is ToolPropertyBase<ValueOf<K>, string> & WithMember<K>;
```

- One signature, written against the class's `C` (the `static categories` tuple).
  Verified with `tsgo` on a scratch model: `PropertySlots` still accepts a
  `FloatProperty`, so `ToolOp<{ a: FloatProperty }>` and `getInputs()` are unaffected;
  `fp.has(Vector)` on a `FloatProperty` is a type error, as intended.
- Value narrowing comes from the first `has()`. After `p.has(Numeric) && p.has(Vector)`
  the member `vector` is present but `getValue()` is still `number | VectorLike`; a site
  that needs the vector type narrows on `has(Vector)` first.
- Runtime: `this.constructor.categories.includes(c)`.
- The 20 bitmask sites become `has(Numeric)`, `has(Vector)`, `has(Enum)`; equality and
  `instanceof` sites become `has(Integer)` and the like. `prop instanceof IntProperty` at
  `ui_base_datapath.ts:304` and `instanceof EnumPropertyBase` at `theme_editor.ts:1185`
  are the first two.

### Serialization

- Unchanged on disk. The base STRUCT keeps its version-2 fields, each written through an
  expression that reads the category that now owns it, and `loadSTRUCT` unpacks them.
  Concrete STRUCTs keep `data` and whatever they add today.
- The base script is written for every class, including those without the category, such as
  `BoolProperty`. Each expression therefore falls back to a private `structDefaults` table that
  holds the value the base class writes today.
- nstructjs assigns every field it reads to the instance. `loadSTRUCT` moves each value into
  its category, deletes the field from the instance, and puts the string tag back in `type`,
  which the reader has overwritten with the old id. `loadJSON` ignores `type`.

  ```
  range : array(float) | this.numeric?.range ?? structDefaults.range;
  flag  : int          | this.packFlags();
  type  : int          | this.legacyTypeId();

  decimalPlacesSet : bool          | this.numeric.explicit.has("decimalPlaces");
  _given           : array(string) | Array.from(this.enum.given);
  ```

- `decimalPlacesSet` is written by `FloatProperty` and the three vector classes, which list
  it in their own scripts once `FloatPropertyBase` is gone. On load, `true` adds
  `"decimalPlaces"` to `explicit` and `false` removes it. A file or JSON object without the
  field leaves `explicit` as it was, which is what `loadJSON` does today.
- `_given` fills `Enum.given`. When a file has no `_given`, the rebuild that
  `EnumPropertyBase.loadSTRUCT` does today moves over unchanged.
- The vector classes also keep writing `hasUniformSlider`, `descriptions` and `iconmap`.
- `slideSpeed` and `sliderDisplayExp` are only in `_NumberPropertyBase`'s script today, so
  `Int`, `Float` and the three vector classes list both in theirs. The string classes list
  `multiLineIdleTimeout` and `richTextFormat`.
- Stages 2 and 3 are gated on a fixture test written in stage 1: one saved property of each
  class, in binary and in JSON, with every field set away from its default. Each must load,
  and must write the same bytes as before.
- `tests/floatSavedDecimalPlaces.test.ts`, `tests/enumSavedDescriptions.test.ts` and
  `tests/sliderDecimalPlaces.test.ts` cover these fields, including files saved before they
  existed. They are ported to the new constructors and keep their expected results.

- `type : int` stays in the file. `legacyTypeId()` maps a built-in's string tag to the
  old `PropTypes` value through a private table that outlives `PropTypes` itself, and
  writes `0` for a consumer class, whose old id was allocated at runtime and was never
  stable across runs anyway. Reading ignores the field; the class is known from the STRUCT
  name.
- The private table keeps the old key names (`INT`, `FLOAT`, …), because `DataPathSetOp`'s
  `destType` input is declared as an enum over it and its definition is saved with the
  tool. The op writes `prop.legacyTypeId()` to `destType` and skips the write when the id
  is `0`, which is not in the enum. The test for a flag at `controller_ops.ts:357` compares
  with the table's `FLAG`.

- `packFlags()` derives the old bits from `Access` and the `ui` fields; `unpackFlags()`
  does the reverse. Until stage 4 the `flag` accessor does both, through `packAccess` and
  `unpackAccess` in `props/access.ts`, and the STRUCT script needs no expression for it. Bits a
  consumer added above path.ux's (`TPropFlags`) pass through untouched in a `flag` field the
  consumer's own category reads.
- `toJSON`/`loadJSON` follow the same rule.
- `TOOLPROP_SCHEMA_VERSION` stays 2. `datapath-walker.mjs` is updated to read through the
  categories, and `gen:paths` output is diffed against a pre-change generation in the
  stage that moves the fields.

### Copying

- `copyTo(target)` writes into the target's existing category objects, because
  `getPropOverride` copies onto an instance that is already in use. `copy()` makes a new
  instance and calls it.
- Three results differ from today, and the record lists each under **Semantic changes**:
  - `decimalPlaces`, `stepIsRelative` and `radix` survive a copy. Today they fall back to
    the default, although `decimalPlacesSet` is copied, so a tool input set to two decimal
    places rounds its slider to four.
  - An enum's UI names, descriptions and icons are copied. Today the copy shares those
    objects with the original, so an edit to one shows in the other.
  - `decimalPlaces` passed to `Container.slider` wins over the property. Today a bound slider
    replaces it with the property's value.

### The builder

- `DataPath`'s methods are grouped by category in `controller_base.ts`, each a one-line
  assignment into the category (`this.data.numeric.range = [min, max]`).
- `DataPath` gains the property's category set as a type parameter, so `st.string(…)`
  does not offer `.range()`. `DataStruct.float()` and its siblings already return a
  `DataPath` typed by value; they are changed to return one typed by class.
  `DataPathToolProperty` is deleted.
- Method names stay: `range`, `step`, `decimalPlaces`, `baseUnit`, `displayUnit`, `unit`,
  `noUnits`, `editAsBaseUnit`, `simpleSlider`, `rollerSlider`, `checkStrip`, `readOnly`,
  `noUndo`, `icons`, `descriptions`, `uiNames`, and the rest. `customGetSet`,
  `customPropCallback` and `fullSaveUndo` keep setting `DataFlags` and stop touching the
  property. A consumer's ~380 builder calls compile unchanged unless the method was on
  the wrong kind of path.

### Widgets

- A widget that reads property configuration holds category instances: `NumSlider` has
  `numeric: Numeric`, `integer?: Integer`, `units: UnitSpec`. `loadNumConstraints` becomes
  one merge per declared category: `this.numeric.merge(prop.numeric)` takes the
  property's value for every field not in `this.numeric.explicit`.
- A widget's category fields are accessors that add the field to `explicit` on assignment, so
  `sliderImpl`'s `ret.decimalPlaces = n` becomes `ret.numeric.decimalPlaces = n` and is a choice.
- An attribute is read again after each merge and is not added to `explicit`. It wins over the
  property and over a value set by code.
- `UIBase` declares none of these members, because the slider with a text box forwards them with
  getters, which TypeScript refuses over a declared field. The shared code in
  `core/base/ui_base_numeric.ts` takes a `NumberWidget`.
- `elem.range`, `elem.isInt`, `elem.step` and the rest go. `ui_textbox.ts`'s by-hand
  attribute reads, `container_prop.ts`'s widget choice, `dropbox.ts:310`, `ui.ts:240`,
  `ui_widgets2.ts`, `markdown_provider.ts`, `theme_editor.ts:1175–1185` and the
  `controller.ts` colour writes all move to `has()` and category fields.

### Migration record

- `documentation/migrations/property-categories.md`, opened in stage 1, closed in stage 8. Surfaces: `api`, `modules`, `behaviour`, `dom` (attribute vocabulary is unchanged;
  widget public fields are not). Not `struct`: the format is unchanged, and the record
  says so in **Save files** so a consumer does not go looking.
- Searches: `\.decimalPlaces\s*=`, `getTempProp\(`, `decimalPlacesSet`, `givenDescriptions`, `registerPropertyStruct`,
  `PropTypes\.`, `PropFlags\.`, `PropSubTypes`, `PROP_TYPE_ID`,
  `ToolProperty\.register\(`, `getClass\(`, `setPropTypes\(`, `\.subtype\b`,
  `\.flag\s*(=|&|\|)`, `super\(\s*PropTypes`, `Property\(\s*$` (a multi-line
  constructor), `new (Int|Float|Vec[234]|Quat|String|Bool|Enum|Flag|List|StringSet|FloatArray|ArrayBuffer|Mat4|Report|Curve1D)Property\(`,
  `\.set(Range|Step|UIName|Description|Unit|BaseUnit|DisplayUnit|Flag|Icon|UIRange|DecimalPlaces|Radix|SliderDisplayExp|ExpRate|SlideSpeed|ReadOnly|Realtime|Optional)\(`,
  `NumberConstraints`, `loadNumConstraints`, `\.isInt\b`, `_NumberPropertyBase`,
  `NumProperty\b`, `VecPropertyBase`, `EnumPropertyBase`, `StringPropertyBase`,
  `ToolPropertyIF`, `DataPathToolProperty`, `isVecProperty`, `ToolPropertyTypes`,
  `interface ToolProperty<`, `extends ToolProperty<`, `declare module .*toolprop`,
  `SliderDefaults`.
- The constructor search matches every construction, single-argument ones included; the
  record says a one-argument call is unaffected and the search is for finding the rest.
  Run against the consumers, the positional forms it must find include fairmotion
  `transform.ts:143,149` and `toolprops.ts:416,493,590,695,790,989`, and webgl-app-framework
  `transform_ops.ts:175`, `lib_api.ts:1133`, `textureGen.ts:6–10`.
- The barrel fixture (`tests/fixtures/barrel-surface.json`) lists most of the deleted
  names, so `barrelSurface.test.ts` fails on the stage that deletes each; the fixture is
  regenerated in that stage with `UPDATE_BARREL_FIXTURE=1` after the diff is read, and
  the same diff is the record's **Barrel delta** at closing.
- Every file this plan deletes is in `path-controller`, so the **Module delta** depends on
  `module-diff` reading the submodule (`migration-records.md`, Surfaces).

## Repositories and landing

- The property, controller and units code lives in `scripts/path-controller`, a submodule.
  Widgets, containers, menus and the theme editor live in path.ux.
- A stage is defined at the path.ux level: one or more path-controller commits, then the
  path.ux commit that bumps the gitlink and adapts the path.ux side, landed together per
  the co-commit rule (`CLAUDE.md`, Submodule). The path.ux commit is what must be green
  under `typecheck`, `test` and `lint:check`; a path-controller commit is green under its
  own checks. A path-controller change that path.ux cannot compile against is not landed
  in path-controller's `master` until the path.ux side is ready to bump.
- `paint/`, `playwright/host/` and `tests/support/` are updated in every stage that
  touches something they use. `paint/` is the consumer-shaped typecheck.
- Every stage gate also runs:
  - `pnpm run uxmodel`, when the stage changes `paint/`, `scripts/uxmodel/` or
    `scripts/uxadapter/`;
  - `pnpm run test:tracked`, when it changes `toolsys/`, `pathwatch.ts` or a widget that
    runs tools, which every stage from 1 to 6 does.

## Stages

1. **Open the record; `Category`; `Access`; the base constructor.** `ToolPropertyIF`
   deleted, its remaining members moved into `ToolProperty`. `Category` base, `fields` tables, `readAttrs`, `explicit`,
   `merge`, `copy`; `static categories` on `ToolProperty` defaulting to `[Access]`;
   `has()`; `OptionsOf`. `Access` as the first category with `flag` an accessor over it
   (`packFlags`/`unpackFlags`), so every existing `flag` reader still works. The base
   constructor becomes `(options?)`; every subclass's `super(...)` call is rewritten to
   pass an options object while its own public signature is untouched. `customPropTypeBase`
   bumped to 18. The record opened with front matter and stubs. The saved-file fixture test
   from Serialization is written first, against the classes as they are before this stage.
2. **Numeric categories.** `Numeric`, `Integer`, `Vector`, `Quaternion`, `UnitSpec`; fields
   off the base, written through STRUCT expressions; `_NumberPropertyBase`,
   `NumProperty`, `FloatPropertyBase`, `VecPropertyBase`, `allprops.ts` deleted;
   `Int`/`Float`/`Vec2`/`Vec3`/`Vec4`/`Quat`/`Mat4` public constructors converted;
   `decimalPlacesSet` kept through `explicit`.
   path.ux side: `loadNumConstraints` becomes the merge; the sliders in
   `widgets/numslider/` and `TextBox` hold category instances; `slider_round.ts`,
   `container_prop.ts`, `ui.ts`, `ui_widgets2.ts`, `theme_base_types.ts:79`,
   `theme_editor.ts:1188`, `markdown_provider.ts`, `datapath-walker.mjs` read through
   categories; `gen:paths`
   output diffed. Constructor calls converted in `paint/ops/`, `scripts/` and `tests/`.
   Gate: `floatSavedDecimalPlaces` and `sliderDecimalPlaces` tests. Barrel fixture
   regenerated.
3. **Remaining categories.** `Text`, `Enum`, `Bitfield`, `Elements`, `StringSet`,
   `Buffer`, `Curve`; `StringPropertyBase`, `EnumPropertyBase` deleted; remaining
   constructors converted, `Enum`/`Flag` taking their definition in the options object;
   `given` and `stripEnumReverseMapping` moved into `Enum`.
   path.ux side: `dropbox.ts`, `container_prop.ts` enum branches, `theme_editor.ts:1185`,
   the string widgets, and `propType()` in `uxadapter/terms.ts`, which reads `prop.values`
   and moves to `has(Enum)` with `PropLike` replaced by `ToolPropertyBase`. The enum readers in
   `container_enum.ts`, `AreaDocker.ts:433–449`, `ui_widgets.ts:1032`, `curve1d_api.ts:60` and
   `theme_base_types.ts:73–85` move too, as does `datapath-walker.mjs:64`, which reads
   `prop.values` untyped; `gen:paths` output is diffed again so that a lost `enumItems`
   shows. Gate:
   `enumSavedDescriptions`, `iconEnumDescription` and `toolprop_enum_reverse` tests.
   Barrel fixture regenerated.
4. **`PropFlags` and `subtype` removed.** `flag` accessor and `packFlags` stay (the STRUCT
   needs them) but no code reads bits: every reader on `Access` or a `ui` field, the three
   controller internals on `dpath.flag`, `LABEL`/`SELECT` gone; `subtype` replaced by
   `units.dimension === "color"`; `PropSubTypes` deleted from both files. In
   path-controller: `path_model.ts:181`, `tooldefaults.ts`, `toolmacro.ts`, `toolop.ts`,
   `toolregistry.ts`, `curve1d_bspline_ops.ts:40`, the `controller.ts` colour writes and
   the unused `:350,354` arguments. path.ux side: the enclosing-property tests in
   `ui_base_datapath.ts` and `container_prop.ts`, `ui_base.ts:328`, `container_menu.ts`,
   `container_widgets.ts`, `graph/socket.ts:102`, `nodeframe.ts:692`, `ui_curvewidget.ts`,
   `ui_lasttool.ts`, `ui_widgets.ts` and `theme_editor.ts:1036,1175–1183`. Tests:
   `modelhook/` (`text.test.ts` and `drag.test.ts` set property fields with `Object.assign`)
   and `paint/settings.test.ts`.
5. **`PropTypes` removed.** All bitmask and equality sites on `has()`; `PropTypes`,
   `setPropTypes`, `PropClasses`, `customPropertyTypes`, `register`, `getClass`,
   `internalRegister`, `PROP_TYPE_ID` deleted; `TYPE extends number` becomes the string
   tag, the class is renamed `ToolPropertyBase` and `ToolProperty` becomes the union;
   `legacyTypeId()` takes over the STRUCT's `type` field and `DataPathSetOp`'s
   `destType`; `property_structs.ts` keyed by string tag;
   `getTempProp` keyed by class; `ListProperty` constructed only
   from a template instance. `curveDatapath.test.ts` and `tooldefaults.test.ts`
   updated. The equality sites include `path_model.ts:185`,
   `curve1d_api.ts:245`, `nodeframe.ts:696`, `colorpicker/button.ts:421` and
   `colorpicker/picker.ts:326,367`. Before the stage closes, a search for
   `PropTypes|PropFlags|PropSubTypes` over `scripts`, `paint`, `playwright`, `tests` and
   `buildtools` (leaving out `paint/dist`) comes back empty, since a structural type can
   hide a reader from the typecheck. Barrel fixture regenerated.
6. **Builder.** `DataPath` typed by property class; methods rewritten as category
   assignments; `DataPathToolProperty` deleted; `setXXX` deleted from the property
   classes.
7. **Docs.** `toolprop.md`, `container.md`, `controller.md`, `toolsystem.md`, the
   `CLAUDE.md` ToolOp section's examples.
8. **Close the record; acceptance.** Prerequisite: `c91767d7`, the long-menu fix that
   `visualnovel` is pinned to, is on `master` with its test. It is independent of this plan
   and can land at any time before this stage. The record's prose written from the
   consumer's seat; `migration check` green. Acceptance: bump `visualnovel`'s gitlink through
   `migration plan`, write its local plan from the output alone, land it, and load a
   committed `vngen/work/graphs/*.json` written before the change. Anything the record
   failed to say goes back into the record before it closes.

## Status

- [x] Plan written
- [x] Pressure-tested; findings folded in below
- [x] Reviewed against `fb9c959a` on 2026-12-23; findings folded in below
- [ ] Prerequisite for stage 8: the long-menu fix `c91767d7` on `master`
- [x] Stage 1: record opened; `Category`; `Access`; base constructor
- [x] Stage 2: numeric categories
  - `UnitSpec.dimension` moves to stage 4, which replaces `subtype` with it.
  - The type check in `theme_base_types.ts` moves to stage 3, since its string and enum branches
    change there. `markdown_provider.ts` reads no property fields and needed nothing.
  - The setters stay on the base class until stage 6. One does nothing on a property without the
    category it writes to.
  - `ToolPropertyTypes`, the union of the built-ins, is in `props/builtin.ts` until stage 5.
- [x] Stage 3: remaining categories
  - `ListProperty` keeps its template as the first argument, before the value, since an element cannot
    be made without it.
  - `Buffer`, `Curve` and `Bitfield` have no fields. They are there for `has()`.
  - `PropLike` in `uxadapter/terms.ts` became `ToolProperty`, which stage 5 renames.
  - `uxadapter/snapshot.ts`, `paint/uxmodel/gesture_probe.ts` and two test helpers also read
    `prop.values` through types of their own. The plan did not list them, and the typecheck did not find
    them.
  - `checkStrip` and `simpleSlider` in `controller_base.ts` still write flag bits, for stage 4.
- [x] Stage 4: `PropFlags`, `subtype` removed
  - The bits are in `props/flag_bits.ts`, which only the code that packs `flag` imports, and which the
    barrel does not export.
  - The helper for the enclosing property is `pathAccess(rdef)`, in `controller_abstract.ts`. It is a
    new barrel name. `IconCheck` and the curve widget use it too, where they read one property
    before.
  - `flag` stays as a constructor option, for the bits an app adds.
  - The vector panel's call of a custom getter is gone, because the watcher's value already comes from
    that getter.
  - The sections of the docs that named the removed flags are rewritten here. Stage 7 keeps the rest.
  - A path with both `customGetSet` and `customPropCallback` reads a default and drops writes in
    `DataAPI.getValue` and `setValue`, because the copied property lacks the app's getter and setter.
    It did before this plan too, and it is not fixed here.
- [x] Stage 5: `PropTypes` removed
  - The number table is `props/type_ids.ts`, which the barrel does not export. `legacyTypeId()` is a
    function there, `savedTypeId(type)`, and not a method.
  - `type` is not a constructor option. It always comes from the class.
  - The table has an entry for every member of the union, which the typecheck enforces. A test lists the
    seventeen classes, because nothing holds the class list that nstructjs registers.
  - `Container.prop` chooses by category, so it builds a widget for an app's own class. It still refuses
    a quaternion, as it did.
  - The hash of an enum's items moved to `Enum.calcHash`, so that it works for an app's class.
  - `rdef.prop` can be a `DataList`, which has no `has`. `controller/item_props.ts` holds the two tests
    that allow for one.
- [x] Stage 6: builder
  - `noUnits`, `uniformSlider` and `getStep` went with the `setXXX` setters, because they too read or
    write a category that most properties lack. `private`, `saveLastValue`, `ignoreLastValue`,
    `isColor` and the `addXXX` methods of an enum stay.
  - `DataPath`'s new parameter is the class of the property, and not its category set. The methods state
    the category they need as the type of `this`, so one on the wrong kind of path is a type error and
    is still offered by the editor.
  - Such a method throws where nothing checks the types. Before this stage it did nothing.
  - A variable that can hold either of two kinds of path has none of the category methods, because
    TypeScript asks for both types at once.
  - The sections of the docs that named the setters are rewritten here.
- [x] Stage 7: docs
  - `toolprop.md` is rewritten: making a property, the classes and their categories, `access`, and a
    property class and a category of an app's own. The other files needed corrections, and
    `NodeEditor.md` did too.
  - The TypeScript examples in `toolprop.md`, in `toolsystem.md` § Tool Properties and in the ToolOp
    section of `CLAUDE.md` were typechecked and run once. No test keeps them.
  - The `CLAUDE.md` example of a tool that extends another did not compile, and now does.
    `Tool1.tooldef()` needs the return type `ToolDef`.
- [x] Stage 8: record closed; `visualnovel` acceptance
  - The long-menu fix is on `master`.
  - An agent with no knowledge of this plan updated `visualnovel` from the output of `migration plan`.
    Its typecheck, tests, lint and build pass. Its changes are not committed there yet.
  - Nine graph files from its sample projects load, and the old and the new code write the same bytes
    for each. A saved library group loads too.
  - The app was run on a copy of a sample project. A layout in the old format, a saved layout applied
    again, a layout with an unknown editor, one that cannot be read, a cancelled pick and the dropdown
    of a form all work.
  - What the record failed to say is now in it. `new EnumProperty(value, items)` compiles where the
    items are a `Record<string, string>`, `setFlag` also cleared `saveLastValue`, and an app's plugins
    are affected. A search for the plain name `ToolProperty` was missing.
  - `pre-epoch.md` is corrected in three places: the format of a saved layout, code that destroys the old
    screen after `loadFile`, and a modal pushed without a pointer.

## Pressure test

A fresh-context review returned seventeen findings. What each changed:

1. The review said STRUCT version 3 would break every committed gengraph file in a VN
   project because `@vn/gengraph` validates before `migrateSTRUCT` can run. That part is
   wrong: `migrate.ts:43` runs `migrateJSON` first, and it reaches nested properties. What
   stands: the plan's list of what persists property STRUCTs named two things that are
   never serialized and missed the eight that are. Fixed by enumerating the carriers in
   Context, and — for the reasons in Decisions rather than for gengraph — by not changing
   the on-disk format in this plan.
2. One version bump for three STRUCT-changing stages would have produced indistinguishable
   intermediate files. Moot under (1).
3. `migrateSTRUCT` has two shapes (binary post-order on the object, JSON pre-read on raw
   JSON) and the abstract-list design left the reconcile rule for a mismatched category
   list undefined. Moot under (1); recorded here so the format-change plan that follows
   knows both.
4. Stage 1 could not be green: `ToolPropertyIF`'s own `flag` field shadows an accessor,
   and every non-numeric subclass still called `super()` positionally for two stages.
   Fixed: `ToolPropertyIF` folds in at stage 1; the base constructor takes `(options?)`
   from stage 1 and every `super()` call is rewritten then, with public signatures
   converting per stage.
5. `has(Numeric)` cannot express scalar-versus-vector, which three sites need. Fixed:
   `has(Numeric) && !has(Vector)`, and the `QUAT` inconsistency resolved and recorded.
6. Two `has()` signatures; stacked narrows do not refine the value; `readAttrs` typed
   `Partial<this>` in a static. Fixed: one signature, narrowing order stated, static
   return type corrected. The review verified with `tsgo` that ToolOp's typed inputs
   survive.
7. `fields[].attr` as a name could not express `range` ↔ `min`/`max` or `integer` ↔
   membership, and `merge` had no way to see programmatic sets. Fixed: `attrs` is a
   reader; membership is read by the widget; `explicit` is filled by accessors as well as
   by `readAttrs`.
8. fairmotion's module augmentations and flag bits, webgl-app-framework's legacy struct
   name map. Fixed: in Context, in the searches, and consumer categories described.
9. The constructor search false-positived on vector literals and missed multi-line calls
   and positional `super()`. Fixed: searches added, the record told to say what the
   searches are for.
10. `ListProperty` stores a template instance, not a type id. Fixed: `Elements.template`.
11. Seventeen classes, not twelve; `Curve1D`, `Bool`, `Mat4`, `Report` missing; `Int`
    without `Units` contradicted the code. Fixed: a row per class.
12. Three of the four "doubtful" flags are live and already have a home on `DataFlags`.
    Fixed: they move to `dpath.flag`; only `SELECT` and `LABEL` are deleted.
13. The `register` collision was not fixed by anything in stage 1. Fixed: bump to 18.
14. Dependency on `migration-records.md` unstated; its request for a signature-diff
    decision unanswered; barrel fixture failures per stage unplanned. Fixed: ordering
    stated, no signature diff, fixture regenerated per deleting stage.
15. Category struct names would have been file content from the first write; a consumer
    subclass with no `static categories` would have had no `access`. First moot under (1);
    second fixed by the base declaring `[Access]`.
16. The colour-units stage was speculative and contradicted the Decisions. Cut to a
    follow-up plan; `dimension` stays as a plain field so `subtype` can still go.
17. Count and reader-list corrections, `theme_editor.ts:1185` in stage 3, `allprops.ts`
    absorbed, `datapath-walker.mjs` handled. Fixed throughout.

## Review against the code, 2026-12-23

The plan was three months old and 678 commits behind. A second review checked it against
`fb9c959a`. What changed:

1. Two saved fields had been added since, `decimalPlacesSet` and `_given`, and assigning
   category fields directly would have lost both facts. `explicit` now covers a property's
   fields as well as a widget's, and `Enum` has `given`.
2. `Vector` had no place for the per-component `descriptions` and `icons` that
   `VecPropertyBase` keeps. Added.
3. `PropTypes` is used as data in `property_structs.ts`, `DataPathSetOp.destType` and
   `uxadapter/terms.ts`. Each has a replacement and a stage.
4. Stages 2 to 5 name the readers added since, and stage 5 ends with a search.
5. `USE_BASE_UNDO`'s counterpart on `DataFlags` is called `USE_FULL_UNDO`, and
   `USE_CUSTOM_PROP_GETTER`'s readers already use `DataFlags`. Corrected.
6. `visualnovel` is pinned to a fix that is not on `master`. Made a prerequisite of stage 8.
7. `example/` was deleted. `paint/` and `playwright/host/` replace it, and the stage gates
   include `uxmodel` and `test:tracked`.
8. Line references were brought up to date. The site counts in Context (20 bitmask tests, 77
   other type tests, 38 setter calls) and the consumer counts were not recounted. Stage 5's
   search is what decides completeness.

## Second pressure test, 2026-12-23

A fresh-context review attacked the revised design. What each finding changed:

1. The `ToolProperty` union did not narrow with `ToolPropertyBase<unknown, string>` in it. The
   union now holds the built-ins only, and `isBuiltin()` reaches it from the base class.
2. The STRUCT expressions threw for a class without the category, and the reader would have
   overwritten the string tag. Both are handled in Serialization, with a byte-for-byte test.
3. `slideSpeed`, `sliderDisplayExp`, `richTextFormat` and `multiLineIdleTimeout` would have
   dropped out of saved files. Each has a place.
4. Copying, direct assignment of `decimalPlaces`, and a slider's own `decimalPlaces` argument
   all behave differently after this plan. Each is now written down for the record.
5. `getTempProp` was a fourth use of the type ids as data. It is keyed by class.
6. `Units` clashed with a barrel export. The category is `UnitSpec`.
7. Readers that no stage named were added to stages 2 to 5.
