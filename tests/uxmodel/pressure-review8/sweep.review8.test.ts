// Review 8, the sweep: evidence that refutes an assumption a static result rests on withdraws it
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { and, memberOf, not, state } from "../../../scripts/uxmodel/predicate";
import { kind, optional, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const lines = (out: readonly Finding[]) =>
  out.filter((f) => f.status !== "observed").map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 8 sweep: declared kinds that exclude each other", () => {
  const Shape = kind("R8SShape");
  const Rect = kind("R8SRect", Shape);
  const Oval = kind("R8SOval", Shape);
  const rects = state("r8s.rects", setOf(ref(Rect)));
  const ovals = state("r8s.ovals", setOf(ref(Oval)));
  const picked = state("r8s.picked", optional(ref(Shape)));

  function app(doc: { rects: Set<string>; ovals: Set<string>; picked: string }) {
    const Act = tool({
      id      : "r8s.act",
      name    : "Act",
      requires: and(memberOf(picked, rects), not(memberOf(picked, ovals))),
      reads   : [picked, rects, ovals],
      run     : () => {},
    });
    return appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(rects, () => doc.rects);
        ux.state(ovals, () => doc.ovals);
        ux.state(picked, () => doc.picked);
        ux.toolbar().tool(Act);
      })
    );
  }
  const rules: Rule[] = [
    {
      kind   : "enabled",
      id     : "en",
      why    : "",
      command: "r8s.act",
      when   : memberOf(picked, rects),
      expect : true,
    },
  ];

  it("are refuted by one id in both, which withdraws the proof that relied on it", () => {
    const shared = app({ rects: new Set(["x"]), ovals: new Set(["x"]), picked: "x" });
    expect(shared.snapshot().commands.get("r8s.act")?.enabled).toBe(false);
    const out = check(shared.model, rulesFor(shared.model, "t", rules), {
      snapshot: shared.snapshot(),
    });
    expect(lines(out)).toEqual([
      "conformance.kinds violated: in the snapshot, x is held by r8s.rects: set<ref R8SRect> and by r8s.ovals: set<ref R8SOval>, whose kinds exclude each other",
      "en unverified: enabled whenever r8s.picked in r8s.rects, but only given type:r8s.rects, which the evidence breaks",
    ]);
  });

  it("stand when no id is in both", () => {
    const apart = app({ rects: new Set(["x"]), ovals: new Set(["y"]), picked: "x" });
    const out = check(apart.model, rulesFor(apart.model, "t", rules), {
      snapshot: apart.snapshot(),
    });
    expect(lines(out)).toEqual(["en proved: enabled whenever r8s.picked in r8s.rects"]);
  });
});
