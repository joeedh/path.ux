// Review 10, A: a key the host gave to another editor's keymap, which the model's fallbacks deny
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out
    .filter((f) => ids.includes(f.rule))
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`);

describe("review 10 A7: the host borrows a key from another editor", () => {
  it("withdraws the claim, about the other editor, that no key is borrowed", () => {
    const DoA = tool({ id: "r10k.a", name: "A", run: () => {} });
    const DoB = tool({ id: "r10k.b", name: "B", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [keymap("ka", [["X", DoA]])], () => {}),
      new Probe<null>("b", [keymap("kb", [["Y", DoB]])], () => {})
    );
    // the model says an unmatched key goes nowhere else
    expect(app.model.keyFallbacks.otherEditors).toBe(false);
    app.pressKey("Y");
    // the host gave Y, pressed in a, to b's keymap: it does try other editors
    const trace = app.trace.map((e) => ({
      ...e,
      takenBy: "keymap kb",
      command: DoB.id,
      ran: true,
    }));
    const rules: Rule[] = [{ kind: "no-borrowed-keys", id: "nb", why: "" }];
    const out = check(app.model, rulesFor(app.model, "t", rules), { trace });
    expect(pick(out, ["conformance.keys"])[0]).toContain("violated");
    // both results rest on the one fallback flag the evidence refutes
    expect(pick(out, ["nb"])).toEqual([
      expect.stringMatching(/^nb unverified a:/),
      expect.stringMatching(/^nb unverified b:/),
    ]);
  });
});
