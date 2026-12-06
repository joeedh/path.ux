// Review 9, item 5: a button route may name a member of a family
import { describe, expect, it } from "vitest";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { state } from "../../../scripts/uxmodel/predicate";
import { kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

describe("review 9 item 5: a button route that names a family member", () => {
  it("is resolved through the family", () => {
    const K = kind("R9VItem");
    const members = state("r9v.members", setOf(ref(K)));
    const Pick = tool({ id: "r9v.pick", name: "Pick", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(members, () => new Set(["i1"]));
        ux.items(K, members, Pick);
      })
    );
    app.model.addRoute({ command: Pick.id, via: "button", scope: "a", node: "a/item:R9VItem/i1" });
    app.model.addRoute({
      command: "r9v.other",
      via    : "button",
      scope  : "a",
      node   : "a/item:R9VItem/i2",
    });
    expect(app.model.routeProblems()).toEqual([
      "the button route to r9v.other names the node a/item:R9VItem/i2, which runs r9v.pick",
    ]);
  });
});
