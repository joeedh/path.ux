// Review 11: what the code before these commits answered, and an older fault
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { contains, state } from "../../../scripts/uxmodel/predicate";
import { satisfiable } from "../../../scripts/uxmodel/solve";
import { kind, num, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

describe("review 11: before claim 4, a member id was passed to contains as the string", () => {
  it("contains(number set, '01') as the old unique-keys asked it", () => {
    const set = state("r11o.nums", setOf(num));
    console.log(satisfiable(contains(set, "01")).status);
  });
});

describe("review 11 older: max-controls counts no family member", () => {
  it("a scope with one item node and a family of items is proved to hold at most one", () => {
    const Item = kind("R11OItem");
    const items = state("r11o.items", setOf(ref(Item)));
    const Pick = tool({ id: "r11o.pick", name: "Pick", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(items, () => new Set());
        ux.items(Item, items, Pick);
      })
    );
    app.model.addNode({ scope: "a", key: "header", roles: ["item"] });
    const out = check(
      app.model,
      rulesFor(app.model, "t", [{ kind: "max-controls", id: "mc", why: "", role: "item", max: 1 }])
    );
    const mc = out.filter((f) => f.rule === "mc").map((f) => `${f.status}: ${f.message}`);
    // the family adds a control per member, so more than one can be present
    expect(mc[0]).not.toMatch(/^proved/);
  });
});
