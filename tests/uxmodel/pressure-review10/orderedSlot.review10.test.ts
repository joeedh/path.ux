// Review 10, item 14: a slot that needs a set takes an ordered set, and not the other way round
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { Selection } from "../../../scripts/uxmodel/library";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { kind, orderedSet, ref, setOf, type StateType } from "../../../scripts/uxmodel/types";
import { state } from "../../../scripts/uxmodel/predicate";
import { appOf, Probe } from "../probe";

const Shape = kind("R10OShape");
const All = tool({ id: "r10o.all", name: "All", run: () => {} });
const None = tool({ id: "r10o.none", name: "None", run: () => {} });

const lines = (out: readonly Finding[]) =>
  out
    .filter((f) => f.rule.startsWith("protocol:") || f.rule.startsWith("Selection."))
    .map((f) => `${f.rule} ${f.status}: ${f.message}`)
    .sort();

function claim(itemsType: StateType, allType: StateType, selected: string[], shapes: string[]) {
  const items = state(
    `r10o.items.${itemsType.t}${String(itemsType.t === "set" && itemsType.ordered)}`,
    itemsType
  );
  const all = state(`r10o.all.${String(allType.t === "set" && allType.ordered)}`, allType);
  const app = appOf(
    null,
    new Probe<null>("a", [], (ux) => {
      ux.state(items, () => new Set(selected));
      ux.state(all, () => new Set(shapes));
      ux.toolbar().tool(All).tool(None);
      ux.implement(Selection, {
        kind   : Shape,
        state  : { items, all },
        actions: { selectAll: All, selectNone: None },
      });
    })
  );
  return check(app.model, rulesFor(app.model, "t", []), { snapshot: app.snapshot() });
}

describe("review 10 item 14: an ordered set in a slot that needs a set", () => {
  it("is accepted, and the rules decide as for a plain set", () => {
    const ordered = claim(orderedSet(ref(Shape)), orderedSet(ref(Shape)), ["s1"], ["s1", "s2"]);
    const plain = claim(orderedSet(ref(Shape)), setOf(ref(Shape)), ["s1"], ["s1", "s2"]);
    const strip = (list: string[]) =>
      list.map((line) => line.replace(/ordered set/g, "set").replace(/r10o\.all\.\w+/g, "all"));
    expect(lines(ordered).every((line) => !line.includes(" violated"))).toBe(true);
    expect(strip(lines(ordered))).toEqual(strip(lines(plain)));
    expect(lines(ordered)).toContain("Selection.items-exist@a observed: holds in this snapshot");
  });

  it("is violated by a selection outside it, as a plain set is", () => {
    const ordered = claim(orderedSet(ref(Shape)), orderedSet(ref(Shape)), ["s3"], ["s1"]);
    const plain = claim(orderedSet(ref(Shape)), setOf(ref(Shape)), ["s3"], ["s1"]);
    expect(lines(ordered)).toContain(
      "Selection.items-exist@a violated: does not hold in this snapshot"
    );
    expect(lines(plain)).toContain(
      "Selection.items-exist@a violated: does not hold in this snapshot"
    );
  });

  it("does not let a plain set fill a slot that needs an order", () => {
    const out = claim(setOf(ref(Shape)), setOf(ref(Shape)), [], []);
    expect(lines(out)).toContainEqual(
      expect.stringMatching(
        /^protocol:Selection@a violated: items needs ordered set<ref R10OShape> but r10o\.items\.\w+ is set<ref R10OShape>$/
      )
    );
  });
});
