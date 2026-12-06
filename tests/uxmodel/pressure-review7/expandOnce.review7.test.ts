// Review 7, item 7: a protocol's rules are built once per claim, so a term built inside them is
// one object
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { type ProtocolDef } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe } from "../probe";

describe("review 7 item 7: a protocol that builds a term or a kind inline", () => {
  it("keeps its invariant over the term it builds", () => {
    const P: ProtocolDef = {
      name   : "R7P",
      slots  : {},
      actions: {},
      rules: () => [
        { kind: "invariant", id: "p.inv", why: "x", holds: eq(state("r7p.busy", bool), false) },
      ],
    };
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.implement(P, { state: {}, actions: {} });
      })
    );
    const rules = rulesFor(app.model, "t", [{ kind: "valid-state", id: "vs", why: "x" }]);
    const out = check(app.model, rules, { snapshot: app.snapshot() });
    expect(listed(out, "violated")).toEqual([]);
  });
});
