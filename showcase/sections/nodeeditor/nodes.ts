import { FloatProperty, Vector3, nodegraph } from "path.ux";

const { Node, registerNodeType, FloatSocket, Vec3Socket, StringSocket } = nodegraph;

/** A constant: one float property, one float output. */
export class ValueNode extends Node {
  static override graphDef(): nodegraph.NodeDef {
    return {
      typeName: "ValueNode",
      uiName  : (node) => `Value ${Number(node.props.value.getValue()).toFixed(2)}`,
      props   : { value: new FloatProperty(1.0) },
      outputs : { out: new FloatSocket("out") },
    };
  }
}
registerNodeType(ValueNode);

/** Adds its two float inputs. An unconnected input reads its own default. */
export class AddNode extends Node {
  static override graphDef(): nodegraph.NodeDef {
    return {
      typeName: "AddNode",
      uiName  : "Add",
      inputs  : { a: new FloatSocket("in"), b: new FloatSocket("in") },
      outputs : { out: new FloatSocket("out") },
    };
  }
}
registerNodeType(AddNode);

/** Multiplies its two float inputs. */
export class MultiplyNode extends Node {
  static override graphDef(): nodegraph.NodeDef {
    return {
      typeName: "MultiplyNode",
      uiName  : "Multiply",
      inputs  : { a: new FloatSocket("in"), b: new FloatSocket("in") },
      outputs : { out: new FloatSocket("out") },
    };
  }
}
registerNodeType(MultiplyNode);

/** Packs three floats into a vector. */
export class CombineNode extends Node {
  static override graphDef(): nodegraph.NodeDef {
    return {
      typeName: "CombineNode",
      uiName  : "Vec3 Combine",
      inputs  : { x: new FloatSocket("in"), y: new FloatSocket("in"), z: new FloatSocket("in") },
      outputs : { out: new Vec3Socket("out") },
    };
  }
}
registerNodeType(CombineNode);

/** Turns a float into text with two decimals. */
export class FormatNode extends Node {
  static override graphDef(): nodegraph.NodeDef {
    return {
      typeName: "FormatNode",
      uiName  : "String Format",
      inputs  : { value: new FloatSocket("in") },
      outputs : { text: new StringSocket("out") },
    };
  }
}
registerNodeType(FormatNode);

/** Shows the float that reaches its input. Its header carries the value, so a spec can read it. */
export class DisplayNode extends Node {
  static override graphDef(): nodegraph.NodeDef {
    return {
      typeName: "DisplayNode",
      uiName  : (node) => `Display ${Number(node.inputs.in.getValue() ?? 0).toFixed(2)}`,
      inputs  : { in: new FloatSocket("in") },
    };
  }
}
registerNodeType(DisplayNode);

function num(node: nodegraph.Node, key: string): number {
  return Number(node.inputs[key].getValue() ?? 0);
}

type Evaluator = (node: nodegraph.Node) => void;

const EVALUATORS: Record<string, Evaluator> = {
  ValueNode   : (node) => node.outputs.out.setValue(Number(node.props.value.getValue())),
  AddNode     : (node) => node.outputs.out.setValue(num(node, "a") + num(node, "b")),
  MultiplyNode: (node) => node.outputs.out.setValue(num(node, "a") * num(node, "b")),
  CombineNode: (node) =>
    node.outputs.out.setValue(new Vector3([num(node, "x"), num(node, "y"), num(node, "z")])),
  FormatNode  : (node) => node.outputs.text.setValue(num(node, "value").toFixed(2)),
};

/**
 * Computes every node's outputs in the graph's sorted order. The library resolves what flows
 * along a link but runs no node, so the app does this. Group instances sort as their inner
 * nodes, so a group evaluates with no case of its own.
 */
export function evaluate(graph: nodegraph.Graph): void {
  for (const node of graph.sort().order) {
    EVALUATORS[node.def.typeName]?.(node);
  }
}
