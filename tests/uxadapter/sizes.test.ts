import { describe, expect, it } from "vitest";
import { measuredSizes } from "../../scripts/uxadapter/sizes";
import { schemaToJSON } from "../../scripts/uxmodel/json";
import { Model, scope } from "../../scripts/uxmodel/model";
import { state } from "../../scripts/uxmodel/predicate";
import { kind, orderedSet, ref } from "../../scripts/uxmodel/types";

function schema() {
  const model = new Model();
  model.addScope(scope("layers", "Layers"));
  const layers = state("doc.layers", orderedSet(ref(kind("Layer"))));
  model.addTerm(layers);
  model.addNode({ scope: "layers", key: "cmd:add", roles: ["tool-button"] });
  model.addNode({ scope: "layers", key: "cmd:clear", roles: ["tool-button"] });
  model.addFamily({
    scope  : "layers",
    pattern: "item:Layer/*",
    roles  : ["list-row"],
    members: layers,
  });
  return schemaToJSON(model);
}

describe("measured sizes", () => {
  it("puts the smallest size over every state in the schema, a family's from its members", () => {
    const sized = measuredSizes(schema(), [
      { state: "a", sizes: { "layers/cmd:add": 28, "layers/item:Layer/1": 24 } },
      { state: "b", sizes: { "layers/cmd:add": 20.5, "layers/item:Layer/2": 18 } },
    ]);
    const size = (key: string) =>
      sized.schema.nodes.find((n) => `cmd:${n.id.subject}` === key)?.size;
    expect(size("cmd:add")).toBe(20.5);
    // a control no state drew keeps no size
    expect(size("cmd:clear")).toBeUndefined();
    expect(sized.schema.families[0].size).toBe(18);
    expect(sized.table["layers/item:Layer/*"]).toEqual({ a: 24, b: 18 });
    expect(sized.varying).toEqual(["layers/cmd:add", "layers/item:Layer/*"]);
    expect(sized.provenance).toEqual({
      "layers/cmd:add#size"     : "measured",
      "layers/item:Layer/*#size": "measured",
    });
  });
});
