// Review 10, B: a route through a family while `when` says the family has no members
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { contains, isEmpty, not, state, type Pred } from "../../../scripts/uxmodel/predicate";
import { kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

const Item = kind("R10NItem");
const rows = state("r10n.rows", setOf(ref(Item)));
const Pick = tool({ id: "r10n.pick", name: "Pick", run: () => {} });
const make = () =>
  appOf(
    null,
    new Probe<null>("a", [], (ux) => {
      ux.state(rows, () => new Set<string>());
      ux.items(Item, rows, Pick);
    })
  );
const rule = (when: Pred): Rule => ({
  kind    : "route",
  id      : "rt",
  why     : "",
  commands: { ids: [Pick.id] },
  anyOf   : ["button"],
  when,
});

describe("review 10 B8: a family route under a `when` that leaves the family empty", () => {
  it("by the family's pattern, while the set is empty", () => {
    const app = make();
    const out = check(app.model, rulesFor(app.model, "t", [rule(isEmpty(rows))]));
    // no member, so no control: there is no button to press
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt proved/);
  });

  it("by one member, while that member is not in the set", () => {
    const app = make();
    app.model.routes.length = 0;
    app.model.addRoute({ command: Pick.id, via: "button", scope: "a", node: "a/item:R10NItem/r1" });
    const out = check(app.model, rulesFor(app.model, "t", [rule(not(contains(rows, "r1")))]));
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt proved/);
  });
});
