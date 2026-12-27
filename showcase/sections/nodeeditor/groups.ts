import { nodegraph, nstructjs } from "path.ux";
import "./nodes";
import { AddNode, MultiplyNode } from "./nodes";

const { GroupDef, FloatSocket } = nodegraph;

/** The ref of the one group definition that ships with the showcase. */
export const SCALE_OFFSET = "scale_offset";

/** One definition and the ref its instances name, as the document saves them. */
export class StoredGroup {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
showcase.StoredGroup {
  ref : string;
  def : graph.GroupDef;
}
`
  );

  ref = "";
  def: nodegraph.GroupDef = new GroupDef();

  constructor(ref = "", def: nodegraph.GroupDef = new GroupDef()) {
    this.ref = ref;
    this.def = def;
  }
}

/** Builds "scale_offset": result = value * 10 + 1. */
export function makeScaleOffset(): nodegraph.GroupDef {
  const def = new GroupDef();
  const multiply = new MultiplyNode();
  const add = new AddNode();
  def.subgraph.add(multiply);
  def.subgraph.add(add);
  multiply.inputs.b.defaultProp.setValue(10);
  add.inputs.b.defaultProp.setValue(1);

  const valueIn = def.declareInput("value", new FloatSocket("in"));
  const resultOut = def.declareOutput("result", new FloatSocket("out"));
  def.subgraph.connect(valueIn, multiply.inputs.a);
  def.subgraph.connect(multiply.outputs.out, add.inputs.a);
  def.subgraph.connect(add.outputs.out, resultOut);
  return def;
}

/**
 * Points the graph's three store seams at the stored groups, which the document owns. A graph
 * read from a file has no seams, so the document calls this again after each load.
 */
export function bindGroupStore(graph: nodegraph.Graph, groups: StoredGroup[]): void {
  graph.groupLoader = async (ref) => groups.find((g) => g.ref === ref)?.def;
  graph.groupSaver = async (ref, def) => {
    const stored = groups.find((g) => g.ref === ref);
    if (stored) {
      stored.def = def;
    } else {
      groups.push(new StoredGroup(ref, def));
    }
  };
  graph.newGroupRef = () => {
    let n = groups.length + 1;
    while (groups.some((g) => g.ref === `group_${n}`)) n++;
    return `group_${n}`;
  };
}
