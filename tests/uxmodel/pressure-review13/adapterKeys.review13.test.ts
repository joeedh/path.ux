// Review 13: the adapter's model, read over several states, reports no repeated key
import { describe, expect, it } from "vitest";
import { buildModel } from "../../../scripts/uxadapter/build";
import { DeclarationCheck } from "../../../scripts/uxadapter/declare";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { appRead, goodDeclarations } from "../../uxadapter/fixture";

describe("review 13: adapter and unique-keys", () => {
  it("the fixture app, and the same app with every state read twice", () => {
    for (const twice of [false, true]) {
      const read = appRead();
      const states = twice ? [...read.states, ...read.states.map((s) => ({ ...s }))] : read.states;
      const { model } = buildModel({ ...read, states }, goodDeclarations(), new DeclarationCheck());
      const out = check(model, rulesFor(model, "t", [{ kind: "unique-keys", id: "uk", why: "" }]))
        .filter((f) => f.rule === "uk" || f.rule === "well-formed")
        .map((f) => `${f.rule} ${f.status}: ${f.message}`);
      console.log(twice, out);
      expect(out.filter((l) => / violated/.test(l))).toEqual([]);
    }
  });
});
