import { type NodeDef } from "./model";

/**
 * A node id held as fields, which prints as `scope/kind:subject`, or as `scope/subject` for a
 * key with no kind. A command id in the subject may hold any character, so
 * `layer.add(type='RASTER')` stays one subject.
 */
export interface NodeIdParts {
  /** The scope that holds the node. */
  readonly scope: string;
  /**
   * Says what sort of node it is, such as `cmd`, `prop` or `item`. It is non-empty and holds no
   * `/` and no colon. Absent for a key that does not start with such a word and a colon.
   */
  readonly kind?: string;
  /** Names what the node stands for, such as a command id or a member's pattern. */
  readonly subject: string;
}

const KIND_AND_SUBJECT = /^([^/:]+):([\s\S]*)$/;

/** Splits a node's key into its kind and its subject. Every key splits, and joins back whole. */
export function keyParts(key: string): Omit<NodeIdParts, "scope"> {
  const match = KIND_AND_SUBJECT.exec(key);
  return match === null ? { subject: key } : { kind: match[1], subject: match[2] };
}

/** Builds the key a model holds for a node, from the fields of its id. */
export function nodeKeyOf(id: Omit<NodeIdParts, "scope">): string {
  return id.kind === undefined ? id.subject : `${id.kind}:${id.subject}`;
}

/**
 * Tells why fields cannot come from `keyParts`, or undefined when they can. Only such fields
 * join into a key that splits back into the same fields.
 */
export function nodeIdProblem(id: NodeIdParts): string | undefined {
  if (id.kind !== undefined && !/^[^/:]+$/.test(id.kind)) {
    return `the kind of the node id ${printNodeId(id)} is empty or holds a / or a colon`;
  }
  if (id.kind === undefined && KIND_AND_SUBJECT.test(id.subject)) {
    return `the node id ${printNodeId(id)} has no kind, but its subject starts with one`;
  }
  return undefined;
}

/** Prints a node id, as the model holds it. */
export function printNodeId(id: NodeIdParts): string {
  return `${id.scope}/${nodeKeyOf(id)}`;
}

/**
 * Reads a printed node id. The scope ends at the first `/`, so a scope that holds a slash does
 * not come back, although the text prints back whole. Returns undefined for text with no `/`.
 */
export function parseNodeId(text: string): NodeIdParts | undefined {
  const slash = text.indexOf("/");
  return slash < 0
    ? undefined
    : { scope: text.slice(0, slash), ...keyParts(text.slice(slash + 1)) };
}

/** Reads the fields of a node's id, as the model holds it by scope and key. */
export function nodeIdParts(node: Pick<NodeDef, "scope" | "key">): NodeIdParts {
  return { scope: node.scope, ...keyParts(node.key) };
}
