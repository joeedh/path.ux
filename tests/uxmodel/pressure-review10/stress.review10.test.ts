// Review 10, E: how long max-controls takes on conditions the solver works hard at
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import {
  and,
  atLeast,
  contains,
  eq,
  memberOf,
  not,
  or,
  state,
} from "../../../scripts/uxmodel/predicate";
import { bool, kind, optional, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 10 E1: max-controls over set conditions", () => {
  it("ends in reasonable time", () => {
    const Item = kind("R10KItem");
    const sel = state("r10k.sel", setOf(ref(Item)));
    const all = state("r10k.all", setOf(ref(Item)));
    const active = state("r10k.active", optional(ref(Item)));
    const flags = Array.from({ length: 6 }, (_, i) => state(`r10k.f${i}`, bool));
    const n = 24;
    const ts = Array.from({ length: n }, (_, i) =>
      tool({ id: `r10k.t${String(i).padStart(2, "0")}`, name: `t${i}`, run: () => {} })
    );
    const cond = (i: number) =>
      and(
        i % 2 === 0 ? contains(sel, `x${i}`) : not(contains(sel, `x${i - 1}`)),
        memberOf(active, all),
        or(eq(flags[i % 6]!, true), atLeast(sel, (i % 5) + 1)),
        i % 3 === 0 ? not(eq(flags[(i + 1) % 6]!, true)) : eq(flags[(i + 2) % 6]!, i % 2 === 0)
      );
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        const bar = ux.toolbar();
        ts.forEach((t, i) => bar.tool(t, { present: cond(i) }));
      })
    );
    const rules: Rule[] = [
      { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 20 },
    ];
    const started = Date.now();
    const out = check(app.model, rulesFor(app.model, "t", rules));
    const ms = Date.now() - started;
    expect(ms).toBeLessThan(20000);
    expect(pick(out, ["mc"])[0]).toMatch(/^mc unverified/);
  });
});
