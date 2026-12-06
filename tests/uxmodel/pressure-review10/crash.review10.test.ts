// Review 10, E: refine names both values of a conflict, and a cyclic value cannot be written out
import { describe, expect, it } from "vitest";
import { Model, scope } from "../../../scripts/uxmodel/model";

describe("review 10 E2: a conflict over a cyclic field", () => {
  it("is reported, not thrown", () => {
    const model = new Model();
    type Loop = { name: string; next?: Loop };
    const a: Loop = { name: "a" };
    a.next = a;
    const b: Loop = { name: "b" };
    b.next = b;
    // sameShape was made to end on such a cycle, so the declaration is one the model accepts
    model.addScope({ ...scope("s", "S"), meta: a } as never);
    expect(() => model.addScope({ ...scope("s", "S"), meta: b } as never)).not.toThrow();
    expect(model.problems).toHaveLength(1);
  });
});
