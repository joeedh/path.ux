import { nodegraph } from "path.ux";
import {
  AddNode,
  CombineNode,
  DisplayNode,
  FormatNode,
  MultiplyNode,
  ValueNode,
  evaluate,
} from "./nodes";
import { SCALE_OFFSET, type StoredGroup } from "./groups";

function place<T extends nodegraph.Node>(graph: nodegraph.Graph, node: T, x: number, y: number) {
  node.pos[0] = x;
  node.pos[1] = y;
  graph.add(node);
  return node;
}

/**
 * The graph a new document opens with: two values feed an Add, which feeds a Multiply, a
 * Vec3 Combine, a String Format and a scale-and-offset group, with Display nodes on the ends.
 */
export function makeStartGraph(groups: StoredGroup[]): nodegraph.Graph {
  const graph = new nodegraph.Graph();

  const a = place(graph, new ValueNode(), 40, 40);
  const b = place(graph, new ValueNode(), 40, 220);
  a.props.value.setValue(3);
  b.props.value.setValue(4);

  const add = place(graph, new AddNode(), 280, 110);
  const multiply = place(graph, new MultiplyNode(), 520, 40);
  multiply.inputs.b.defaultProp.setValue(2);
  const shown = place(graph, new DisplayNode(), 760, 40);

  const combine = place(graph, new CombineNode(), 520, 250);
  const format = place(graph, new FormatNode(), 760, 260);

  const group = new nodegraph.GroupNode();
  place(graph, group, 280, 330);
  const def = groups.find((g) => g.ref === SCALE_OFFSET)?.def;
  if (def) {
    group.setDefinition(SCALE_OFFSET, def);
    group.syncToDefinition();
  }
  const groupShown = place(graph, new DisplayNode(), 760, 460);

  graph.connect(a.outputs.out, add.inputs.a);
  graph.connect(b.outputs.out, add.inputs.b);
  graph.connect(add.outputs.out, multiply.inputs.a);
  graph.connect(multiply.outputs.out, shown.inputs.in);
  graph.connect(add.outputs.out, combine.inputs.x);
  graph.connect(multiply.outputs.out, combine.inputs.y);
  graph.connect(add.outputs.out, format.inputs.value);
  if (group.inputs.value) {
    graph.connect(add.outputs.out, group.inputs.value);
    graph.connect(group.outputs.result, groupShown.inputs.in);
  }

  evaluate(graph);
  return graph;
}
