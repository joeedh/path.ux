import { Graph } from "../../scripts/graph/graph";
import { GroupDef, GroupNode } from "../../scripts/graph/group";
import { Node, registerNodeType, type NodeDef } from "../../scripts/graph/node";
import { FloatSocket } from "../../scripts/graph/sockets_std";
import { DataPathSetOp } from "../../scripts/path-controller/controller/controller_ops";
import { ToolMacro } from "../../scripts/path-controller/toolsys/toolmacro";
import { ToolOp } from "../../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../../scripts/path-controller/toolsys/toolstack";
import {
  Access,
  EnumProperty,
  FloatProperty,
  IntProperty,
  ListProperty,
  Numeric,
  type OptionsOf,
  StringProperty,
  ToolPropertyBase,
  Vec3Property,
} from "../../scripts/path-controller/toolsys/toolprop";
import * as nstructjs from "../../scripts/path-controller/util/nstructjs";

// What holds properties in a file, and property classes of the kinds an app writes. The version 2
// fixture was written by these builders, so a change to one no longer matches the file

type AnyProperty = ToolPropertyBase<any>;

/** Something a file holds, how to build it, and the properties to look for after a load. */
export interface Carrier {
  cls: new () => object;
  build: () => object | Promise<object>;
  properties: (loaded: object) => Record<string, AnyProperty>;
  /** What a load gives back, for a class that does not get everything. */
  keeps?: readonly string[];
}

const NUMBER = [Access, Numeric] as const;

/** What the app classes below share. */
class AppNumber extends ToolPropertyBase<number, "carrier.number", typeof NUMBER> {
  static readonly type = "carrier.number";
  static categories = NUMBER;
  declare numeric: Numeric;

  constructor(value = 0, options?: OptionsOf<typeof NUMBER>) {
    super(options);
    this.data = value;
  }
}

/** Saves its value, and leaves its categories to the base class. */
export class PlainNumberProperty extends AppNumber {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
carrier.PlainNumberProperty {
  data : double;
}`
  );
}

/** Reads the fields before the base class does, as fairmotion and webgl-app-framework do. */
export class ReadsFirstProperty extends AppNumber {
  static STRUCT =
    nstructjs.inherit(this, ToolPropertyBase, "carrier.ReadsFirstProperty") +
    "  data : double;\n}\n";

  loadSTRUCT(reader: nstructjs.StructReader<this>): void {
    reader(this);
    super.loadSTRUCT(reader);
  }
}
nstructjs.register(ReadsFirstProperty);

/** Never lets the base class load, as `DataRefProperty` in webgl-app-framework does. */
export class NoSuperProperty extends AppNumber {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
carrier.NoSuperProperty {
  data : double;
}`
  );

  loadSTRUCT(reader: nstructjs.StructReader<this>): void {
    reader(this);
  }
}

/** A category that extends a built-in one and has no struct. */
class Gain extends Numeric {}

const GAIN = [Access, Gain] as const;

export class SubCategoryProperty extends ToolPropertyBase<number, "carrier.gain", typeof GAIN> {
  static readonly type = "carrier.gain";
  static categories = GAIN;
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
carrier.SubCategoryProperty {
  data : double;
}`
  );
  declare numeric: Gain;

  constructor(value = 0, options?: OptionsOf<typeof GAIN>) {
    super(options);
    this.data = value;
  }
}

const PLAIN = [Access] as const;

/** Has a `range` that is not `numeric.range`. */
export class OwnRangeProperty extends ToolPropertyBase<number, "carrier.ownRange", typeof PLAIN> {
  static readonly type = "carrier.ownRange";
  static categories = PLAIN;
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
carrier.OwnRangeProperty {
  data  : double;
  range : array(double);
}`
  );
  range = [0, 0];

  constructor(value = 0, range = [0, 0]) {
    super();
    this.data = value;
    this.range = range;
  }
}

/** An object of an app that has properties, as a `simple` file holds it. */
export class PropertyHolder {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
carrier.PropertyHolder {
  properties : array(abstract(ToolProperty));
}`
  );
  properties: AnyProperty[] = [];
}

export function buildHolder(): PropertyHolder {
  const holder = new PropertyHolder();
  holder.properties = [
    new FloatProperty(1.5, { range: [0, 4], readOnly: true }),
    new EnumProperty("ONE", { enum: { ZERO: 0, ONE: 1 } }),
    new ReadsFirstProperty(3, { range: [1, 5] }),
  ];
  return holder;
}

/** Has a constructor that needs its argument, so it is made by `newSTRUCT`. */
export class NeedsArgumentProperty extends AppNumber {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
carrier.NeedsArgumentProperty {
  data : double;
}`
  );

  constructor(source: { value: number }, options?: OptionsOf<typeof NUMBER>) {
    super(source.value, options);
  }

  static newSTRUCT() {
    return new this({ value: 0 });
  }
}

class SavedFileTool extends ToolOp<{ size: FloatProperty; label: StringProperty }> {
  static tooldef() {
    return {
      toolpath: "carrier.tool",
      inputs: {
        size : new FloatProperty(1, { range: [0, 64], decimalPlaces: 2 }),
        label: new StringProperty("none", { idleTimeout: 750 }),
      },
      outputs : { made: new IntProperty(0) },
    };
  }
}
ToolOp.register(SavedFileTool);
for (const cls of [SavedFileTool, DataPathSetOp]) {
  ToolOp._regWithNstructjs(cls as never);
}

class SavedFileNode extends Node {
  static STRUCT = nstructjs.inlineRegister(this, `graph.SavedFileNode {}`);

  static override graphDef(): NodeDef {
    return {
      typeName: "SavedFileNode",
      inputs  : { a: new FloatSocket("in") },
      outputs : { out: new FloatSocket("out") },
      props: {
        amount: new FloatProperty(1, { range: [-4, 4], uiname: "Amount" }),
        kind  : new EnumProperty("ADD", { enum: { ADD: 0, MIX: 1 } }),
        place : new Vec3Property([1, 2, 3], { step: 0.25 }),
        sizes : new ListProperty(new IntProperty(1, { range: [0, 8] }), [2, 3]),
      },
    };
  }
}
registerNodeType(SavedFileNode);

/** The property an instance of the group changes, so a load has an override to keep. */
export const OVERRIDE = { definition: 2, instance: 3.5 };

export function buildGroup(): GroupDef {
  const def = new GroupDef();
  const inner = new SavedFileNode();
  inner.props.amount.setValue(OVERRIDE.definition);
  def.subgraph.add(inner);
  // a load names a socket that has no name to show, so these are given one
  const named = (uiname: string) => new FloatSocket("in").setUX((prop) => (prop.uiname = uiname));
  const input = def.declareInput("a", named("A"));
  const output = def.declareOutput("out", named("Out"));
  def.subgraph.connect(input, inner.inputs.a);
  def.subgraph.connect(inner.outputs.out, output);
  return def;
}

export async function buildGraph(def = buildGroup()): Promise<Graph> {
  const graph = new Graph();
  const node = new SavedFileNode();
  const group = new GroupNode();
  graph.add(node);
  graph.add(group);
  group.ref = "group";
  graph.groupLoader = () => Promise.resolve(def);
  await graph.resolveGroups();
  graph.connect(node.outputs.out, group.inputs.a);
  node.props.place.setValue([4, 5, 6]);
  overridden(graph).setValue(OVERRIDE.instance);
  return graph;
}

/** The node of the graph that is an instance of the group. */
export function groupNode(graph: Graph): GroupNode {
  return graph.nodes.find((node): node is GroupNode => node instanceof GroupNode)!;
}

/** The property inside the graph's group instance that the instance changed. */
export function overridden(graph: Graph): AnyProperty {
  return groupNode(graph).subgraph.nodes.find((node) => node instanceof SavedFileNode)!.props
    .amount;
}

function graphProperties(graph: Graph, path = ""): Record<string, AnyProperty> {
  const found: Record<string, AnyProperty> = {};
  graph.nodes.forEach((node, i) => {
    const at = `${path}${i}`;
    for (const key in node.props) {
      found[`${at}.${key}`] = node.props[key];
    }
    for (const sockets of [node.inputs, node.outputs]) {
      for (const key in sockets) {
        found[`${at}:${key}`] = sockets[key].defaultProp;
      }
    }
    if (node instanceof GroupNode) {
      Object.assign(found, graphProperties(node.subgraph, `${at}/`));
    }
  });
  return found;
}

function savedTool(size: number, label: string): SavedFileTool {
  const tool = new SavedFileTool();
  tool.inputs.size.setValue(size);
  tool.inputs.label.setValue(label);
  return tool;
}

function buildToolStack(): ToolStack {
  const stack = new ToolStack();
  const macro = new ToolMacro();
  macro.add(savedTool(2, "in a macro"));
  macro.add(savedTool(3, "also in it"));
  const set = new DataPathSetOp();
  set.inputs.dataPath.setValue("brush.radius");
  (set.inputs as Record<string, AnyProperty>).prop = new FloatProperty(12.5, { range: [1, 100] });
  stack.push(savedTool(1.5, "alone"), macro as never, set as never);
  stack.cur = stack.length - 1;
  return stack;
}

function toolProperties(tools: Iterable<ToolOp>, path = ""): Record<string, AnyProperty> {
  const found: Record<string, AnyProperty> = {};
  let i = 0;
  for (const tool of tools) {
    const at = `${path}${i++}`;
    for (const slots of [tool.inputs, tool.outputs] as Record<string, AnyProperty>[]) {
      for (const key in slots) {
        found[`${at}.${key}`] = slots[key];
      }
    }
    if (tool instanceof ToolMacro) {
      Object.assign(found, toolProperties(tool.tools, `${at}/`));
    }
  }
  return found;
}

/** A property that a file holds with nothing around it. */
function alone(cls: unknown, build: () => AnyProperty): Carrier {
  return {
    cls: cls as new () => object,
    build,
    properties: (loaded) => ({ property: loaded as AnyProperty }),
  };
}

/** The bits fairmotion keeps in `flag`. */
const APP_BITS = (1 << 25) | (1 << 26);

const appOptions = {
  uiname  : "App Number",
  readOnly: true,
  range   : [-2, 2] as [number, number],
  step    : 0.5,
};

export const CARRIERS: Record<string, Carrier> = {
  "a graph": {
    cls       : Graph,
    build     : () => buildGraph(),
    properties: (loaded) => graphProperties(loaded as Graph),
  },
  "a group definition": {
    cls       : GroupDef,
    build     : buildGroup,
    properties: (loaded) => graphProperties((loaded as GroupDef).subgraph),
  },
  "a toolstack": {
    cls       : ToolStack,
    build     : buildToolStack,
    properties: (loaded) => toolProperties(loaded as unknown as Iterable<ToolOp>),
  },
  "a list of lists": alone(ListProperty, () => {
    const list = new ListProperty(new ListProperty(new IntProperty(0, { range: [0, 9] })));
    list.push([1, 2]);
    list.push([3]);
    return list;
  }),
  "an enum with a fraction": alone(
    EnumProperty,
    () => new EnumProperty(0.5, { enum: { HALF: 0.5, ONE: 1 } })
  ),
  "app flag bits": alone(FloatProperty, () => new FloatProperty(1, { flag: APP_BITS })),
  "an app class": alone(PlainNumberProperty, () => new PlainNumberProperty(7, appOptions)),
  "a class that reads first": alone(ReadsFirstProperty, () => {
    return new ReadsFirstProperty(7, { ...appOptions, flag: APP_BITS });
  }),
  "a class without super": {
    ...alone(NoSuperProperty, () => new NoSuperProperty(7, appOptions)),
    keeps: ["uiname", "description", "icons", "flag", "value"],
  },
  "a category without a struct": alone(
    SubCategoryProperty,
    () => new SubCategoryProperty(7, appOptions)
  ),
  "a class with its own range" : alone(OwnRangeProperty, () => new OwnRangeProperty(7, [3, 4])),
  "a class with newSTRUCT": alone(NeedsArgumentProperty, () => {
    return new NeedsArgumentProperty({ value: 7 }, appOptions);
  }),
};
