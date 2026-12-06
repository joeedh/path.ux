import { nodeId, type NodeDef } from "./model";

/**
 * A node id held as three fields, which prints as `scope/kind:subject`. A command id in the
 * subject may hold any character, so `layer.add(type='RASTER')` stays one subject.
 */
export interface NodeIdParts {
  /** The scope that holds the node. It holds no `/`. */
  readonly scope: string;
  /** Says what sort of node it is, such as `cmd`, `prop` or `item`. It holds no `/` and no `:`. */
  readonly kind: string;
  /** Names what the node stands for, such as a command id or a member's pattern. */
  readonly subject: string;
}

/** Prints a node id. Throws for a scope or a kind that the printed form cannot tell apart. */
export function printNodeId(id: NodeIdParts): string {
  if (id.scope === "" || id.scope.includes("/")) {
    throw new Error(`the scope of a node id cannot be empty or hold a /: ${id.scope}`);
  }
  if (id.kind === "" || /[/:]/.test(id.kind)) {
    throw new Error(`the kind of a node id cannot be empty or hold a / or a colon: ${id.kind}`);
  }
  return `${id.scope}/${id.kind}:${id.subject}`;
}

/**
 * Reads a printed node id. The scope ends at the first `/` and the kind at the first colon after
 * it, and the rest is the subject. Returns undefined for text that `printNodeId` cannot print.
 */
export function parseNodeId(text: string): NodeIdParts | undefined {
  const slash = text.indexOf("/");
  const colon = slash < 0 ? -1 : text.indexOf(":", slash + 1);
  if (slash <= 0 || colon < 0) {
    return undefined;
  }
  const kind = text.slice(slash + 1, colon);
  if (kind === "" || kind.includes("/")) {
    return undefined;
  }
  return { scope: text.slice(0, slash), kind, subject: text.slice(colon + 1) };
}

/** Reads the three fields of a node's id, as the model holds it by scope and key. */
export function nodeIdParts(node: Pick<NodeDef, "scope" | "key">): NodeIdParts | undefined {
  const parts = parseNodeId(nodeId(node));
  return parts?.scope === node.scope ? parts : undefined;
}

/** Builds the key a model holds for a node, from the three fields of its id. */
export function nodeKeyOf(id: NodeIdParts): string {
  return printNodeId(id).slice(id.scope.length + 1);
}
