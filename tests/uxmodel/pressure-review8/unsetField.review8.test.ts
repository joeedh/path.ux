// Review 8, item 4: a field that holds an unset value and a field that is absent spell the same,
// at any depth
import { describe, expect, it } from "vitest";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { state } from "../../../scripts/uxmodel/predicate";
import { canonical } from "../../../scripts/uxmodel/trace";
import { kind, optional, ref, setOf, variant } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe, run } from "../probe";

const K = kind("R8UK");
const Pick = variant("R8UPick", { one: { target: optional(ref(K)) }, none: {} });
const sel = state("r8u.sel", Pick);
const picks = state("r8u.picks", setOf(Pick));

describe("review 8 item 4: an unset field and an absent one", () => {
  it("spell the same, at any depth", () => {
    expect(canonical(sel, { tag: "one", target: undefined })).toBe(canonical(sel, { tag: "one" }));
    expect(canonical(sel, { tag: "one", target: null })).toBe(canonical(sel, { tag: "one" }));
    expect(canonical(picks, [{ tag: "one", target: undefined }])).toBe(
      canonical(picks, [{ tag: "one" }])
    );
    expect(canonical(sel, { tag: "one", target: "a" })).not.toBe(canonical(sel, { tag: "one" }));
  });

  it("is no change a command has to declare", () => {
    const doc: { sel: unknown } = { sel: { tag: "one", target: undefined } };
    const Reset = tool({
      id    : "e.reset",
      name  : "Reset",
      writes: [],
      run: (d: typeof doc) => {
        d.sel = { tag: "one" };
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("e", [], (ux) => {
        ux.state(sel, () => doc.sel);
        ux.toolbar().tool(Reset);
      })
    );
    expect(app.click("e/cmd:e.reset")).toBe(true);
    const out = run(app, [], { trace: true });
    expect(listed(out, "violated")).toEqual([]);
    expect(out.find((f) => f.rule === "command-writes:e.reset")).toBeUndefined();
  });
});
