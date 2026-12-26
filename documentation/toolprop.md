<!-- toc -->

- [Tool Properties](#tool-properties)
  - [Making a property](#making-a-property)
  - [The classes](#the-classes)
  - [Categories](#categories)
    - [Testing what a property is](#testing-what-a-property-is)
    - [Changing a category](#changing-a-category)
  - [Access](#access)
  - [Values](#values)
    - [The items of an enum](#the-items-of-an-enum)
  - [A property class of your own](#a-property-class-of-your-own)
    - [A category of your own](#a-category-of-your-own)
  - [Save files](#save-files)
    - [Files from before version 3](#files-from-before-version-3)

<!-- regenerate with pnpm markdown-toc -->

<!-- tocstop -->

# Tool Properties

A tool property holds a value and describes it: what type it is, what it is called, and what a widget
needs in order to show it. path.ux uses properties in three places:

- The inputs and outputs of a `ToolOp` are properties. See [toolsystem.md](toolsystem.md).
- The data API describes each member of the model with one. See [controller.md](controller.md).
- A node graph holds the default value of a socket in one. See [NodeEditor.md](NodeEditor.md).

The classes are in `scripts/path-controller/toolsys/props/`, and `path.ux` exports them.

## Making a property

A constructor takes the value and then an object of options. Both can be left out.

```ts
import { EnumProperty, FloatProperty, Vec3Property } from "path.ux";

enum Mode {
  DRAW,
  ERASE,
}

const radius = new FloatProperty(25, {
  uiname     : "Radius",
  description: "Size of the brush",
  range      : [1, 500],
  uiRange    : [1, 100],
  step       : 0.5,
  base       : "pixel",
  display    : "pixel",
});
const mode = new EnumProperty(Mode.DRAW, {
  enum        : Mode,
  descriptions: { DRAW: "Add paint", ERASE: "Take paint away" },
});
const color = new Vec3Property([1, 0.5, 0], { dimension: "color", saveLastValue: false });
```

- Every class takes `apiname`, `uiname`, `description`, `icon`, `icon2` and `flag`. The data API and
  `ToolOp` fill in `apiname`. `flag` is for [bits of your own](#save-files).
- The other options are the fields of the class's [categories](#categories), so an option has the same
  name as the field it sets.
- `ListProperty` takes a property first, which each new element is a copy of:
  `new ListProperty(new FloatProperty(), [1, 2, 3])`.
- The presentation hints in a category's `ui` are not options. Assign them:
  `prop.text.ui.multiline = true`.

## The classes

`type` is a string that names the class. Every class has the category `Access`, and the last column gives
the others.

| Class                                          | `type`                          | Value                           | Other categories                  |
| ---------------------------------------------- | ------------------------------- | ------------------------------- | --------------------------------- |
| `IntProperty`                                  | `"int"`                         | a whole number                  | `Numeric`, `Integer`, `UnitSpec`  |
| `FloatProperty`                                | `"float"`                       | a number                        | `Numeric`, `UnitSpec`             |
| `BoolProperty`                                 | `"bool"`                        | a boolean                       |                                   |
| `StringProperty`                               | `"string"`                      | a string                        | `Text`                            |
| `ReportProperty`                               | `"report"`                      | a string the user cannot edit   | `Text`                            |
| `EnumProperty`                                 | `"enum"`                        | the value of one item           | `Enum`                            |
| `FlagProperty`                                 | `"flag"`                        | the bits of any number of items | `Enum`, `Bitfield`                |
| `StringSetProperty`                            | `"stringSet"`                   | a set of strings                | `StringSet`                       |
| `Vec2Property`, `Vec3Property`, `Vec4Property` | `"vec2"`, `"vec3"`, `"vec4"`    | a vector                        | `Numeric`, `Vector`, `UnitSpec`   |
| `QuatProperty`                                 | `"quat"`                        | a `Quat`                        | `Numeric`, `Vector`, `Quaternion` |
| `Mat4Property`                                 | `"mat4"`                        | a `Matrix4`                     |                                   |
| `Curve1DProperty`                              | `"curve"`                       | a `Curve1D`                     | `Curve`                           |
| `ListProperty`                                 | `"list"`                        | a list of properties            | `Elements`                        |
| `FloatArrayProperty`, `ArrayBufferProperty`    | `"floatArray"`, `"arrayBuffer"` | raw data                        | `Buffer`                          |

## Categories

What a property is, beyond its value, is held in small objects called categories. A property owns one
object for each of its class's categories, under the name in the second column.

| Category     | Member       | Fields                                                                                                     | Hints in `ui`                  |
| ------------ | ------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `Access`     | `access`     | see [Access](#access)                                                                                      |                                |
| `Numeric`    | `numeric`    | `range`, `uiRange`, `step`, `stepIsRelative`, `expRate`, `slideSpeed`, `sliderDisplayExp`, `decimalPlaces` | `sliderStyle`, `uniformSlider` |
| `Integer`    | `integer`    | `radix`                                                                                                    |                                |
| `UnitSpec`   | `units`      | `base`, `display`, `dimension`                                                                             | `editAsBaseUnit`               |
| `Vector`     | `vector`     | `arity`, and `descriptions` and `icons` by component                                                       |                                |
| `Quaternion` | `quaternion` | none                                                                                                       |                                |
| `Text`       | `text`       | `richTextFormat`, `idleTimeout`                                                                            | `multiline`, `richText`        |
| `Enum`       | `enum`       | `values`, `keys`, `uiNames`, `descriptions`, `given`, `icons`, `icons2`                                    | `useIcons`, `checkboxes`       |
| `Bitfield`   | `bitfield`   | none                                                                                                       |                                |
| `StringSet`  | `stringSet`  | `values`, `uiNames`, `descriptions`, `icons`, `icons2`                                                     |                                |
| `Elements`   | `elements`   | `template`                                                                                                 |                                |
| `Buffer`     | `buffer`     | none                                                                                                       |                                |
| `Curve`      | `curve`      | none                                                                                                       |                                |

The doc comments of the fields say what each one means. What the `DataPath` methods set is explained in
[controller.md](controller.md#datapath-modifiers), and which widget each category gets is in
[container.md](container.md#prop--build-the-widget-the-property-asks-for).

### Testing what a property is

`prop.has(Category)` says whether a property has a category, and narrows the type of `prop` to one that
does:

```ts
import { Enum, Numeric, type ToolPropertyBase } from "path.ux";

function describe(prop: ToolPropertyBase): string {
  if (prop.has(Numeric)) {
    const [min, max] = prop.numeric.range;
    return `a number from ${min} to ${max}`;
  }
  if (prop.has(Enum)) {
    return `one of ${Object.keys(prop.enum.values).join(", ")}`;
  }
  return prop.getUIName();
}
```

- `has` works for an app's own classes, so prefer it where one test covers several classes.
- A flag property has `Enum` as well. Test `Bitfield` where the two differ.
- `ToolPropertyBase` is the base class, and the type of a property of any class. `ToolProperty` is a type
  only: the union of path.ux's own classes. A test of `prop.type` narrows a `ToolProperty` to one of
  them. `isBuiltin(prop)` says whether a `ToolPropertyBase` is one.
- `prop` in the result of `api.resolvePath` can be a `DataList`, which has no `has`. Test
  `prop instanceof ToolPropertyBase` first.

### Changing a category

Assign a field to change it, or call `assign` to change several:

```ts
import { FloatProperty } from "path.ux";

const length = new FloatProperty(1);
length.numeric.range = [0, 10];
length.numeric.ui.sliderStyle = "simple";
length.units.assign({ base: "meter", display: "foot" });
```

A category remembers which of its fields were chosen, and `explicit` is the set of their names. An
option, an assignment and `assign` each choose a field. A default and a value read from a file do not,
except that a file says whether `decimalPlaces` was chosen.

- `merge(from)` copies the fields that were not chosen here. A slider holds categories of its own and
  merges its property's into them, so a field that was assigned on the slider wins.
- `copyTo(target)` and `copy()` copy everything, and `load(values)` sets fields without choosing them.
- A slider rounds what it writes to `decimalPlaces` only if that field was chosen.
- Assign an array whole. `numeric.range[0] = 1` changes the range without choosing it.

## Access

Every property has `access`, which says what may be done with it:

| Field           | Default | Meaning                                                                                  |
| --------------- | ------- | ---------------------------------------------------------------------------------------- |
| `readOnly`      | `false` | Widgets show the value and do not change it.                                             |
| `private`       | `false` | The property is left out of the interface and out of a macro's inputs.                   |
| `optional`      | `false` | The value may be `undefined`, and the theme editor offers to clear it.                   |
| `undo`          | `true`  | A widget's edits go on the undo stack.                                                   |
| `saveLastValue` | `true`  | A tool input starts at the value it last ran with. A `ListProperty` starts with `false`. |
| `noDefault`     | `false` | A tool never starts this input at a remembered value.                                    |
| `realtime`      | `true`  | Widgets write during a drag or while text is typed, and not only at the end.             |

- `prop.private()` sets `private` and clears `saveLastValue`. `prop.ignoreLastValue()` clears
  `saveLastValue`. Both return the property.
- A data path can continue past a property, as `brush.falloff.active.deg` does past a curve.
  `pathAccess(rdef)` gives the `readOnly` and `undo` that hold for the whole path, where `rdef` is what
  `api.resolvePath` returned.

## Values

- `getValue()` returns the value. `setValue(value)` stores it, sets `wasSet` and fires `change`.
- `setValue` does not clamp to `numeric.range`. Sliders do, and so does a write of a number or of one
  component of a vector through a data path. The range `[0, 0]` clamps nothing.
- `on("change", cb)` calls `cb` with the new value, and `off("change", cb)` removes it. A callback's
  `this` is the property.
- `copy()` returns a new property with the same value, categories and callbacks. `copyTo(other)` writes
  them to one that exists.
- `equals(other)` compares the values of two properties of one class.

### The items of an enum

The option `enum` takes an object with the value of each key, a TypeScript enum, or a list of keys that
are their own values. The option `values` of a `StringSetProperty` takes its strings.

- An item has a name made from its key, as `FACE_SET` gives `Face Set`, until `uiNames` gives another.
- The value of the property can be given as a key or as a value.
- `updateDefinition(items)` replaces the items. One whose key was there before keeps its name and
  description.
- `dynamicMeta(cb)` keeps items up to date that are not known in advance. The property calls `cb` with
  itself before its items are used, and `cb` calls `updateDefinition`.

## A property class of your own

Extend `ToolPropertyBase`, and list the categories that say what the value is. `Access` must be one of
them. A widget is then picked by category, so the class below gets a slider from `Container.prop`:

```ts
import { Access, nstructjs, Numeric, ToolPropertyBase, type OptionsOf } from "path.ux";

const GAIN_CATEGORIES = [Access, Numeric] as const;

class GainProperty extends ToolPropertyBase<number, "myapp.gain", typeof GAIN_CATEGORIES> {
  static readonly type = "myapp.gain";
  static categories = GAIN_CATEGORIES;
  static categoryDefaults = { numeric: { range: [0, 2], step: 0.05 } };

  static STRUCT = nstructjs.inlineRegister(
    this,
    `
myapp.GainProperty {
  data : double;
}`
  );

  declare numeric: Numeric;

  constructor(value = 1, options?: OptionsOf<typeof GAIN_CATEGORIES>) {
    super(options);
    this.data = value;
  }

  setValue(value?: number) {
    this.data = value ?? 1;
    super.setValue(value);
  }

  copyTo(other: this) {
    super.copyTo(other);
    other.data = this.data;
  }

  equals(other: this) {
    return this.data === other.data;
  }
}
```

- Start `type` with your app's name. Nothing checks that two classes have different types.
- Declare the member of each category with `declare`. A plain field would hide the category.
- The constructor has to work with no arguments, because `copy` and nstructjs call it that way.
- Store the value in `setValue` before calling `super.setValue`, which fires `change`.
- Write `copyTo` and `equals`. The base class copies everything but the value, and its `equals` throws.
- `categoryDefaults` gives the class its own defaults. They do not count as chosen.
- The class is not registered anywhere but in nstructjs, and only a property that is saved needs that.
- The script lists only what the class adds, which here is the value. `ToolPropertyBase` saves the name, the
  icons and the [categories](#save-files).
- Do not name a field or a method `categories` or `appFlags`. The base class has accessors with those
  names, which a file is saved from and loaded into.

### A category of your own

A category is a class with a `key` and a table of its fields. Each field needs a `declare` line too.

```ts
import {
  Access,
  Category,
  nstructjs,
  ToolPropertyBase,
  type FieldsOf,
  type OptionsOf,
} from "path.ux";

class Audio extends Category<number> {
  static readonly key = "audio";
  static readonly fields: FieldsOf<Audio> = {
    channel: { type: "int", default: 0 },
    muted  : { type: "bool", default: false },
  };
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
myapp.Audio {
  channel : int;
  muted   : bool;
}`
  );

  declare channel: number;
  declare muted: boolean;
}

const LEVEL_CATEGORIES = [Access, Audio] as const;

class LevelProperty extends ToolPropertyBase<number, "myapp.level", typeof LEVEL_CATEGORIES> {
  static readonly type = "myapp.level";
  static categories = LEVEL_CATEGORIES;
  static STRUCT = nstructjs.inlineRegister(this, `myapp.LevelProperty { data : double; }`);
  declare audio: Audio;

  constructor(value = 0, options?: OptionsOf<typeof LEVEL_CATEGORIES>) {
    super(options);
    this.data = value;
  }
}

const left = new LevelProperty(0.5, { channel: 1, uiname: "Left" });
```

- The type parameter of `Category` is the type of value the category can be on. `prop.has(Audio)` narrows
  the value to it.
- path.ux does not know the category, so `Container.prop` builds no widget for this class.
- The category's struct script puts its fields in a file, under their own names. Its name starts with your
  app's, because struct names are global.
- A category without a script of its own is not saved, and has its defaults after a load. If it extends a
  category that has one, such as `Numeric`, a file holds the fields of that parent and not the new ones.

## Save files

nstructjs saves a property as the fields that every property has, an array with its categories, and then
what its own class adds. This is a `FloatProperty` as JSON, with some fields left out:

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

- The name of the struct says which class to load. `prop.type` is not in the file.
- `appFlags` holds the bits of `prop.flag` that are your app's own, from `1 << 22` up. The other bits of
  `prop.flag` are `access` and the hints in `ui`, which a file has in the categories.
- The name of a field is the same in the file, except that `access.optional` is saved as `isOptional`.
- A table such as `enum.uiNames` is saved as an array of `EnumKeyPair`, each with a `key` and a `val`.
- `toJSON` and `loadJSON` are a separate form that has nothing to do with nstructjs. It holds the value and
  a few fields, with numbers for `type` and `flag`.

A class can change after a file was saved, and the file still loads:

- A category or a field that the file lacks has the default of the class, `categoryDefaults` included.
- A category that the class no longer has is dropped.
- A category with a struct that nstructjs does not know is dropped from a binary file, and is an error in
  JSON. Keep the old name working when you rename a category's struct.

### Files from before version 3

Older files have the fields of every category side by side in the property. They load, and are saved in the
new layout.

- Pass old JSON through `nstructjs.migrateJSON` before `readJSON` or `validateJSON`, or read it with the
  struct scripts of its own file. `readJSON` alone throws an error that names `migrateJSON`.
- Rename any `_structName` before calling `migrateJSON`. It skips a struct whose name it does not know, and
  every property inside that struct.
- A property class that overrides `loadSTRUCT` calls `super.loadSTRUCT(reader)`. Without that call, an old
  file gives the property its flags and none of its other categories:

```ts
loadSTRUCT(reader: StructReader<this>) {
  super.loadSTRUCT(reader);
  this.data = Math.max(this.data, 0);
}
```

- A property class that has a `migrateSTRUCT` of its own keeps a version number of its own for it.
  `schemaVersion` belongs to path.ux and is always the current one after a load.
