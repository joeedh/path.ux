// Review 11, C: an honest app full of presence conditions, driven by seeded sessions, withdraws nothing
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { makeApp, mode, type Doc } from "./honestApp";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq } from "../../../scripts/uxmodel/predicate";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function session(app: App<Doc>, seed: number, steps: number) {
  const r = rng(seed);
  const choose = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)]!;
  for (let i = 0; i < steps; i++) {
    const roll = r();
    if (roll < 0.5) {
      const nodes = [...app.model.nodes.keys()];
      const members = [...app.ctx.items].map((m) => `a/item:R11HItem/${m}`);
      app.click(choose([...nodes, ...members]));
    } else {
      app.pressKey(choose(["T", "F", "A", "R", "S", "Escape"]));
    }
  }
}

const extra = (ids: readonly string[]): Rule[] => [
  { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 4 },
  { kind: "max-controls", id: "mc-menu", why: "", role: "menu-row", max: 2 },
  { kind: "route", id: "rt-button", why: "", commands: { ids: [...ids] }, anyOf: ["button"] },
  { kind: "route", id: "rt-menu", why: "", commands: { ids: [...ids] }, anyOf: ["menu"] },
  { kind: "route", id: "rt-key", why: "", commands: { ids: [...ids] }, anyOf: ["hotkey"] },
  {
    kind    : "route",
    id      : "rt-edit",
    why     : "",
    commands: { ids: [...ids] },
    anyOf   : ["button", "menu"],
    when    : eq(mode, "edit"),
  },
];

const withdrawn = (bare: readonly Finding[], out: readonly Finding[]) => {
  const key = (f: Finding) => `${f.rule}|${f.subject}|${f.message.slice(0, 40)}`;
  const before = new Map(bare.filter((f) => f.tier === "static").map((f) => [key(f), f.status]));
  return out
    .filter(
      (f) =>
        (f.tier === "static" &&
          f.status === "unverified" &&
          f.message.includes("which the evidence breaks")) ||
        (f.rule.startsWith("conformance") && f.status === "violated") ||
        (f.tier === "static" && before.get(key(f)) !== undefined && before.get(key(f)) !== f.status)
    )
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`);
};

describe("review 11 C: honest sessions on an app with presence conditions", () => {
  it("the bare check has no model problem", () => {
    const { app, commands } = makeApp();
    const rules = rulesFor(app.model, "t", [...houseRules, ...extra(commands.map((c) => c.id))]);
    const out = check(app.model, rules);
    expect(out.filter((f) => f.rule === "well-formed").map((f) => f.message)).toEqual([]);
  });
  for (const seed of Array.from({ length: 40 }, (_, i) => i + 1)) {
    it(`seed ${seed}`, () => {
      const { app, commands } = makeApp();
      try {
        session(app, seed, 60);
      } catch (error) {
        void error;
      }
      const rules = rulesFor(app.model, "t", [...houseRules, ...extra(commands.map((c) => c.id))]);
      const out = check(app.model, rules, { trace: app.trace, snapshot: app.snapshot() });
      expect(withdrawn(check(app.model, rules), out)).toEqual([]);
    });
  }
});
