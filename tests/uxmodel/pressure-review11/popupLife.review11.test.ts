// Review 11, B/C: claim 5 assumes a popup closes when its opener goes away; the mock host keeps it open
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 11: a menu row present only after its opener has gone", () => {
  it("is run by menu in an honest session, and the static check says it never can be", () => {
    const flag = state("r11p.flag", bool);
    const doc = { flag: true, ran: 0 };
    const Flip = tool<typeof doc>({
      id  : "r11p.flip",
      name: "Flip",
      run: (d) => {
        d.flag = !d.flag;
      },
    });
    const Go = tool<typeof doc>({
      id  : "r11p.go",
      name: "Go",
      run: (d) => {
        d.ran++;
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [keymap("k", [["F", Flip]])], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.toolbar().tool(Flip);
        // the opener exists only while flag holds; the host lists and honours that
        ux.menu("m", "M", { present: eq(flag, true) }).tool(Go, { present: eq(flag, false) });
      })
    );
    const opener = "a/open:a.menu.m";

    const rules = rulesFor(app.model, "t", [
      { kind: "route", id: "rt", why: "", commands: { ids: [Go.id] }, anyOf: ["menu"] },
    ]);
    // whether the menu outlives its opener is not stated, so the row is no proof and no refutation
    expect(pick(check(app.model, rules), ["rt"])[0]).toMatch(
      /^rt unverified: .*whether a popup outlives its opener is not stated/
    );

    app.click(opener); // flag is true, so the opener is there
    app.pressKey("F"); // flag false: the opener goes, the menu stays open, Go appears
    app.click(`a.menu.m/cmd:${Go.id}`);
    expect(doc.ran).toBe(1);

    const out = check(app.model, rules, { trace: app.trace, snapshot: app.snapshot() });
    console.log(pick(out, ["rt", "conformance.presence"]));
    // Go was run by its menu row, so "no route by menu" is wrong
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt violated/);
  });
});
