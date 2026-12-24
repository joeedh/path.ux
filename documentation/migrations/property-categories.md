```json
{
  "name"    : "property-categories",
  "plan"    : "documentation/plans/property-categories.md",
  "status"  : "open",
  "surfaces": ["api", "modules", "behaviour", "dom"],
  "searches": [
    "\\.decimalPlaces\\s*=",
    "getTempProp\\(",
    "decimalPlacesSet",
    "givenDescriptions",
    "registerPropertyStruct",
    "PropTypes\\.",
    "PropFlags\\.",
    "PropSubTypes",
    "PROP_TYPE_ID",
    "ToolProperty\\.register\\(",
    "getClass\\(",
    "setPropTypes\\(",
    "\\.subtype\\b",
    "\\.flag\\s*(=|&|\\|)",
    "super\\(\\s*PropTypes",
    "Property\\(\\s*$",
    "new (Int|Float|Vec[234]|Quat|String|Bool|Enum|Flag|List|StringSet|FloatArray|ArrayBuffer|Mat4|Report|Curve1D)Property\\(",
    "\\.set(Range|Step|UIName|Description|Unit|BaseUnit|DisplayUnit|Flag|Icon|UIRange|DecimalPlaces|Radix|SliderDisplayExp|ExpRate|SlideSpeed|ReadOnly|Realtime|Optional)\\(",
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
    "interface ToolProperty<",
    "extends ToolProperty\\b",
    "declare module .*toolprop",
    "SliderDefaults"
  ],
  "shims"   : []
}
```

# Property categories

What a `ToolProperty` is moves out of flag bits, type ids and loose fields into _categories_: small
objects the property owns, such as `prop.access`. This record is open. It describes the changes that
have landed so far, and most of its searches are for changes still to come.

## Barrel delta

Filled in when the record closes.

## Module delta

Filled in when the record closes.

## What changed

The `ToolProperty` constructor takes one options object in place of its seven arguments. This affects a
class of your own that extends `ToolProperty` directly. The built-in classes, and the bases such as
`EnumPropertyBase`, still take the arguments they did.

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
class ThingProperty extends ToolProperty<Thing> {
  constructor(
    value?: Thing,
    apiname?: string,
    uiname?: string,
    description?: string,
    flag?: number
  ) {
    super({ type: THING, apiname, uiname, description, flag });
  }
}
```

`type` may be left out by a class that was passed to `ToolProperty.register`, which gave it a
`PROP_TYPE_ID`.

Every property has `access`, with one boolean for each of the flags that say what may be done with it.
`flag` still works and gives the same bits, but it is now an accessor over `access`. Bits above
path.ux's own are kept as they are.

| Flag bit          | Field                       |
| ----------------- | --------------------------- |
| `READ_ONLY`       | `access.readOnly`           |
| `PRIVATE`         | `access.private`            |
| `OPTIONAL`        | `access.optional`           |
| `SAVE_LAST_VALUE` | `access.saveLastValue`      |
| `NO_DEFAULT`      | `access.noDefault`          |
| `NO_UNDO`         | `access.undo`, inverted     |
| `NO_REALTIME`     | `access.realtime`, inverted |

`ToolProperty` has a third type parameter, the class's categories. A module augmentation of the class
has to declare the same parameters:

```ts
// OLD
interface ToolProperty<T, TYPE> {}

// NEW
interface ToolProperty<T, TYPE, C> {}
```

`ToolPropertyIF` and the other classes of `toolprop_abstract` whose names end in `PropertyIF` are
deleted. `ToolProperty` is the base class.

## Mechanical rewrites

- `super(TYPE, undefined, apiname, uiname, description, flag, icon)` →
  `super({ type: TYPE, apiname, uiname, description, flag, icon })`, in a class that extends
  `ToolProperty` directly.

## Semantic changes

- `super(TYPE)` compiles unchanged when `TYPE` is `any`, and the argument is then ignored. The property
  gets its class's `PROP_TYPE_ID`, so a class that was never registered ends up with no type. Rewrite it
  as `super({ type: TYPE })`.
- The first id that `ToolProperty.register` gives out is `1 << 18`. It was `1 << 17`, which is also
  `PropTypes.ARRAY_BUFFER`. Code that wrote an id down as a number has to change; code that reads
  `PROP_TYPE_ID` does not.
- A subclass must not declare `flag` as a field of its own. That hides the accessor, and `access` no
  longer follows it.
- A `StringSetProperty` read from a file now goes through the base class's `loadSTRUCT`, as the other
  classes do. A name that was never set loads as `undefined`, where it used to load as the text
  `"undefined"`.

## Save files

The format does not change. Old files load, and a property writes the bytes it wrote before.

## Compatibility

No shims.

## Validation

- The app's own typecheck. It finds the constructor calls, except where the argument is `any` or the
  file is JavaScript.
