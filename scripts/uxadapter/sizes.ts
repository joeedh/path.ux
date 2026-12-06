import { printNodeId } from "../uxmodel/ids";
import { type FamilyJSON, type NodeJSON, type SchemaJSON } from "../uxmodel/json";
import { nodeId } from "../uxmodel/model";

/** The sizes one snapshot measured, by node id, family members included. */
export interface MeasuredState {
  readonly state: string;
  readonly sizes: Readonly<Record<string, number>>;
}

/** A schema with measured sizes, and what each size was measured from. */
export interface MeasuredSizes {
  readonly schema: SchemaJSON;
  /** For each node and family, its shorter side in each state that drew it, in CSS pixels. */
  readonly table: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** The nodes and families whose size differs between states. */
  readonly varying: readonly string[];
  /** The provenance of each size placed in the schema, as `<id>#size`. */
  readonly provenance: Readonly<Record<string, string>>;
}

/** The family a member's node id belongs to, as the family's own id. */
function familyOfMember(families: readonly FamilyJSON[], id: string): string | undefined {
  for (const family of families) {
    const pattern = nodeId({ scope: family.scope, key: family.pattern });
    const [head, tail = ""] = pattern.split("*");
    if (id.length > head.length + tail.length && id.startsWith(head) && id.endsWith(tail)) {
      return pattern;
    }
  }
  return undefined;
}

/**
 * Places in a schema the smallest size each control was measured at, over every state that drew
 * it. A family takes the smallest of its members. A control no state drew keeps no size.
 */
export function measuredSizes(schema: SchemaJSON, states: readonly MeasuredState[]): MeasuredSizes {
  const table: Record<string, Record<string, number>> = {};
  for (const { state, sizes } of states) {
    for (const [id, size] of Object.entries(sizes)) {
      const owner = familyOfMember(schema.families, id) ?? id;
      const row = (table[owner] ??= {});
      row[state] = Math.min(row[state] ?? size, size);
    }
  }
  const smallest = (id: string) => {
    const row = table[id];
    return row === undefined ? undefined : Math.min(...Object.values(row));
  };
  const provenance: Record<string, string> = {};
  const nodes = schema.nodes.map((node): NodeJSON => {
    const id = printNodeId(node.id);
    const size = smallest(id);
    if (size === undefined) {
      return node;
    }
    provenance[`${id}#size`] = "measured";
    return { ...node, size };
  });
  const families = schema.families.map((family): FamilyJSON => {
    const id = nodeId({ scope: family.scope, key: family.pattern });
    const size = smallest(id);
    if (size === undefined) {
      return family;
    }
    provenance[`${id}#size`] = "measured";
    return { ...family, size };
  });
  const varying = Object.keys(table)
    .filter((id) => new Set(Object.values(table[id])).size > 1)
    .sort();
  return { schema: { ...schema, nodes, families }, table, varying, provenance };
}
