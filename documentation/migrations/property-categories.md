```json
{
  "name"    : "property-categories",
  "plan"    : "documentation/plans/property-categories.md",
  "status"  : "closed",
  "surfaces": ["api", "modules", "behaviour", "dom"],
  "searches": [
    "\\.decimalPlaces\\s*=",
    "getTempProp\\(",
    "decimalPlacesSet",
    "givenDescriptions",
    "\\.(ui_value_names|iconmap2?)\\b",
    "\\b[pP]rop\\??\\.(values|keys|descriptions)\\b",
    "\\.multiLine(IdleTimeout)?\\b",
    "\\.richTextFormat\\b",
    "\\.hasDescription\\(",
    "registerPropertyStruct",
    "PropTypes\\.",
    "PropFlags\\.",
    "PropSubTypes",
    "PROP_TYPE_ID",
    "\\bToolProperty\\b",
    "getClass\\(",
    "setPropTypes\\(",
    "\\.subtype\\b",
    "\\.flag\\s*(=|&|\\|)",
    "super\\(\\s*PropTypes",
    "new [A-Za-z0-9_.]*Property\\(\\s*$",
    "new (Int|Float|Vec[234]|Quat|String|Bool|Enum|Flag|List|StringSet|FloatArray|ArrayBuffer|Mat4|Report|Curve1D)Property\\(",
    "\\.set(Range|Step|RelativeStep|UIName|Description|Unit|BaseUnit|DisplayUnit|Flag|Icon2?|UIRange|DecimalPlaces|Radix|SliderDisplayExp|ExpRate|SlideSpeed|ReadOnly|Realtime|Optional|Multiline|RichText|IdleTimeout|IsColor)\\(",
    "Property\\(.*\\)\\.(noUnits|uniformSlider)\\(",
    "\\.getStep\\(",
    "\\b_[gs]etValue\\b",
    "\\bDataPath<",
    "NumberConstraints",
    "loadNumConstraints",
    "\\.isInt\\b",
    "_NumberPropertyBase",
    "NumProperty\\b",
    "VecPropertyBase",
    "EnumPropertyBase",
    "StringPropertyBase",
    "PropertyIF\\b",
    "DataPathToolProperty",
    "isVecProperty",
    "ToolPropertyTypes",
    "declare module .*toolprop",
    "SliderDefaults",
    "isNumProperty",
    "default(Radix|DecimalPlaces)\\b",
    "FloatConstrinats|IntegerConstraints",
    "toolsys/allprops",
    "\\.(range|uiRange|step|stepIsRelative|expRate|slideSpeed|radix|baseUnit|displayUnit|editAsBaseUnit)\\s*="
  ],
  "shims"   : []
}
```

# Property categories

What a property is moves out of flag bits, type ids and loose fields into _categories_: small
objects the property owns, such as `prop.access`. An app is affected if it makes properties, reads their
fields, or defines a property class of its own. The app's typecheck finds most of the places to change.
[Semantic changes](#semantic-changes) lists the ones it cannot find.

The searches are in the `json` block at the top of this file, and `migration.mjs manifest` prints them.
Most of what the ones for `.flag`, `.step =` and `prop.values` find is unrelated code.

## Barrel delta

```text
Values added:
  Access
  Bitfield
  Buffer
  Category
  Curve
  Elements
  Enum
  Integer
  Numeric
  Quaternion
  StringSet
  Text
  ToolPropertyBase
  UnitSpec
  Vector
  isBuiltin
  pathAccess

Types added:
  Access
  Bitfield
  Buffer
  Category
  CategoryClass
  Curve
  Elements
  Enum
  EnumDefinition
  FieldsOf
  Integer
  Numeric
  OptionsOf
  PropertyOptions
  Quaternion
  StringSet
  StringSetDefinition
  Text
  ToolPropertyBase
  UnitSpec
  Vector

Values removed:
  EnumPropertyBase
  FloatConstrinats
  IntegerConstraints
  NumProperty
  NumberConstraints
  NumberConstraintsBase
  PropClasses
  PropFlags
  PropSubTypes
  PropTypes
  SliderDefaults
  StringPropertyBase
  ToolProperty
  VecPropertyBase
  _NumberPropertyBase
  customPropertyTypes
  defaultDecimalPlaces
  defaultRadix
  isNumProperty
  isVecProperty
  setPropTypes
  toolprop_abstract

Types removed:
  DataPathToolProperty
  EnumPropertyBase
  FloatConstraint
  IntegerConstraint
  NumProperty
  NumPropertyTypes
  NumberConstraint
  NumberConstraintBase
  PropTypes
  StringPropertyBase
  StringPropertyTypes
  ToolPropertyTypes
  VecPropertyBase
  VecPropertyTypes
  _NumberPropertyBase
```

- The new classes named after a kind of property, from `Access` to `Vector`, are the categories. They
  are passed to `prop.has`. `Category` is their base class, for a category of an app's own.
- `ToolPropertyBase` is the old class `ToolProperty`. `ToolProperty` keeps its type meaning only.
- `isBuiltin(prop)` says whether a property is of one of path.ux's own classes.
- `pathAccess(rdef)` says whether a resolved path is read-only and whether a write to it can be undone.
- `PropertyOptions` and `OptionsOf` type a constructor's options, and `EnumDefinition` and
  `StringSetDefinition` type the items in them. `FieldsOf` and `CategoryClass` are for code that
  is generic over categories.
- What replaces each removed name is under [What changed](#what-changed) and
  [Mechanical rewrites](#mechanical-rewrites).
- `Text` is also the name of a DOM class. A file that uses both has to rename one in its import.

## Module delta

```text
Deleted:
  scripts/path-controller/toolsys/allprops.ts
  scripts/path-controller/toolsys/toolprop_abstract.ts
```

- Import the property classes from `toolsys/toolprop.ts` or the barrel in place of `allprops.ts`.
- Nothing replaces the interfaces of `toolprop_abstract.ts`. Use `ToolPropertyBase`.

## What changed

The class `ToolProperty` is renamed to `ToolPropertyBase`, and its constructor takes one options object
in place of its seven arguments. This affects a class of your own that extends it directly. The
constructors of the built-in classes changed too, as [Numbers](#numbers) and
[Strings, enums and the rest](#strings-enums-and-the-rest) say.

```ts
// OLD
class ThingProperty extends ToolProperty<Thing> {
  constructor(
    value?: Thing,
    apiname?: string,
    uiname?: string,
    description?: string,
    flag?: number
  ) {
    super(THING, undefined, apiname, uiname, description, flag);
  }
}

// NEW
class ThingProperty extends ToolPropertyBase<Thing, "myapp.thing"> {
  static readonly type = "myapp.thing";

  constructor(
    value?: Thing,
    apiname?: string,
    uiname?: string,
    description?: string,
    flag?: number
  ) {
    super({ apiname, uiname, description, flag });
  }
}
```

The next section says what `type` is.

### Types

`PropTypes` is deleted. `prop.type` is now a string, which each class declares as `static type`:

| Old                                     | New                             |
| --------------------------------------- | ------------------------------- |
| `PropTypes.INT`, `FLOAT`                | `"int"`, `"float"`              |
| `PropTypes.STRING`, `REPORT`            | `"string"`, `"report"`          |
| `PropTypes.BOOL`                        | `"bool"`                        |
| `PropTypes.ENUM`, `FLAG`                | `"enum"`, `"flag"`              |
| `PropTypes.VEC2`, `VEC3`, `VEC4`        | `"vec2"`, `"vec3"`, `"vec4"`    |
| `PropTypes.QUAT`, `MATRIX4`             | `"quat"`, `"mat4"`              |
| `PropTypes.PROPLIST`, `STRSET`          | `"list"`, `"stringSet"`         |
| `PropTypes.FLOAT_ARRAY`, `ARRAY_BUFFER` | `"floatArray"`, `"arrayBuffer"` |
| `PropTypes.CURVE`                       | `"curve"`                       |

- Prefer `prop.has(Category)` where one test covers several types. It works for an app's own classes as
  well.
- `ToolProperty` is now a type and has no value. It is the union of path.ux's own classes, which was
  called `ToolPropertyTypes`, and a test of `type` narrows it to one of them.
- A property that can be of an app's class is typed `ToolPropertyBase`. That includes `prop` in what
  `api.resolvePath` returns, which was a `ToolPropertyTypes`. Narrow it with `has`, with
  `instanceof`, or with the new `isBuiltin(prop)`, which gives a `ToolProperty`.
- A class of your own is no longer registered. `ToolProperty.register`, `internalRegister`, `getClass`,
  `PropClasses`, `customPropertyTypes` and `setPropTypes` are deleted. Start the type with your app's
  name, because nothing checks that two are different.
- `toolsys/toolprop_abstract.ts` is deleted.

Every property has `access`, with one boolean for each of the flags that say what may be done with it.
`PropFlags` is deleted, and nothing in path.ux reads a bit of `flag`. These are the fields that replace
the bits:

| Flag bit          | Field                       |
| ----------------- | --------------------------- |
| `READ_ONLY`       | `access.readOnly`           |
| `PRIVATE`         | `access.private`            |
| `OPTIONAL`        | `access.optional`           |
| `SAVE_LAST_VALUE` | `access.saveLastValue`      |
| `NO_DEFAULT`      | `access.noDefault`          |
| `NO_UNDO`         | `access.undo`, inverted     |
| `NO_REALTIME`     | `access.realtime`, inverted |

The bits that say how a widget shows a value went to the `ui` of the other categories, as
[Mechanical rewrites](#mechanical-rewrites) lists.

`prop.flag` is still there, because a file holds these facts as one number. It is an accessor over the
categories, and it keeps the bits an app has added above path.ux's own, which end at `1 << 21`. The
constructor option `flag` is for those bits.

`USE_CUSTOM_GETSET`, `USE_CUSTOM_PROP_GETTER` and `USE_BASE_UNDO` were set by `DataPath` on its
property as well as on itself. They are now only on the path, as `USE_CUSTOM_GETSET`,
`USE_CUSTOM_PROP_GETTER` and `USE_FULL_UNDO` in `DataFlags`.

`subtype` and `PropSubTypes` are deleted. A property that is a color has `units.dimension` set to
`"color"`, which `isColor()`, `.color3()` and `.color4()` still do.

`pathAccess(rdef)` is new. It takes what `api.resolvePath` returned and gives `readOnly` and `undo` for
it. Where the path continues past a property, as `brush.falloff.active.deg` does past a curve, it
counts that property as well.

`ToolPropertyBase` has a third type parameter, the class's categories. A module augmentation of the class
has to use the new name and declare the same parameters:

```ts
// OLD
interface ToolProperty<T, TYPE> {}

// NEW
interface ToolPropertyBase<T, TYPE, C> {}
```

`ToolPropertyIF` and the other classes of `toolprop_abstract` whose names end in `PropertyIF` are
deleted. `ToolPropertyBase` is the base class.

### Numbers

The fields of a number are no longer on every property. They are in the categories of the properties
that have them, and `prop.has(Numeric)` says whether one does:

| Category     | Member       | On                                    |
| ------------ | ------------ | ------------------------------------- |
| `Numeric`    | `numeric`    | `Int`, `Float`, `Vec2`–`Vec4`, `Quat` |
| `Integer`    | `integer`    | `Int`                                 |
| `Vector`     | `vector`     | `Vec2`–`Vec4`, `Quat`                 |
| `Quaternion` | `quaternion` | `Quat`                                |
| `UnitSpec`   | `units`      | `Int`, `Float`, `Vec2`–`Vec4`         |

- A category has `explicit`, the set of the fields that were assigned on it. Defaults and values read
  from a file are not in it. `prop.numeric.explicit.has("decimalPlaces")` replaces
  `decimalPlacesSet`.
- `numeric.ui` and `units.ui` hold what a widget needs to know to show the value.
- The constructors of the number, vector, quaternion and matrix properties take `(value, options)`.
  The options are `apiname`, `uiname`, `description`, `icon` and the fields of the class's categories,
  which include those of `access`: `new FloatProperty(1, { range: [0, 5], base: "meter", readOnly: true })`.
  A call with only a value is unaffected.
- `NumProperty`, `_NumberPropertyBase`, `FloatPropertyBase`, `VecPropertyBase`, `isNumProperty`,
  `isVecProperty` and the `NumberConstraints` sets are deleted, and so is `toolsys/allprops.ts`.

### Strings, enums and the rest

The other built-in classes keep their fields in categories too:

| Category    | Member      | On                          | Holds                                                                      |
| ----------- | ----------- | --------------------------- | -------------------------------------------------------------------------- |
| `Text`      | `text`      | `String`, `Report`          | `richTextFormat`, `idleTimeout`                                            |
| `Enum`      | `enum`      | `Enum`, `Flag`              | `values`, `keys`, `uiNames`, `descriptions`, `given`, `icons`, `icons2`    |
| `Bitfield`  | `bitfield`  | `Flag`                      | nothing; it says that the value is any number of the enum's items, as bits |
| `StringSet` | `stringSet` | `StringSet`                 | `values`, `uiNames`, `descriptions`, `icons`, `icons2`                     |
| `Elements`  | `elements`  | `List`                      | `template`, the property that a new element is a copy of                   |
| `Buffer`    | `buffer`    | `FloatArray`, `ArrayBuffer` | nothing                                                                    |
| `Curve`     | `curve`     | `Curve1D`                   | nothing                                                                    |

- `prop.has(Enum)` is true of a flag property as well. Test `prop.has(Bitfield)` first, or both, where
  the two differ.
- `text.ui` has `multiline` and `richText`, and `enum.ui` has `useIcons` and `checkboxes`.
- The constructors take `(value, options)`, and the items of an enum are in the options:

  ```ts
  // OLD
  new EnumProperty(Mode.DRAW, Mode, "mode", "Mode").addIcons({ DRAW: Icons.DRAW });

  // NEW
  new EnumProperty(Mode.DRAW, { enum: Mode, uiname: "Mode", icons: { DRAW: Icons.DRAW } });
  ```

  `uiNames`, `descriptions`, `icons` and `icons2` can be given there. The items can also be a list of
  keys, as before.

- `ListProperty` still takes its template first, then the value and the options. The template is a
  property. It can no longer be a class or a type id.
- `addIcons`, `addIcons2`, `addUINames`, `addDescriptions`, `updateDefinition` and `dynamicMeta` still
  work.
- `EnumPropertyBase` and `StringPropertyBase` are deleted. A class that extended one extends
  `EnumProperty` or `StringProperty`, or `ToolPropertyBase` with `static categories`.

### Setters

The setters of a property are deleted: every method named `setXXX` except `setValue` and a list's
`setListItem`, and also `noUnits`, `uniformSlider` and `getStep`. Give the options to the constructor, or
assign the field.

```ts
// OLD
new FloatProperty(25).setRange(1, 500).noUnits().saveLastValue();

// NEW
new FloatProperty(25, { range: [1, 500], base: "none", display: "none" });
```

`private`, `saveLastValue`, `ignoreLastValue` and the `isColor` of a `Vec3Property` or `Vec4Property`
still work. A tool input saves its last value unless it is told not to, so `saveLastValue()` is rarely
needed.

### The builder of a data path

The methods of `DataPath` keep their names and arguments, and a chain such as
`st.float(…).range(0, 1).noUnits()` needs no change. The types are stricter:

- A method compiles only on a path to a property that has what the method sets. `st.string(…).range(0, 1)`
  is an error. So is `noUndo` on a list, where it never had an effect.
- `DataPath` has a fourth type parameter, the class of the property, and `dpath.data` is of that class.
  `st.float(…).data` is a `FloatProperty`, so a cast there can go.
- `DataPath` with that parameter left out is a path to anything. A function that takes one and calls
  `range` on it has to say more: `DataPath<CTX, number, unknown, FloatProperty>`.
- A variable that can hold either of two kinds of path, as after `flag ? st.float(…) : st.int(…)`, has none
  of these methods. Call them on each path before they meet.
- `dynamicMeta` gives its callback the property as its own class, and `fromToolProp` gives the callbacks
  of `customGetSet` the property's value type.
- `DataPathToolProperty` is deleted. Use `ToolPropertyBase` or the property's class.

### Widgets that show a number

A slider, a `TextBox` and a `VectorPanel` hold categories of their own: `numeric`, `units`, and
`integer` when they show whole numbers. The loose fields are gone from them and from `UIBase`. A widget
takes from its property every field that was not assigned on the widget, and the attributes (`min`,
`max`, `step`, `baseUnit` and the rest) go on top.

## Mechanical rewrites

- `prop.flag & PropFlags.X` and `prop.flag |= PropFlags.X` → the field in the table under
  [What changed](#what-changed), such as `prop.access.readOnly` and `prop.access.readOnly = true`. For a
  bit that says how a widget shows a value, see the table below.
- A `flag` argument of path.ux's bits → options: `new IntProperty(0, { flag: PropFlags.PRIVATE })` →
  `new IntProperty(0, { private: true })`. The rewrites below keep `flag` for an app's own bits.
- `rdef.prop.flag & PropFlags.USE_CUSTOM_GETSET` → `rdef.dpath.flag & DataFlags.USE_CUSTOM_GETSET`, and
  `prop.flag & PropFlags.USE_BASE_UNDO` → `rdef.dpath.flag & DataFlags.USE_FULL_UNDO`.
- `prop.subtype = PropSubTypes.COLOR` → `prop.units.dimension = "color"`, and a test of `prop.subtype`
  → `prop.units.dimension === "color"`, on a property that has `units`.
- `class X extends ToolProperty<V>` → `class X extends ToolPropertyBase<V, "myapp.x">`, with
  `static readonly type = "myapp.x"` in place of `static PROP_TYPE_ID` and of the call to
  `ToolProperty.register(X)`.
- `super(TYPE, undefined, apiname, uiname, description, flag, icon)` →
  `super({ apiname, uiname, description, flag, icon })`, in a class that extends the base class
  directly.
- `ToolProperty` as a value or as the type of any property → `ToolPropertyBase`. Examples are
  `prop instanceof ToolProperty`, `ToolProperty.makeUIName(name)` and `Record<string, ToolProperty>`.
  Leave it as it is in an nstructjs script, such as `abstract(ToolProperty)`, because the struct keeps its name.
- `ToolPropertyTypes` → `ToolProperty`.
- `prop.type === PropTypes.INT` → `prop.type === "int"`, and so on by the table under
  [Types](#types). On a `ToolPropertyBase` that test does not narrow, so use `prop.has(Numeric)` and
  its like where the code goes on to read a category.
- `prop.type & (PropTypes.ENUM | PropTypes.FLAG)` → `prop.has(Enum)`, and
  `prop.type === PropTypes.ENUM` → `prop.has(Enum) && !prop.has(Bitfield)`.
- `prop.type & (PropTypes.VEC2 | PropTypes.VEC3 | PropTypes.VEC4)` → `prop.has(Vector)`, which is true
  of a quaternion too.
- `prop.type & (PropTypes.INT | PropTypes.FLOAT)` → `prop.has(Numeric) && !prop.has(Vector)`.
- `getTempProp(prop.type)` → `getTempProp(prop.constructor)`, or a class by name.
- `registerPropertyStruct(PropTypes.CURVE, …)` and `api.propertyStruct(PropTypes.CURVE)` → the same
  with `"curve"`. `getVecClass` takes the string as well.
- `new ListProperty(PropTypes.FLOAT)` and `new ListProperty(FloatProperty)` →
  `new ListProperty(new FloatProperty())`.
- `new FloatProperty(value, apiname, uiname, description, flag)` →
  `new FloatProperty(value, { apiname, uiname, description, flag })`, and the same for `Int`, `Vec2`,
  `Vec3`, `Vec4`, `Quat` and `Mat4`.
- `new StringProperty(value, apiname, uiname, description, flag)` →
  `new StringProperty(value, { apiname, uiname, description, flag })`, and the same for `Report`,
  `Bool`, `FloatArray`, `ArrayBuffer` and `Curve1D`.
- `new EnumProperty(value, items, apiname, uiname, description, flag)` →
  `new EnumProperty(value, { enum: items, apiname, uiname, description, flag })`, and the same for
  `Flag`.
- `new ListProperty(template, value, uiname)` → `new ListProperty(template, value, { uiname })`.
- `new StringSetProperty(value, strings)` → `new StringSetProperty(value, { values: strings })`.
- `prop instanceof EnumPropertyBase` → `prop.has(Enum)`; `prop instanceof StringPropertyBase` →
  `prop.has(Text)`.
- A chain of setters on a new property → options. The option has the name of the field:

  | Old                                                  | Option                                      |
  | ---------------------------------------------------- | ------------------------------------------- |
  | `setRange(a, b)`, `setUIRange(a, b)`                 | `range: [a, b]`, `uiRange: [a, b]`          |
  | `setStep(s)`                                         | `step: s`                                   |
  | `setRelativeStep(s)`                                 | `step: s, stepIsRelative: true`             |
  | `setExpRate`, `setSlideSpeed`, `setSliderDisplayExp` | `expRate`, `slideSpeed`, `sliderDisplayExp` |
  | `setDecimalPlaces(n)`, `setRadix(r)`                 | `decimalPlaces: n`, `radix: r`              |
  | `setBaseUnit(u)`, `setDisplayUnit(u)`                | `base: u`, `display: u`                     |
  | `setUnit(u)`                                         | `base: u, display: u`                       |
  | `noUnits()`                                          | `base: "none", display: "none"`             |
  | `setIsColor()`                                       | `dimension: "color"`                        |
  | `setUIName(s)`, `setDescription(s)`                  | `uiname: s`, `description: s`               |
  | `setIcon(i)`, `setIcon2(i)`                          | `icon: i`, `icon2: i`                       |
  | `setReadOnly()`                                      | `readOnly: true, saveLastValue: false`      |
  | `setOptional()`, `setRealtime(false)`                | `optional: true`, `realtime: false`         |
  | `setIdleTimeout(ms)`                                 | `idleTimeout: ms`                           |
  | `setFlag(bits)`                                      | `flag: bits, saveLastValue: false`          |

- `setFlag(bits)` replaced every bit, so it also turned off `saveLastValue`, which is on by default. The
  option `flag` leaves it on. `setFlag(bits, true)` kept the other bits, so for that call the option
  `flag: bits` is enough. A bit of path.ux's own becomes its option, such as `undo: false` for `NO_UNDO`.
- `uniformSlider()`, `setMultiline(true)` and `setRichText("markdown")` have no option. Assign
  `prop.numeric.ui.uniformSlider = true`, `prop.text.ui.multiline = true`, or
  `prop.text.ui.richText = true` and `prop.text.richTextFormat = "markdown"`.
- A setter on a property that exists → the field of its category, as `prop.numeric.range = [0, 1]` for
  `setRange(0, 1)` and `prop.units.assign({ base: u, display: u })` for `setUnit(u)`. The next table and the
  one under [What changed](#what-changed) say where each field is.
- On a property that has the category:

  | Old                                                                                                             | New                                                            |
  | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
  | `prop.range`, `uiRange`, `step`, `stepIsRelative`, `expRate`, `slideSpeed`, `sliderDisplayExp`, `decimalPlaces` | `prop.numeric.range` and so on                                 |
  | `prop.decimalPlacesSet`                                                                                         | `prop.numeric.explicit.has("decimalPlaces")`                   |
  | `prop.radix`                                                                                                    | `prop.integer.radix`                                           |
  | `prop.baseUnit`, `prop.displayUnit`                                                                             | `prop.units.base`, `prop.units.display`                        |
  | `prop.hasUniformSlider`                                                                                         | `prop.numeric.ui.uniformSlider`                                |
  | `SIMPLE_SLIDER`, `FORCE_ROLLER_SLIDER` in `prop.flag`                                                           | `prop.numeric.ui.sliderStyle`                                  |
  | `EDIT_AS_BASE_UNIT` in `prop.flag`                                                                              | `prop.units.ui.editAsBaseUnit`                                 |
  | `prop.descriptions`, `prop.icons` of a vector                                                                   | `prop.vector.descriptions`, `prop.vector.icons`                |
  | `prop.values`, `prop.keys`, `prop.descriptions` of an enum or a flag                                            | `prop.enum.values`, `prop.enum.keys`, `prop.enum.descriptions` |
  | `prop.ui_value_names`                                                                                           | `prop.enum.uiNames`                                            |
  | `prop.iconmap`, `prop.iconmap2`                                                                                 | `prop.enum.icons`, `prop.enum.icons2`                          |
  | `prop.givenDescriptions`, `prop.hasDescription(key)`                                                            | `prop.enum.given`, `prop.enum.hasDescription(key)`             |
  | `USE_ICONS`, `FORCE_ENUM_CHECKBOXES` in `prop.flag`                                                             | `prop.enum.ui.useIcons`, `prop.enum.ui.checkboxes`             |
  | the same maps of a string set                                                                                   | `prop.stringSet.values` and so on                              |
  | `prop.multiLine`, or `MULTILINE_STRING` in `prop.flag`                                                          | `prop.text.ui.multiline`                                       |
  | `RICH_TEXT_STRING` in `prop.flag`                                                                               | `prop.text.ui.richText`                                        |
  | `prop.multiLineIdleTimeout`                                                                                     | `prop.text.idleTimeout`                                        |
  | `prop.richTextFormat`                                                                                           | `prop.text.richTextFormat`                                     |
  | `prop.prop` of a list                                                                                           | `prop.elements.template`                                       |

- On a slider, a `TextBox` or a `VectorPanel`: `widget.range` → `widget.numeric.range`, and the same for
  the other fields of the first row; `widget.baseUnit` → `widget.units.base`; `widget.displayUnit` →
  `widget.units.display`; `widget.editAsBaseUnit` → `widget.units.ui.editAsBaseUnit`;
  `widget.isInt = true` → `widget.integer = new Integer()`; `widget.radix` → `widget.integer.radix`.
- `isNumProperty(prop)` → `prop.has(Numeric)`; `isVecProperty(prop)` → `prop.has(Vector)`. The `prop` of
  a resolved path can be a `DataList`, which has no `has`, so test `prop instanceof ToolPropertyBase`
  first there.
- `prop instanceof NumProperty` → `prop.has(Numeric)`.
- A loop over `NumberConstraints` that copies fields from one object to another →
  `to.numeric.merge(from.numeric)`, or `copyTo` to take everything.

## Semantic changes

- `super(TYPE)` compiles unchanged when `TYPE` is `any`, and the argument is then ignored. A class that
  does not declare `static type` has the type `""`.
- A bit test of a string gives 0 and reports nothing: `prop.type & 8` is false for every property where
  `prop` is typed `any` or in JavaScript. A comparison with a number that was written down is false too.
- A subclass has the type of the class it extends, unless it declares one.
- `Container.prop` builds a widget for a property class of your own by its categories: a slider for
  `Numeric`, a text box for `Text`, a menu for `Enum`. It used to throw.
- A temporary property, which a path with `customPropCallback` hands out, is of the property's own
  class. It used to be of the class registered for its type, so a subclass lost what it had added. Its
  constructor has to work with no arguments.
- A subclass must not declare `flag` as a field of its own. That hides the accessor, and `access` no
  longer follows it.
- A `StringSetProperty` read from a file now goes through the base class's `loadSTRUCT`, as the other
  classes do. A name that was never set loads as `undefined`, where it used to load as the text
  `"undefined"`.
- `decimalPlaces`, `stepIsRelative` and `radix` survive a copy. They used to fall back to the default,
  so a tool input set to two places had a slider that rounded to four.
- Assigning `decimalPlaces` on a property now counts as choosing it, so a slider bound to that property
  rounds what it writes. Only `setDecimalPlaces` did before. Code that copies the fields of one property
  to another by hand should use `merge` or `copyTo`, which do not add choices.
- A value assigned on a widget wins over the property's, and so does `decimalPlaces` given to
  `Container.slider`. The property's value used to replace them.
- Assign a range whole. After `widget.numeric.range[0] = 1` the widget has not chosen a range, and the
  next update brings back the property's.
- A slider reads its `baseUnit` and `displayUnit` attributes, which it used to parse as numbers.
  `stepIsRelative="true"` and an empty `integer` attribute are read too.
- The first component of a vector is clamped to the range when it is written by path, as the others
  were. The components of a quaternion are clamped if its range was set, and have descriptions of their
  own.
- In JavaScript, or on a path typed `any`, a builder method throws on a property that lacks its category,
  as `range` does on a string. It used to set a field that nothing read.
- A unit or a range given to a string property as an option is dropped.
- `dpath.data._getValue` and `_setValue`, which held the methods that `customGetSet` replaced, are gone.
- `setDefaultRadix` and `setDefaultDecimalPlaces` are gone, with the variables they set. There is no
  app-wide default; give the property a value.
- A text box with no property shows a number to four places, where it used to show three.
- A `VectorPanel` follows a later change of its property's constraints.
- A property class of your own whose STRUCT script has a field named `range`, `step`, `radix`, `baseUnit`
  or the like has that field moved into the category when it loads, and dropped if the class lacks the
  category. List `Numeric` or `UnitSpec` in `static categories` and read the field there.
- `toolprop.NumProperty` and `toolprop._NumberPropertyBase` are no longer registered structs. No file
  holds an instance of either, but a table that maps old struct names to them needs a new target.
- The second argument of a constructor is no longer the items or the `apiname`. `new EnumProperty(0, Mode)`
  runs and gives an enum with no items, so its menu is empty and nothing is reported. The typecheck
  misses this in JavaScript, where `Mode` is typed `any`, and where it has an index signature, as a
  `Record<string, string>` does. Look at every `new EnumProperty(` and `new FlagProperty(`.
- An app that hands the property classes to plugins passes this change on to them. In a plugin written for the
  old classes, a setter throws, and a name, a flag or enum items given by position are ignored without
  an error. A plugin that gives only a value is unaffected. Decide whether the app's plugin api needs a
  new version.
- A read of a field that moved, such as `prop.values`, gives `undefined` where the property is typed
  `any` or by a structural type of your own. Nothing is reported, so use the searches.
- A copy of an enum or a flag property has names, descriptions and icons of its own. The copy used to
  share them with the original, so that a change to one showed on the other.
- A string set read from a file has a name for every string. It used to have none.
- A property that sets the `USE_CUSTOM_GETSET` bit itself, so that the data API calls its `getValue`
  and `setValue`, is now read and written as an ordinary field. Call `customGetSet` on its `DataPath`,
  or set `DataFlags.USE_CUSTOM_GETSET` in `dpath.flag`.
- `prop.subtype = 1` still runs in JavaScript or on a value typed `any`, and does nothing.
- `LABEL` and `SELECT` are gone with `PropFlags`. Nothing read them.
- `DataStruct.vectorList` no longer has its last parameter, `subtype`, which it ignored.
- An icon checkbox (`IconCheck`) bound below a property marked `noUndo` leaves no undo step. It used to
  leave one.
- A string below a read-only property gets a label from `Container.prop`, as a read-only string does.
- The path catalogue, `api-paths.json`, gives `decimalPlaces` and `step` only for numbers.

## Save files

The format does not change. Old files load, and a property writes the bytes it wrote before. `flag`
and `subtype` are still in the file, and the categories are read from them. `type` is still a number
there. A class of your own writes 0, where it used to write the id it was given in that run. Nothing
reads the number back: the class is known from the struct's name.

## Compatibility

No shims.

## Validation

- The app's own typecheck. It finds the constructor calls and the fields that moved, except where the
  value is `any` or the file is JavaScript.
- The searches for `.range =` and its neighbours find assignments on a widget typed `any`. Such an
  assignment still runs and does nothing.
- Drag a slider and type in a text box, for one property with `decimalPlaces`, one with units and one
  integer.
