// Review 11, B: family members by id, through routes, unique-keys and the solver
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { contains, eq, state } from "../../../scripts/uxmodel/predicate";
import { familyExistence } from "../../../scripts/uxmodel/presence";
import { satisfiable } from "../../../scripts/uxmodel/solve";
import {
  bool,
  enumOf,
  kind,
  num,
  orderedSet,
  ref,
  setOf,
  str,
} from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out
    .filter((f) => ids.includes(f.rule))
    .map((f) => `${f.rule} ${f.status}: ${f.message} [${(f.given ?? []).join(",")}]`);

const keys: Rule[] = [{ kind: "unique-keys", id: "uk", why: "" }];

function familyApp(members: ReturnType<typeof state>, kindName: string, nodeKey: string) {
  const K = kind(kindName);
  const Pick = tool({ id: `${kindName}.pick`, name: "Pick", run: () => {} });
  const Other = tool({ id: `${kindName}.other`, name: "Other", run: () => {} });
  const app = appOf(
    null,
    new Probe<null>("a", [], (ux) => {
      ux.state(members, () => new Set());
      ux.items(K, members, Pick);
    })
  );
  // a plain control whose id has the family's shape
  app.model.addNode({ scope: "a", key: nodeKey, roles: ["tool-button"], command: Other.id });
  return { app, Pick };
}

describe("review 11 B: unique-keys between a node and a family member", () => {
  it("a node item:N/01 and the member 1 of a number family have different ids", () => {
    const set = state("r11m.nums", setOf(num));
    const { app } = familyApp(set, "R11N", "item:R11N/01");
    const out = check(app.model, rulesFor(app.model, "t", keys));
    // the host spells the member 1 as a/item:R11N/1, never a/item:R11N/01
    expect(pick(out, ["uk"]).join("\n")).not.toMatch(/uk violated/);
  });

  it("a node item:N/s1 and a member of a ref family can share an id", () => {
    const K = kind("R11R");
    const set = state("r11m.refs", setOf(ref(K)));
    const { app } = familyApp(set, "R11R", "item:R11R/s1");
    const out = check(app.model, rulesFor(app.model, "t", keys));
    expect(pick(out, ["uk"]).join("\n")).not.toMatch(/uk proved/);
  });

  it("a node item:N/x and a member of a string family can share an id", () => {
    const set = state("r11m.strs", setOf(str));
    const { app } = familyApp(set, "R11S", "item:R11S/x");
    const out = check(app.model, rulesFor(app.model, "t", keys));
    expect(pick(out, ["uk"]).join("\n")).not.toMatch(/uk proved/);
  });

  it("an ordered set family", () => {
    const set = state("r11m.ord", orderedSet(str));
    const { app } = familyApp(set, "R11O", "item:R11O/x");
    const out = check(app.model, rulesFor(app.model, "t", keys));
    expect(pick(out, ["uk"]).join("\n")).not.toMatch(/uk proved/);
  });

  it("a bool family member", () => {
    const set = state("r11m.bools", setOf(bool));
    const { app } = familyApp(set, "R11B", "item:R11B/true");
    const out = check(app.model, rulesFor(app.model, "t", keys));
    expect(pick(out, ["uk"]).join("\n")).toMatch(/uk violated/);
  });
});

describe("review 11 B: the solver on a member of a ref set", () => {
  it("can a ref set hold the member named s1", () => {
    const K = kind("R11Q");
    const set = state("r11q.refs", setOf(ref(K)));
    expect(satisfiable(contains(set, "s1")).status).toBe("yes");
  });

  it("existence of a member of a ref set with sub-kinds", () => {
    const Base = kind("R11Base");
    const Sub = kind("R11Sub", Base);
    const set = state("r11q.subs", setOf(ref(Base)));
    const fam = {
      scope  : "a",
      pattern: "item:X/*",
      roles  : ["item"],
      members: set,
    };
    const e = familyExistence(fam, "s1");
    expect(satisfiable(e as never).status).toBe("yes");
    void Sub;
  });
});

describe("review 11 B: a member route", () => {
  it("through a member of an enum family whose id is no enum value", () => {
    const set = state("r11e.set", setOf(enumOf("R11EV", "x", "y")));
    const K = kind("R11E");
    const Pick = tool({ id: "r11e.pick", name: "Pick", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(set, () => new Set());
        ux.items(K, set, Pick);
      })
    );
    app.model.routes.length = 0;
    app.model.addRoute({ command: Pick.id, via: "button", scope: "a", node: "a/item:R11E/zzz" });
    const out = check(
      app.model,
      rulesFor(app.model, "t", [
        { kind: "route", id: "rt", why: "", commands: { ids: [Pick.id] }, anyOf: ["button"] },
      ])
    );
    console.log(pick(out, ["rt", "well-formed"]));
    expect(pick(out, ["rt"])[0]).not.toMatch(/proved/);
  });

  it("through a member when its family's set is a number set and `when` fixes it", () => {
    const set = state("r11f.set", setOf(num));
    const K = kind("R11F");
    const Pick = tool({ id: "r11f.pick", name: "Pick", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(set, () => new Set());
        ux.items(K, set, Pick);
      })
    );
    app.model.routes.length = 0;
    app.model.addRoute({ command: Pick.id, via: "button", scope: "a", node: "a/item:R11F/2" });
    const out = check(
      app.model,
      rulesFor(app.model, "t", [
        {
          kind    : "route",
          id      : "rt",
          why     : "",
          commands: { ids: [Pick.id] },
          anyOf   : ["button"],
          when    : contains(set, 2),
        },
      ])
    );
    expect(pick(out, ["rt"])[0]).toMatch(/proved/);
    void eq;
  });
});
